import { timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  handleExecuteRealfiAllocation,
  createExecutionContextFromEnv,
  AllocationError,
  type RawAllocationArgs,
} from "../dist/index.js";

/**
 * POST /api/allocate
 *
 * Body: { source_address, target_vault_address, token_address, amount }
 * Auth: Authorization: Bearer <SKILL_API_KEY>
 *
 * Wraps the RealFi Yield Marshall skill as an HTTP endpoint so an Agent Center
 * (or any caller) can invoke it over the network. Because this endpoint can
 * move funds, it is gated by a bearer token; never deploy without SKILL_API_KEY.
 */
export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ status: "reverted", error: { code: "INVALID_ARGS", message: "Use POST." } });
    return;
  }

  if (!isAuthorized(req)) {
    res.status(401).json({ status: "reverted", error: { code: "INVALID_ARGS", message: "Unauthorized." } });
    return;
  }

  let ctx;
  try {
    ctx = createExecutionContextFromEnv();
  } catch (err) {
    const e = err instanceof AllocationError ? err.toJSON() : { code: "UNKNOWN", message: String(err) };
    // Misconfiguration (missing env), not a caller error.
    res.status(500).json({ status: "reverted", error: e });
    return;
  }

  const args = (req.body ?? {}) as RawAllocationArgs;
  const result = await handleExecuteRealfiAllocation(args, ctx);

  // 200 on success, 422 when the chain/guards rejected it — both carry the
  // full structured AllocationResult so the agent can branch on error.code.
  res.status(result.status === "success" ? 200 : 422).json(result);
}

function isAuthorized(req: VercelRequest): boolean {
  const expected = process.env.SKILL_API_KEY;
  if (!expected) return false; // fail closed: no key configured => no access

  const header = req.headers.authorization ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // Length-independent constant-time compare to avoid leaking length/contents.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
