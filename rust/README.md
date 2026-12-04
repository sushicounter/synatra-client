# synatra-client (Rust)

An offline Rust client for the Synatra staking program on Solana, built on the same cluster-agnostic
IDL pipeline (`idl/{deployed,deployed-public,latest,latest-public}.json`) as the JS/TS and Python
SDKs in this repo.

It separates the **public** customer surface (crate root `synatra_client::*`) from the full-IDL
**admin** surface (`synatra_client::admin::*`), mirroring `synatra-client` and `synatra-client/admin`
in JS. It never touches private keys, never signs, and does not talk to an RPC node: fetch account
data and send transactions with the Solana crates of your choice.

All amounts are integers in base units. Rates are integers scaled by `RATE_SCALE` (`100_000`). Live
pools (`0–5`: `ySOL`, `yUSD`, `yBTC`, `yETH`, `yHYPE`, `yZEC`) should be discovered dynamically from
`GET https://api.synatra.xyz/pools` or on-chain `Global.count`.

## Public Surface (`synatra_client`)

```rust
use synatra_client::{pool_address, preview_stake, stake, unstake, Pool, Pubkey};

let user: Pubkey = "<your wallet address>".parse()?;

let pool_key = pool_address(1);
let pool = Pool::decode(&pool_account_data)?; // raw bytes fetched from your RPC

let expected_receipt = preview_stake(1_000_000, pool.stake_rate)?;
let ix = stake(&pool, &user, 1_000_000)?;
let ix = unstake(&user, 1, &pool.receipt_token, pool.nonce, expected_receipt)?;
// ix.program_id, ix.accounts (pubkey, is_signer, is_writable) and ix.data map one to one
// onto solana_program::instruction::Instruction.
```

Target undeployed `main` builds or devnet with `ClientConfig`:

```rust
use synatra_client::{unstake_with_config, ClientConfig, IdlTarget, Pubkey};

let devnet = ClientConfig::new(
    "G2HTbxYa9XpiZviwnjtTrPCpfRxT8c6L9BvvJFo59ESx".parse()?,
    IdlTarget::Latest,
);
let ix = unstake_with_config(&user, 0, &pool.receipt_token, pool.nonce, 1_000_000_000, None, &devnet)?;
```

## Admin Surface (`synatra_client::admin`)

Zero-private-key unsigned instruction builders for multisig / operator tooling:

```rust
use synatra_client::{admin, ClientConfig, Global};

let global = Global::decode(&global_account_data)?;
let ix = admin::set_rates(&manager, 0, 105_000, 104_500)?;
let ix = admin::fulfill(&fulfiller, &pool, &claim_record)?;
let ix = admin::withdraw(&manager, &pool, 1_000_000, &destination)?;

// Undeployed `main` instructions require IdlTarget::Latest:
let ix = admin::update_pool_roles(&admin_pk, 0, None, Some(new_oracle))?;
```

An unstake does not pay out at once: it opens a claim record (`claim_address(pool_id, nonce)`)
that the protocol later fulfills.

## Testing

Tests compare every address, public/admin instruction (`deployed` & `latest`), and decoded account
(`Pool`, `ClaimRecord`, `Global`) against vectors produced by the JS/Anchor stack (`../test/vectors.json`):

```bash
cargo test --manifest-path rust/Cargo.toml
```

`publish = false` in `Cargo.toml` until counter says to publish to crates.io.
