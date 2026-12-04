# AGENTS.md

Leader: @counter

Guide for AI agents working on or with `synatra-client` (`synatraxyz/client`), the unified JavaScript/TypeScript SDK for the Synatra staking protocol on Solana (plus offline Python and Rust codecs). Humans are welcome too.

Follow the shared rulebook and org architecture in `synatraxyz/agents`.

## What this is

Unified npm package (`synatra-client` v2.2.0+) with three typed ES module entrypoints built on a shared core (`src/core.js`) and canonical cluster-agnostic IDLs (`idl/{deployed,deployed-public,latest,latest-public}.json`, synced from `synatraxyz/solana`):

- **`synatra-client`** (`SynatraClient.js`, `types/index.d.ts`) — Public staking client using the reduced public IDL (`stake_sol`, `stake_token`, `unstake`, Jupiter `zap`, reads). Defaults to mainnet program `synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur` with `idlTarget: 'deployed'` (pass `{ idlTarget: 'latest', programAddress }` for undeployed `main` builds).
- **`synatra-client/admin`** (`admin.js`, `types/admin.d.ts`) — Full-IDL admin/manager/oracle client (`SynatraAdminClient`) supporting both zero-private-key unsigned instruction builders (for `synatraxyz/observatory` → `synatraxyz/multisig` proposals) and direct signer helpers.
- **`synatra-client/api`** (`api.js`, `types/api.d.ts`) — Lightweight read-only REST client for `https://api.synatra.xyz` with TypeScript schemas generated deterministically from `openapi/synatra-api.json` (synced from `synatraxyz/api`).

`python/` and `rust/` hold offline Python (`synatra_client` + `synatra_client.admin`) and Rust (`synatra_client` + `synatra_client::admin`) clients built on all four canonical cluster-agnostic IDLs (`idl/{deployed,deployed-public,latest,latest-public}.json`, kept in sync via `npm run idl:sync` and verified by `npm run idl:check`). They mirror the JS public/admin split, support `deployed` vs `latest` targets and custom `program_id` overrides, build all public and admin instructions offline, preview fixed-point rates (`RATE_SCALE = 100_000`), and decode `Pool`, `ClaimRecord`, and `Global`; they never call an RPC node or sign. `test/vectors.json`, written by `node test/vectors.js` from the JS/Anchor stack, validates all three.

`mcp/` holds a thin, zero-key MCP stdio server wrapping `SynatraClient` + `SynatraApiClient` (read-only by default across all live pools `0–5`, with opt-in `--enable-build` for unsigned base64 transactions + RPC simulation). Design doc: [`docs/MCP-DESIGN.md`](docs/MCP-DESIGN.md) (`synatraxyz/client#6`).

The npm package stays JS/TS-only (`python/`, `rust/`, `mcp/`, and `docs/` are excluded from `package.json` `files`), and nothing is published to npm, PyPI, or crates.io without counter's yes.

- App: https://app.synatra.xyz
- Docs: https://app.synatra.xyz/docs/
- API: https://api.synatra.xyz (OpenAPI spec at `https://api.synatra.xyz/docs`)

## Pools

Always discover live pools dynamically via `client.getPools()` or `api.getPools()` (`GET https://api.synatra.xyz/pools`) rather than hardcoding `[0, 1]`. Current live pools:

| Pool id | Receipt token | Base asset |
| --- | --- | --- |
| 0 | ySOL | SOL |
| 1 | yUSD | USDC |
| 2 | yBTC | BTC (wrapped) |
| 3 | yETH | ETH (wrapped) |
| 4 | yHYPE | HYPE |
| 5 | yZEC | ZEC |

All amounts passed to the client are integers in base units, never decimals. Read a receipt token's decimals from its mint (`getMint`) rather than assuming them.

Rates are integers scaled by 100000 (`RATE_SCALE`), per the program source:

- stake: `receipt = amount * 100000 / stakeRate`
- unstake: `owed = receiptAmount * unstakeRate / 100000`

The unstake rate is what a holder redeems at. It generally rises over time but can fall.

## API

| Entrypoint / Method | Sends a transaction | What it does |
| --- | --- | --- |
| `new SynatraClient(rpcUrl, keypair?, apiUrl?, priorityFee?, logging?, options?)` | no | Public staking client (`options`: `{ programAddress, idlTarget: 'deployed' \| 'latest', commitment }`) |
| `new SynatraAdminClient(...)` (`synatra-client/admin`) | no | Full-IDL admin client with `build*Instruction()` (unsigned) and signer methods |
| `new SynatraApiClient(options?)` (`synatra-client/api`) | no | Typed read-only REST client for `api.synatra.xyz` (blocks `/admin/*`) |
| `setWallet(wallet)` / `setProvider(provider)` | no | Uses a wallet adapter or Anchor provider for signing |
| `setPriorityFee(microLamports)` | no | Compute unit price for later transactions |
| `getPools()` / `getPool(poolId)` / `getCurrentSupply(poolIdOrMint)` | no | Dynamic pool discovery and on-chain/API pool reads |
| `getClaims(address?)` / `getClaimRecord(poolId, nonce)` | no | Unstake claims from API or on-chain PDA |
| `buildStakeInstruction(...)` / `buildUnstakeInstruction(...)` | no | Unsigned instruction builders (zero private keys) |
| `stake(poolId, amount)` / `zap(poolId, swapIxs, stakeAmount)` | **yes** | Deposits stake token (or swaps via Jupiter + stakes), mints receipt token |
| `unstake(poolId, receiptAmount)` | **yes** | Burns receipt tokens and opens a claim |

An unstake does not pay out at once. It creates a claim record; the protocol later fulfills it
and sends the owed SOL or USDC straight to the wallet. In `getClaims()` results, `fulfilled`
means it has been paid.

## Skills

Task guides live in `.claude/skills/`. Any agent can read them as plain Markdown.

- [stake](.claude/skills/stake/SKILL.md): deposit a supported asset for its yAsset (ySOL, yUSD, yBTC, yETH, yHYPE, yZEC).
- [unstake](.claude/skills/unstake/SKILL.md): redeem a yAsset into a claim record.
- [check-position](.claude/skills/check-position/SKILL.md): receipt balance, its value and open
  claims.
- [pool-info](.claude/skills/pool-info/SKILL.md): rates, supply and cap for each pool.
- [devnet-testing](.claude/skills/devnet-testing/SKILL.md): run the integration tests on devnet
  with a throwaway wallet.

## Safety rules

These apply to every agent, every time.

1. **Never sign or send a transaction without the user's explicit confirmation** of the network,
   the pool, the amount in human units and in base units, and the wallet. Read-only calls need no
   confirmation.
2. **Never handle private keys.** Do not ask for, read, print, log, paste, copy or commit a secret
   key, seed phrase or keypair file. Prefer a wallet adapter (`setWallet`) that signs on the
   user's side. If code needs a keypair, load it from a path the user gives and never echo it.
3. **Devnet by default.** Use mainnet only when the user asks for mainnet in so many words.
4. **Numbers come from the chain or the API.** Never guess or hardcode rates, APYs, balances,
   supply or withdrawal times. Say where a number came from and when you read it.
5. **No new claims.** Do not describe audits, fees, signers or withdrawal times beyond what the
   docs at https://docs.synatra.xyz say.
6. **Keep secrets out of git.** `.gitignore` covers `.env*`, `*.keypair`, `*.key` and
   `devnet-wallet.json`; keep any keypair you create outside the repo.

## Develop

```bash
npm install
npm run idl:sync                  # sync canonical idl/*.json + synatra-idl.json to python/ and rust/
npm run idl:check                 # verify Python/Rust IDL copies match canonical sources
npm run api:types                 # regenerate types/api.d.ts from openapi/synatra-api.json
npm run api:types:check           # verify types/api.d.ts matches openapi/synatra-api.json
npm test                          # Jest unit + admin + API + MCP + vector tests
npm run test:python               # Python client (stdlib unittest, Python 3.9+)
npm run test:rust                 # Rust client (cargo test)
npm run test:all                  # idl:check + api:types:check + JS + Python + Rust
npm run mcp                       # start read-only MCP stdio server (pass -- --enable-build for unsigned tx tools)
npm run vectors                   # rewrite test/vectors.json after an IDL change
node test/devnet-integration.js   # devnet integration tests, see the devnet-testing skill
```

- Node 20.10 or newer (the client imports JSON with `with { type: 'json' }`).
- Six unit tests read mainnet through `https://api.mainnet-beta.solana.com` and time out where
  that RPC is unreachable; the others run offline.
- After syncing `idl/*.json` from `synatraxyz/solana`, run `npm run idl:sync && npm run vectors`; `npm run test:all` fails until JS, Python, Rust, and `test/vectors.json` agree.
- After syncing `openapi/synatra-api.json` from `synatraxyz/api`, run `npm run api:types` and verify `npm run api:types:check`.
- `package.json` `files` publishes `SynatraClient.js`, `admin.js`, `api.js`, `src/`, `types/`, `idl/`, `openapi/`, `synatra-idl.json`, and `README.md`.
- Publishing to npm remains manual under `@counter`. Any agent under `@counter` may merge a tested PR to `main` once checks pass.
- Work on a branch and open a pull request. Add or update tests with any behaviour change.
