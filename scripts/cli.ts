#!/usr/bin/env node
/**
 * RealFi Yield Marshall — Agent Skill CLI.
 *
 * Commands (read-only accept --address 0x…; writes use PRIVATE_KEY from env):
 *   discover   rank accessible RealFi vaults by risk-adjusted yield
 *   drag       idle stablecoin capital that is earning nothing (yield-drag)
 *   risk       ZK-KYC compliance + vault exit/redemption distance
 *   position   current vault holdings and underlying value
 *   allocate   --vault 0x --token 0x --amount 50   (supply into a vault)
 *   withdraw   --vault 0x --amount 50              (exit a vault)
 *
 * Run via:  npx tsx scripts/cli.ts <command> [flags]
 */
import { discover, drag, risk, position, allocate, withdraw } from "./commands.js";

type Flags = Record<string, string | boolean>;
type Command = (flags: Flags) => Promise<void>;

const commands: Record<string, Command> = {
  discover,
  drag,
  risk,
  position,
  allocate,
  withdraw,
};

function parseFlags(argv: string[]): Flags {
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok || !tok.startsWith("--")) continue;
    const key = tok.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i++;
    }
  }
  return flags;
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;

  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(
      [
        "RealFi Yield Marshall — commands:",
        "  discover            best risk-adjusted RealFi yield on Pharos",
        "  drag                where idle stablecoins are losing yield",
        "  risk                ZK-KYC compliance + vault exit distance",
        "  position            current vault holdings",
        "  allocate --vault 0x --token 0x --amount 50",
        "  withdraw --vault 0x --amount 50",
        "",
        "Read-only commands accept --address 0xWallet; writes use PRIVATE_KEY.",
        "Network: PHAROS_NETWORK=mainnet|testnet (default mainnet).",
      ].join("\n"),
    );
    process.exit(cmd ? 0 : 1);
  }

  const handler = commands[cmd];
  if (!handler) {
    console.error(`Unknown command: ${cmd}. Run "help" for the list.`);
    process.exit(1);
  }

  try {
    await handler(parseFlags(rest));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\n✖ ${msg}`);
    process.exit(1);
  }
}

void main();
