import { createPublicClient, http, getAddress, isAddress } from "viem";
import type { PublicClient } from "viem";
import { pharosDevnet } from "./config/chains.js";
import { AllocationError } from "./errors.js";
import type { AllocationParams, RawAllocationArgs } from "./types.js";

/**
 * Build a read-only public client pinned to the Pharos devnet. Optionally
 * accepts an override RPC (useful for load-balanced/internal endpoints).
 */
export function createPharosPublicClient(rpcUrl?: string): PublicClient {
  return createPublicClient({
    chain: pharosDevnet,
    transport: http(rpcUrl),
    // Batching plays well with Pharos' high-throughput read path.
    batch: { multicall: true },
  });
}

/**
 * Validate and normalize raw tool arguments. Throws a typed INVALID_ARGS error
 * rather than letting a malformed address reach the chain. Addresses are
 * checksum-normalized via getAddress so downstream comparisons are exact.
 */
export function validateArgs(args: RawAllocationArgs): AllocationParams {
  const fields: Array<keyof RawAllocationArgs> = [
    "source_address",
    "target_vault_address",
    "token_address",
  ];

  for (const f of fields) {
    const v = args[f];
    if (typeof v !== "string" || !isAddress(v)) {
      throw new AllocationError(
        "INVALID_ARGS",
        `Field "${f}" is not a valid EVM address: ${String(v)}`,
      );
    }
  }

  if (
    typeof args.amount !== "string" ||
    !/^[0-9]+(\.[0-9]+)?$/.test(args.amount) ||
    Number(args.amount) <= 0
  ) {
    throw new AllocationError(
      "INVALID_ARGS",
      `Field "amount" must be a positive decimal string, received: ${String(args.amount)}`,
    );
  }

  return {
    sourceAddress: getAddress(args.source_address),
    targetVaultAddress: getAddress(args.target_vault_address),
    tokenAddress: getAddress(args.token_address),
    amount: args.amount,
  };
}
