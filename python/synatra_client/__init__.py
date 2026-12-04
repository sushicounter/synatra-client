"""Python client for the Synatra staking program on Solana.

Public surface (top-level `synatra_client`): derives program addresses, builds public instructions
(`stake_sol`, `stake_token`, `unstake`), previews fixed-point rates, and decodes accounts (`Pool`,
`ClaimRecord`, `Global`).

Admin surface (`synatra_client.admin`): full-IDL offline/unsigned admin instruction builders
(`initialize`, `create_pool`, `set_rates`, `update_limit`, `fulfill_*`, `withdraw_*`, and
`latest`-only `update_config` / `update_pool_roles`).

Offline and dependency-free: it does not talk to an RPC node or sign. All amounts are integers in
base units.
"""

from .client import (
    ASSOCIATED_TOKEN_PROGRAM_ID,
    DEFAULT_PROGRAM_ID,
    IDL,
    IDL_SURFACES,
    IDL_TARGETS,
    NATIVE_SOL_MINT,
    PROGRAM_ID,
    RATE_SCALE,
    SYSTEM_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    AccountMeta,
    Instruction,
    Pubkey,
    claim_address,
    create_program_address,
    decode_account,
    find_program_address,
    get_associated_token_address,
    global_address,
    is_on_curve,
    pool_address,
    preview_stake,
    preview_unstake,
    resolve_idl,
    stake_instruction,
    stake_sol_instruction,
    stake_token_instruction,
    unstake_instruction,
)

__all__ = [
    'ASSOCIATED_TOKEN_PROGRAM_ID',
    'DEFAULT_PROGRAM_ID',
    'IDL',
    'IDL_SURFACES',
    'IDL_TARGETS',
    'NATIVE_SOL_MINT',
    'PROGRAM_ID',
    'RATE_SCALE',
    'SYSTEM_PROGRAM_ID',
    'TOKEN_PROGRAM_ID',
    'AccountMeta',
    'Instruction',
    'Pubkey',
    'claim_address',
    'create_program_address',
    'decode_account',
    'find_program_address',
    'get_associated_token_address',
    'global_address',
    'is_on_curve',
    'pool_address',
    'preview_stake',
    'preview_unstake',
    'resolve_idl',
    'stake_instruction',
    'stake_sol_instruction',
    'stake_token_instruction',
    'unstake_instruction',
]
