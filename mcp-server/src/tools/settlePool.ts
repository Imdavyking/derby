import { z } from "zod";
import { executeContract, queryContract } from "../chain.js";
import { checkScore } from "./checkScore.js";
import { winnerFromScore } from "../scoreApi.js";

export const settlePoolSchema = {
  poolId: z.number().int(),
};

interface OnChainPool {
  id: number;
  fixture_id: string;
  status: string;
  winner: "home" | "draw" | "away" | null;
}

/**
 * Two on-chain calls in one tool: SubmitResult (oracle-only) then
 * SettlePool (anyone). Split as separate ExecuteMsg variants in the
 * contract so a future version could have SubmitResult come from a real
 * oracle module instead of this relayer — see contracts/derby-escrow's
 * Config.admin doc comment.
 */
export async function settlePool(args: { poolId: number }) {
  const pool = await queryContract<OnChainPool>({ get_pool: { pool_id: args.poolId } });

  if (pool.status === "settled") {
    return { alreadySettled: true, poolId: args.poolId };
  }

  let winner = pool.winner;
  let submitTxHash: string | null = null;

  if (!winner) {
    const score = await checkScore({ fixtureId: pool.fixture_id });
    const derived = winnerFromScore(score);
    if (!derived) {
      throw new Error(
        `fixture ${pool.fixture_id} is not final yet (status: ${score.status}) — try again after full time`,
      );
    }
    winner = derived;
    const submitted = await executeContract("oracle", "submit_result", {
      pool_id: args.poolId,
      winner,
    });
    submitTxHash = submitted.txHash;
  }

  const settled = await executeContract("oracle", "settle_pool", { pool_id: args.poolId });

  return {
    poolId: args.poolId,
    winner,
    submitResultTxHash: submitTxHash,
    settleTxHash: settled.txHash,
  };
}
