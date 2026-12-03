# Synatra Client SDK

JavaScript SDK for interacting with the Synatra staking protocol on Solana.

It provides two entrypoints built on a single shared core and cluster-agnostic IDL pipeline (`sushicounter/synatra-solana-contract#243`):

- **`synatra-client`** — Public customer/dapp client (`SynatraClient`) using the reduced public IDL (`stake_sol`, `stake_token`, `unstake`, reads, Jupiter `zap`, and Synatra REST API reads).
- **`synatra-client/admin`** — Full-featured admin/manager/oracle client (`SynatraAdminClient`) using the full IDL (`initialize`, `createPool`, `setRates`, `updateLimit`, `fulfill*`, `withdraw*`, and `latest`-only `updateConfig` / `updatePoolRoles`) with both **unsigned instruction builders** (for multisig / Observatory proposals) and **signer `.rpc()` helpers**.

## Installation

```bash
npm install synatra-client
```

## Public Client (`synatra-client`)

```javascript
import { SynatraClient } from 'synatra-client'
import { Keypair } from '@solana/web3.js'

const keypair = Keypair.generate()
const client = new SynatraClient(
  'https://api.mainnet-beta.solana.com',
  keypair,
  'https://api.synatra.xyz', // optional API URL
  1000, // optional priority fee (microlamports)
  false // optional logging
)

// Stake / unstake
await client.stake(0, 1_000_000_000)
await client.unstake(0, 500_000_000)

// Dynamic pool & API reads
const pools = await client.getPools()
const claims = await client.getClaims()
```

### Selecting IDL Target & Program Address (Mainnet Deployed vs. Latest `main`)

By default, both clients load the **deployed mainnet IDL** and `synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur`. To target an undeployed `main` build on devnet/localnet:

```javascript
const client = new SynatraClient(rpcUrl, null, apiUrl, 0, false, {
  idlTarget: 'latest', // 'deployed' (default) | 'latest'
  programAddress: 'G2HTbxYa9XpiZviwnjtTrPCpfRxT8c6L9BvvJFo59ESx',
})
```

## Admin Client (`synatra-client/admin`)

### Unsigned Instruction Building (Zero Private Keys — Observatory / Multisig)

```javascript
import { SynatraAdminClient } from 'synatra-client/admin'

const admin = new SynatraAdminClient(rpcUrl, null, apiUrl, 0, false, {
  idlTarget: 'latest',
  programAddress,
})

const ix = await admin.buildSetRatesInstruction(0, 105_000, 104_500, {
  signer: managerPubkey,
})
```

### Signed Operations (Tests / Scripts)

```javascript
const admin = new SynatraAdminClient(rpcUrl, adminKeypair)
await admin.setRates(0, 105_000, 104_500)
await admin.fulfill(0, 42)
await admin.withdraw(1, 1_000_000, destinationPubkey)
```

## Python and Rust

Offline Python and Rust clients built on the same IDL live in [`python/`](python/README.md) and
[`rust/`](rust/README.md). They derive the program addresses, build the `stake_sol`,
`stake_token` and `unstake` instructions and decode pool and claim accounts. They are not part of
the npm package.

## Testing

```bash
npm test      # Jest unit + vector tests
npm run test:all  # JS, Python, and Rust test suites
```
