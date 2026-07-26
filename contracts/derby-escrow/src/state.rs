use cosmwasm_std::{Addr, Timestamp, Uint128};
use cw_storage_plus::{Item, Map};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Contract-wide config.
///
/// `admin` is the Derby relayer/oracle address (held by the MCP server in this
/// hackathon build) that is trusted to submit the final match result. In a
/// production version this would be replaced by a real sports-data oracle
/// module or a multisig of independent score reporters.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, JsonSchema)]
pub struct Config {
    pub admin: Addr,
    /// Bank denom accepted for buy-ins, e.g. an IBC/USDC denom on Injective.
    pub denom: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Home,
    Draw,
    Away,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum PoolStatus {
    /// Accepting joins.
    Open,
    /// Result submitted by the oracle, awaiting settlement.
    Locked,
    /// Payout has been sent, terminal state.
    Settled,
    /// Cancelled before settlement, all stakes refundable.
    Cancelled,
}

/// A single friendly-wager pool for one fixture.
///
/// Pari-mutuel style: every participant stakes exactly `buy_in` on one of the
/// three outcomes. When the result comes in, the whole pot (minus nothing —
/// no house rake) is split evenly among everyone who picked the winning side.
/// If nobody picked the winning side, everyone is refunded instead of the pot
/// being burned.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, JsonSchema)]
pub struct Pool {
    pub id: u64,
    pub creator: Addr,
    pub fixture_id: String,
    pub home_team: String,
    pub away_team: String,
    pub buy_in: Uint128,
    pub denom: String,
    pub status: PoolStatus,
    pub winner: Option<Side>,
    pub match_start: Timestamp,
    pub refund_deadline: Timestamp,
    pub participants: Vec<(Addr, Side)>,
}

pub const CONFIG: Item<Config> = Item::new("config");
pub const POOL_COUNT: Item<u64> = Item::new("pool_count");
pub const POOLS: Map<u64, Pool> = Map::new("pools");
