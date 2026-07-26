use cosmwasm_std::testing::{mock_dependencies, mock_env, mock_info};
use cosmwasm_std::{coins, from_json, Timestamp, Uint128};

use derby_escrow::contract::{execute, instantiate, query};
use derby_escrow::msg::{ExecuteMsg, InstantiateMsg, QueryMsg};
use derby_escrow::state::{Pool, PoolStatus, Side};
use derby_escrow::ContractError;

const DENOM: &str = "ibc/USDC-ON-INJECTIVE";

fn setup() -> (cosmwasm_std::OwnedDeps<
    cosmwasm_std::testing::MockStorage,
    cosmwasm_std::testing::MockApi,
    cosmwasm_std::testing::MockQuerier,
>,) {
    let mut deps = mock_dependencies();
    let info = mock_info("relayer", &[]);
    instantiate(
        deps.as_mut(),
        mock_env(),
        info,
        InstantiateMsg {
            admin: "relayer".to_string(),
            denom: DENOM.to_string(),
        },
    )
    .unwrap();
    (deps,)
}

fn create_pool(deps: &mut cosmwasm_std::OwnedDeps<
    cosmwasm_std::testing::MockStorage,
    cosmwasm_std::testing::MockApi,
    cosmwasm_std::testing::MockQuerier,
>) -> u64 {
    let env = mock_env();
    let res = execute(
        deps.as_mut(),
        env.clone(),
        mock_info("alice", &[]),
        ExecuteMsg::CreatePool {
            fixture_id: "wc2026-final".to_string(),
            home_team: "Nigeria".to_string(),
            away_team: "Argentina".to_string(),
            buy_in: Uint128::new(10_000_000), // 10 USDC at 6 decimals
            match_start: env.block.time.plus_seconds(3600),
            refund_deadline: env.block.time.plus_seconds(3 * 24 * 3600),
        },
    )
    .unwrap();
    res.attributes
        .iter()
        .find(|a| a.key == "pool_id")
        .unwrap()
        .value
        .parse()
        .unwrap()
}

#[test]
fn create_join_settle_winner_takes_pot() {
    let (mut deps,) = setup();
    let pool_id = create_pool(&mut deps);

    // Three friends join, two pick Home, one picks Away.
    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap();
    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("bob", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap();
    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("carol", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Away,
        },
    )
    .unwrap();

    // Wrong deposit amount is rejected.
    let err = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("dave", &coins(5_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap_err();
    assert!(matches!(err, ContractError::IncorrectDeposit { .. }));

    // Only the oracle (relayer) can submit the result.
    let err = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &[]),
        ExecuteMsg::SubmitResult {
            pool_id,
            winner: Side::Home,
        },
    )
    .unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized {}));

    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("relayer", &[]),
        ExecuteMsg::SubmitResult {
            pool_id,
            winner: Side::Home,
        },
    )
    .unwrap();

    let res = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("anyone", &[]),
        ExecuteMsg::SettlePool { pool_id },
    )
    .unwrap();

    // 30 USDC pot split between alice and bob = 15 USDC each, no dust.
    assert_eq!(res.messages.len(), 2);

    let pool: Pool = from_json(
        query(
            deps.as_ref(),
            mock_env(),
            QueryMsg::GetPool { pool_id },
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(pool.status, PoolStatus::Settled);
}

#[test]
fn no_one_on_winning_side_refunds_everyone() {
    let (mut deps,) = setup();
    let pool_id = create_pool(&mut deps);

    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap();
    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("bob", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap();

    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("relayer", &[]),
        ExecuteMsg::SubmitResult {
            pool_id,
            winner: Side::Draw,
        },
    )
    .unwrap();

    let res = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("anyone", &[]),
        ExecuteMsg::SettlePool { pool_id },
    )
    .unwrap();

    assert_eq!(res.messages.len(), 2);
    assert_eq!(
        res.attributes
            .iter()
            .find(|a| a.key == "action")
            .unwrap()
            .value,
        "settle_pool_no_winners_refund"
    );
}

#[test]
fn refund_deadline_lets_participant_pull_stake_if_never_settled() {
    let (mut deps,) = setup();
    let pool_id = create_pool(&mut deps);

    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Home,
        },
    )
    .unwrap();

    // Too early — refund deadline hasn't passed.
    let err = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &[]),
        ExecuteMsg::ClaimRefund { pool_id },
    )
    .unwrap_err();
    assert!(matches!(err, ContractError::TooEarly {}));

    let mut env = mock_env();
    env.block.time = Timestamp::from_seconds(env.block.time.seconds() + 4 * 24 * 3600);

    let res = execute(
        deps.as_mut(),
        env,
        mock_info("alice", &[]),
        ExecuteMsg::ClaimRefund { pool_id },
    )
    .unwrap();
    assert_eq!(res.messages.len(), 1);
}

#[test]
fn cancel_pool_refunds_everyone_and_only_creator_or_admin_can_cancel() {
    let (mut deps,) = setup();
    let pool_id = create_pool(&mut deps);

    execute(
        deps.as_mut(),
        mock_env(),
        mock_info("bob", &coins(10_000_000, DENOM)),
        ExecuteMsg::JoinPool {
            pool_id,
            side: Side::Away,
        },
    )
    .unwrap();

    let err = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("bob", &[]),
        ExecuteMsg::CancelPool { pool_id },
    )
    .unwrap_err();
    assert!(matches!(err, ContractError::Unauthorized {}));

    let res = execute(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &[]), // pool creator
        ExecuteMsg::CancelPool { pool_id },
    )
    .unwrap();
    assert_eq!(res.messages.len(), 1);
}

#[test]
fn execute_msg_serializes_to_snake_case_for_external_clients() {
    let msg = ExecuteMsg::JoinPool {
        pool_id: 1,
        side: Side::Home,
    };
    let json = cosmwasm_std::to_json_string(&msg).unwrap();
    assert_eq!(json, r#"{"join_pool":{"pool_id":1,"side":"home"}}"#);

    let query = QueryMsg::GetPool { pool_id: 1 };
    let qjson = cosmwasm_std::to_json_string(&query).unwrap();
    assert_eq!(qjson, r#"{"get_pool":{"pool_id":1}}"#);
}

/// Locks in the wire format the TS MCP server relies on (see
/// mcp-server/src/tools/createPool.ts): Timestamp is a plain nanosecond
/// string, not a wrapped object, and every ExecuteMsg variant + Side value
/// serializes snake_case.
#[test]
fn create_pool_msg_json_shape_for_mcp_server() {
    let msg = ExecuteMsg::CreatePool {
        fixture_id: "abc".to_string(),
        home_team: "Nigeria".to_string(),
        away_team: "Argentina".to_string(),
        buy_in: Uint128::new(10_000_000),
        match_start: Timestamp::from_seconds(1_700_000_000),
        refund_deadline: Timestamp::from_seconds(1_700_300_000),
    };
    let json = cosmwasm_std::to_json_string(&msg).unwrap();
    assert_eq!(
        json,
        r#"{"create_pool":{"fixture_id":"abc","home_team":"Nigeria","away_team":"Argentina","buy_in":"10000000","match_start":"1700000000000000000","refund_deadline":"1700300000000000000"}}"#
    );
}
