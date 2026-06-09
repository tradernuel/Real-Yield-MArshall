import { getAddress, isAddress } from "viem";
import { createPharosPublicClient } from "../clients.js";
import { AllocationError } from "../errors.js";
import { createEnvWalletResolver } from "./envSigner.js";
import type { ExecutionContext } from "../types.js";

/**
 * Assemble an ExecutionContext purely from environment variables, suitable for
 * a stateless serverless host. Reads:
 *   PHAROS_RPC_URL               — optional RPC override (falls back to the
 *                                  chain default in config/chains.ts).
 *   COMPLIANCE_REGISTRY_ADDRESS  — required; the on-chain ZK-KYC registry.
 *   AGENT_PRIVATE_KEY[S_JSON]    — required; see envSigner.ts.
 *
 * Throws a typed AllocationError if required config is missing, so the API
 * layer can surface a clean 500 instead of a stack trace.
 */
export function createExecutionContextFromEnv(): ExecutionContext {
  const registry = process.env.COMPLIANCE_REGISTRY_ADDRESS;
  if (!registry || !isAddress(registry)) {
    throw new AllocationError(
      "INVALID_ARGS",
      "COMPLIANCE_REGISTRY_ADDRESS env var is missing or not a valid address.",
    );
  }

  return {
    publicClient: createPharosPublicClient(process.env.PHAROS_RPC_URL),
    complianceRegistryAddress: getAddress(registry),
    getWalletClientForAddress: createEnvWalletResolver(),
  };
}
