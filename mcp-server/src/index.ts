#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { createPool, createPoolSchema } from "./tools/createPool.js";
import { joinPool, joinPoolSchema } from "./tools/joinPool.js";
import { checkScore, checkScoreSchema } from "./tools/checkScore.js";
import { settlePool, settlePoolSchema } from "./tools/settlePool.js";
import { listPools, getPool } from "./tools/listPools.js";

const server = new McpServer({
  name: "derby",
  version: "0.1.0",
  description:
    "Trustless friendly-wager escrow for World Cup matches, built on Injective for the Injective Global Cup.",
});

server.tool(
  "create_pool",
  "Open a friendly-wager pool for a World Cup fixture. Anyone who joins stakes the same buy-in on one of the three outcomes (home/draw/away); the whole pot is split among winners once the match is final.",
  createPoolSchema,
  async (args) => ({ content: [{ type: "text", text: JSON.stringify(await createPool(args), null, 2) }] }),
);

server.tool(
  "join_pool",
  "Join an open pool by staking the pool's buy-in on one side (home/draw/away).",
  joinPoolSchema,
  async (args) => ({ content: [{ type: "text", text: JSON.stringify(await joinPool(args), null, 2) }] }),
);

server.tool(
  "check_score",
  "Look up the live or final score for a fixture. This calls a metered (x402-paid) endpoint under the hood.",
  checkScoreSchema,
  async (args) => ({ content: [{ type: "text", text: JSON.stringify(await checkScore(args), null, 2) }] }),
);

server.tool(
  "settle_pool",
  "Settle a pool once its fixture is final: fetches the score, submits the result on-chain, and triggers payout to the winning side.",
  settlePoolSchema,
  async (args) => ({ content: [{ type: "text", text: JSON.stringify(await settlePool(args), null, 2) }] }),
);

server.tool(
  "list_pools",
  "List every pool the Derby contract knows about, with status, participants, and payout state.",
  {},
  async () => ({ content: [{ type: "text", text: JSON.stringify(await listPools(), null, 2) }] }),
);

server.tool(
  "get_pool",
  "Get one pool's full on-chain state by id.",
  { poolId: z.number().int() },
  async (args) => ({ content: [{ type: "text", text: JSON.stringify(await getPool(args), null, 2) }] }),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Derby MCP server running on stdio");
}

main().catch((err) => {
  console.error("Derby MCP server failed to start:", err);
  process.exit(1);
});
