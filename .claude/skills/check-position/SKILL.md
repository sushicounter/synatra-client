---
name: check-position
description: Read a wallet's Synatra position across all live pools (ySOL, yUSD, yBTC, yETH, yHYPE, yZEC) with synatra-client, what receipt balances redeem for at the current unstake rate, and open unstake claims. Read only.
---

# Check a position

Read only. No confirmation needed, and no keypair needed: the public address is enough.

## Steps

1. Build a client with no keypair:

```js
import { SynatraClient, previewUnstake } from 'synatra-client'
import { PublicKey } from '@solana/web3.js'
import { getAssociatedTokenAddressSync, getMint } from '@solana/spl-token'

const client = new SynatraClient(rpcUrl, null)
const owner = new PublicKey(address)
```

2. Discover all live pools dynamically via `await client.getPools()` (never hardcode `[0, 1]`):

```js
const pools = await client.getPools()
for (const meta of pools) {
  const poolId = Number(meta.id)
  const pool = await client.getPool(poolId)
  if (!pool) continue
  const ata = getAssociatedTokenAddressSync(pool.receiptToken, owner)
  const mint = await getMint(client.connection, pool.receiptToken)
  let balance = 0n
  try {
    balance = BigInt((await client.connection.getTokenAccountBalance(ata)).value.amount)
  } catch {
    // no token account means no balance
  }
  const redeemable = balance > 0n ? previewUnstake(balance, BigInt(pool.unstakeRate)) : 0n
  console.log({ poolId, symbol: meta.symbol, balance: balance.toString(), decimals: mint.decimals, redeemable: redeemable.toString() })
}
```

3. Claims: `await client.getClaims(owner)`. Report each with pool, receipt amount, owed amount
   (`claimAmount`), unstake date and whether it is `fulfilled` (paid). Group open ones first.

## Report

- Say the network and when you read it. Values move with the rate.
- Use the unstake rate for value, never the stake rate.
- Do not estimate when an open claim will be paid.
