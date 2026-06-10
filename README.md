# RealFi Yield Marshall

**SKILL NAME:** RealFi-Yield-Marshall

**SHORT DESCRIPTION:**
An AI agent skill that discovers, compares, and routes stablecoin capital into
the best risk-adjusted **RealFi / RWA yield** on **Pharos L1** — through
ZK-KYC-gated, Centrifuge- or Morpho-style ERC-4626 vaults — and flags where
you're losing yield or how easily you can exit. Ask in plain language ("best
RealFi yield on Pharos?", "where am I losing yield?", "put 50 USDC to work") and
it reads live per-vault state, ranks accessible vaults risk-adjusted (excludes
inactive/full vaults and wallets that fail the on-chain ZK-KYC gate), and
supplies into the best one. Two intelligence commands round it out: **drag**
(idle capital) and **risk** (ZK-KYC compliance + vault exit/redemption distance).

**GITHUB:** _<add your repo URL>_

**DEMO:** _<add your demo URL>_

## HOW TO USE

Install by telling Claude/Codex: *"Install the RealFi Yield Marshall skill from
[repo]"*, or place `SKILL.md` + `scripts/` in
`~/.claude/skills/realfi-yield-marshall/`.

Then:

```bash
npm install
cp .env.example .env      # set PRIVATE_KEY, COMPLIANCE_REGISTRY_ADDRESS, REALFI_VAULTS
```

**Commands:**
`discover` (best yield, read-only), `drag` (where you're losing yield), `risk`
(compliance + exit distance), `allocate --vault 0x --token 0x --amount 50`,
`position`, `withdraw --vault 0x --amount 50`.

Read-only commands accept `--address 0xWallet`; writes use `PRIVATE_KEY`. Run via
`npx tsx scripts/cli.ts <command>` or the npm aliases (`npm run discover`, etc.).

## SUPPORTED FRAMEWORKS

Standard Agent Skills format — ships `SKILL.md` (Claude Code), `AGENTS.md`
(Codex), and `CLAUDE.md`. **TypeScript + Node 20+ + viem v2.** Optional extras:
a Vercel HTTP wrapper (`api/`, autonomous-agent custody) and a wallet-connect web
UI (`public/`, user custody — MetaMask / Rabby / WalletConnect).

## NOTES / DEPENDENCIES

Deps: `viem`, `tsx`, `typescript`. Network: **Pharos mainnet (1672)** default;
`PHAROS_NETWORK=testnet` for **688688**, `atlantic` for **688689**. Chain IDs
verified against chainlist.org + docs.pharos.xyz; the built-in dplabs RPC hosts
may be gated, so override with `PHAROS_RPC_URL` (e.g. a ZAN keyed endpoint) and
confirm with `eth_chainId`. Reserves/vaults are read live: `discover` ranks from
the configured `REALFI_VAULTS` via `asset()` / `totalAssets()` / `maxDeposit()`,
auto-including new vaults and excluding inactive/full ones. `risk` uses the
vault's own `convertToAssets` / `maxRedeem` and the ZK-KYC registry's
`isVerified` / `kycStatus`.

> **Honest status:** the compliance-registry and vault ABIs model real Pharos
> RealFi contracts but ship as interfaces — supply your own deployed
> `COMPLIANCE_REGISTRY_ADDRESS` and `REALFI_VAULTS`. Unlike a fully-shipped
> submission, **no on-chain transactions are verified yet**; wire real addresses
> on testnet (688688) and run `discover` → `allocate` to confirm.

## SAFETY

Vault asset re-checked before supply (`vault.asset() == token`); ZK-KYC gate is
**fail-closed** (a failed compliance read is never treated as compliant); balance
+ capacity checks before deposit; approvals are the **exact** amount and scoped
to the target vault (no unlimited approvals, and only when allowance is short);
every state-changing call is **simulated before broadcast**; `PRIVATE_KEY` is
read from env and **never logged**.
