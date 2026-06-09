import {
  BaseError,
  ContractFunctionRevertedError,
  EstimateGasExecutionError,
  TransactionExecutionError,
  TimeoutError,
} from "viem";
import type { AllocationErrorCode, SerializedError } from "./types.js";

/**
 * Single typed error used across the skill so the agent runtime can branch on
 * `.code` rather than parsing free-text messages.
 */
export class AllocationError extends Error {
  readonly code: AllocationErrorCode;
  readonly detail?: string;

  constructor(code: AllocationErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "AllocationError";
    this.code = code;
    this.detail = detail;
  }

  toJSON(): SerializedError {
    return { code: this.code, message: this.message, detail: this.detail };
  }
}

/**
 * Map an unknown thrown value (almost always a viem error) into a typed
 * AllocationError. We special-case gas estimation and revert paths because on
 * a parallel-execution L1 like Pharos the most common production failures are
 * (a) optimistic gas estimates that miss under contention, and (b) on-chain
 * reverts from vault caps / compliance hooks.
 */
export function classifyError(
  err: unknown,
  fallbackCode: AllocationErrorCode = "UNKNOWN",
): AllocationError {
  if (err instanceof AllocationError) return err;

  if (err instanceof BaseError) {
    // Walk the cause chain for the most specific viem error.
    const revert = err.walk(
      (e) => e instanceof ContractFunctionRevertedError,
    ) as ContractFunctionRevertedError | null;
    if (revert) {
      const reason =
        revert.reason ?? revert.data?.errorName ?? "execution reverted";
      return new AllocationError(
        "DEPOSIT_REVERTED",
        `Contract call reverted: ${reason}`,
        revert.shortMessage,
      );
    }

    if (err.walk((e) => e instanceof EstimateGasExecutionError)) {
      return new AllocationError(
        "GAS_ESTIMATION_FAILED",
        "Gas estimation failed — the call would revert or the node rejected the estimate.",
        err.shortMessage,
      );
    }

    if (err.walk((e) => e instanceof TimeoutError)) {
      return new AllocationError(
        "TX_TIMEOUT",
        "Timed out waiting for the transaction receipt.",
        err.shortMessage,
      );
    }

    if (err.walk((e) => e instanceof TransactionExecutionError)) {
      return new AllocationError(
        "RPC_ERROR",
        "The RPC rejected or failed to broadcast the transaction.",
        err.shortMessage,
      );
    }

    return new AllocationError(fallbackCode, err.shortMessage, err.message);
  }

  const message = err instanceof Error ? err.message : String(err);
  return new AllocationError(fallbackCode, message);
}
