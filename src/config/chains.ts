import { defineChain, type Chain } from "viem";

/**
 * Pharos network definitions — single source of truth.
 *
 * Verified values (chainlist.org + docs.pharos.xyz, June 2026):
 *   - Pharos Mainnet:          chainId 1672
 *   - Pharos Testnet:          chainId 688688
 *   - Pharos Atlantic Testnet: chainId 688689 (rpc atlantic.dplabs-internal.com)
 *
 * ⚠️ RPC endpoints below are the documented dplabs hosts. Some are gated / may
 * require an access key (e.g. a ZAN keyed endpoint). ALWAYS allow an override
 * via the PHAROS_RPC_URL env var, and confirm with eth_chainId before relying
 * on a live network. The old internal devnet (2525) is intentionally dropped —
 * it is not reachable from outside Pharos infra.
 */

const PHRS = { name: "Pharos", symbol: "PHRS", decimals: 18 } as const;

export const pharosMainnet = defineChain({
  id: 1672,
  name: "Pharos",
  nativeCurrency: PHRS,
  rpcUrls: { default: { http: ["https://mainnet.dplabs-internal.com"] } },
  blockExplorers: { default: { name: "PharosScan", url: "https://pharosscan.xyz" } },
});

export const pharosTestnet = defineChain({
  id: 688688,
  name: "Pharos Testnet",
  nativeCurrency: PHRS,
  rpcUrls: { default: { http: ["https://testnet.dplabs-internal.com"] } },
  blockExplorers: { default: { name: "PharosScan Testnet", url: "https://testnet.pharosscan.xyz" } },
  testnet: true,
});

export const pharosAtlantic = defineChain({
  id: 688689,
  name: "Pharos Atlantic Testnet",
  nativeCurrency: PHRS,
  rpcUrls: { default: { http: ["https://atlantic.dplabs-internal.com"] } },
  blockExplorers: { default: { name: "PharosScan Atlantic", url: "https://atlantic.pharosscan.xyz" } },
  testnet: true,
});

export type PharosNetwork = "mainnet" | "testnet" | "atlantic";

/** Resolve a chain from a network name (defaults to mainnet, like the spec). */
export function selectPharosChain(network?: string): Chain {
  switch ((network ?? "mainnet").toLowerCase()) {
    case "testnet":
      return pharosTestnet;
    case "atlantic":
      return pharosAtlantic;
    default:
      return pharosMainnet;
  }
}

/**
 * The active chain, selected by PHAROS_NETWORK (mainnet | testnet | atlantic).
 * Default: mainnet (1672). Set PHAROS_NETWORK=testnet for 688688.
 */
export const pharosChain = selectPharosChain(process.env.PHAROS_NETWORK);

/**
 * Tx tuning for Pharos' fast, parallel-EVM blocks. Receipt timeout sits under
 * common serverless function limits so a slow tx surfaces a clean TX_TIMEOUT
 * instead of being hard-killed by the host.
 */
export const PHAROS_TX_DEFAULTS = {
  confirmations: 1,
  receiptTimeoutMs: 45_000,
} as const;
