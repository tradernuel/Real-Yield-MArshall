# CLAUDE.md — working in this repo

This is the **RealFi Yield Marshall** Agent Skill: a Pharos L1 CLI that routes
stablecoins into compliant RealFi/RWA yield vaults. If you're being asked to use
the skill's capabilities, read [`SKILL.md`](./SKILL.md) — it's the source of
truth for commands and agent behavior. This file is guidance for *editing* the
codebase.

## Layout

```
SKILL.md / AGENTS.md           # skill manifests (Claude Code / Codex)
scripts/
  cli.ts                       # arg parser + command dispatcher
  commands.ts                  # discover / drag / risk / position / allocate / withdraw
src/
  index.ts                     # library entry: tool def + handler + exports
  allocation.ts                # executeAllocation (the guarded supply flow)
  compliance.ts                # verifyCompliance (ZK-KYC gate)
  clients.ts                   # public client + arg validation
  abis.ts                      # ERC20 / ERC-4626 vault / compliance registry ABIs
  errors.ts                    # AllocationError + viem error classifier
  types.ts                     # shared types
  runtime/                     # env-based ExecutionContext + signer (for CLI/server)
  config/chains.ts             # Pharos networks — SINGLE source of truth
api/                           # optional Vercel HTTP wrapper (agent-custody path)
public/index.html              # optional wallet-connect web UI (user-custody path)
```

## Conventions

- **Network constants live only in `src/config/chains.ts`.** Never hardcode a
  chain id or RPC elsewhere; import `pharosChain`. The web UI is the one
  exception (it's standalone static HTML).
- ABIs are hand-trimmed and `as const` for full viem inference — no codegen.
- The skill **never holds keys** in `src/`; signing is injected via
  `ExecutionContext.getWalletClientForAddress`. The env-key resolver in
  `src/runtime/envSigner.ts` is the CLI/server path (reads `PRIVATE_KEY`).
- All failures resolve to a typed `AllocationError` / `AllocationResult` —
  prefer adding an `AllocationErrorCode` over throwing free-form errors.

## Build / run

```bash
npm install
npm run typecheck     # tsc --noEmit (strict) over src/
npm run build         # src/ -> dist/ (library + api)
npx tsx scripts/cli.ts discover   # run a command against the live network
```

## Honesty notes (do not overstate)

- The compliance registry + vault ABIs model real Pharos RealFi contracts but
  ship as interfaces; nothing is verified on-chain yet. Don't claim live txs.
- Pharos "parallel-EVM" use is passive (client-side `Promise.allSettled`), not a
  dedicated API. Keep comments accurate.
- chainId `1672`/`688688`/`688689` are verified from chainlist/docs; the RPC
  hosts may be gated — confirm before asserting a network is reachable.
