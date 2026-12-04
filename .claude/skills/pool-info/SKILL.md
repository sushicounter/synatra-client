---
name: pool-info
description: Read Synatra pool data dynamically across all live pools (ySOL, yUSD, yBTC, yETH, yHYPE, yZEC) with synatra-client: stake and unstake rates, receipt supply, supply cap, and token mints. Read only.
---

# Pool info

Read only. No wallet needed. Discover pools dynamically from `getPools()` — never hardcode `[0, 1]`.

```js
import { SynatraClient, RATE_SCALE } from 'synatra-client'

const client = new SynatraClient(rpcUrl, null)
const livePools = await client.getPools()
for (const meta of livePools) {
  const poolId = Number(meta.id)
  const pool = await client.getPool(poolId)
  if (!pool) continue
  const supply = await client.getCurrentSupply(pool.receiptToken)
  console.log({
    poolId,
    symbol: meta.symbol,
    stakeToken: pool.stakeToken.toBase58(),
    receiptToken: pool.receiptToken.toBase58(),
    stakeRate: pool.stakeRate / RATE_SCALE, // underlying per receipt token, to deposit
    unstakeRate: pool.unstakeRate / RATE_SCALE, // underlying per receipt token, to redeem
    supply,
    cap: pool.receiptMaxSupply,
    room: pool.receiptMaxSupply - supply,
  })
}
```

## Reading it

- Rates are integers scaled by `RATE_SCALE` (`100000`). Divide to display them.
- The unstake rate is what a holder gets back. The program keeps it between 90% and 100% of the
  stake rate.
- Supply and cap are receipt token base units. Divide by the mint's decimals (read via `getMint`)
  to display them.
- For APY, TVL and rate history use `SynatraApiClient` (`synatra-client/api`) or
  https://app.synatra.xyz. Do not compute or quote APY from a single rate reading.
- Say which network and when you read the numbers.
