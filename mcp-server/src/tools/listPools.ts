import { queryContract } from "../chain.js";

export interface OnChainPoolFull {
  id: number;
  creator: string;
  fixture_id: string;
  home_team: string;
  away_team: string;
  buy_in: string;
  denom: string;
  status: string;
  winner: "home" | "draw" | "away" | null;
  match_start: string;
  refund_deadline: string;
  participants: Array<[string, "home" | "draw" | "away"]>;
}

export async function listPools(): Promise<OnChainPoolFull[]> {
  return queryContract<OnChainPoolFull[]>({ list_pools: {} });
}

export async function getPool(args: { poolId: number }): Promise<OnChainPoolFull> {
  return queryContract<OnChainPoolFull>({ get_pool: { pool_id: args.poolId } });
}
