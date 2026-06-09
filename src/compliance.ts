import type { Address, PublicClient } from "viem";
import { complianceRegistryAbi } from "./abis.js";
import { classifyError } from "./errors.js";
import type { ComplianceStatus } from "./types.js";

const LEVEL_LABELS: Record<number, string> = {
  0: "NONE",
  1: "VERIFIED",
  2: "EXPIRED",
  3: "REVOKED",
};

/**
 * Verify that an address carries a valid on-chain ZK-KYC compliance flag.
 *
 * This simulates the Pharos RealFi compliance gate: a privacy-preserving
 * registry attests that `account` passed KYC/AML without exposing PII on-chain.
 * The skill calls this BEFORE any asset movement and refuses to proceed unless
 * the attestation is present and not expired/revoked.
 *
 * Resilient design: if the optional `kycStatus` detail call is unavailable on
 * a given registry, we fall back to the boolean `isVerified` result.
 */
export async function verifyCompliance(
  publicClient: PublicClient,
  registryAddress: Address,
  account: Address,
): Promise<ComplianceStatus> {
  try {
    const isVerified = await publicClient.readContract({
      address: registryAddress,
      abi: complianceRegistryAbi,
      functionName: "isVerified",
      args: [account],
    });

    let level = isVerified ? "VERIFIED" : "NONE";
    let expiresAt = 0n;

    // Best-effort enrichment; never let a missing optional method block the gate.
    try {
      const kycResult = await publicClient.readContract({
        address: registryAddress,
        abi: complianceRegistryAbi,
        functionName: "kycStatus",
        args: [account],
      });
      // viem returns a readonly tuple [level: number, expiresAt: bigint] for
      // multiple named outputs. Index explicitly so noUncheckedIndexedAccess
      // forces us to handle the undefined case on the LEVEL_LABELS lookup.
      const levelCode = kycResult[0];
      const expiry = kycResult[1];
      level = LEVEL_LABELS[levelCode] ?? `UNKNOWN(${levelCode})`;
      expiresAt = expiry;
    } catch {
      // Registry doesn't implement kycStatus — keep the boolean-derived level.
    }

    const notExpired = expiresAt === 0n || expiresAt > BigInt(nowSeconds());
    const isCompliant = isVerified && level === "VERIFIED" && notExpired;

    return { address: account, isCompliant, level, expiresAt };
  } catch (err) {
    // Surface as a typed error; a failed compliance read must NOT be treated
    // as "compliant by default".
    throw classifyError(err, "RPC_ERROR");
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
