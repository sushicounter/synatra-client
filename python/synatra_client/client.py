"""Addresses, instructions, rate math, and account decoding for the Synatra program, from its IDLs."""

import copy
import hashlib
import json
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional, Sequence, Tuple, Union

_PKG_DIR = Path(__file__).parent
_IDL_DIR = _PKG_DIR / 'idl'

IDL = json.loads((_PKG_DIR / 'synatra-idl.json').read_text())

_IDL_MATRIX: Dict[str, Dict[str, dict]] = {
    'deployed': {
        'public': json.loads((_IDL_DIR / 'deployed-public.json').read_text()),
        'admin': json.loads((_IDL_DIR / 'deployed.json').read_text()),
    },
    'latest': {
        'public': json.loads((_IDL_DIR / 'latest-public.json').read_text()),
        'admin': json.loads((_IDL_DIR / 'latest.json').read_text()),
    },
}

IDL_TARGETS = ('deployed', 'latest')
IDL_SURFACES = ('public', 'admin')
RATE_SCALE = 100_000

_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
_INDEX = {c: i for i, c in enumerate(_ALPHABET)}


def b58encode(data: bytes) -> str:
    n = int.from_bytes(data, 'big')
    out = ''
    while n:
        n, r = divmod(n, 58)
        out = _ALPHABET[r] + out
    pad = len(data) - len(data.lstrip(b'\0'))
    return '1' * pad + out


def b58decode(text: str) -> bytes:
    n = 0
    for c in text:
        if c not in _INDEX:
            raise ValueError(f'invalid base58 character {c!r}')
        n = n * 58 + _INDEX[c]
    pad = len(text) - len(text.lstrip('1'))
    body = n.to_bytes((n.bit_length() + 7) // 8, 'big') if n else b''
    return b'\0' * pad + body


class Pubkey:
    """A 32-byte Solana public key. Build it from base58 text or raw bytes."""

    __slots__ = ('_bytes',)

    def __init__(self, value: Union['Pubkey', str, bytes, bytearray]):
        if isinstance(value, Pubkey):
            raw = value._bytes
        elif isinstance(value, str):
            raw = b58decode(value)
        else:
            raw = bytes(value)
        if len(raw) != 32:
            raise ValueError('a public key is 32 bytes')
        self._bytes = raw

    def __bytes__(self) -> bytes:
        return self._bytes

    def __str__(self) -> str:
        return b58encode(self._bytes)

    def __repr__(self) -> str:
        return f'Pubkey({str(self)!r})'

    def __eq__(self, other: object) -> bool:
        return isinstance(other, Pubkey) and self._bytes == other._bytes

    def __hash__(self) -> int:
        return hash(self._bytes)


def _as_pubkey(value: Union[Pubkey, str, bytes, bytearray]) -> Pubkey:
    return value if isinstance(value, Pubkey) else Pubkey(value)


DEFAULT_PROGRAM_ID = Pubkey('synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur')
PROGRAM_ID = DEFAULT_PROGRAM_ID
NATIVE_SOL_MINT = Pubkey('So11111111111111111111111111111111111111111')

_FIXED = {
    a['name']: Pubkey(a['address'])
    for group in _IDL_MATRIX.values()
    for idl in group.values()
    for ix in idl['instructions']
    for a in ix['accounts']
    if 'address' in a
}
ASSOCIATED_TOKEN_PROGRAM_ID = _FIXED['associated_token_program']
TOKEN_PROGRAM_ID = _FIXED['token_program']
SYSTEM_PROGRAM_ID = _FIXED['system_program']


def resolve_idl(
    target: str = 'deployed',
    surface: str = 'public',
    program_id: Optional[Union[Pubkey, str]] = None,
) -> dict:
    """Resolve a cluster-agnostic IDL artifact for a target release and client surface."""
    group = _IDL_MATRIX.get(target)
    if group is None:
        raise ValueError(f'Invalid IDL target "{target}". Expected "deployed" or "latest".')
    base = group.get(surface)
    if base is None:
        raise ValueError(f'Invalid IDL surface "{surface}". Expected "public" or "admin".')
    resolved = copy.deepcopy(base)
    resolved['address'] = str(_as_pubkey(program_id) if program_id is not None else DEFAULT_PROGRAM_ID)
    return resolved


# Ed25519 field prime and curve constant d, for the off-curve check that PDAs need.
_P = 2**255 - 19
_D = (-121665 * pow(121666, _P - 2, _P)) % _P


def is_on_curve(key: bytes) -> bool:
    """True if the 32 bytes decompress to an Ed25519 point (as curve25519-dalek decides)."""
    y = int.from_bytes(key, 'little') & ((1 << 255) - 1)
    y2 = y * y % _P
    u = (y2 - 1) % _P
    v = (_D * y2 + 1) % _P
    if v == 0:
        return u == 0
    x2 = u * pow(v, _P - 2, _P) % _P
    return x2 == 0 or pow(x2, (_P - 1) // 2, _P) == 1


def create_program_address(seeds: Sequence[bytes], program_id: Pubkey = PROGRAM_ID) -> Pubkey:
    program = _as_pubkey(program_id)
    h = hashlib.sha256()
    for seed in seeds:
        if len(seed) > 32:
            raise ValueError('a seed is at most 32 bytes')
        h.update(seed)
    h.update(bytes(program))
    h.update(b'ProgramDerivedAddress')
    digest = h.digest()
    if is_on_curve(digest):
        raise ValueError('address is on the curve')
    return Pubkey(digest)


def find_program_address(
    seeds: Sequence[bytes], program_id: Pubkey = PROGRAM_ID
) -> Tuple[Pubkey, int]:
    """Return (address, bump) for the first bump from 255 down that is off the curve."""
    program = _as_pubkey(program_id)
    for bump in range(255, -1, -1):
        try:
            return create_program_address([*seeds, bytes([bump])], program), bump
        except ValueError:
            continue
    raise ValueError('no viable bump seed')


def _seed_pda(seed: str, program_id: Pubkey = PROGRAM_ID) -> Pubkey:
    return find_program_address([seed.encode()], program_id)[0]


def global_address(program_id: Pubkey = PROGRAM_ID) -> Pubkey:
    return _seed_pda('global', program_id)


def pool_address(pool_id: int, program_id: Pubkey = PROGRAM_ID) -> Pubkey:
    return _seed_pda(f'pool-{_uint(pool_id)}', program_id)


def claim_address(pool_id: int, nonce: int, program_id: Pubkey = PROGRAM_ID) -> Pubkey:
    """The claim record an unstake creates; `nonce` is the pool's nonce before the unstake."""
    return _seed_pda(f'claim-{_uint(pool_id)}-{_uint(nonce)}', program_id)


def get_associated_token_address(owner: Pubkey, mint: Pubkey) -> Pubkey:
    seeds = [bytes(_as_pubkey(owner)), bytes(TOKEN_PROGRAM_ID), bytes(_as_pubkey(mint))]
    return find_program_address(seeds, ASSOCIATED_TOKEN_PROGRAM_ID)[0]


@dataclass(frozen=True)
class AccountMeta:
    pubkey: Pubkey
    is_signer: bool
    is_writable: bool


@dataclass(frozen=True)
class Instruction:
    program_id: Pubkey
    accounts: list
    data: bytes


_U64_MAX = 2**64 - 1


def _uint(value: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or value < 0 or value > _U64_MAX:
        raise ValueError('expected an integer from 0 to 2^64 - 1')
    return value


def _amount(value: int) -> int:
    if _uint(value) == 0:
        raise ValueError('amount must be positive')
    return value


def _bool(value: bool) -> bool:
    if not isinstance(value, bool):
        raise ValueError('expected a bool')
    return value


def preview_stake(amount: int, stake_rate: int) -> int:
    """Preview minted receipt base units using on-chain integer math: amount * 100000 // stake_rate."""
    return (_amount(amount) * RATE_SCALE) // _amount(stake_rate)


def preview_unstake(receipt_amount: int, unstake_rate: int) -> int:
    """Preview owed underlying base units using on-chain integer math: receipt_amount * unstake_rate // 100000."""
    return (_amount(receipt_amount) * _amount(unstake_rate)) // RATE_SCALE


def _encode_arg(kind: Any, value: Any) -> bytes:
    if kind == 'u64':
        return struct.pack('<Q', _uint(value))
    if kind == 'pubkey':
        return bytes(_as_pubkey(value))
    if kind == 'bool':
        return b'\x01' if _bool(value) else b'\x00'
    if isinstance(kind, dict) and 'option' in kind:
        if value is None:
            return b'\x00'
        return b'\x01' + _encode_arg(kind['option'], value)
    raise ValueError(f'unsupported IDL arg type {kind!r}')


def _get_idl(target: str, surface: str) -> dict:
    group = _IDL_MATRIX.get(target)
    if group is None:
        raise ValueError(f'Invalid IDL target "{target}". Expected "deployed" or "latest".')
    idl = group.get(surface)
    if idl is None:
        raise ValueError(f'Invalid IDL surface "{surface}". Expected "public" or "admin".')
    return idl


def _build_instruction(
    name: str,
    accounts: Dict[str, Pubkey],
    args: Dict[str, Any],
    *,
    idl_target: str = 'deployed',
    surface: str = 'public',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    idl = _get_idl(idl_target, surface)
    ix = next((item for item in idl['instructions'] if item['name'] == name), None)
    if ix is None:
        raise ValueError(
            f'Instruction "{name}" is not available on IDL target "{idl_target}" (surface "{surface}"). '
            'Pass idl_target="latest" to target undeployed main instructions.'
        )
    metas = [
        AccountMeta(
            Pubkey(a['address']) if 'address' in a else _as_pubkey(accounts[a['name']]),
            bool(a.get('signer')),
            bool(a.get('writable')),
        )
        for a in ix['accounts']
    ]
    data = bytearray(ix['discriminator'])
    for arg in ix['args']:
        arg_name = arg['name']
        if arg_name not in args:
            raise ValueError(f'missing argument {arg_name!r} for instruction {name!r}')
        data.extend(_encode_arg(arg['type'], args[arg_name]))
    return Instruction(_as_pubkey(program_id), metas, bytes(data))


def stake_sol_instruction(
    user: Pubkey,
    pool_id: int,
    receipt_mint: Pubkey,
    amount: int,
    *,
    payer: Optional[Pubkey] = None,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Stake `amount` lamports into a SOL pool; mints the pool's receipt token to `user`."""
    signer = _as_pubkey(user)
    fee_payer = _as_pubkey(payer) if payer is not None else signer
    receipt = _as_pubkey(receipt_mint)
    return _build_instruction(
        'stake_sol',
        {
            'signer': signer,
            'payer': fee_payer,
            'pool': pool_address(pool_id, program_id),
            'receipt_token': receipt,
            'user_receipt_ata': get_associated_token_address(signer, receipt),
        },
        {'amount': _amount(amount)},
        idl_target=idl_target,
        surface='public',
        program_id=program_id,
    )


def stake_token_instruction(
    user: Pubkey,
    pool_id: int,
    stake_mint: Pubkey,
    receipt_mint: Pubkey,
    amount: int,
    *,
    payer: Optional[Pubkey] = None,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Stake `amount` base units of an SPL token (USDC, BTC, ETH, HYPE, ZEC, etc.) into its pool."""
    signer = _as_pubkey(user)
    fee_payer = _as_pubkey(payer) if payer is not None else signer
    stake_token = _as_pubkey(stake_mint)
    receipt = _as_pubkey(receipt_mint)
    pool = pool_address(pool_id, program_id)
    return _build_instruction(
        'stake_token',
        {
            'signer': signer,
            'payer': fee_payer,
            'pool': pool,
            'stake_token': stake_token,
            'receipt_token': receipt,
            'user_stake_ata': get_associated_token_address(signer, stake_token),
            'user_receipt_ata': get_associated_token_address(signer, receipt),
            'pool_stake_ata': get_associated_token_address(pool, stake_token),
        },
        {'amount': _amount(amount)},
        idl_target=idl_target,
        surface='public',
        program_id=program_id,
    )


def unstake_instruction(
    user: Pubkey,
    pool_id: int,
    receipt_mint: Pubkey,
    nonce: int,
    receipt_amount: int,
    *,
    payer: Optional[Pubkey] = None,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Burn `receipt_amount` receipt tokens and open a claim; `nonce` is the pool's nonce now."""
    signer = _as_pubkey(user)
    fee_payer = _as_pubkey(payer) if payer is not None else signer
    receipt = _as_pubkey(receipt_mint)
    return _build_instruction(
        'unstake',
        {
            'signer': signer,
            'payer': fee_payer,
            'pool': pool_address(pool_id, program_id),
            'receipt_token': receipt,
            'user_receipt_ata': get_associated_token_address(signer, receipt),
            'claim_record': claim_address(pool_id, nonce, program_id),
        },
        {'receipt_amount': _amount(receipt_amount)},
        idl_target=idl_target,
        surface='public',
        program_id=program_id,
    )


def stake_instruction(
    pool: dict,
    user: Pubkey,
    amount: int,
    *,
    payer: Optional[Pubkey] = None,
    idl_target: str = 'deployed',
    program_id: Pubkey = PROGRAM_ID,
) -> Instruction:
    """Stake into a decoded Pool account, picking stake_sol or stake_token as the JS client does."""
    if _as_pubkey(pool['stake_token']) == NATIVE_SOL_MINT:
        return stake_sol_instruction(
            user,
            pool['id'],
            pool['receipt_token'],
            amount,
            payer=payer,
            idl_target=idl_target,
            program_id=program_id,
        )
    return stake_token_instruction(
        user,
        pool['id'],
        pool['stake_token'],
        pool['receipt_token'],
        amount,
        payer=payer,
        idl_target=idl_target,
        program_id=program_id,
    )


_SIZES = {'u64': 8, 'pubkey': 32, 'bool': 1}


def decode_account(
    name: str,
    data: bytes,
    *,
    idl_target: str = 'deployed',
    surface: Optional[str] = None,
) -> dict:
    """Decode a Pool, ClaimRecord, or Global account's raw data; keys are the IDL's snake_case names."""
    surfaces = (surface,) if surface is not None else ('public', 'admin')
    account_def = None
    type_def = None
    for s in surfaces:
        idl = _get_idl(idl_target, s)
        acc = next((a for a in idl['accounts'] if a['name'] == name), None)
        typ = next((t for t in idl['types'] if t['name'] == name), None)
        if acc is not None and typ is not None:
            account_def, type_def = acc, typ
            break
    if account_def is None or type_def is None:
        raise ValueError(f'unknown account type {name!r}')

    discriminator = bytes(account_def['discriminator'])
    if data[:8] != discriminator:
        raise ValueError(f'not a {name} account')
    out, offset = {}, 8
    for field in type_def['type']['fields']:
        kind = field['type']
        size = _SIZES.get(kind)
        if size is None:
            raise ValueError(f'unsupported IDL type {kind!r}')
        if offset + size > len(data):
            raise ValueError(f'{name} account data is too short')
        chunk = data[offset : offset + size]
        if kind == 'u64':
            out[field['name']] = struct.unpack('<Q', chunk)[0]
        elif kind == 'pubkey':
            out[field['name']] = Pubkey(chunk)
        else:
            out[field['name']] = chunk[0] != 0
        offset += size
    return out
