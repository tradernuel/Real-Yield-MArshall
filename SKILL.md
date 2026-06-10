---
name: realfi-yield-marshall
description: >-
  Move stablecoins from a ZK-KYC compliant wallet into the best risk-adjusted
  RealFi / RWA yield vault on Pharos L1 (Centrifuge- or Morpho-style ERC-4626),
  and report where capital is idle or how close a position is to being
  un-exitable. Use when the user asks, in plain language, things like "best
  RealFi yield on Pharos?", "where am I losing yield?", "am I still compliant?",
  "put 50 USDC to work", or "exit my vault position". Reads live per-vault state,
  excludes inactive/full vaults, enforces an on-chain ZK-KYC gate before moving
  funds, and approves only the exact amount.
---

# RealFi Yield Marshall

An onchain Agent Skill for the **Anvita Flow** framework on **Pharos Network**.
It discovers, compares, and routes stablecoin capital into compliant RealFi
yield vaults, and flags idle capital and exit risk.

## When to use

Trigger this skill for requests about RWA/RealFi yield on Pharos:
- "What's the best RealFi yield on Pharos right now?" → `discover`
- "Where am I losing yield / what's sitting idle?" → `drag`
- "Am I compliant? How easily can I exit?" → `risk`
- "Put 50 USDC into the best vault" → `discover` then `allocate`
- "Show my positions" → `position`
- "Withdraw 50 from the vault" → `withdraw`

## Setup (once)

```bash
npm install
cp .env.example .env       # then edit .env
# Required: PRIVATE_KEY (for writes), COMPLIANCE_REGISTRY_ADDRESS, REALFI_VAULTS
# Optional: PHAROS_NETWORK (mainnet|testnet, default mainnet), PHAROS_RPC_URL, STABLECOINS
```

`PRIVATE_KEY` is read from the environment and **never logged**. Read-only
commands work without it if you pass `--address`.

## Commands

Run any command with `npx tsx scripts/cli.ts <command> [flags]` (or the npm
script aliases, e.g. `npm run discover`).

| Command | Type | What it does |
|---|---|---|
| `discover` | read | Ranks accessible vaults by risk-adjusted yield; excludes inactive/full ones. |
| `drag` | read | Idle stablecoins not deployed, and the yield they're forgoing. |
| `risk` | read | ZK-KYC compliance status + how much of each position can be redeemed now. |
| `position` | read | Current vault holdings and underlying value. |
| `allocate` | **write** | `--vault 0x --token 0x --amount 50` — compliance-gated supply into a vault. |
| `withdraw` | **write** | `--vault 0x --amount 50` — redeem underlying assets from a vault. |

Read-only commands accept `--address 0xWallet` to inspect any wallet; writes act
as the `PRIVATE_KEY` wallet (override the source with `--source` on `allocate`).

## How to drive it (agent guidance)

1. For "best yield" / "put money to work": run `discover` first, read the top
   ranked vault and its `asset`, then call `allocate --vault <best> --token
   <asset> --amount <N>`. Never guess a vault address — get it from `discover`.
2. Before any `allocate`, the skill itself re-checks ZK-KYC compliance, vault
   asset match, balance, capacity, and allowance, and **aborts** on any failure.
   If `allocate` returns `NOT_COMPLIANT`, run `risk` to explain why to the user.
3. Report transaction hashes back to the user; they link to the Pharos explorer.
4. Treat `allocate`/`withdraw` as irreversible fund movements — confirm intent
   and amount with the user before running a write command.

## Network

Pharos mainnet (chainId **1672**) by default; set `PHAROS_NETWORK=testnet` for
Pharos Testnet (**688688**) or `atlantic` for Atlantic (**688689**). Confirm the
RPC with `eth_chainId` before relying on it; override via `PHAROS_RPC_URL`.

## Safety

- ZK-KYC gate is **fail-closed**: a failed compliance read is treated as
  non-compliant, never compliant.
- `approve` fires only when allowance is short, and approves the **exact**
  amount (no unlimited approvals); approvals are scoped to the target vault.
- Every state-changing call is **simulated before broadcast**.
- The vault's `asset()` is asserted to equal the token before depositing.
- `PRIVATE_KEY` is read from env and never written to logs or output.
