// The Python and Rust clients are checked against test/vectors.json. This keeps that file in step
// with the JS stack and the JS client, keeps all canonical IDL copies synced, and keeps the npm
// package JS/TS-only.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { Keypair, PublicKey } from '@solana/web3.js'
import { SynatraClient, previewStake, previewUnstake } from '../SynatraClient.js'
import { SynatraAdminClient } from '../admin.js'
import { syncIdls } from '../scripts/sync-idls.mjs'
import { buildVectors } from './vectors.js'

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

const normalizeKeys = (ix) =>
  ix.keys.map((k) => ({
    pubkey: k.pubkey.toBase58(),
    signer: k.isSigner,
    writable: k.isWritable,
  }))

describe('cross-language vectors', () => {
  test('test/vectors.json is current (run `node test/vectors.js` to refresh)', async () => {
    expect(await buildVectors()).toEqual(read('./vectors.json'))
  })

  test('the JS client derives the same pool and claim addresses (default and custom programId)', () => {
    const vectors = read('./vectors.json')
    const client = new SynatraClient('http://127.0.0.1:8899', Keypair.generate())
    const pdas = Object.fromEntries(vectors.pdas.map((p) => [p.seed, p.address]))
    expect(client.globalPublicKey.toBase58()).toBe(pdas.global)
    expect(client._getPoolPublicKey(0).toBase58()).toBe(pdas['pool-0'])
    expect(client._getPoolPublicKey(1).toBase58()).toBe(pdas['pool-1'])
    expect(client._getPoolPublicKey(5).toBase58()).toBe(pdas['pool-5'])
    expect(client._getPda('claim-1-42').toBase58()).toBe(pdas['claim-1-42'])

    const custom = new SynatraClient('http://127.0.0.1:8899', null, undefined, 0, false, {
      programAddress: vectors.devnetProgramId,
    })
    const customPdas = Object.fromEntries(vectors.customProgramPdas.map((p) => [p.seed, p.address]))
    expect(custom.globalPublicKey.toBase58()).toBe(customPdas.global)
    expect(custom._getPoolPublicKey(5).toBase58()).toBe(customPdas['pool-5'])
    expect(custom._getClaimRecordPublicKey(5, 7).toBase58()).toBe(customPdas['claim-5-7'])
  })

  test('JS public & admin instruction builders match Anchor vectors on deployed and latest targets', async () => {
    const vectors = read('./vectors.json')
    const user = new PublicKey(vectors.user)
    const payer = new PublicKey(vectors.payer)
    const usdc = new PublicKey(vectors.atas[1].mint)
    const [ysol, yusd] = vectors.receiptMints.map((m) => new PublicKey(m))
    const sol = new PublicKey('So11111111111111111111111111111111111111111')

    for (const [target, list] of [
      ['deployed', vectors.instructions],
      ['latest', vectors.latestPublicInstructions],
    ]) {
      const pub = new SynatraClient('http://127.0.0.1:8899', null, undefined, 0, false, {
        idlTarget: target,
      })
      for (const v of list) {
        let ix
        if (v.name === 'stake_sol') {
          ix = await pub.buildStakeInstruction(v.poolId, Number(v.amount), {
            userPublicKey: user,
            payerPublicKey: v.payer ? payer : user,
            pool: { stakeToken: sol, receiptToken: ysol, nonce: 0 },
          })
        } else if (v.name === 'stake_token') {
          ix = await pub.buildStakeInstruction(v.poolId, Number(v.amount), {
            userPublicKey: user,
            pool: { stakeToken: usdc, receiptToken: yusd, nonce: 0 },
          })
        } else if (v.name === 'unstake') {
          ix = await pub.buildUnstakeInstruction(v.poolId, Number(v.amount), {
            userPublicKey: user,
            pool: { stakeToken: usdc, receiptToken: yusd, nonce: v.nonce },
          })
        }
        expect(normalizeKeys(ix)).toEqual(v.keys)
        expect(Buffer.from(ix.data).toString('hex')).toBe(v.data)
      }
    }

    for (const target of ['deployed', 'latest']) {
      const admin = new SynatraAdminClient('http://127.0.0.1:8899', null, undefined, 0, false, {
        idlTarget: target,
      })
      for (const v of vectors.adminInstructions.filter((c) => c.target === target)) {
        const p = v.params
        let ix
        switch (v.name) {
          case 'initialize':
            ix = await admin.buildInitializeInstruction(p.admin, Number(p.count), p.allow_public_pool_creation, {
              signer: p.signer,
            })
            break
          case 'create_pool':
            ix = await admin.buildCreatePoolInstruction(
              {
                poolId: p.pool_id,
                manager: p.manager,
                oracle: p.oracle,
                stakeToken: p.stake_token,
                receiptToken: p.receipt_token,
                stakeRate: Number(p.stake_rate),
                unstakeRate: Number(p.unstake_rate),
                receiptMaxSupply: Number(p.receipt_max_supply),
                nonce: Number(p.nonce),
              },
              { signer: p.signer }
            )
            break
          case 'set_rates':
            ix = await admin.buildSetRatesInstruction(p.pool_id, Number(p.stake_rate), Number(p.unstake_rate), {
              signer: p.signer,
            })
            break
          case 'update_limit':
            ix = await admin.buildUpdateLimitInstruction(p.pool_id, Number(p.new_limit), {
              manager: p.manager,
            })
            break
          case 'fulfill_sol':
            ix = await admin.buildFulfillSolInstruction(p.pool_id, p.nonce, {
              signer: p.signer,
              claimRecord: { claimer: p.claimer },
            })
            break
          case 'fulfill_token':
            ix = await admin.buildFulfillTokenInstruction(p.pool_id, p.nonce, {
              signer: p.signer,
              pool: { stakeToken: p.stake_token },
              claimRecord: { claimer: p.claimer },
            })
            break
          case 'withdraw_sol':
            ix = await admin.buildWithdrawSolInstruction(p.pool_id, Number(p.amount), p.destination, {
              manager: p.manager,
            })
            break
          case 'withdraw_token':
            ix = await admin.buildWithdrawTokenInstruction(
              p.pool_id,
              Number(p.amount),
              p.token_mint,
              p.destination,
              { manager: p.manager }
            )
            break
          case 'update_config':
            ix = await admin.buildUpdateConfigInstruction(p.new_admin, p.allow_public_pool_creation, {
              signer: p.signer,
            })
            break
          case 'update_pool_roles':
            ix = await admin.buildUpdatePoolRolesInstruction(p.pool_id, p.new_manager, p.new_oracle, {
              signer: p.signer,
            })
            break
          default:
            throw new Error(`Unhandled admin vector: ${v.name}`)
        }
        expect(normalizeKeys(ix)).toEqual(v.keys)
        expect(Buffer.from(ix.data).toString('hex')).toBe(v.data)
      }
    }
  })

  test('rate math helpers match vectors', () => {
    for (const v of read('./vectors.json').rateMath) {
      const got =
        v.kind === 'stake'
          ? previewStake(v.amount, v.rate)
          : previewUnstake(v.amount, v.rate)
      expect(got.toString()).toBe(v.expected)
    }
  })

  test('all canonical Python and Rust IDL copies match root artifacts', () => {
    expect(() => syncIdls({ check: true })).not.toThrow()
  })

  test('npm pack ships no Python, Rust, MCP, or docs files', () => {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json'], {
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
    })
    const parsed = JSON.parse(out)
    const pack = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]
    const files = pack.files.map((f) => f.path)
    expect(files.filter((f) => /^(python|rust|mcp|docs)\//.test(f))).toEqual([])
    expect(files).toContain('SynatraClient.js')
    expect(files).toContain('admin.js')
    expect(files).toContain('api.js')
  })
})
