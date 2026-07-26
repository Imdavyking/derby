#[cfg(not(feature = "library"))]
use cosmwasm_std::entry_point;
use cosmwasm_std::{
    to_json_binary, Addr, BankMsg, Binary, Coin, Deps, DepsMut, Env, MessageInfo, Order, Response,
    StdResult, Timestamp, Uint128,
};
use cw2::set_contract_version;

use crate::error::ContractError;
use crate::msg::{ExecuteMsg, InstantiateMsg, QueryMsg};
use crate::state::{Config, Pool, PoolStatus, Side, CONFIG, POOLS, POOL_COUNT};

const CONTRACT_NAME: &str = "crates.io:derby-escrow";
const CONTRACT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(
    deps: DepsMut,
    _env: Env,
    _info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    set_contract_version(deps.storage, CONTRACT_NAME, CONTRACT_VERSION)?;
    let admin = deps.api.addr_validate(&msg.admin)?;
    CONFIG.save(
        deps.storage,
        &Config {
            admin: admin.clone(),
            denom: msg.denom.clone(),
        },
    )?;
    POOL_COUNT.save(deps.storage, &0u64)?;

    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("admin", admin)
        .add_attribute("denom", msg.denom))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    match msg {
        ExecuteMsg::CreatePool {
            fixture_id,
            home_team,
            away_team,
            buy_in,
            match_start,
            refund_deadline,
        } => execute_create_pool(
            deps,
            info,
            fixture_id,
            home_team,
            away_team,
            buy_in,
            match_start,
            refund_deadline,
        ),
        ExecuteMsg::JoinPool { pool_id, side } => execute_join_pool(deps, env, info, pool_id, side),
        ExecuteMsg::SubmitResult { pool_id, winner } => {
            execute_submit_result(deps, info, pool_id, winner)
        }
        ExecuteMsg::SettlePool { pool_id } => execute_settle_pool(deps, pool_id),
        ExecuteMsg::CancelPool { pool_id } => execute_cancel_pool(deps, info, pool_id),
        ExecuteMsg::ClaimRefund { pool_id } => execute_claim_refund(deps, env, info, pool_id),
    }
}

fn execute_create_pool(
    deps: DepsMut,
    info: MessageInfo,
    fixture_id: String,
    home_team: String,
    away_team: String,
    buy_in: Uint128,
    match_start: Timestamp,
    refund_deadline: Timestamp,
) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    let id = POOL_COUNT.update(deps.storage, |c| -> StdResult<_> { Ok(c + 1) })?;

    let pool = Pool {
        id,
        creator: info.sender.clone(),
        fixture_id,
        home_team,
        away_team,
        buy_in,
        denom: config.denom,
        status: PoolStatus::Open,
        winner: None,
        match_start,
        refund_deadline,
        participants: vec![],
    };
    POOLS.save(deps.storage, id, &pool)?;

    Ok(Response::new()
        .add_attribute("action", "create_pool")
        .add_attribute("pool_id", id.to_string())
        .add_attribute("creator", info.sender)
        .add_attribute("buy_in", buy_in))
}

fn execute_join_pool(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    pool_id: u64,
    side: Side,
) -> Result<Response, ContractError> {
    let mut pool = POOLS
        .load(deps.storage, pool_id)
        .map_err(|_| ContractError::PoolNotFound {})?;

    if pool.status != PoolStatus::Open || env.block.time >= pool.match_start {
        return Err(ContractError::PoolNotOpen {});
    }
    if pool.participants.iter().any(|(addr, _)| addr == &info.sender) {
        return Err(ContractError::AlreadyJoined {});
    }

    let sent = info
        .funds
        .iter()
        .find(|c| c.denom == pool.denom)
        .map(|c| c.amount)
        .unwrap_or_default();

    if sent != pool.buy_in {
        return Err(ContractError::IncorrectDeposit {
            expected: pool.buy_in,
            denom: pool.denom.clone(),
        });
    }

    pool.participants.push((info.sender.clone(), side));
    POOLS.save(deps.storage, pool_id, &pool)?;

    Ok(Response::new()
        .add_attribute("action", "join_pool")
        .add_attribute("pool_id", pool_id.to_string())
        .add_attribute("participant", info.sender)
        .add_attribute("side", format!("{:?}", side)))
}

fn execute_submit_result(
    deps: DepsMut,
    info: MessageInfo,
    pool_id: u64,
    winner: Side,
) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    if info.sender != config.admin {
        return Err(ContractError::Unauthorized {});
    }

    let mut pool = POOLS
        .load(deps.storage, pool_id)
        .map_err(|_| ContractError::PoolNotFound {})?;
    if pool.status == PoolStatus::Settled {
        return Err(ContractError::AlreadySettled {});
    }

    pool.winner = Some(winner);
    pool.status = PoolStatus::Locked;
    POOLS.save(deps.storage, pool_id, &pool)?;

    Ok(Response::new()
        .add_attribute("action", "submit_result")
        .add_attribute("pool_id", pool_id.to_string())
        .add_attribute("winner", format!("{:?}", winner)))
}

/// No house rake: the whole pot is split evenly across everyone who picked
/// the winning side. If nobody did, everyone gets their stake back instead of
/// the pot disappearing.
fn execute_settle_pool(deps: DepsMut, pool_id: u64) -> Result<Response, ContractError> {
    let mut pool = POOLS
        .load(deps.storage, pool_id)
        .map_err(|_| ContractError::PoolNotFound {})?;

    if pool.status == PoolStatus::Settled {
        return Err(ContractError::AlreadySettled {});
    }
    let winner = pool.winner.ok_or(ContractError::TooEarly {})?;

    let winners: Vec<Addr> = pool
        .participants
        .iter()
        .filter(|(_, side)| *side == winner)
        .map(|(addr, _)| addr.clone())
        .collect();

    let total_pot = pool.buy_in * Uint128::from(pool.participants.len() as u128);
    pool.status = PoolStatus::Settled;

    if winners.is_empty() {
        // Nobody picked the winning side (e.g. an upset draw nobody called) —
        // refund everyone rather than let the pot vanish into the contract.
        let msgs: Vec<BankMsg> = pool
            .participants
            .iter()
            .map(|(addr, _)| BankMsg::Send {
                to_address: addr.to_string(),
                amount: vec![Coin {
                    denom: pool.denom.clone(),
                    amount: pool.buy_in,
                }],
            })
            .collect();
        POOLS.save(deps.storage, pool_id, &pool)?;
        return Ok(Response::new()
            .add_messages(msgs)
            .add_attribute("action", "settle_pool_no_winners_refund")
            .add_attribute("pool_id", pool_id.to_string()));
    }

    let winner_count = Uint128::from(winners.len() as u128);
    let share = total_pot / winner_count;
    let remainder = total_pot - (share * winner_count);

    let mut msgs: Vec<BankMsg> = winners
        .iter()
        .map(|addr| BankMsg::Send {
            to_address: addr.to_string(),
            amount: vec![Coin {
                denom: pool.denom.clone(),
                amount: share,
            }],
        })
        .collect();

    // Integer-division dust goes to the first winner so nothing gets stuck.
    if !remainder.is_zero() {
        if let Some(first) = winners.first() {
            msgs.push(BankMsg::Send {
                to_address: first.to_string(),
                amount: vec![Coin {
                    denom: pool.denom.clone(),
                    amount: remainder,
                }],
            });
        }
    }

    POOLS.save(deps.storage, pool_id, &pool)?;

    Ok(Response::new()
        .add_messages(msgs)
        .add_attribute("action", "settle_pool")
        .add_attribute("pool_id", pool_id.to_string())
        .add_attribute("winners", winners.len().to_string())
        .add_attribute("payout_per_winner", share.to_string()))
}

fn execute_cancel_pool(
    deps: DepsMut,
    info: MessageInfo,
    pool_id: u64,
) -> Result<Response, ContractError> {
    let config = CONFIG.load(deps.storage)?;
    let mut pool = POOLS
        .load(deps.storage, pool_id)
        .map_err(|_| ContractError::PoolNotFound {})?;

    if info.sender != pool.creator && info.sender != config.admin {
        return Err(ContractError::Unauthorized {});
    }
    if pool.status == PoolStatus::Settled {
        return Err(ContractError::AlreadySettled {});
    }

    pool.status = PoolStatus::Cancelled;

    let msgs: Vec<BankMsg> = pool
        .participants
        .iter()
        .map(|(addr, _)| BankMsg::Send {
            to_address: addr.to_string(),
            amount: vec![Coin {
                denom: pool.denom.clone(),
                amount: pool.buy_in,
            }],
        })
        .collect();

    POOLS.save(deps.storage, pool_id, &pool)?;

    Ok(Response::new()
        .add_messages(msgs)
        .add_attribute("action", "cancel_pool")
        .add_attribute("pool_id", pool_id.to_string()))
}

fn execute_claim_refund(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    pool_id: u64,
) -> Result<Response, ContractError> {
    let mut pool = POOLS
        .load(deps.storage, pool_id)
        .map_err(|_| ContractError::PoolNotFound {})?;

    if pool.status == PoolStatus::Settled {
        return Err(ContractError::AlreadySettled {});
    }
    if env.block.time < pool.refund_deadline {
        return Err(ContractError::TooEarly {});
    }

    let idx = pool
        .participants
        .iter()
        .position(|(addr, _)| addr == &info.sender)
        .ok_or(ContractError::Unauthorized {})?;
    pool.participants.remove(idx);
    POOLS.save(deps.storage, pool_id, &pool)?;

    Ok(Response::new()
        .add_message(BankMsg::Send {
            to_address: info.sender.to_string(),
            amount: vec![Coin {
                denom: pool.denom.clone(),
                amount: pool.buy_in,
            }],
        })
        .add_attribute("action", "claim_refund")
        .add_attribute("pool_id", pool_id.to_string())
        .add_attribute("claimer", info.sender))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::GetPool { pool_id } => to_json_binary(&POOLS.load(deps.storage, pool_id)?),
        QueryMsg::ListPools {} => {
            let pools: StdResult<Vec<Pool>> = POOLS
                .range(deps.storage, None, None, Order::Ascending)
                .map(|item| item.map(|(_, p)| p))
                .collect();
            to_json_binary(&pools?)
        }
        QueryMsg::GetConfig {} => to_json_binary(&CONFIG.load(deps.storage)?),
    }
}
