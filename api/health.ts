import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createPharosPublicClient, pharosChain } from "../dist/index.js";

/**
 * GET /api/health
 *
 * Unauthenticated, read-only. Confirms the function can reach the Pharos RPC
 * and reports the live chain id vs. the configured network (PHAROS_NETWORK).
 * Use this right after deploy to validate PHAROS_RPC_URL before sending funds.
 */
export default async function handler(
  _req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const expectedChainId = pharosChain.id;
  try {
    const client = createPharosPublicClient(process.env.PHAROS_RPC_URL);
    const chainId = await client.getChainId();
    res.status(chainId === expectedChainId ? 200 : 409).json({
      ok: chainId === expectedChainId,
      chainId,
      expectedChainId,
      rpc: process.env.PHAROS_RPC_URL ?? "default (config/chains.ts)",
      complianceRegistryConfigured: Boolean(process.env.COMPLIANCE_REGISTRY_ADDRESS),
      signerConfigured: Boolean(
        process.env.AGENT_PRIVATE_KEY || process.env.AGENT_PRIVATE_KEYS_JSON,
      ),
      apiKeyConfigured: Boolean(process.env.SKILL_API_KEY),
    });
  } catch (err) {
    res.status(503).json({ ok: false, error: String(err) });
  }
}
