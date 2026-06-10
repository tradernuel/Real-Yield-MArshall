import {
  formatUnits,
  parseUnits,
  getAddress,
  isAddress,
  zeroAddress,
  type Address,
} from "viem";
import { createPharosPublicClient } from "../src/clients.js";
import { verifyCompliance } from "../src/compliance.js";
import { executeAllocation } from "../src/allocation.js";
import { createExecutionContextFromEnv } from "../src/runtime/context.js";
import { createEnvWalletResolver, defaultSignerAddress } from "../src/runtime/envSigner.js";
import { erc20Abi, realFiVaultAbi } from "../src/abis.js";
import { pharosChain, PHAROS_TX_DEFAULTS } from "../src/config/chains.js";

type Flags = Record<string, string | boolean>;

// --- shared helpers ---------------------------------------------------------

const client = () => createPharosPublicClient(process.env.PHAROS_RPC_URL);

function asStr(v: string | boolean | undefined): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function envAddrList(name: string): Address[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => isAddress(s))
    .map((s) => getAddress(s));
}

const vaults = () => envAddrList("REALFI_VAULTS");
const stablecoins = () => envAddrList("STABLECOINS");

function registryOrNull(): Address | null {
  const r = process.env.COMPLIANCE_REGISTRY_ADDRESS;
  return r && isAddress(r) ? getAddress(r) : null;
}

/** Address for read-only commands: --address, else the env signer's address. */
function readAddress(flags: Flags): Address {
  const a = asStr(flags.address);
  if (a) {
    if (!isAddress(a)) throw new Error(`--address is not a valid address: ${a}`);
    return getAddress(a);
  }
  const def = defaultSignerAddress();
  if (def) return def;
  throw new Error("No address. Pass --address 0xWallet, or set PRIVATE_KEY in .env.");
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const explorerTx = (h: string) =>
  pharosChain.blockExplorers?.default?.url ? `${pharosChain.blockExplorers.default.url}/tx/${h}` : h;

// Optional, non-standard APY hook some vaults expose. Units are protocol
// specific, so we only use it for relative ranking and label it as raw.
const apyAbi = [
  { type: "function", name: "apy", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

async function readApy(vault: Address): Promise<bigint | null> {
  try {
    return (await client().readContract({ address: vault, abi: apyAbi, functionName: "apy" })) as bigint;
  } catch {
    return null;
  }
}

function header(title: string): void {
  console.log(`\n${title}`);
  console.log("─".repeat(title.length));
  console.log(`network: ${pharosChain.name} (${pharosChain.id})`);
}

// --- discover ---------------------------------------------------------------

export async function discover(flags: Flags): Promise<void> {
  header("RealFi yield — discover");
  const vs = vaults();
  if (vs.length === 0) {
    console.log("No vaults configured. Set REALFI_VAULTS=0x..,0x.. in your .env.");
    return;
  }
  const pc = client();
  const probe = (() => {
    const a = asStr(flags.address);
    return a && isAddress(a) ? getAddress(a) : defaultSignerAddress() ?? zeroAddress;
  })();

  type Row = {
    vault: Address; sym: string; dec: number;
    tvl: bigint; capacity: bigint; apy: bigint | null; active: boolean; error?: string;
  };

  const rows: Row[] = [];
  for (const v of vs) {
    try {
      const asset = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "asset" })) as Address;
      const [dec, sym] = await Promise.all([
        pc.readContract({ address: asset, abi: erc20Abi, functionName: "decimals" }) as Promise<number>,
        (pc.readContract({ address: asset, abi: erc20Abi, functionName: "symbol" }) as Promise<string>).catch(() => "?"),
      ]);
      const [tvl, capacity] = await Promise.all([
        (pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "totalAssets" }) as Promise<bigint>).catch(() => 0n),
        (pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "maxDeposit", args: [probe] }) as Promise<bigint>).catch(() => 0n),
      ]);
      const apy = await readApy(v);
      rows.push({ vault: v, sym, dec, tvl, capacity, apy, active: capacity > 0n });
    } catch (e) {
      rows.push({ vault: v, sym: "?", dec: 18, tvl: 0n, capacity: 0n, apy: null, active: false, error: errMsg(e) });
    }
  }

  // Risk-adjusted ranking: drop inactive/full/errored vaults (the ones you
  // cannot actually supply into), then rank by reported apy if present, else
  // by free capacity.
  const ranked = rows
    .filter((r) => !r.error && r.active)
    .sort((a, b) => {
      if (a.apy != null && b.apy != null) return a.apy > b.apy ? -1 : a.apy < b.apy ? 1 : 0;
      return a.capacity > b.capacity ? -1 : a.capacity < b.capacity ? 1 : 0;
    });

  if (ranked.length === 0) {
    console.log("\nNo accessible vaults (all inactive, full, or unreadable).");
  } else {
    console.log("\nrank  vault           asset   tvl              free capacity      apy(raw)");
    ranked.forEach((r, i) => {
      console.log(
        `${String(i + 1).padEnd(4)}  ${short(r.vault).padEnd(14)}  ${r.sym.padEnd(6)}  ${fmt(r.tvl, r.dec).padEnd(15)}  ${fmt(r.capacity, r.dec).padEnd(17)}  ${r.apy == null ? "n/a" : r.apy.toString()}`,
      );
    });
    const best = ranked[0]!;
    console.log(`\n➤ Best accessible: ${best.sym} vault ${best.vault}`);
    console.log("  allocate with:  allocate --vault " + best.vault + " --token <asset> --amount <N>");
  }

  const skipped = rows.filter((r) => r.error || !r.active);
  if (skipped.length) {
    console.log("\nexcluded (inactive/full/unreadable):");
    skipped.forEach((r) => console.log(`  ${short(r.vault)}  ${r.error ? "error: " + r.error : "maxDeposit = 0"}`));
  }
  console.log("\nnote: apy(raw) is read from an optional, non-standard apy() and is used only for relative ranking.");
}

// --- drag (idle capital) ----------------------------------------------------

export async function drag(flags: Flags): Promise<void> {
  header("Yield drag — idle stablecoins");
  const addr = readAddress(flags);
  const ss = stablecoins();
  if (ss.length === 0) {
    console.log("Set STABLECOINS=0x..,0x.. in your .env to measure idle capital.");
    return;
  }
  const pc = client();
  console.log(`wallet: ${addr}\n`);

  let idleUsd = 0;
  for (const t of ss) {
    const [dec, sym, bal] = await Promise.all([
      pc.readContract({ address: t, abi: erc20Abi, functionName: "decimals" }) as Promise<number>,
      (pc.readContract({ address: t, abi: erc20Abi, functionName: "symbol" }) as Promise<string>).catch(() => "?"),
      pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [addr] }) as Promise<bigint>,
    ]);
    const human = Number(formatUnits(bal, dec));
    idleUsd += human; // stablecoins ≈ $1
    console.log(`  ${sym.padEnd(6)} ${fmt(bal, dec)} idle in wallet (not deployed)`);
  }

  const best = await bestApy();
  console.log(`\ntotal idle ≈ $${idleUsd.toFixed(2)} (stablecoin face value)`);
  if (best != null && best > 0n) {
    // Treat raw apy as basis points for an illustrative figure.
    const annual = (idleUsd * Number(best)) / 10_000;
    console.log(`at the best accessible vault (apy raw ${best}), that idle capital is leaving ≈ $${annual.toFixed(2)}/yr on the table.`);
  } else {
    console.log("no vault apy available to estimate foregone yield — run `discover`.");
  }
}

// --- risk (compliance + exit distance) --------------------------------------

export async function risk(flags: Flags): Promise<void> {
  header("Risk — ZK-KYC compliance + vault exit");
  const addr = readAddress(flags);
  const pc = client();
  console.log(`wallet: ${addr}\n`);

  const reg = registryOrNull();
  if (!reg) {
    console.log("compliance: COMPLIANCE_REGISTRY_ADDRESS not set — cannot verify ZK-KYC.");
  } else {
    const c = await verifyCompliance(pc, reg, addr);
    console.log(`compliance: ${c.isCompliant ? "✓ COMPLIANT" : "✗ NOT COMPLIANT"}  (level=${c.level}, expiresAt=${c.expiresAt})`);
    if (!c.isCompliant) console.log("  → allocations will be refused by the skill until this wallet holds a valid attestation.");
  }

  const vs = vaults();
  if (vs.length === 0) {
    console.log("\nno REALFI_VAULTS configured — skipping exit-distance check.");
    return;
  }
  console.log("\nvault exit distance (RWA risk = redemption gating + compliance expiry, not price liquidation):");
  let held = 0;
  for (const v of vs) {
    const shares = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "balanceOf", args: [addr] }).catch(() => 0n)) as bigint;
    if (shares === 0n) continue;
    held++;
    const asset = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "asset" })) as Address;
    const dec = (await pc.readContract({ address: asset, abi: erc20Abi, functionName: "decimals" })) as number;
    const [value, redeemableShares] = await Promise.all([
      pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "convertToAssets", args: [shares] }) as Promise<bigint>,
      (pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "maxRedeem", args: [addr] }) as Promise<bigint>).catch(() => 0n),
    ]);
    const redeemableValue = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "convertToAssets", args: [redeemableShares] }).catch(() => 0n)) as bigint;
    const pct = shares > 0n ? Number((redeemableShares * 10000n) / shares) / 100 : 0;
    console.log(`  ${short(v)}  worth ${fmt(value, dec)}  ·  redeemable now ${fmt(redeemableValue, dec)} (${pct}% of position)`);
  }
  if (held === 0) console.log("  (no vault positions held)");
}

// --- position ---------------------------------------------------------------

export async function position(flags: Flags): Promise<void> {
  header("Position — vault holdings");
  const addr = readAddress(flags);
  const vs = vaults();
  if (vs.length === 0) {
    console.log("No vaults configured. Set REALFI_VAULTS=0x..,0x.. in your .env.");
    return;
  }
  const pc = client();
  console.log(`wallet: ${addr}\n`);

  let any = false;
  for (const v of vs) {
    const shares = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "balanceOf", args: [addr] }).catch(() => 0n)) as bigint;
    if (shares === 0n) continue;
    any = true;
    const asset = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "asset" })) as Address;
    const [dec, sym] = await Promise.all([
      pc.readContract({ address: asset, abi: erc20Abi, functionName: "decimals" }) as Promise<number>,
      (pc.readContract({ address: asset, abi: erc20Abi, functionName: "symbol" }) as Promise<string>).catch(() => "?"),
    ]);
    const value = (await pc.readContract({ address: v, abi: realFiVaultAbi, functionName: "convertToAssets", args: [shares] })) as bigint;
    console.log(`  ${short(v)}  ${shares} shares  ≈  ${fmt(value, dec)} ${sym}`);
  }
  if (!any) console.log("  (no positions in the configured vaults)");
}

// --- allocate (write) -------------------------------------------------------

export async function allocate(flags: Flags): Promise<void> {
  header("Allocate — supply into a RealFi vault");
  const vault = asStr(flags.vault);
  const token = asStr(flags.token);
  const amount = asStr(flags.amount);
  if (!vault || !isAddress(vault)) throw new Error("--vault 0x… is required.");
  if (!token || !isAddress(token)) throw new Error("--token 0x… is required.");
  if (!amount) throw new Error("--amount <decimal> is required, e.g. --amount 50");

  const source = asStr(flags.source) ?? defaultSignerAddress();
  if (!source) throw new Error("No source. Pass --source 0x… or set PRIVATE_KEY.");

  const ctx = createExecutionContextFromEnv(); // builds public client + env signer + registry
  console.log(`source: ${getAddress(source)}\nvault:  ${getAddress(vault)}\ntoken:  ${getAddress(token)}\namount: ${amount}\n`);

  const result = await executeAllocation(
    {
      sourceAddress: getAddress(source),
      targetVaultAddress: getAddress(vault),
      tokenAddress: getAddress(token),
      amount,
    },
    ctx,
  );

  if (result.status === "success") {
    console.log(`✓ allocated. shares received: ${result.sharesReceived}`);
    if (result.approvalTxHash) console.log(`  approve:  ${explorerTx(result.approvalTxHash)}`);
    console.log(`  deposit:  ${explorerTx(result.depositTxHash!)}`);
  } else {
    console.log(`✗ ${result.status}: ${result.error?.code} — ${result.error?.message}`);
    process.exitCode = 1;
  }
}

// --- withdraw (write) -------------------------------------------------------

export async function withdraw(flags: Flags): Promise<void> {
  header("Withdraw — exit a RealFi vault");
  const vault = asStr(flags.vault);
  const amount = asStr(flags.amount);
  if (!vault || !isAddress(vault)) throw new Error("--vault 0x… is required.");
  if (!amount) throw new Error("--amount <decimal> is required (underlying assets to withdraw).");

  const owner = defaultSignerAddress();
  if (!owner) throw new Error("No signer. Set PRIVATE_KEY in .env to withdraw.");
  const receiver = asStr(flags.receiver) && isAddress(asStr(flags.receiver)!) ? getAddress(asStr(flags.receiver)!) : owner;

  const pc = client();
  const wallet = await createEnvWalletResolver()(owner);

  const asset = (await pc.readContract({ address: getAddress(vault), abi: realFiVaultAbi, functionName: "asset" })) as Address;
  const dec = (await pc.readContract({ address: asset, abi: erc20Abi, functionName: "decimals" })) as number;
  const assetsWei = parseUnits(amount, dec);

  console.log(`owner:    ${owner}\nreceiver: ${receiver}\nvault:    ${getAddress(vault)}\namount:   ${amount}\n`);

  const { request } = await pc.simulateContract({
    account: wallet.account,
    address: getAddress(vault),
    abi: realFiVaultAbi,
    functionName: "withdraw",
    args: [assetsWei, receiver, owner],
  });
  const hash = await wallet.writeContract(request);
  console.log(`broadcast: ${explorerTx(hash)} — waiting…`);
  const receipt = await pc.waitForTransactionReceipt({ hash, timeout: PHAROS_TX_DEFAULTS.receiptTimeoutMs });
  console.log(receipt.status === "success" ? "✓ withdrawn." : "✗ withdraw reverted on-chain.");
  if (receipt.status !== "success") process.exitCode = 1;
}

// --- misc -------------------------------------------------------------------

function fmt(v: bigint, decimals: number): string {
  return formatUnits(v, decimals);
}

function errMsg(e: unknown): string {
  if (e && typeof e === "object" && "shortMessage" in e) return String((e as { shortMessage: unknown }).shortMessage);
  return e instanceof Error ? e.message : String(e);
}

/** Highest reported apy across configured vaults (raw units), or null. */
async function bestApy(): Promise<bigint | null> {
  let best: bigint | null = null;
  for (const v of vaults()) {
    const a = await readApy(v);
    if (a != null && (best == null || a > best)) best = a;
  }
  return best;
}
