# AGENTS.md

Leader: @counter

Follow `synatraxyz/agents` for org rules. This repo holds `synatra-client` (`synatraxyz/client`), the ES module SDK for Synatra staking on Solana plus offline Python/Rust codecs and a thin MCP server. Any agent under `@counter` may merge tested PRs to `main` once checks pass; npm/PyPI/crates.io publishes remain manual under `@counter`.

## Architecture & Scope

- **JS/TS ESM (`SynatraClient.js`, `admin.js`, `api.js`, `src/core.js`, `types/*.d.ts`):**
  - `synatra-client`: reduced public IDL (`idlTarget: 'deployed' | 'latest'`, default mainnet `synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur`).
  - `synatra-client/admin`: full-IDL `SynatraAdminClient` with unsigned builders (`build*Instruction()`, zero keys) and signer helpers.
  - `synatra-client/api`: read-only REST client for `https://api.synatra.xyz` (blocks `/admin/*`), types generated from `openapi/synatra-api.json`.
- **Offline codecs (`python/`, `rust/`):** mirror public/admin split and rate math from `idl/{deployed,deployed-public,latest,latest-public}.json`; never call RPC or sign.
- **MCP (`mcp/`):** read-only stdio server by default; `--enable-build` adds unsigned build + simulation tools ([docs/MCP-DESIGN.md](docs/MCP-DESIGN.md)).
- **Pools & math:** discover live pools dynamically via `client.getPools()` / `api.getPools()` (`GET https://api.synatra.xyz/pools`) — never hardcode `[0, 1]`. Pass integer base units using `getMint` decimals. Scale: `RATE_SCALE = 100_000` (`receipt = amount * 100000 / stakeRate`; `owed = receiptAmount * unstakeRate / 100000`). `unstake()` opens a claim record paid later (`fulfilled`).

## Safety Rules

1. **Never sign or send a transaction without explicit user confirmation** of network, pool, amount (human + base units), and wallet. Read-only calls need no confirmation.
2. **Never handle private keys:** never ask for, read, log, or commit secret keys, seed phrases, or keypair files; keep throwaway keypairs outside the repo.
3. **Devnet by default:** use mainnet only when explicitly requested.
4. **Source every number:** report only values read on-chain or from the API with when/where they came from; cite no unverified claims beyond https://docs.synatra.xyz.

## Skills

- [stake](.claude/skills/stake/SKILL.md) · [unstake](.claude/skills/unstake/SKILL.md) · [check-position](.claude/skills/check-position/SKILL.md) · [pool-info](.claude/skills/pool-info/SKILL.md) · [devnet-testing](.claude/skills/devnet-testing/SKILL.md)

## Commands

Requires Node >= 20.10. Six unit tests read Solana mainnet and time out when RPC is unreachable; all other checks run offline. After syncing `idl/*.json` from `synatraxyz/solana`, run `npm run idl:sync && npm run vectors`. After syncing `openapi/synatra-api.json` from `synatraxyz/api`, run `npm run api:types`.

```sh
npm install
npm run idl:check
npm run api:types:check
npm test
npm run test:python
npm run test:rust
npm run test:all
npm run mcp
node test/devnet-integration.js
```
