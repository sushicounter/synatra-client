# synatra-client MCP Server

Thin, zero-key MCP stdio server wrapping `synatra-client` and `synatra-client/api`. See
[`../docs/MCP-DESIGN.md`](../docs/MCP-DESIGN.md) for the full architecture, schemas, and security
model (`synatraxyz/client#6`).

## Safety Guarantees

- **Zero private keys.** Never signs, never holds keys, never reads keypair files.
- **Read-only by default.** Only read tools (`list_pools`, `get_pool`, `get_rates`,
  `get_user_position`, `get_pending_claims`, `get_pool_config`) are exposed unless `--enable-build`
  is explicitly passed.
- **Unsigned transactions only.** With `--enable-build`, `build_stake_tx` and `build_unstake_tx`
  return base64 unsigned transactions plus optional RPC simulation results for handoff to a wallet
  or `synatraxyz/multisig`.
- **Dynamic pools (0–5+).** Covers `ySOL`, `yUSD`, `yBTC`, `yETH`, `yHYPE`, `yZEC` and any future
  pools dynamically without hardcoding.

## Run Locally

```bash
# Read-only (defaults to devnet RPC unless SYNATRA_RPC_URL is set)
node mcp/server.js

# Opt-in unsigned transaction building + simulation
SYNATRA_RPC_URL=https://api.mainnet-beta.solana.com node mcp/server.js --enable-build
```

## Environment Variables (names only)

- `SYNATRA_RPC_URL` — Solana RPC endpoint (defaults to devnet; Helius recommended for mainnet).
- `SYNATRA_API_URL` — Synatra REST API endpoint (default `https://api.synatra.xyz`).
- `SYNATRA_PROGRAM_ADDRESS` — Optional program address override.
- `SYNATRA_IDL_TARGET` — `deployed` (default) or `latest`.
- `SYNATRA_MCP_ENABLE_BUILD` — `1` or `true` to enable unsigned build/simulate tools.
- `SYNATRA_MCP_CACHE_TTL_MS` — Short read cache TTL in ms (default `5000`).
- `SYNATRA_MCP_RATE_LIMIT_PER_MIN` — Sliding-window request limit (default `120`).
