import { defineChain } from "viem";

/**
 * Pharos Devnet chain definition.
 *
 * ⚠️ VERIFY BEFORE PRODUCTION USE:
 * The values below are the devnet endpoint provided by the integration spec.
 * Public chain registries currently list:
 *   - Pharos Testnet:          chainId 688688
 *   - Pharos Atlantic Testnet: chainId 688689 (rpc: https://atlantic.dplabs-internal.com)
 *   - Pharos Mainnet:          chainId 1672
 * Devnet (2525) is a private/internal id and is NOT on ChainList. Confirm the
 * live value by calling `eth_chainId` against the RPC before deploying:
 *   curl -s -X POST https://devnet.dplabs-internal.com \
 *     -H 'content-type: application/json' \
 *     -d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
 *
 * Keep this file as the ONLY place network constants live so a chain swap is a
 * one-line change for every downstream module.
 */
export const pharosDevnet = defineChain({
  id: 2525,
  name: "Pharos Devnet",
  nativeCurrency: {
    // Gas token on Pharos test networks is PHRS. Adjust if the devnet differs.
    name: "Pharos",
    symbol: "PHRS",
    decimals: 18,
  },
  rpcUrls: {
    default: { http: ["https://devnet.dplabs-internal.com"] },
  },
  blockExplorers: {
    default: {
      name: "Pharos Explorer",
      url: "https://pharos-testnet.socialscan.io",
    },
  },
  testnet: true,
});

/**
 * Default transaction tuning for Pharos' parallel-EVM environment.
 * Pharos targets high TPS with ~1s blocks, so we keep a tight confirmation
 * wait and let viem estimate fees per-tx. Override per-call where needed.
 */
export const PHAROS_TX_DEFAULTS = {
  /** Blocks to wait before treating a tx as final. */
  confirmations: 1,
  /** Hard ceiling (ms) we wait for a receipt before surfacing a timeout. */
  receiptTimeoutMs: 60_000,
} as const;
