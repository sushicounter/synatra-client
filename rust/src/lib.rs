//! Rust client for the Synatra staking program on Solana.
//!
//! Public surface (crate root): derives program addresses, builds public instructions
//! (`stake_sol`, `stake_token`, `unstake`, `stake`), previews fixed-point rates (`RATE_SCALE`),
//! and decodes accounts (`Pool`, `ClaimRecord`, `Global`).
//!
//! Admin surface ([`admin`]): full-IDL offline/unsigned instruction builders (`initialize`,
//! `create_pool`, `set_rates`, `update_limit`, `fulfill_*`, `withdraw_*`, and `latest`-only
//! `update_config` / `update_pool_roles`).
//!
//! Everything comes from the canonical cluster-agnostic IDL pipeline
//! (`idl/{deployed,deployed-public,latest,latest-public}.json`): discriminators, account order
//! and flags, fixed program addresses, and account layouts.
//!
//! Offline: it does not talk to an RPC node or sign. Fetch account data and send transactions
//! with the Solana crates of your choice; `Pubkey::to_bytes` and the `AccountMeta` fields map
//! one to one onto `solana-program`'s types. All amounts are integers in base units.

pub mod admin;

use std::collections::BTreeMap;
use std::fmt;
use std::sync::OnceLock;

use curve25519_dalek::edwards::CompressedEdwardsY;
use serde_json::Value;
use sha2::{Digest, Sha256};

/// Legacy bundled public IDL (with mainnet address), kept for backwards compatibility.
pub const IDL_JSON: &str = include_str!("../synatra-idl.json");

/// Canonical cluster-agnostic full deployed mainnet IDL.
pub const IDL_DEPLOYED_JSON: &str = include_str!("../idl/deployed.json");
/// Canonical cluster-agnostic reduced public deployed mainnet IDL.
pub const IDL_DEPLOYED_PUBLIC_JSON: &str = include_str!("../idl/deployed-public.json");
/// Canonical cluster-agnostic full latest (`main`) IDL.
pub const IDL_LATEST_JSON: &str = include_str!("../idl/latest.json");
/// Canonical cluster-agnostic reduced public latest (`main`) IDL.
pub const IDL_LATEST_PUBLIC_JSON: &str = include_str!("../idl/latest-public.json");

/// Default mainnet `synthetic_staking_2` program address.
pub const DEFAULT_PROGRAM_ID: &str = "synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur";

/// The sentinel mint which marks a pool that takes native SOL.
pub const NATIVE_SOL_MINT: &str = "So11111111111111111111111111111111111111111";

/// Fixed-point rate denominator (`100_000`).
pub const RATE_SCALE: u64 = 100_000;

/// Program IDL release target.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdlTarget {
    /// Deployed mainnet program IDL (default).
    Deployed,
    /// Undeployed `main` program IDL (devnet / staging / next release).
    Latest,
}

impl fmt::Display for IdlTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            IdlTarget::Deployed => f.write_str("deployed"),
            IdlTarget::Latest => f.write_str("latest"),
        }
    }
}

/// Client IDL surface.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdlSurface {
    /// Reduced customer-facing public IDL (`stake_sol`, `stake_token`, `unstake`).
    Public,
    /// Full admin/manager/oracle IDL.
    Admin,
}

/// Configuration for cluster-agnostic PDA derivation and instruction building.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClientConfig {
    pub program_id: Pubkey,
    pub idl_target: IdlTarget,
}

impl Default for ClientConfig {
    fn default() -> Self {
        Self::deployed()
    }
}

impl ClientConfig {
    pub fn new(program_id: Pubkey, idl_target: IdlTarget) -> Self {
        Self {
            program_id,
            idl_target,
        }
    }

    pub fn deployed() -> Self {
        Self {
            program_id: program_id(),
            idl_target: IdlTarget::Deployed,
        }
    }

    pub fn latest() -> Self {
        Self {
            program_id: program_id(),
            idl_target: IdlTarget::Latest,
        }
    }

    pub fn with_program_id(mut self, program_id: Pubkey) -> Self {
        self.program_id = program_id;
        self
    }

    pub fn with_idl_target(mut self, idl_target: IdlTarget) -> Self {
        self.idl_target = idl_target;
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    InvalidPubkey(String),
    OnCurve,
    NoBump,
    SeedTooLong,
    ZeroAmount,
    ZeroRate,
    WrongDiscriminator(String),
    TooShort(String),
    UnknownAccount(String),
    UnsupportedInstruction { name: String, target: IdlTarget },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::InvalidPubkey(s) => write!(f, "invalid public key {s}"),
            Error::OnCurve => write!(f, "address is on the curve"),
            Error::NoBump => write!(f, "no viable bump seed"),
            Error::SeedTooLong => write!(f, "a seed is at most 32 bytes"),
            Error::ZeroAmount => write!(f, "amount must be positive"),
            Error::ZeroRate => write!(f, "rate must be positive"),
            Error::WrongDiscriminator(n) => write!(f, "not a {n} account"),
            Error::TooShort(n) => write!(f, "{n} account data is too short"),
            Error::UnknownAccount(n) => write!(f, "unknown account type {n}"),
            Error::UnsupportedInstruction { name, target } => write!(
                f,
                "instruction \"{name}\" is not available on IDL target \"{target}\"; use IdlTarget::Latest"
            ),
        }
    }
}

impl std::error::Error for Error {}

/// A 32-byte Solana public key.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Pubkey(pub [u8; 32]);

impl Pubkey {
    pub fn to_bytes(&self) -> [u8; 32] {
        self.0
    }

    pub fn from_slice(bytes: &[u8]) -> Result<Self, Error> {
        let raw: [u8; 32] = bytes
            .try_into()
            .map_err(|_| Error::InvalidPubkey(format!("of {} bytes", bytes.len())))?;
        Ok(Pubkey(raw))
    }

    /// True if the bytes decompress to an Ed25519 point.
    pub fn is_on_curve(&self) -> bool {
        CompressedEdwardsY(self.0).decompress().is_some()
    }
}

impl std::str::FromStr for Pubkey {
    type Err = Error;

    fn from_str(s: &str) -> Result<Self, Error> {
        let raw = bs58::decode(s)
            .into_vec()
            .map_err(|_| Error::InvalidPubkey(s.to_string()))?;
        Pubkey::from_slice(&raw).map_err(|_| Error::InvalidPubkey(s.to_string()))
    }
}

impl fmt::Display for Pubkey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&bs58::encode(self.0).into_string())
    }
}

impl fmt::Debug for Pubkey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Pubkey({self})")
    }
}

pub(crate) fn key(s: &str) -> Pubkey {
    s.parse().expect("the IDL holds valid addresses")
}

/// The parsed legacy bundled public IDL (`synatra-idl.json`).
pub fn idl() -> &'static Value {
    static IDL: OnceLock<Value> = OnceLock::new();
    IDL.get_or_init(|| serde_json::from_str(IDL_JSON).expect("the bundled IDL is valid JSON"))
}

/// Return the parsed canonical cluster-agnostic IDL for a given target and surface.
pub fn idl_for(target: IdlTarget, surface: IdlSurface) -> &'static Value {
    match (target, surface) {
        (IdlTarget::Deployed, IdlSurface::Public) => {
            static V: OnceLock<Value> = OnceLock::new();
            V.get_or_init(|| serde_json::from_str(IDL_DEPLOYED_PUBLIC_JSON).expect("valid JSON"))
        }
        (IdlTarget::Deployed, IdlSurface::Admin) => {
            static V: OnceLock<Value> = OnceLock::new();
            V.get_or_init(|| serde_json::from_str(IDL_DEPLOYED_JSON).expect("valid JSON"))
        }
        (IdlTarget::Latest, IdlSurface::Public) => {
            static V: OnceLock<Value> = OnceLock::new();
            V.get_or_init(|| serde_json::from_str(IDL_LATEST_PUBLIC_JSON).expect("valid JSON"))
        }
        (IdlTarget::Latest, IdlSurface::Admin) => {
            static V: OnceLock<Value> = OnceLock::new();
            V.get_or_init(|| serde_json::from_str(IDL_LATEST_JSON).expect("valid JSON"))
        }
    }
}

fn fixed_address(name: &str) -> Pubkey {
    idl_for(IdlTarget::Deployed, IdlSurface::Admin)["instructions"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|ix| ix["accounts"].as_array().into_iter().flatten())
        .find(|a| a["name"] == name && a["address"].is_string())
        .map(|a| key(a["address"].as_str().unwrap()))
        .expect("the IDL names this program")
}

/// Default mainnet program id (`synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur`).
pub fn program_id() -> Pubkey {
    key(DEFAULT_PROGRAM_ID)
}

pub fn token_program_id() -> Pubkey {
    fixed_address("token_program")
}

pub fn associated_token_program_id() -> Pubkey {
    fixed_address("associated_token_program")
}

pub fn system_program_id() -> Pubkey {
    fixed_address("system_program")
}

pub fn create_program_address(seeds: &[&[u8]], program: &Pubkey) -> Result<Pubkey, Error> {
    let mut hasher = Sha256::new();
    for seed in seeds {
        if seed.len() > 32 {
            return Err(Error::SeedTooLong);
        }
        hasher.update(seed);
    }
    hasher.update(program.0);
    hasher.update(b"ProgramDerivedAddress");
    let address = Pubkey(hasher.finalize().into());
    if address.is_on_curve() {
        return Err(Error::OnCurve);
    }
    Ok(address)
}

/// Returns (address, bump) for the first bump from 255 down that is off the curve.
pub fn find_program_address(seeds: &[&[u8]], program: &Pubkey) -> Result<(Pubkey, u8), Error> {
    for bump in (0..=255u8).rev() {
        let bump_seed = [bump];
        let mut all = seeds.to_vec();
        all.push(&bump_seed);
        match create_program_address(&all, program) {
            Ok(address) => return Ok((address, bump)),
            Err(Error::OnCurve) => continue,
            Err(e) => return Err(e),
        }
    }
    Err(Error::NoBump)
}

fn seed_pda(seed: &str, program: &Pubkey) -> Pubkey {
    find_program_address(&[seed.as_bytes()], program)
        .expect("short seeds always find a bump")
        .0
}

pub fn global_address_for(program: &Pubkey) -> Pubkey {
    seed_pda("global", program)
}

pub fn global_address() -> Pubkey {
    global_address_for(&program_id())
}

pub fn pool_address_for(program: &Pubkey, pool_id: u64) -> Pubkey {
    seed_pda(&format!("pool-{pool_id}"), program)
}

pub fn pool_address(pool_id: u64) -> Pubkey {
    pool_address_for(&program_id(), pool_id)
}

/// The claim record an unstake creates; `nonce` is the pool's nonce before the unstake.
pub fn claim_address_for(program: &Pubkey, pool_id: u64, nonce: u64) -> Pubkey {
    seed_pda(&format!("claim-{pool_id}-{nonce}"), program)
}

/// The claim record an unstake creates; `nonce` is the pool's nonce before the unstake.
pub fn claim_address(pool_id: u64, nonce: u64) -> Pubkey {
    claim_address_for(&program_id(), pool_id, nonce)
}

pub fn associated_token_address(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    let seeds: [&[u8]; 3] = [&owner.0, &token_program_id().0, &mint.0];
    find_program_address(&seeds, &associated_token_program_id())
        .expect("ATA seeds always find a bump")
        .0
}

/// Preview minted receipt token base units using exact on-chain integer math:
/// `floor(amount * RATE_SCALE / stake_rate)`.
pub fn preview_stake(amount: u64, stake_rate: u64) -> Result<u64, Error> {
    if amount == 0 {
        return Err(Error::ZeroAmount);
    }
    if stake_rate == 0 {
        return Err(Error::ZeroRate);
    }
    let out = (amount as u128 * RATE_SCALE as u128) / stake_rate as u128;
    Ok(u64::try_from(out).expect("preview_stake result fits u64 when stake_rate >= 1"))
}

/// Preview underlying base units owed for an unstake using exact on-chain integer math:
/// `floor(receipt_amount * unstake_rate / RATE_SCALE)`.
pub fn preview_unstake(receipt_amount: u64, unstake_rate: u64) -> Result<u64, Error> {
    if receipt_amount == 0 {
        return Err(Error::ZeroAmount);
    }
    if unstake_rate == 0 {
        return Err(Error::ZeroRate);
    }
    let out = (receipt_amount as u128 * unstake_rate as u128) / RATE_SCALE as u128;
    Ok(u64::try_from(out).expect("preview_unstake result fits u64"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountMeta {
    pub pubkey: Pubkey,
    pub is_signer: bool,
    pub is_writable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Instruction {
    pub program_id: Pubkey,
    pub accounts: Vec<AccountMeta>,
    pub data: Vec<u8>,
}

pub(crate) fn bytes_of(v: &Value) -> Vec<u8> {
    v.as_array()
        .expect("an IDL byte array")
        .iter()
        .map(|b| b.as_u64().expect("an IDL byte") as u8)
        .collect()
}

pub(crate) enum ArgValue {
    U64(u64),
    Pubkey(Pubkey),
    Bool(bool),
    OptionPubkey(Option<Pubkey>),
    OptionBool(Option<bool>),
}

fn encode_arg(buf: &mut Vec<u8>, value: &ArgValue) {
    match value {
        ArgValue::U64(v) => buf.extend_from_slice(&v.to_le_bytes()),
        ArgValue::Pubkey(pk) => buf.extend_from_slice(&pk.0),
        ArgValue::Bool(b) => buf.push(u8::from(*b)),
        ArgValue::OptionPubkey(None) => buf.push(0),
        ArgValue::OptionPubkey(Some(pk)) => {
            buf.push(1);
            buf.extend_from_slice(&pk.0);
        }
        ArgValue::OptionBool(None) => buf.push(0),
        ArgValue::OptionBool(Some(b)) => {
            buf.push(1);
            buf.push(u8::from(*b));
        }
    }
}

pub(crate) fn build_instruction(
    name: &str,
    accounts: &[(&str, Pubkey)],
    args: &[(&str, ArgValue)],
    config: &ClientConfig,
    surface: IdlSurface,
) -> Result<Instruction, Error> {
    let idl = idl_for(config.idl_target, surface);
    let ix = idl["instructions"]
        .as_array()
        .and_then(|all| all.iter().find(|ix| ix["name"] == name))
        .ok_or_else(|| Error::UnsupportedInstruction {
            name: name.to_string(),
            target: config.idl_target,
        })?;
    let metas = ix["accounts"]
        .as_array()
        .expect("instruction accounts")
        .iter()
        .map(|a| {
            let n = a["name"].as_str().expect("an account name");
            let pubkey = match a["address"].as_str() {
                Some(address) => key(address),
                None => accounts
                    .iter()
                    .find(|(k, _)| *k == n)
                    .map(|(_, v)| *v)
                    .unwrap_or_else(|| panic!("no account given for {n}")),
            };
            AccountMeta {
                pubkey,
                is_signer: a["signer"].as_bool().unwrap_or(false),
                is_writable: a["writable"].as_bool().unwrap_or(false),
            }
        })
        .collect();
    let mut data = bytes_of(&ix["discriminator"]);
    if let Some(idl_args) = ix["args"].as_array() {
        for arg in idl_args {
            let arg_name = arg["name"].as_str().expect("arg name");
            let (_, val) = args
                .iter()
                .find(|(k, _)| *k == arg_name)
                .unwrap_or_else(|| panic!("no arg given for {arg_name}"));
            encode_arg(&mut data, val);
        }
    }
    Ok(Instruction {
        program_id: config.program_id,
        accounts: metas,
        data,
    })
}

/// Stake `amount` lamports into a SOL pool with explicit config and optional separate fee payer.
pub fn stake_sol_with_config(
    user: &Pubkey,
    pool_id: u64,
    receipt_mint: &Pubkey,
    amount: u64,
    payer: Option<&Pubkey>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if amount == 0 {
        return Err(Error::ZeroAmount);
    }
    let fee_payer = payer.copied().unwrap_or(*user);
    build_instruction(
        "stake_sol",
        &[
            ("signer", *user),
            ("payer", fee_payer),
            ("pool", pool_address_for(&config.program_id, pool_id)),
            ("receipt_token", *receipt_mint),
            (
                "user_receipt_ata",
                associated_token_address(user, receipt_mint),
            ),
        ],
        &[("amount", ArgValue::U64(amount))],
        config,
        IdlSurface::Public,
    )
}

/// Stake `amount` lamports into a SOL pool; mints the pool's receipt token to `user`.
pub fn stake_sol(
    user: &Pubkey,
    pool_id: u64,
    receipt_mint: &Pubkey,
    amount: u64,
) -> Result<Instruction, Error> {
    stake_sol_with_config(
        user,
        pool_id,
        receipt_mint,
        amount,
        None,
        &ClientConfig::deployed(),
    )
}

/// Stake `amount` base units of an SPL token with explicit config and optional separate fee payer.
pub fn stake_token_with_config(
    user: &Pubkey,
    pool_id: u64,
    stake_mint: &Pubkey,
    receipt_mint: &Pubkey,
    amount: u64,
    payer: Option<&Pubkey>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if amount == 0 {
        return Err(Error::ZeroAmount);
    }
    let fee_payer = payer.copied().unwrap_or(*user);
    let pool = pool_address_for(&config.program_id, pool_id);
    build_instruction(
        "stake_token",
        &[
            ("signer", *user),
            ("payer", fee_payer),
            ("pool", pool),
            ("stake_token", *stake_mint),
            ("receipt_token", *receipt_mint),
            ("user_stake_ata", associated_token_address(user, stake_mint)),
            (
                "user_receipt_ata",
                associated_token_address(user, receipt_mint),
            ),
            (
                "pool_stake_ata",
                associated_token_address(&pool, stake_mint),
            ),
        ],
        &[("amount", ArgValue::U64(amount))],
        config,
        IdlSurface::Public,
    )
}

/// Stake `amount` base units of an SPL token (USDC, BTC, ETH, HYPE, ZEC, etc.) into its pool.
pub fn stake_token(
    user: &Pubkey,
    pool_id: u64,
    stake_mint: &Pubkey,
    receipt_mint: &Pubkey,
    amount: u64,
) -> Result<Instruction, Error> {
    stake_token_with_config(
        user,
        pool_id,
        stake_mint,
        receipt_mint,
        amount,
        None,
        &ClientConfig::deployed(),
    )
}

/// Burn `receipt_amount` receipt tokens and open a claim with explicit config and optional payer.
pub fn unstake_with_config(
    user: &Pubkey,
    pool_id: u64,
    receipt_mint: &Pubkey,
    nonce: u64,
    receipt_amount: u64,
    payer: Option<&Pubkey>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if receipt_amount == 0 {
        return Err(Error::ZeroAmount);
    }
    let fee_payer = payer.copied().unwrap_or(*user);
    build_instruction(
        "unstake",
        &[
            ("signer", *user),
            ("payer", fee_payer),
            ("pool", pool_address_for(&config.program_id, pool_id)),
            ("receipt_token", *receipt_mint),
            (
                "user_receipt_ata",
                associated_token_address(user, receipt_mint),
            ),
            (
                "claim_record",
                claim_address_for(&config.program_id, pool_id, nonce),
            ),
        ],
        &[("receipt_amount", ArgValue::U64(receipt_amount))],
        config,
        IdlSurface::Public,
    )
}

/// Burn `receipt_amount` receipt tokens and open a claim; `nonce` is the pool's nonce now.
pub fn unstake(
    user: &Pubkey,
    pool_id: u64,
    receipt_mint: &Pubkey,
    nonce: u64,
    receipt_amount: u64,
) -> Result<Instruction, Error> {
    unstake_with_config(
        user,
        pool_id,
        receipt_mint,
        nonce,
        receipt_amount,
        None,
        &ClientConfig::deployed(),
    )
}

/// Stake into a decoded pool with explicit config and optional separate fee payer.
pub fn stake_with_config(
    pool: &Pool,
    user: &Pubkey,
    amount: u64,
    payer: Option<&Pubkey>,
    config: &ClientConfig,
) -> Result<Instruction, Error> {
    if pool.stake_token == key(NATIVE_SOL_MINT) {
        stake_sol_with_config(user, pool.id, &pool.receipt_token, amount, payer, config)
    } else {
        stake_token_with_config(
            user,
            pool.id,
            &pool.stake_token,
            &pool.receipt_token,
            amount,
            payer,
            config,
        )
    }
}

/// Stake into a decoded pool, choosing `stake_sol` or `stake_token` like the JS client.
pub fn stake(pool: &Pool, user: &Pubkey, amount: u64) -> Result<Instruction, Error> {
    stake_with_config(pool, user, amount, None, &ClientConfig::deployed())
}

/// A decoded account field.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Field {
    U64(u64),
    Pubkey(Pubkey),
    Bool(bool),
}

/// Decode an account's raw data using a specific IDL target and surface.
pub fn decode_account_for(
    name: &str,
    data: &[u8],
    target: IdlTarget,
    surface: IdlSurface,
) -> Result<BTreeMap<String, Field>, Error> {
    let idl = idl_for(target, surface);
    let discriminator = idl["accounts"]
        .as_array()
        .and_then(|all| all.iter().find(|a| a["name"] == name))
        .map(|a| bytes_of(&a["discriminator"]))
        .ok_or_else(|| Error::UnknownAccount(name.to_string()))?;
    let fields = idl["types"]
        .as_array()
        .and_then(|all| all.iter().find(|t| t["name"] == name))
        .and_then(|t| t["type"]["fields"].as_array())
        .ok_or_else(|| Error::UnknownAccount(name.to_string()))?;
    if data.len() < 8 || data[..8] != discriminator[..] {
        return Err(Error::WrongDiscriminator(name.to_string()));
    }
    let mut out = BTreeMap::new();
    let mut offset = 8;
    for field in fields {
        let kind = field["type"].as_str().unwrap_or("");
        let size = match kind {
            "u64" => 8,
            "pubkey" => 32,
            "bool" => 1,
            other => panic!("unsupported IDL type {other}"),
        };
        let chunk = data
            .get(offset..offset + size)
            .ok_or_else(|| Error::TooShort(name.to_string()))?;
        let value = match kind {
            "u64" => Field::U64(u64::from_le_bytes(chunk.try_into().unwrap())),
            "pubkey" => Field::Pubkey(Pubkey::from_slice(chunk)?),
            _ => Field::Bool(chunk[0] != 0),
        };
        out.insert(field["name"].as_str().unwrap().to_string(), value);
        offset += size;
    }
    Ok(out)
}

/// Decode a `Pool`, `ClaimRecord`, or `Global` account's raw data into its IDL fields.
pub fn decode_account(name: &str, data: &[u8]) -> Result<BTreeMap<String, Field>, Error> {
    decode_account_for(name, data, IdlTarget::Deployed, IdlSurface::Admin)
}

/// Global protocol configuration account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Global {
    pub admin: Pubkey,
    pub count: u64,
    pub allow_public_pool_creation: bool,
}

/// A Synatra pool account. Rates are integers scaled by 100000 (`RATE_SCALE`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pool {
    pub id: u64,
    pub manager: Pubkey,
    pub oracle: Pubkey,
    pub stake_token: Pubkey,
    pub receipt_token: Pubkey,
    pub stake_rate: u64,
    pub unstake_rate: u64,
    pub receipt_max_supply: u64,
    pub nonce: u64,
}

/// A claim opened by an unstake; `fulfilled` means it has been paid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaimRecord {
    pub pool_id: u64,
    pub claimer: Pubkey,
    pub nonce: u64,
    pub receipt_amount: u64,
    pub unstake_rate: u64,
    pub fulfilled: bool,
}

fn u64_of(m: &BTreeMap<String, Field>, k: &str) -> u64 {
    match m.get(k) {
        Some(Field::U64(v)) => *v,
        _ => panic!("the IDL account has u64 field {k}"),
    }
}

fn key_of(m: &BTreeMap<String, Field>, k: &str) -> Pubkey {
    match m.get(k) {
        Some(Field::Pubkey(v)) => *v,
        _ => panic!("the IDL account has pubkey field {k}"),
    }
}

impl Global {
    pub fn decode(data: &[u8]) -> Result<Self, Error> {
        let m = decode_account_for("Global", data, IdlTarget::Deployed, IdlSurface::Admin)?;
        Ok(Global {
            admin: key_of(&m, "admin"),
            count: u64_of(&m, "count"),
            allow_public_pool_creation: matches!(
                m.get("allow_public_pool_creation"),
                Some(Field::Bool(true))
            ),
        })
    }
}

impl Pool {
    pub fn decode(data: &[u8]) -> Result<Self, Error> {
        let m = decode_account_for("Pool", data, IdlTarget::Deployed, IdlSurface::Public)?;
        Ok(Pool {
            id: u64_of(&m, "id"),
            manager: key_of(&m, "manager"),
            oracle: key_of(&m, "oracle"),
            stake_token: key_of(&m, "stake_token"),
            receipt_token: key_of(&m, "receipt_token"),
            stake_rate: u64_of(&m, "stake_rate"),
            unstake_rate: u64_of(&m, "unstake_rate"),
            receipt_max_supply: u64_of(&m, "receipt_max_supply"),
            nonce: u64_of(&m, "nonce"),
        })
    }
}

impl ClaimRecord {
    pub fn decode(data: &[u8]) -> Result<Self, Error> {
        let m = decode_account_for("ClaimRecord", data, IdlTarget::Deployed, IdlSurface::Public)?;
        Ok(ClaimRecord {
            pool_id: u64_of(&m, "pool_id"),
            claimer: key_of(&m, "claimer"),
            nonce: u64_of(&m, "nonce"),
            receipt_amount: u64_of(&m, "receipt_amount"),
            unstake_rate: u64_of(&m, "unstake_rate"),
            fulfilled: matches!(m.get("fulfilled"), Some(Field::Bool(true))),
        })
    }
}
