import { z } from "zod";
import { executeContract, queryContract, type DemoRole } from "../chain.js";
import { config } from "../config.js";

export const joinPoolSchema = {
  poolId: z.number().int(),
  side: z.enum(["home", "draw", "away"]),
  participant: z
    .enum(["alice", "bob", "carol"])
    .describe("Which demo account is joining (see README custody model)"),
};

interface OnChainPool {
  id: number;
  buy_in: string;
  denom: string;
  status: string;
}

export async function joinPool(args: {
  poolId: number;
  side: "home" | "draw" | "away";
  participant: DemoRole;
}) {
  const pool = await queryContract<OnChainPool>({ get_pool: { pool_id: args.poolId } });

  if (pool.status !== "open") {
    throw new Error(`pool ${args.poolId} is not open (status: ${pool.status})`);
  }

  const { txHash, sender } = await executeContract(
    args.participant,
    "join_pool",
    { pool_id: args.poolId, side: args.side },
    [{ denom: pool.denom, amount: pool.buy_in }],
  );

  return {
    txHash,
    participant: sender,
    stakedAmount: pool.buy_in,
    denom: pool.denom,
    contract: config.contractAddress,
  };
}
