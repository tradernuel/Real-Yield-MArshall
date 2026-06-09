import { parseUnits, getAddress, type Address, type Hex } from "viem";
import { erc20Abi, realFiVaultAbi } from "./abis.js";
import { verifyCompliance } from "./compliance.js";
import { AllocationError, classifyError } from "./errors.js";
import { PHAROS_TX_DEFAULTS } from "./config/chains.js";
import type {
  AllocationParams,
  AllocationResult,
  ExecutionContext,
} from "./types.js";

/**
 * Execute a single RealFi allocation.
 *
 * Flow (all guarded, fail-closed):
 *   1. ZK-KYC gate     — abort if the source address is not compliant.
 *   2. Vault asset check — confirm the vault actually accepts this token.
 *   3. Balance check   — abort if the wallet can't cover the amount.
 *   4. Allowance check — only `approve` when the existing allowance is short
 *                        (avoids a wasted tx and respects the secure pattern
 *                        of never re-approving unnecessarily).
 *   5. Simulate + deposit — simulate first so reverts surface as typed errors
 *                        before we spend gas, then broadcast.
 *
 * Signing is delegated entirely to the host via `getWalletClientForAddress`;
 * this module never sees a private key.
 */
export async function executeAllocation(
  params: AllocationParams,
  ctx: ExecutionContext,
): Promise<AllocationResult> {
  const { publicClient, complianceRegistryAddress } = ctx;
  const { sourceAddress, targetVaultAddress, tokenAddress, amount } = params;

  const base: AllocationResult = {
    status: "skipped",
    approvalTxHash: null,
    depositTxHash: null,
    sharesReceived: null,
    error: null,
  };

  try {
    // 1. Compliance gate ----------------------------------------------------
    const compliance = await verifyCompliance(
      publicClient,
      complianceRegistryAddress,
      sourceAddress,
    );
    if (!compliance.isCompliant) {
      throw new AllocationError(
        "NOT_COMPLIANT",
        `Source ${sourceAddress} failed ZK-KYC compliance check (level=${compliance.level}). Allocation aborted.`,
      );
    }

    // 2. Resolve token decimals + assert vault accepts this asset -----------
    const [decimals, vaultAsset] = await Promise.all([
      publicClient.readContract({
        address: tokenAddress,
        abi: erc20Abi,
        functionName: "decimals",
      }),
      publicClient.readContract({
        address: targetVaultAddress,
        abi: realFiVaultAbi,
        functionName: "asset",
      }),
    ]);

    if (getAddress(vaultAsset) !== tokenAddress) {
      throw new AllocationError(
        "INVALID_ARGS",
        `Vault ${targetVaultAddress} expects asset ${getAddress(vaultAsset)}, not ${tokenAddress}.`,
      );
    }

    const amountWei = parseUnits(amount, decimals);

    // 3a. Vault capacity check — avoids depositing into a full vault ----------
    const maxDeposit = await publicClient.readContract({
      address: targetVaultAddress,
      abi: realFiVaultAbi,
      functionName: "maxDeposit",
      args: [sourceAddress],
    });
    if (amountWei > maxDeposit) {
      throw new AllocationError(
        "DEPOSIT_REVERTED",
        `Vault ${targetVaultAddress} maxDeposit for ${sourceAddress} is ${maxDeposit} base units; requested ${amountWei}.`,
      );
    }

    // 3b. Balance check -------------------------------------------------------
    const balance = await publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [sourceAddress],
    });
    if (balance < amountWei) {
      throw new AllocationError(
        "INSUFFICIENT_BALANCE",
        `Source ${sourceAddress} holds ${balance} base units but needs ${amountWei}.`,
      );
    }

    // Acquire the signer only after read-only guards pass.
    const wallet = await ctx.getWalletClientForAddress(sourceAddress);

    // 4. Allowance check — approve only if short ----------------------------
    let approvalTxHash: Hex | null = null;
    const currentAllowance = await publicClient.readContract({
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "allowance",
      args: [sourceAddress, targetVaultAddress],
    });

    if (currentAllowance < amountWei) {
      approvalTxHash = await approveExact(
        ctx,
        wallet,
        tokenAddress,
        targetVaultAddress,
        amountWei,
      );
    }

    // 5. Simulate then deposit ---------------------------------------------
    const { request, result: simulatedShares } =
      await publicClient.simulateContract({
        account: wallet.account,
        address: targetVaultAddress,
        abi: realFiVaultAbi,
        functionName: "deposit",
        args: [amountWei, sourceAddress],
      });

    const depositTxHash = await wallet.writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: depositTxHash,
      confirmations: PHAROS_TX_DEFAULTS.confirmations,
      timeout: PHAROS_TX_DEFAULTS.receiptTimeoutMs,
    });

    if (receipt.status !== "success") {
      throw new AllocationError(
        "DEPOSIT_REVERTED",
        `Deposit tx ${depositTxHash} reverted on-chain.`,
      );
    }

    return {
      status: "success",
      approvalTxHash,
      depositTxHash,
      sharesReceived: simulatedShares.toString(),
      error: null,
    };
  } catch (err) {
    const typed = classifyError(err);
    return { ...base, status: "reverted", error: typed.toJSON() };
  }
}

/**
 * Approve exactly `amountWei` (not unlimited) — least-privilege allowance.
 * Simulated first so a failing approve surfaces before broadcast.
 */
async function approveExact(
  ctx: ExecutionContext,
  wallet: Awaited<ReturnType<ExecutionContext["getWalletClientForAddress"]>>,
  tokenAddress: Address,
  spender: Address,
  amountWei: bigint,
): Promise<Hex> {
  const { publicClient } = ctx;

  try {
    const { request } = await publicClient.simulateContract({
      account: wallet.account,
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "approve",
      args: [spender, amountWei],
    });
    const hash = await wallet.writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({
      hash,
      confirmations: PHAROS_TX_DEFAULTS.confirmations,
      timeout: PHAROS_TX_DEFAULTS.receiptTimeoutMs,
    });
    if (receipt.status !== "success") {
      throw new AllocationError("APPROVAL_FAILED", `Approve tx ${hash} reverted.`);
    }
    return hash;
  } catch (err) {
    throw classifyError(err, "APPROVAL_FAILED");
  }
}

/**
 * Concurrency-aware batch allocator.
 *
 * Within a single allocation, approve -> deposit is a hard sequential
 * dependency and cannot be parallelized. ACROSS independent allocations
 * (different source wallets or different vaults), Pharos' parallel-EVM lets
 * non-conflicting transactions execute concurrently, so we fan them out with
 * Promise.allSettled rather than serializing.
 *
 * Note: if multiple allocations share ONE source EOA, run them sequentially
 * instead to avoid nonce collisions, or supply a wallet client with managed
 * nonce queuing. This helper assumes distinct, non-conflicting senders.
 */
export async function executeBatchAllocations(
  batch: AllocationParams[],
  ctx: ExecutionContext,
): Promise<AllocationResult[]> {
  const settled = await Promise.allSettled(
    batch.map((p) => executeAllocation(p, ctx)),
  );

  return settled.map((s) =>
    s.status === "fulfilled"
      ? s.value
      : {
          status: "reverted" as const,
          approvalTxHash: null,
          depositTxHash: null,
          sharesReceived: null,
          error: classifyError(s.reason).toJSON(),
        },
  );
}
