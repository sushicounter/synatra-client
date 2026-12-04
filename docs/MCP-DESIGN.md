# Synatra Client MCP Server — Design Document

Tracking issue: `synatraxyz/client#6`  
Status: Design + local prototype (`mcp/`) for review (no public push, no npm publish)

---

## 1. Goal & Binding Choice

Provide a thin Model Context Protocol (MCP) server so AI agents and integrators can query the Synatra Solana staking protocol (`synthetic_staking_2`) and construct **unsigned** transactions without ever holding, reading, or touching private keys.

### Why JS/TS (`synatra-client` + `synatra-client/api`)

We wrap **one** existing binding: the Node.js ESM SDK (`SynatraClient` + `SynatraApiClient`) rather than Python or Rust:

1. **Live RPC + REST already exist in JS/TS.** `python/` and `rust/` are intentionally offline, zero-RPC codecs. The JS/TS binding already owns `@solana/web3.js`, `@coral-xyz/anchor`, `@solana/spl-token`, Jupiter `zap`, and the zero-dependency `synatra-client/api` REST client.
2. **Single source of truth.** Wrapping `SynatraClient` directly inherits `idl/{deployed,deployed-public,latest,latest-public}.json`, Anchor error tables, PDA derivation, `RATE_SCALE = 100_000` math (`previewStake` / `previewUnstake`), and `types/api.d.ts` generated from `openapi/synatra-api.json`. No duplicate codecs or new language bindings.
3. **Zero extra runtime dependencies.** The MCP server in `mcp/server.js` speaks standard MCP JSON-RPC 2.0 over `stdio` using Node 20+ built-ins only, keeping `synatra-client`'s dependency tree untouched and excluded from the npm tarball (`package.json` `files`).

---

## 2. Pool Coverage (Dynamic, All 6 Live Pools)

Live pools are always discovered dynamically from `GET https://api.synatra.xyz/pools` (with on-chain `Global.count` fallback) — never hardcoded to `[0, 1]`. Current mainnet pools:

| Pool ID | Receipt Token | Base Asset |
| --- | --- | --- |
| `0` | `ySOL` | SOL (native) |
| `1` | `yUSD` | USDC |
| `2` | `yBTC` | BTC (wrapped) |
| `3` | `yETH` | ETH (wrapped) |
| `4` | `yHYPE` | HYPE |
| `5` | `yZEC` | ZEC |

Tools accept either numeric `poolId` (`0`, `1`, `2`, `3`, `4`, `5`, …) or receipt symbol (`ySOL`, `yUSD`, `yBTC`, `yETH`, `yHYPE`, `yZEC`) resolved dynamically against live pool metadata.

---

## 3. Tool Surface & Schemas

The server runs **read-only by default**. Unsigned transaction build & simulation tools are hidden and rejected unless explicitly enabled (`--enable-build` or `SYNATRA_MCP_ENABLE_BUILD=1`).

### 3.1 Read Tools (Enabled by Default)

All read tools are pure queries; none send transactions or require a signer. Every response includes `asOf` (ISO-8601 UTC timestamp) and `source` (`rpc`, `api`, or `rpc+api`).

#### `list_pools`
- **Input:** `{}` (no required fields; additional properties rejected)
- **Output:**
  ```json
  {
    "asOf": "2026-12-03T18:00:00.000Z",
    "source": "api",
    "count": 6,
    "pools": [
      {
        "poolId": 5,
        "symbol": "yZEC",
        "stakeToken": "...",
        "receiptToken": "...",
        "stakeRate": 100000,
        "unstakeRate": 100000,
        "currentSupply": "0",
        "maxSupply": "...",
        "apy": null
      }
    ]
  }
  ```

#### `get_pool`
- **Input:** `{ "pool": <non-negative int | symbol string e.g. "yZEC"> }`
- **Output:** On-chain decoded `Pool` fields (`id`, `manager`, `oracle`, `stakeToken`, `receiptToken`, `stakeRate`, `unstakeRate`, `receiptMaxSupply`, `nonce`), derived `poolAddress`, live `currentSupply`, remaining `capacity`, plus API enrichment when available.

#### `get_rates`
- **Input:**
  ```json
  {
    "pool": 0,
    "stakeAmount": "1000000000",
    "unstakeReceiptAmount": "500000000"
  }
  ```
  (`stakeAmount` and `unstakeReceiptAmount` are optional integer base-unit strings.)
- **Output:** `stakeRate`, `unstakeRate`, `rateScale` (`100000`), decimal ratios, and exact integer previews computed via `previewStake` / `previewUnstake`.

#### `get_user_position`
- **Input:** `{ "wallet": "<base58 Solana pubkey>" }`
- **Output:** For every live pool where the wallet holds a receipt ATA or open claims: `poolId`, `symbol`, `receiptToken`, `receiptAta`, `balance` (base units string), `decimals`, `redeemableUnderlying` (computed at `unstakeRate`), plus open claims summary.

#### `get_pending_claims`
- **Input:** `{ "wallet": "<base58 pubkey>", "pool": <optional poolId | symbol>, "includeFulfilled": <optional boolean, default false> }`
- **Output:** List of claims from `SynatraApiClient` (`getUserClaims` / `getPoolUserClaims`), filtered to `fulfilled === false` by default, with `claimRecordAddress`, `poolId`, `nonce`, `receiptAmount`, `claimAmount`, `unstakeRate`, `fulfilled`.
- **Protocol note on claims:** In `synthetic_staking_2`, unstaking opens a `ClaimRecord` PDA and the protocol fulfills payouts asynchronously (`fulfill_sol` / `fulfill_token` via operator/multisig). End users do **not** submit a separate `claim` instruction. Accordingly, the public MCP exposes `get_pending_claims` rather than a user `claim` builder; operator fulfillment remains on `synatra-client/admin` + Observatory → `synatraxyz/multisig`.

#### `get_pool_config`
- **Input:** `{ "pool": <non-negative int | symbol string> }`
- **Output:** Immutable/governance pool configuration (`programAddress`, `idlTarget`, `globalAddress`, `poolAddress`, `manager`, `oracle`, `stakeToken`, `receiptToken`, `receiptMaxSupply`, `nonce`, plus decoded `Global.count` when readable).

### 3.2 Unsigned Build & Simulate Tools (Opt-In Only: `--enable-build`)

These tools **never** accept private keys, seed phrases, or keypair paths, and **never** sign or broadcast transactions. They return unsigned base64 transactions for handoff to a user wallet adapter or `synatraxyz/multisig`.

#### `build_stake_tx`
- **Input:**
  ```json
  {
    "pool": 0,
    "wallet": "<base58 user pubkey>",
    "payer": "<optional base58 fee payer pubkey>",
    "amount": "1000000000",
    "priorityFeeMicroLamports": 1000,
    "simulate": true
  }
  ```
- **Output:**
  ```json
  {
    "unsigned": true,
    "signed": false,
    "unsignedTransactionBase64": "...",
    "instructionName": "stake_sol",
    "poolId": 0,
    "programAddress": "synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur",
    "idlTarget": "deployed",
    "amount": "1000000000",
    "expectedReceipt": "958580000",
    "blockhash": "...",
    "lastValidBlockHeight": 123456,
    "simulation": { "ok": true, "unitsConsumed": 45000, "logs": [] }
  }
  ```

#### `build_unstake_tx`
- **Input:**
  ```json
  {
    "pool": 1,
    "wallet": "<base58 user pubkey>",
    "payer": "<optional base58 fee payer pubkey>",
    "receiptAmount": "500000000",
    "priorityFeeMicroLamports": 1000,
    "simulate": true
  }
  ```
- **Output:** Same envelope as `build_stake_tx`, plus `claimRecordAddress`, `nonce`, `expectedOwed`, and `payoutNote` reminding agents that payout is asynchronous via protocol fulfillment.

#### `simulate_tx`
- **Input:** `{ "unsignedTransactionBase64": "<base64 encoded Solana transaction>" }`
- **Output:** `{ "ok": boolean, "err": ..., "decodedProgramError": { "code", "name", "msg" } | null, "unitsConsumed": number | null, "logs": string[] }` (executes RPC `simulateTransaction` with `sigVerify: false`, `replaceRecentBlockhash: true`).

---

## 4. Transport, RPC Config, Caching & Rate Limits

- **Primary transport (`stdio`):** Standard MCP JSON-RPC 2.0 over stdin/stdout (newline-delimited JSON; logging goes strictly to `stderr`). Ideal for local agent hosts (Claude Code, Cursor, Codex, T3 Code) with zero open ports.
- **Secondary transport (Streamable HTTP — future ticket):** For shared read-only hosted deployments, mount the same `ToolRegistry` behind an HTTP POST/SSE `/mcp` endpoint with strict `Origin` allowlist, bearer auth, and `enableBuild: false` enforced unconditionally.
- **RPC configuration:**
  - `SYNATRA_RPC_URL` — Solana RPC URL (Helius mainnet/devnet recommended; defaults to Solana devnet `https://api.devnet.solana.com` per `AGENTS.md` safety rule #3 — mainnet requires explicit opt-in).
  - `SYNATRA_API_URL` — Synatra data API URL (defaults to `https://api.synatra.xyz`).
  - `SYNATRA_PROGRAM_ADDRESS` — Optional program address override (defaults to mainnet `synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur`).
  - `SYNATRA_IDL_TARGET` — `'deployed'` (default) or `'latest'`.
  - `SYNATRA_MCP_ENABLE_BUILD` — `'1'` / `'true'` to expose unsigned build + simulate tools (default: disabled / read-only).
  - `SYNATRA_MCP_CACHE_TTL_MS` — Short in-memory TTL cache for pool list/account reads (default: `5000` ms; bypassed for `build_*` nonce reads so `ClaimRecord` PDAs never use stale nonces).
  - `SYNATRA_MCP_RATE_LIMIT_PER_MIN` — Sliding-window per-server request cap (default: `120` calls/min) to protect Helius/RPC quotas.
  - **Forbidden config:** No keypair path, private key, mnemonic, or admin API token env vars exist anywhere in the MCP server.

---

## 5. Error Model (IDL Single Source of Truth)

Every tool error maps to a structured JSON payload (returned with MCP `isError: true`) without leaking stack traces or RPC API keys:

| Category | Code | Retryable | Source |
| --- | --- | --- | --- |
| Validation | `INVALID_ARGUMENT` | `false` | Strict schema validator (bad pubkey, zero/negative amount, unknown field) |
| Policy | `READ_ONLY_MODE` | `false` | Calling `build_*` / `simulate_tx` when `enableBuild` is `false` |
| Rate Limit | `RATE_LIMITED` | `true` | Sliding-window limiter exceeded |
| Not Found | `POOL_NOT_FOUND` | `false` | Unknown pool ID or symbol |
| Program | `PROGRAM_ERROR_<code>` | `false` | Decoded directly from `client.idl.errors` (e.g. `6015 ZeroReceiptAmount`, `6016 ZeroPayoutAmount`, `6018 PoolTypeMismatch`) |
| Upstream | `RPC_ERROR` / `API_ERROR` | `true` | Redacted upstream HTTP/RPC failures (URL query tokens stripped) |

---

## 6. Security Controls

1. **Never signs, never holds keys.** No `Keypair`, no `signTransaction`, no filesystem reads of key files, no `SYNATRA_KEYPAIR` env var.
2. **Read-only by default.** Build/simulate tools are not listed in `tools/list` and are rejected by `tools/call` unless `--enable-build` is explicitly passed.
3. **Injection-safe schemas.**
   - Every object schema rejects unknown keys (`additionalProperties: false`) and prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
   - Pubkeys are parsed through `new PublicKey(...)` and round-trip verified as canonical base58.
   - Amounts are validated as strictly positive base-10 integer strings or safe integers `1 <= n <= 2^64 - 1`.
   - Pool identifiers are restricted to non-negative integers or `/^y[A-Z0-9]{1,12}$/i`.
   - `SynatraApiClient` enforces blocking any `/admin*` route.
4. **Secret-safe error sanitization.** Upstream RPC URLs (which often embed `?api-key=...` on Helius) are scrubbed from error messages and logs.
5. **No contract changes.** Uses `idl/deployed-public.json` (or `idl/latest-public.json`) verbatim.

---

## 7. Test Plan & Ranked Implementation Tickets

### Test Plan
1. **Offline unit tests (`test/mcp.test.js`):**
   - Mocked RPC & API fixtures covering all 6 pools (`ySOL`, `yUSD`, `yBTC`, `yETH`, `yHYPE`, `yZEC`).
   - Read-only mode hides and blocks `build_stake_tx`, `build_unstake_tx`, and `simulate_tx`.
   - Opt-in `enableBuild` produces valid unsigned base64 transactions (verified by deserializing with `@solana/web3.js` `Transaction.from`, asserting zero signatures and exact instruction accounts/data).
   - Simulation error decoding against IDL errors (`6015`, `6016`, `6018`).
   - Input validation / injection tests, cache hit & nonce-bypass tests, rate-limit tests, and stdio JSON-RPC framing tests.
2. **Devnet smoke test (manual, opt-in):**
   - Run `mcp/server.js` against devnet (`SYNATRA_RPC_URL=https://api.devnet.solana.com`, `SYNATRA_PROGRAM_ADDRESS=G2HTbxYa9XpiZviwnjtTrPCpfRxT8c6L9BvvJFo59ESx`), call `list_pools`, `get_pool`, `get_rates`, and `build_stake_tx` with `simulate: true` using a funded throwaway address (never signing inside MCP).

### Ranked Implementation Tickets
1. **P1 (Included in this branch):** `mcp/tools.js` + `mcp/server.js` (stdio transport, 6 read tools + 3 opt-in unsigned build/simulate tools, TTL cache, rate limiter, IDL error decoder) + `test/mcp.test.js` offline test suite.
2. **P2:** Add optional `build_zap_tx` (unsigned Jupiter swap + stake versioned transaction composition) once Jupiter quote proxy policy is approved.
3. **P2:** Add `get_reserves` and `get_queue` read tools once `synatraxyz/client#3` API endpoints ship on `api.synatra.xyz`.
4. **P3:** Optional hosted read-only Streamable HTTP transport wrapper with `Origin` + bearer-token middleware for remote agents.
