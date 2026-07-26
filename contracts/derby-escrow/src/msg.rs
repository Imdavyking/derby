use cosmwasm_schema::{cw_serde, QueryResponses};
use cosmwasm_std::{Timestamp, Uint128};

use crate::state::{Config, Pool, Side};

#[cw_serde]
pub struct InstantiateMsg {
    /// Address trusted to submit final match results (the Derby relayer).
    pub admin: String,
    /// Bank denom accepted for all pools created on this contract instance.
    pub denom: String,
}

#[cw_serde]
pub enum ExecuteMsg {
    /// Anyone can open a pool for a fixture.
    CreatePool {
        fixture_id: String,
        home_team: String,
        away_team: String,
        buy_in: Uint128,
        match_start: Timestamp,
        refund_deadline: Timestamp,
    },
    /// Join a pool by picking a side and attaching exactly `buy_in` in the
    /// pool's denom as `funds`.
    JoinPool { pool_id: u64, side: Side },
    /// Oracle-only: record the final result for a fixture.
    SubmitResult { pool_id: u64, winner: Side },
    /// Anyone can trigger settlement once a result has been submitted.
    SettlePool { pool_id: u64 },
    /// Creator or oracle can cancel before settlement; refunds everyone.
    CancelPool { pool_id: u64 },
    /// After `refund_deadline`, any participant can pull their own stake back
    /// if the pool was never settled (e.g. oracle went dark).
    ClaimRefund { pool_id: u64 },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(Pool)]
    GetPool { pool_id: u64 },
    #[returns(Vec<Pool>)]
    ListPools {},
    #[returns(Config)]
    GetConfig {},
}
