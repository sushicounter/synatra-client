"""Full-IDL offline admin/manager/oracle instruction builders for the Synatra staking program.

Mirrors `synatra-client/admin` in JS: builds unsigned instructions with zero private keys
using `idl/deployed.json` (default) or `idl/latest.json` (for undeployed `main` instructions
such as `update_config` and `update_pool_roles`).
"""

from typing import Optional, Union

from .client import (
    NATIVE_SOL_MINT,
    PROGRAM_ID,
    Instruction,
    Pubkey,
    _amount,
    _as_pubkey,
    _bool,
    _build_instruction,
    _uint,
    claim_address,
    decode_account,
    get_associated_token_address,
    global_address,
    pool_address,
)


def decode_global(data: bytes, *, idl_target: str = 'deployed') -> dict:
    """Decode a Global account's raw bytes."""
    return decode_account('Global', data, idl_target=idl_target, surface='admin')


def initialize_instruction(
    signer: Union[Pubkey, str],
    admin: Union[Pubkey, str],
    count: int,
    allow_public_pool_creation: bool = False,
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `initialize` instruction."""
    return _build_instruction(
        'initialize',
        {
            'signer': _as_pubkey(signer),
            'global': global_address(program_id),
        },
        {
            'admin': _as_pubkey(admin),
            'count': _uint(count),
            'allow_public_pool_creation': _bool(allow_public_pool_creation),
        },
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def create_pool_instruction(
    signer: Union[Pubkey, str],
    pool_id: int,
    manager: Union[Pubkey, str],
    oracle: Union[Pubkey, str],
    stake_token: Union[Pubkey, str],
    receipt_token: Union[Pubkey, str],
    stake_rate: int,
    unstake_rate: int,
    receipt_max_supply: int,
    nonce: int = 0,
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `create_pool` instruction."""
    return _build_instruction(
        'create_pool',
        {
            'signer': _as_pubkey(signer),
            'global': global_address(program_id),
            'pool': pool_address(pool_id, program_id),
            'receipt_token': _as_pubkey(receipt_token),
        },
        {
            'manager': _as_pubkey(manager),
            'oracle': _as_pubkey(oracle),
            'stake_token': _as_pubkey(stake_token),
            'stake_rate': _uint(stake_rate),
            'unstake_rate': _uint(unstake_rate),
            'receipt_max_supply': _uint(receipt_max_supply),
            'nonce': _uint(nonce),
        },
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def set_rates_instruction(
    signer: Union[Pubkey, str],
    pool_id: int,
    stake_rate: int,
    unstake_rate: int,
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `set_rates` instruction."""
    return _build_instruction(
        'set_rates',
        {
            'signer': _as_pubkey(signer),
            'pool': pool_address(pool_id, program_id),
        },
        {
            'stake_rate': _uint(stake_rate),
            'unstake_rate': _uint(unstake_rate),
        },
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def update_limit_instruction(
    manager: Union[Pubkey, str],
    pool_id: int,
    new_limit: int,
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `update_limit` instruction."""
    return _build_instruction(
        'update_limit',
        {
            'manager': _as_pubkey(manager),
            'pool': pool_address(pool_id, program_id),
        },
        {'new_limit': _uint(new_limit)},
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def fulfill_sol_instruction(
    signer: Union[Pubkey, str],
    pool_id: int,
    nonce: int,
    claimer: Union[Pubkey, str],
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `fulfill_sol` instruction."""
    return _build_instruction(
        'fulfill_sol',
        {
            'signer': _as_pubkey(signer),
            'pool': pool_address(pool_id, program_id),
            'claim_record': claim_address(pool_id, nonce, program_id),
            'claimer': _as_pubkey(claimer),
        },
        {},
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def fulfill_token_instruction(
    signer: Union[Pubkey, str],
    pool_id: int,
    nonce: int,
    stake_token: Union[Pubkey, str],
    claimer: Union[Pubkey, str],
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `fulfill_token` instruction."""
    signer_key = _as_pubkey(signer)
    stake_mint = _as_pubkey(stake_token)
    claimer_key = _as_pubkey(claimer)
    return _build_instruction(
        'fulfill_token',
        {
            'signer': signer_key,
            'pool': pool_address(pool_id, program_id),
            'claim_record': claim_address(pool_id, nonce, program_id),
            'stake_token': stake_mint,
            'claimer': claimer_key,
            'fulfiller_stake_ata': get_associated_token_address(signer_key, stake_mint),
            'claimer_stake_ata': get_associated_token_address(claimer_key, stake_mint),
        },
        {},
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def fulfill_instruction(
    signer: Union[Pubkey, str],
    pool: dict,
    claim_record: dict,
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned fulfill instruction, picking `fulfill_sol` or `fulfill_token`."""
    if _as_pubkey(pool['stake_token']) == NATIVE_SOL_MINT:
        return fulfill_sol_instruction(
            signer,
            pool['id'],
            claim_record['nonce'],
            claim_record['claimer'],
            idl_target=idl_target,
            program_id=program_id,
        )
    return fulfill_token_instruction(
        signer,
        pool['id'],
        claim_record['nonce'],
        pool['stake_token'],
        claim_record['claimer'],
        idl_target=idl_target,
        program_id=program_id,
    )


def withdraw_sol_instruction(
    manager: Union[Pubkey, str],
    pool_id: int,
    amount: int,
    destination: Union[Pubkey, str],
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `withdraw_sol` instruction."""
    return _build_instruction(
        'withdraw_sol',
        {
            'manager': _as_pubkey(manager),
            'pool': pool_address(pool_id, program_id),
            'destination': _as_pubkey(destination),
        },
        {'amount': _amount(amount)},
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def withdraw_token_instruction(
    manager: Union[Pubkey, str],
    pool_id: int,
    amount: int,
    token_mint: Union[Pubkey, str],
    destination: Union[Pubkey, str],
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `withdraw_token` instruction."""
    pool = pool_address(pool_id, program_id)
    token = _as_pubkey(token_mint)
    dest = _as_pubkey(destination)
    return _build_instruction(
        'withdraw_token',
        {
            'manager': _as_pubkey(manager),
            'pool': pool,
            'token': token,
            'destination': dest,
            'pool_ata': get_associated_token_address(pool, token),
            'destination_ata': get_associated_token_address(dest, token),
        },
        {'amount': _amount(amount)},
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def withdraw_instruction(
    manager: Union[Pubkey, str],
    pool: dict,
    amount: int,
    destination: Union[Pubkey, str],
    *,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned withdraw instruction, picking `withdraw_sol` or `withdraw_token`."""
    if _as_pubkey(pool['stake_token']) == NATIVE_SOL_MINT:
        return withdraw_sol_instruction(
            manager,
            pool['id'],
            amount,
            destination,
            idl_target=idl_target,
            program_id=program_id,
        )
    return withdraw_token_instruction(
        manager,
        pool['id'],
        amount,
        pool['stake_token'],
        destination,
        idl_target=idl_target,
        program_id=program_id,
    )


def update_config_instruction(
    signer: Union[Pubkey, str],
    new_admin: Optional[Union[Pubkey, str]] = None,
    allow_public_pool_creation: Optional[bool] = None,
    *,
    idl_target: str = 'latest',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `update_config` instruction (`latest` IDL target only)."""
    return _build_instruction(
        'update_config',
        {
            'signer': _as_pubkey(signer),
            'global': global_address(program_id),
        },
        {
            'new_admin': _as_pubkey(new_admin) if new_admin is not None else None,
            'allow_public_pool_creation': (
                _bool(allow_public_pool_creation) if allow_public_pool_creation is not None else None
            ),
        },
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


def update_pool_roles_instruction(
    signer: Union[Pubkey, str],
    pool_id: int,
    new_manager: Optional[Union[Pubkey, str]] = None,
    new_oracle: Optional[Union[Pubkey, str]] = None,
    *,
    idl_target: str = 'latest',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Build an unsigned `update_pool_roles` instruction (`latest` IDL target only)."""
    return _build_instruction(
        'update_pool_roles',
        {
            'signer': _as_pubkey(signer),
            'global': global_address(program_id),
            'pool': pool_address(pool_id, program_id),
        },
        {
            'new_manager': _as_pubkey(new_manager) if new_manager is not None else None,
            'new_oracle': _as_pubkey(new_oracle) if new_oracle is not None else None,
        },
        idl_target=idl_target,
        surface='admin',
        program_id=program_id,
    )


__all__ = [
    'create_pool_instruction',
    'decode_global',
    'fulfill_instruction',
    'fulfill_sol_instruction',
    'fulfill_token_instruction',
    'initialize_instruction',
    'set_rates_instruction',
    'update_config_instruction',
    'update_limit_instruction',
    'update_pool_roles_instruction',
    'withdraw_instruction',
    'withdraw_sol_instruction',
    'withdraw_token_instruction',
]
