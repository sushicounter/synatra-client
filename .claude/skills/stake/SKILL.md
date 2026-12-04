---
name: stake
description: Deposit a supported base asset into a Synatra pool with synatra-client to mint its yAsset (ySOL, yUSD, yBTC, yETH, yHYPE, yZEC). Use when a user asks to stake, deposit, or mint a yAsset.
---

# Stake into a Synatra pool

Sends a transaction. Read the safety rules in `AGENTS.md` first.

## Steps

1. **Discover the pool dynamically** via `await client.getPools()` (live pools 0–5: `ySOL`, `yUSD`,
   `yBTC`, `yETH`, `yHYPE`, `yZEC`, plus any future pools).
2. **Pick the network.** Devnet unless the user asked for mainnet. For devnet/undeployed builds,
   pass `{ programAddress, idlTarget: 'latest' }` in the `SynatraClient` options.
3. **Convert to base units** using the stake token's actual decimals (read from `getMint` for SPL
   tokens; 9 decimals / lamports for native SOL). Pass an integer.
4. **Read the pool** with `getPool(poolId)`. Stop if it returns `null`.
5. **Preview** using `previewStake(amount, pool.stakeRate)`.
   Check `getCurrentSupply(pool.receiptToken) + Number(expectedReceipt) <= pool.receiptMaxSupply`,
   or the deposit hits the cap.
6. **Check the balance.** For SOL leave room on top of the amount for fees and the rent of
   a new receipt token account.
7. **Ask the user to confirm** network, pool, amount (human and base units), expected receipt,
   wallet address and priority fee. Do not go on without a clear yes.
8. **Send** `await client.stake(poolId, amount)` (or hand off an unsigned transaction from
   `buildStakeInstruction`) and report the signature.
9. **Verify** the receipt token balance went up.

```js
import { SynatraClient, previewStake } from 'synatra-client'

const client = new SynatraClient(rpcUrl, null)
client.setWallet(wallet) // wallet adapter; the user signs
const pool = await client.getPool(poolId)
const expectedReceipt = previewStake(amount, pool.stakeRate)
// show the preview, get the user's yes, then:
const signature = await client.stake(poolId, amount)
```

## Errors

- `No wallet set`: call `setWallet` or pass a keypair.
- `Pool not found`: wrong pool id or wrong network.
- `Insufficient SOL balance`, `Token account not found or insufficient balance`: not enough to
  deposit. Never retry with a different amount without asking.
