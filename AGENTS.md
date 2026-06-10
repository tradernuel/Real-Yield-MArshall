# RealFi Yield Marshall — Agent Skill (Codex / generic agents)

This repository is a **standard Agent Skill**: a CLI an autonomous agent calls
to route stablecoins into compliant RealFi/RWA yield vaults on Pharos L1, and to
report idle capital and exit risk. The canonical instructions live in
[`SKILL.md`](./SKILL.md); this file mirrors them for Codex and other agents that
read `AGENTS.md`.

## Capabilities

Invoke with `npx tsx scripts/cli.ts <command> [flags]`:

- `discover` — rank accessible vaults by risk-adjusted yield (read-only).
- `drag` — idle stablecoins and the yield they're forgoing (read-only).
- `risk` — ZK-KYC compliance + per-position redemption distance (read-only).
- `position` — current vault holdings and value (read-only).
- `allocate --vault 0x --token 0x --amount 50` — compliance-gated supply (write).
- `withdraw --vault 0x --amount 50` — redeem underlying assets (write).

Read-only commands accept `--address 0xWallet`. Write commands sign with
`PRIVATE_KEY` from the environment.

## Operating rules

1. Always run `discover` before `allocate` and take the vault/asset from its
   ranked output — do not invent vault addresses.
2. `allocate` self-enforces: ZK-KYC compliance, vault-asset match, balance,
   capacity, exact-amount approval, and pre-broadcast simulation. It returns a
   structured result with an `error.code` (`NOT_COMPLIANT`,
   `INSUFFICIENT_BALANCE`, `DEPOSIT_REVERTED`, `GAS_ESTIMATION_FAILED`,
   `TX_TIMEOUT`, …) — branch on that, don't parse prose.
3. `allocate` and `withdraw` move real funds and are irreversible. Confirm the
   amount and target with the user first.
4. Surface returned tx hashes (they link to the Pharos explorer).

## Setup

```bash
npm install
cp .env.example .env   # set PRIVATE_KEY, COMPLIANCE_REGISTRY_ADDRESS, REALFI_VAULTS
```

## Stack

TypeScript, Node 20+, viem. Network selected by `PHAROS_NETWORK`
(`mainnet`=1672 default, `testnet`=688688, `atlantic`=688689); RPC overridable
via `PHAROS_RPC_URL`. `PRIVATE_KEY` is never logged.
