# synatra-client (Python)

An offline Python client for the Synatra staking program on Solana, built on the same cluster-agnostic
IDL pipeline (`idl/{deployed,deployed-public,latest,latest-public}.json`) as the JS/TS and Rust SDKs
in this repo. Standard library only, Python 3.9 or newer.

It separates the **public** customer surface (`synatra_client`) from the full-IDL **admin** surface
(`synatra_client.admin`), mirroring `synatra-client` and `synatra-client/admin` in JS. It never
touches private keys, never signs, and does not call an RPC node: fetch account data and send
transactions with the Solana library of your choice (for example `solders` or `solana-py`).

All amounts are integers in base units. Rates are integers scaled by `RATE_SCALE = 100_000`. Live
pools (`0–5`: `ySOL`, `yUSD`, `yBTC`, `yETH`, `yHYPE`, `yZEC`) should be discovered dynamically from
`GET https://api.synatra.xyz/pools` or on-chain `Global.count`.

## Public Surface (`synatra_client`)

```python
import synatra_client as sc

user = sc.Pubkey('<your wallet address>')

# Discover pools dynamically; pool_address / claim_address accept optional program_id overrides.
pool_key = sc.pool_address(1)
pool = sc.decode_account('Pool', pool_account_data)  # raw bytes fetched from your RPC

expected_receipt = sc.preview_stake(1_000_000, pool['stake_rate'])
ix = sc.stake_instruction(pool, user, 1_000_000)
ix = sc.unstake_instruction(user, 1, pool['receipt_token'], pool['nonce'], expected_receipt)
# ix.program_id, ix.accounts (AccountMeta: pubkey, is_signer, is_writable) and ix.data
# map directly onto solders.instruction.Instruction.
```

Target undeployed `main` builds or devnet with `idl_target='latest'` and `program_id=...`:

```python
devnet_program = sc.Pubkey('G2HTbxYa9XpiZviwnjtTrPCpfRxT8c6L9BvvJFo59ESx')
ix = sc.unstake_instruction(
    user,
    0,
    pool['receipt_token'],
    pool['nonce'],
    1_000_000_000,
    idl_target='latest',
    program_id=devnet_program,
)
```

## Admin Surface (`synatra_client.admin`)

Zero-private-key unsigned instruction builders for multisig / operator tooling:

```python
from synatra_client import admin as sc_admin

ix = sc_admin.set_rates_instruction(manager_pubkey, pool_id=0, stake_rate=105_000, unstake_rate=104_500)
ix = sc_admin.fulfill_instruction(fulfiller_pubkey, pool, claim_record)
ix = sc_admin.withdraw_instruction(manager_pubkey, pool, 1_000_000, destination_pubkey)

# Undeployed `main` instructions require idl_target='latest':
ix = sc_admin.update_pool_roles_instruction(admin_pubkey, pool_id=0, new_oracle=new_oracle_pubkey, idl_target='latest')
```

An unstake does not pay out at once: it opens a claim record (`sc.claim_address(pool_id, nonce)`)
that the protocol later fulfills.

## Testing

Tests compare every address, public/admin instruction (`deployed` & `latest`), and decoded account
(`Pool`, `ClaimRecord`, `Global`) against vectors produced by the JS/Anchor stack (`../test/vectors.json`):

```bash
cd python && python3 -m unittest discover -s tests
```

Not yet published to PyPI.
