import {
  createWalletClient,
  http,
  getAddress,
  type Account,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pharosChain } from "../config/chains.js";
import { AllocationError } from "../errors.js";

type WalletResolver = (
  address: Address,
) => Promise<WalletClient & { account: Account }>;

/**
 * Build a `getWalletClientForAddress` resolver backed by private keys held in
 * environment variables. This is the ZERO-INFRASTRUCTURE signing path so the
 * skill can run on a stateless host (e.g. a Vercel serverless function).
 *
 * ⚠️ SECURITY: a raw private key in an env var can move funds for anyone who
 * can read that env (a leaked deploy, a compromised dependency, an over-broad
 * team member). For anything beyond devnet/testnet, replace this resolver with
 * a custodial signer (Privy / Turnkey / AWS KMS / MPC) that never exposes the
 * raw key to the process. The rest of the skill is agnostic to which resolver
 * you inject — only this file changes.
 *
 * Supported env vars (set at least one):
 *   AGENT_PRIVATE_KEY        — a single 0x-prefixed key; its derived address is
 *                              the only address this agent can sign for.
 *   AGENT_PRIVATE_KEYS_JSON  — JSON object mapping address -> 0x key, for a
 *                              multi-wallet agent. e.g. {"0xabc...":"0x123..."}
 */
export function createEnvWalletResolver(): WalletResolver {
  const keys = loadKeysFromEnv();
  const rpcUrl = process.env.PHAROS_RPC_URL;

  return async (address: Address) => {
    const pk = keys.get(getAddress(address));
    if (!pk) {
      throw new AllocationError(
        "SIGNER_UNAVAILABLE",
        `No signing key configured for ${address}. This agent can only sign for the addresses provided via AGENT_PRIVATE_KEY / AGENT_PRIVATE_KEYS_JSON.`,
      );
    }
    const account = privateKeyToAccount(pk);
    const wallet = createWalletClient({
      account,
      chain: pharosChain,
      transport: http(rpcUrl),
    });
    return wallet as WalletClient & { account: Account };
  };
}

/**
 * Address derived from the single env key (PRIVATE_KEY / AGENT_PRIVATE_KEY),
 * used as the default --address for read-only CLI commands. Null if unset.
 */
export function defaultSignerAddress(): Address | null {
  const single = process.env.PRIVATE_KEY ?? process.env.AGENT_PRIVATE_KEY;
  if (!single || single.length === 0) return null;
  try {
    return privateKeyToAccount(normalizeKey(single)).address;
  } catch {
    return null;
  }
}

function loadKeysFromEnv(): Map<Address, Hex> {
  const map = new Map<Address, Hex>();

  const single = process.env.PRIVATE_KEY ?? process.env.AGENT_PRIVATE_KEY;
  if (single && single.length > 0) {
    const pk = normalizeKey(single);
    map.set(privateKeyToAccount(pk).address, pk);
  }

  const json = process.env.AGENT_PRIVATE_KEYS_JSON;
  if (json && json.length > 0) {
    let parsed: Record<string, string>;
    try {
      parsed = JSON.parse(json) as Record<string, string>;
    } catch {
      throw new AllocationError(
        "SIGNER_UNAVAILABLE",
        "AGENT_PRIVATE_KEYS_JSON is not valid JSON.",
      );
    }
    for (const [addr, key] of Object.entries(parsed)) {
      map.set(getAddress(addr), normalizeKey(key));
    }
  }

  if (map.size === 0) {
    throw new AllocationError(
      "SIGNER_UNAVAILABLE",
      "No agent signing keys configured. Set AGENT_PRIVATE_KEY or AGENT_PRIVATE_KEYS_JSON.",
    );
  }
  return map;
}

function normalizeKey(raw: string): Hex {
  const trimmed = raw.trim();
  const prefixed = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) {
    throw new AllocationError(
      "SIGNER_UNAVAILABLE",
      "A configured private key is not a valid 32-byte hex value.",
    );
  }
  return prefixed as Hex;
}
