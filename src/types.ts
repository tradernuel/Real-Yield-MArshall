import type {
  Address,
  Hex,
  PublicClient,
  WalletClient,
  Account,
} from "viem";

/**
 * Raw arguments as they arrive from the LLM / Agent Center tool call.
 * Everything is a string here because that is what the tool schema emits.
 */
export interface RawAllocationArgs {
  source_address: string;
  target_vault_address: string;
  token_address: string;
  amount: string;
}

/**
 * Validated + typed parameters used internally once arguments pass guards.
 */
export interface AllocationParams {
  sourceAddress: Address;
  targetVaultAddress: Address;
  tokenAddress: Address;
  /** Human-readable decimal amount, e.g. "1500.50". */
  amount: string;
}

/**
 * Result of the on-chain ZK-KYC compliance lookup for a wallet.
 */
export interface ComplianceStatus {
  address: Address;
  /** True only when the registry reports a current, non-revoked attestation. */
  isCompliant: boolean;
  /** Optional machine-readable code, e.g. "VERIFIED", "EXPIRED", "REVOKED", "NONE". */
  level: string;
  /** Unix seconds; 0 when the registry does not expose expiry. */
  expiresAt: bigint;
}

/**
 * Dependencies injected into the execution layer. Keeping clients and the
 * wallet resolver external means this skill NEVER touches raw private keys:
 * the host (agent runtime) owns signing and hands back a ready WalletClient
 * bound to the requested source address.
 */
export interface ExecutionContext {
  publicClient: PublicClient;
  /**
   * Resolves a signer for a given source address. In a multi-wallet agent
   * setup the runtime maps an address -> the correct WalletClient/Account
   * (KMS, MPC, hardware, or a local key vault). Throws if the agent is not
   * authorized to sign for that address.
   */
  getWalletClientForAddress: (
    address: Address,
  ) => Promise<WalletClient & { account: Account }>;
  /** Address of the on-chain ZK-KYC compliance registry. */
  complianceRegistryAddress: Address;
}

export type AllocationStatus = "success" | "reverted" | "skipped";

export interface AllocationResult {
  status: AllocationStatus;
  approvalTxHash: Hex | null;
  depositTxHash: Hex | null;
  /** ERC-4626 share amount returned by deposit(), as a base-unit string. */
  sharesReceived: string | null;
  /** Populated only on failure. */
  error: SerializedError | null;
}

export interface SerializedError {
  code: AllocationErrorCode;
  message: string;
  /** Original revert / RPC detail, when available. */
  detail?: string;
}

export type AllocationErrorCode =
  | "INVALID_ARGS"
  | "NOT_COMPLIANT"
  | "INSUFFICIENT_BALANCE"
  | "APPROVAL_FAILED"
  | "DEPOSIT_REVERTED"
  | "GAS_ESTIMATION_FAILED"
  | "TX_TIMEOUT"
  | "RPC_ERROR"
  | "SIGNER_UNAVAILABLE"
  | "UNKNOWN";
