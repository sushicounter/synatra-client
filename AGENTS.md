# AGENTS.md

Leader: @counter

Org rules for `synatraxyz/client` are enforced locally via CLI checks in `synatraxyz/agents` (all checks needed for this repo run locally below; no external rulebook fetch needed). This repo provides the JS/TS ESM Solana staking SDK (`SynatraClient.js`, `admin.js`, `api.js`), offline Python (`python/`) and Rust (`rust/`) codecs, and zero-key MCP stdio server (`mcp/`). Any agent under `@counter` may merge tested PRs to `main` once checks pass; npm/PyPI/crates.io publishes remain manual under `@counter`.

## Safety Boundaries

- Never sign or broadcast transactions without explicit user confirmation.
- Never handle, read, log, or commit private keys or seed phrases.
- Default to devnet unless mainnet is explicitly requested.
- Report only directly observed on-chain/API values with their source and network.

## Checks

Requires Node >= 20.10. Offline verification commands:

```sh
npm run idl:check
npm run api:types:check
npm test -- test/doc-governance.test.js test/mcp.test.js test/api-client.test.js test/admin-and-core.test.js test/vectors.test.js
npm run test:python
npm run test:rust
```
