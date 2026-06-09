# RealFi Yield Marshall — Anvita Flow Agent Skill

An onchain Agent Skill that lets an autonomous agent move stablecoins from a
**ZK-KYC compliant** wallet into a **RealFi / RWA yield vault** (Centrifuge- or
Morpho-style ERC-4626) on **Pharos L1**.

Tool: `execute_realfi_allocation` — params: `source_address`,
`target_vault_address`, `token_address`, `amount`.

## Layout

```
realfi-yield-marshall/
├── tool-definition.json     # Standalone JSON schema for Agent Center registration
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts             # Tool definition + handler + public exports (entry)
    ├── allocation.ts        # executeAllocation + concurrency-aware batch
    ├── compliance.ts        # ZK-KYC verification (verifyCompliance)
    ├── clients.ts           # Pharos public client + argument validation
    ├── abis.ts              # ERC20 / ERC4626 vault / compliance registry ABIs
    ├── errors.ts            # Typed AllocationError + viem error classifier
    ├── types.ts             # Shared types (params, context, results)
    └── config/chains.ts     # Pharos chain definition (single source of truth)
```

## Security & design decisions

- **No private keys in the skill.** Signing is delegated to the host via
  `ExecutionContext.getWalletClientForAddress(address)`. In a multi-wallet
  agent the runtime maps an address to the correct signer (KMS / MPC / hardware
  / vault). The skill only ever gets a ready `WalletClient`.
- **Fail-closed compliance gate.** `verifyCompliance` runs before any asset
  movement; a failed *read* is treated as non-compliant, never compliant.
- **Allowance-before-approve.** `approve` only fires when the existing allowance
  is short, and approves the **exact** amount (least privilege), not unlimited.
- **Simulate before broadcast.** Every state-changing call is run through
  `simulateContract` first, so reverts surface as typed errors before gas spend.
- **Vault asset assertion.** The skill confirms `vault.asset() == token_address`
  before depositing the wrong token.
- **Typed errors.** All failures resolve to a structured `AllocationResult` with
  an `error.code` (`NOT_COMPLIANT`, `INSUFFICIENT_BALANCE`, `DEPOSIT_REVERTED`,
  `GAS_ESTIMATION_FAILED`, `TX_TIMEOUT`, …) the agent can branch on.
- **Parallel-EVM aware.** `executeBatchAllocations` fans out *independent*
  allocations with `Promise.allSettled` to use Pharos' concurrent execution;
  approve→deposit within one allocation stays sequential, and allocations
  sharing one EOA should be serialized to avoid nonce collisions.

## ⚠️ Verify the network config before mainnet/production

`src/config/chains.ts` ships with the devnet values from the spec
(`chainId 2525`, `https://devnet.dplabs-internal.com`). Public registries list
the **Testnet as 688688**, **Atlantic testnet as 688689**, and **Mainnet as
1672** — `2525` is a private/internal id not on ChainList. Confirm against the
live node before relying on it:

```bash
curl -s -X POST https://devnet.dplabs-internal.com \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
```

Change the chain in **one place** (`config/chains.ts`) and every module follows.

## Install & build

```bash
npm install
npm run typecheck   # strict, no emit
npm run build       # -> dist/
```

## Usage

```ts
import {
  handleExecuteRealfiAllocation,
  createPharosPublicClient,
} from "@anvita/realfi-yield-marshall";
import { createWalletClient, http, type Account } from "viem";
import { pharosDevnet } from "@anvita/realfi-yield-marshall";

const publicClient = createPharosPublicClient();

const ctx = {
  publicClient,
  complianceRegistryAddress: "0xYourComplianceRegistry",
  // Host owns key management; return a signer bound to `address`.
  getWalletClientForAddress: async (address) => {
    const account: Account = /* resolve from your KMS/MPC/vault */ undefined!;
    return createWalletClient({ account, chain: pharosDevnet, transport: http() });
  },
} as const;

const result = await handleExecuteRealfiAllocation(
  {
    source_address: "0xUserWallet",
    target_vault_address: "0xRealFiVault",
    token_address: "0xUSDC",
    amount: "1500.50",
  },
  ctx,
);

// -> { status: "success", approvalTxHash, depositTxHash, sharesReceived, error: null }
```

## Notes

- ABIs are intentionally minimal and `as const` for full viem type inference —
  no codegen required. Swap in the real vault/registry ABIs when addresses are
  finalized.
- The compliance registry interface (`isVerified` / `kycStatus`) models the
  ZK-KYC gate; point `complianceRegistryAddress` at the real Pharos attestation
  contract and adjust the ABI if its surface differs.
