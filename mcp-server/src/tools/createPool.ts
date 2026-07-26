import { z } from "zod";
import { executeContract, type DemoRole } from "../chain.js";
import { config } from "../config.js";

export const createPoolSchema = {
  fixtureId: z
    .string()
    .describe("TheSportsDB event id for the fixture, e.g. '1234567'"),
  homeTeam: z.string(),
  awayTeam: z.string(),
  buyInUsdc: z
    .string()
    .describe("Per-person stake in USDC as a decimal string, e.g. '10.00'"),
  matchStartUnix: z.number().int().describe("Unix seconds when the match kicks off"),
  refundDeadlineUnix: z
    .number()
    .int()
    .describe("Unix seconds after which anyone can pull their stake back if never settled"),
  creator: z
    .enum(["alice", "bob", "carol"])
    .default("alice")
    .describe("Which demo account creates the pool (see README custody model)"),
};

function usdcToBaseUnits(usdc: string): string {
  const [whole, frac = ""] = usdc.split(".");
  const padded = (frac + "000000").slice(0, 6);
  return (BigInt(whole || "0") * 1_000_000n + BigInt(padded || "0")).toString();
}

export async function createPool(args: {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  buyInUsdc: string;
  matchStartUnix: number;
  refundDeadlineUnix: number;
  creator: DemoRole;
}) {
  const { txHash, sender } = await executeContract(args.creator, "create_pool", {
    fixture_id: args.fixtureId,
    home_team: args.homeTeam,
    away_team: args.awayTeam,
    buy_in: usdcToBaseUnits(args.buyInUsdc),
    // cosmwasm_std::Timestamp serializes as a plain nanosecond string —
    // confirmed against the contract itself in tests/integration.rs
    // (create_pool_msg_json_shape_for_mcp_server).
    match_start: (BigInt(args.matchStartUnix) * 1_000_000_000n).toString(),
    refund_deadline: (BigInt(args.refundDeadlineUnix) * 1_000_000_000n).toString(),
  });

  return {
    txHash,
    creator: sender,
    contract: config.contractAddress,
    note: "Call list_pools or get_pool to read back the assigned pool_id from chain state.",
  };
}
