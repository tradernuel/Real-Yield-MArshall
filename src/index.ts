import { executeAllocation, executeBatchAllocations } from "./allocation.js";
import { createPharosPublicClient, validateArgs } from "./clients.js";
import { verifyCompliance } from "./compliance.js";
import { AllocationError } from "./errors.js";
import { pharosChain, pharosMainnet, pharosTestnet } from "./config/chains.js";
import { createExecutionContextFromEnv } from "./runtime/context.js";
import type {
  AllocationResult,
  ExecutionContext,
  RawAllocationArgs,
} from "./types.js";

/**
 * Anthropic / Agent-Center-compatible tool definition. Mirrors
 * tool-definition.json but typed and importable so the runtime can register
 * the skill programmatically. `as const` preserves literal types for inference.
 */
export const executeRealfiAllocationTool = {
  name: "execute_realfi_allocation",
  description:
    "Allocates assets from a specified ZK-KYC compliant wallet address to a selected RealFi yield vault on Pharos L1.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      source_address: {
        type: "string",
        pattern: "^0x[a-fA-F0-9]{40}$",
        description:
          "The user wallet that funds the allocation. Must hold a valid on-chain ZK-KYC attestation; verified before any assets move.",
      },
      target_vault_address: {
        type: "string",
        pattern: "^0x[a-fA-F0-9]{40}$",
        description:
          "The RealFi / RWA yield vault contract (Centrifuge or Morpho-style ERC-4626) receiving the deposit.",
      },
      token_address: {
        type: "string",
        pattern: "^0x[a-fA-F0-9]{40}$",
        description:
          "The ERC-20 stablecoin to allocate. Must be the asset the vault accepts.",
      },
      amount: {
        type: "string",
        pattern: "^[0-9]+(\\.[0-9]+)?$",
        description:
          'Human-readable decimal amount (e.g. "1500.50"). Passed as a string and scaled by the token decimals.',
      },
    },
    required: [
      "source_address",
      "target_vault_address",
      "token_address",
      "amount",
    ],
  },
} as const;

/**
 * Tool handler the Agent Center invokes with raw LLM arguments.
 * Validates, then delegates to the typed execution layer. Always resolves to a
 * structured AllocationResult (never throws) so the agent can reason over the
 * outcome instead of crashing on a rejected promise.
 */
export async function handleExecuteRealfiAllocation(
  args: RawAllocationArgs,
  ctx: ExecutionContext,
): Promise<AllocationResult> {
  try {
    const params = validateArgs(args);
    return await executeAllocation(params, ctx);
  } catch (err) {
    const typed =
      err instanceof AllocationError
        ? err
        : new AllocationError("UNKNOWN", String(err));
    return {
      status: "reverted",
      approvalTxHash: null,
      depositTxHash: null,
      sharesReceived: null,
      error: typed.toJSON(),
    };
  }
}

// Public surface for the host runtime / Agent Center.
export {
  executeAllocation,
  executeBatchAllocations,
  verifyCompliance,
  validateArgs,
  createPharosPublicClient,
  createExecutionContextFromEnv,
  pharosChain,
  pharosMainnet,
  pharosTestnet,
  AllocationError,
};
export type {
  AllocationParams,
  AllocationResult,
  ComplianceStatus,
  ExecutionContext,
  RawAllocationArgs,
  SerializedError,
} from "./types.js";
