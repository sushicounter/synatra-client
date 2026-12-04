//! Full-IDL offline/unsigned admin, manager, and oracle instruction builders.
//!
//! Mirrors `synatra-client/admin` in JS and `synatra_client.admin` in Python.
//! Never holds keys or signs; emits unsigned [`Instruction`] structs for multisig
//! proposals, operator tooling, or localnet/devnet tests.

use crate::{
    associated_token_address, build_instruction, claim_address_for, global_address_for, key,
    pool_address_for, ArgValue, ClaimRecord, ClientConfig, Error, IdlSurface, Instruction, Pool,
    Pubkey, NATIVE_SOL_MINT,
};

/// Parameters for building a `create_pool` instruction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CreatePoolParams {
    pub pool_id: u64,
    pub manager: Pubkey,
    pub oracle: Pubkey,
    pub stake_token: Pubkey,
    pub receipt_token: Pubkey,
    pub stake_rate: u64,
    pub unstake_rate: u64,
    pub receipt_max_supply: u64,
    pub nonce: u64,
}

pub fn initialize_with_config(
    signer: &Pubkey,
    admin: &Pubkey,
    count: u64,
    allow_public_pool_creation: bool,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "initialize",
        &[
            ("signer", *signer),
            ("global", global_address_for(&config.program_id)),
        ],
        &[
            ("admin", ArgValue::Pubkey(*admin)),
            ("count", ArgValue::U64(count)),
            (
                "allow_public_pool_creation",
                ArgValue::Bool(allow_public_pool_creation),
            ),
        ],
        config,
        IdlSurface::Admin,
    )
}

pub fn initialize(
    signer: &Pubkey,
    admin: &Pubkey,
    count: u64,
    allow_public_pool_creation: bool,
) -> Result<Instruction, Error> {
    initialize_with_config(
        signer,
        admin,
        count,
        allow_public_pool_creation,
        &ClientConfig::deployed(),
    )
}

pub fn create_pool_with_config(
    signer: &Pubkey,
    params: &CreatePoolParams,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "create_pool",
        &[
            ("signer", *signer),
            ("global", global_address_for(&config.program_id)),
            ("pool", pool_address_for(&config.program_id, params.pool_id)),
            ("receipt_token", params.receipt_token),
        ],
        &[
            ("manager", ArgValue::Pubkey(params.manager)),
            ("oracle", ArgValue::Pubkey(params.oracle)),
            ("stake_token", ArgValue::Pubkey(params.stake_token)),
            ("stake_rate", ArgValue::U64(params.stake_rate)),
            ("unstake_rate", ArgValue::U64(params.unstake_rate)),
            (
                "receipt_max_supply",
                ArgValue::U64(params.receipt_max_supply),
            ),
            ("nonce", ArgValue::U64(params.nonce)),
        ],
        config,
        IdlSurface::Admin,
    )
}

pub fn create_pool(signer: &Pubkey, params: &CreatePoolParams) -> Result<Instruction, Error> {
    create_pool_with_config(signer, params, &ClientConfig::deployed())
}

pub fn set_rates_with_config(
    signer: &Pubkey,
    pool_id: u64,
    stake_rate: u64,
    unstake_rate: u64,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "set_rates",
        &[
            ("signer", *signer),
            ("pool", pool_address_for(&config.program_id, pool_id)),
        ],
        &[
            ("stake_rate", ArgValue::U64(stake_rate)),
            ("unstake_rate", ArgValue::U64(unstake_rate)),
        ],
        config,
        IdlSurface::Admin,
    )
}

pub fn set_rates(
    signer: &Pubkey,
    pool_id: u64,
    stake_rate: u64,
    unstake_rate: u64,
) -> Result<Instruction, Error> {
    set_rates_with_config(
        signer,
        pool_id,
        stake_rate,
        unstake_rate,
        &ClientConfig::deployed(),
    )
}

pub fn update_limit_with_config(
    manager: &Pubkey,
    pool_id: u64,
    new_limit: u64,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "update_limit",
        &[
            ("manager", *manager),
            ("pool", pool_address_for(&config.program_id, pool_id)),
        ],
        &[("new_limit", ArgValue::U64(new_limit))],
        config,
        IdlSurface::Admin,
    )
}

pub fn update_limit(manager: &Pubkey, pool_id: u64, new_limit: u64) -> Result<Instruction, Error> {
    update_limit_with_config(manager, pool_id, new_limit, &ClientConfig::deployed())
}

pub fn fulfill_sol_with_config(
    signer: &Pubkey,
    pool_id: u64,
    nonce: u64,
    claimer: &Pubkey,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "fulfill_sol",
        &[
            ("signer", *signer),
            ("pool", pool_address_for(&config.program_id, pool_id)),
            (
                "claim_record",
                claim_address_for(&config.program_id, pool_id, nonce),
            ),
            ("claimer", *claimer),
        ],
        &[],
        config,
        IdlSurface::Admin,
    )
}

pub fn fulfill_sol(
    signer: &Pubkey,
    pool_id: u64,
    nonce: u64,
    claimer: &Pubkey,
) -> Result<Instruction, Error> {
    fulfill_sol_with_config(signer, pool_id, nonce, claimer, &ClientConfig::deployed())
}

pub fn fulfill_token_with_config(
    signer: &Pubkey,
    pool_id: u64,
    nonce: u64,
    stake_token: &Pubkey,
    claimer: &Pubkey,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "fulfill_token",
        &[
            ("signer", *signer),
            ("pool", pool_address_for(&config.program_id, pool_id)),
            (
                "claim_record",
                claim_address_for(&config.program_id, pool_id, nonce),
            ),
            ("stake_token", *stake_token),
            ("claimer", *claimer),
            (
                "fulfiller_stake_ata",
                associated_token_address(signer, stake_token),
            ),
            (
                "claimer_stake_ata",
                associated_token_address(claimer, stake_token),
            ),
        ],
        &[],
        config,
        IdlSurface::Admin,
    )
}

pub fn fulfill_token(
    signer: &Pubkey,
    pool_id: u64,
    nonce: u64,
    stake_token: &Pubkey,
    claimer: &Pubkey,
) -> Result<Instruction, Error> {
    fulfill_token_with_config(
        signer,
        pool_id,
        nonce,
        stake_token,
        claimer,
        &ClientConfig::deployed(),
    )
}

pub fn fulfill_with_config(
    signer: &Pubkey,
    pool: &Pool,
    claim_record: &ClaimRecord,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if pool.stake_token == key(NATIVE_SOL_MINT) {
        fulfill_sol_with_config(
            signer,
            pool.id,
            claim_record.nonce,
            &claim_record.claimer,
            config,
        )
    } else {
        fulfill_token_with_config(
            signer,
            pool.id,
            claim_record.nonce,
            &pool.stake_token,
            &claim_record.claimer,
            config,
        )
    }
}

pub fn fulfill(
    signer: &Pubkey,
    pool: &Pool,
    claim_record: &ClaimRecord,
) -> Result<Instruction, Error> {
    fulfill_with_config(signer, pool, claim_record, &ClientConfig::deployed())
}

pub fn withdraw_sol_with_config(
    manager: &Pubkey,
    pool_id: u64,
    amount: u64,
    destination: &Pubkey,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if amount == 0 {
        return Err(Error::ZeroAmount);
    }
    build_instruction(
        "withdraw_sol",
        &[
            ("manager", *manager),
            ("pool", pool_address_for(&config.program_id, pool_id)),
            ("destination", *destination),
        ],
        &[("amount", ArgValue::U64(amount))],
        config,
        IdlSurface::Admin,
    )
}

pub fn withdraw_sol(
    manager: &Pubkey,
    pool_id: u64,
    amount: u64,
    destination: &Pubkey,
) -> Result<Instruction, Error> {
    withdraw_sol_with_config(
        manager,
        pool_id,
        amount,
        destination,
        &ClientConfig::deployed(),
    )
}

pub fn withdraw_token_with_config(
    manager: &Pubkey,
    pool_id: u64,
    amount: u64,
    token_mint: &Pubkey,
    destination: &Pubkey,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if amount == 0 {
        return Err(Error::ZeroAmount);
    }
    let pool = pool_address_for(&config.program_id, pool_id);
    build_instruction(
        "withdraw_token",
        &[
            ("manager", *manager),
            ("pool", pool),
            ("token", *token_mint),
            ("destination", *destination),
            ("pool_ata", associated_token_address(&pool, token_mint)),
            (
                "destination_ata",
                associated_token_address(destination, token_mint),
            ),
        ],
        &[("amount", ArgValue::U64(amount))],
        config,
        IdlSurface::Admin,
    )
}

pub fn withdraw_token(
    manager: &Pubkey,
    pool_id: u64,
    amount: u64,
    token_mint: &Pubkey,
    destination: &Pubkey,
) -> Result<Instruction, Error> {
    withdraw_token_with_config(
        manager,
        pool_id,
        amount,
        token_mint,
        destination,
        &ClientConfig::deployed(),
    )
}

pub fn withdraw_with_config(
    manager: &Pubkey,
    pool: &Pool,
    amount: u64,
    destination: &Pubkey,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if pool.stake_token == key(NATIVE_SOL_MINT) {
        withdraw_sol_with_config(manager, pool.id, amount, destination, config)
    } else {
        withdraw_token_with_config(
            manager,
            pool.id,
            amount,
            &pool.stake_token,
            destination,
            config,
        )
    }
}

pub fn withdraw(
    manager: &Pubkey,
    pool: &Pool,
    amount: u64,
    destination: &Pubkey,
) -> Result<Instruction, Error> {
    withdraw_with_config(
        manager,
        pool,
        amount,
        destination,
        &ClientConfig::deployed(),
    )
}

/// Build an unsigned `update_config` instruction (`IdlTarget::Latest` only).
pub fn update_config_with_config(
    signer: &Pubkey,
    new_admin: Option<Pubkey>,
    allow_public_pool_creation: Option<bool>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "update_config",
        &[
            ("signer", *signer),
            ("global", global_address_for(&config.program_id)),
        ],
        &[
            ("new_admin", ArgValue::OptionPubkey(new_admin)),
            (
                "allow_public_pool_creation",
                ArgValue::OptionBool(allow_public_pool_creation),
            ),
        ],
        config,
        IdlSurface::Admin,
    )
}

/// Build an unsigned `update_config` instruction targeting `IdlTarget::Latest`.
pub fn update_config(
    signer: &Pubkey,
    new_admin: Option<Pubkey>,
    allow_public_pool_creation: Option<bool>,
) -> Result<Instruction, Error> {
    update_config_with_config(
        signer,
        new_admin,
        allow_public_pool_creation,
        &ClientConfig::latest(),
    )
}

/// Build an unsigned `update_pool_roles` instruction (`IdlTarget::Latest` only).
pub fn update_pool_roles_with_config(
    signer: &Pubkey,
    pool_id: u64,
    new_manager: Option<Pubkey>,
    new_oracle: Option<Pubkey>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    build_instruction(
        "update_pool_roles",
        &[
            ("signer", *signer),
            ("global", global_address_for(&config.program_id)),
            ("pool", pool_address_for(&config.program_id, pool_id)),
        ],
        &[
            ("new_manager", ArgValue::OptionPubkey(new_manager)),
            ("new_oracle", ArgValue::OptionPubkey(new_oracle)),
        ],
        config,
        IdlSurface::Admin,
    )
}

/// Build an unsigned `update_pool_roles` instruction targeting `IdlTarget::Latest`.
pub fn update_pool_roles(
    signer: &Pubkey,
    pool_id: u64,
    new_manager: Option<Pubkey>,
    new_oracle: Option<Pubkey>,
) -> Result<Instruction, Error> {
    update_pool_roles_with_config(
        signer,
        pool_id,
        new_manager,
        new_oracle,
        &ClientConfig::latest(),
    )
}
