import { z } from "zod";
import { getInjectiveAddress, getPrivateKeyHex } from "../chain.js";
import { payAndFetch } from "../x402Client.js";
import { config } from "../config.js";
import type { ScoreResult } from "../scoreApi.js";

export const checkScoreSchema = {
  fixtureId: z.string().describe("TheSportsDB event id for the fixture"),
};

/**
 * Wraps the paywalled GET /score/:fixtureId. The relayer (oracle role) pays
 * its own quoted x402 price so the call is frictionless from the agent's
 * side — the point isn't to charge the end user here, it's to prove the
 * metered-data rail works: any other client (not just this MCP server) can
 * hit the same endpoint directly and would have to pay the same way.
 */
export async function checkScore(args: { fixtureId: string }): Promise<ScoreResult> {
  const url = `http://localhost:${config.port}/score/${encodeURIComponent(args.fixtureId)}`;
  const oracleAddress = getInjectiveAddress("oracle");
  const oracleKey = getPrivateKeyHex("oracle");

  const result = await payAndFetch(url, oracleKey, oracleAddress);
  return result as ScoreResult;
}
