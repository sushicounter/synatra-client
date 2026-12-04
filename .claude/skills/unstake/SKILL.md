---
name: unstake
description: Redeem a Synatra yAsset (ySOL, yUSD, yBTC, yETH, yHYPE, yZEC) with synatra-client, which burns receipt tokens and opens a claim record.
---

# Unstake a Synatra yAsset

Sends a transaction. Read the safety rules in `AGENTS.md` first.

An unstake is not an instant swap. It burns the receipt tokens now and records a claim at the
current unstake rate. The protocol fulfills the claim later and sends the underlying asset straight
to the wallet. Tell the user this before they confirm. Do not promise a payout time.

## Steps

1. **Discover the pool dynamically** via `await client.getPools()` (live pools 0–5: `ySOL`, `yUSD`,
   `yBTC`, `yETH`, `yHYPE`, `yZEC`, plus any future pools).
2. **Pick the network.** Devnet unless the user asked for mainnet.
3. **Read the receipt balance** of the wallet's associated token account for `pool.receiptToken`,
   and the decimals from `getMint`. Amounts are integers in base units.
4. **Preview** using `previewUnstake(receiptAmount, pool.unstakeRate)`.
5. **Ask the user to confirm** network, pool, receipt amount (human and base units), expected
   owed amount, wallet address and that the payout comes later. Do not go on without a clear yes.
6. **Send** `await client.unstake(poolId, receiptAmount)` (or hand off an unsigned transaction from
   `buildUnstakeInstruction`) and report the signature.
7. **Show the claim** with `getClaims()` (see the `check-position` skill).

```js
import { SynatraClient, previewUnstake } from 'synatra-client'

const pool = await client.getPool(poolId)
const owed = previewUnstake(receiptAmount, pool.unstakeRate)
// show the preview, get the user's yes, then:
const signature = await client.unstake(poolId, receiptAmount)
```

## Notes

- The claim record address comes from the pool's `nonce` at send time. If another unstake lands
  first the transaction can fail; read the pool again and ask before retrying.
- The rate is fixed into the claim when it is created.
