use cosmwasm_std::{StdError, Uint128};
use thiserror::Error;

#[derive(Error, Debug)]
pub enum ContractError {
    #[error("{0}")]
    Std(#[from] StdError),

    #[error("Unauthorized")]
    Unauthorized {},

    #[error("Pool not found")]
    PoolNotFound {},

    #[error("Pool is not open for joining (already started, locked, or cancelled)")]
    PoolNotOpen {},

    #[error("Incorrect deposit: expected exactly {expected}{denom}")]
    IncorrectDeposit { expected: Uint128, denom: String },

    #[error("Pool already settled")]
    AlreadySettled {},

    #[error("Too early: result not yet submitted or refund deadline not reached")]
    TooEarly {},

    #[error("You already joined this pool")]
    AlreadyJoined {},
}
