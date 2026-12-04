import { Keypair, PublicKey, ComputeBudgetProgram, SystemProgram } from '@solana/web3.js'
import { MintLayout, MINT_SIZE, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { SynatraClient, RATE_SCALE, SYNATRA_PROGRAM_ADDRESS, getPoolPda, getClaimRecordPda } from '../SynatraClient.js'
import { BN } from '../src/core.js'
import { SynatraAdminClient } from '../admin.js'

const RPC_URL = 'https://api.mainnet-beta.solana.com'
const SOL_MINT = 'So11111111111111111111111111111111111111111'

describe('Public vs Admin Surface Separation', () => {
  test('public SynatraClient uses reduced public IDL and exposes no admin mutators', () => {
    const client = new SynatraClient(RPC_URL)
    expect(client.surface).toBe('public')
    expect(client.idlTarget).toBe('deployed')
    expect(client.programPublicKey.toBase58()).toBe(SYNATRA_PROGRAM_ADDRESS)
    expect(client.idl.instructions.map((i) => i.name)).toEqual(['stake_sol', 'stake_token', 'unstake'])
    expect(client.setRates).toBeUndefined()
    expect(client.updateLimit).toBeUndefined()
    expect(client.fulfill).toBeUndefined()
    expect(client.withdraw).toBeUndefined()
    expect(client.updateConfig).toBeUndefined()
    expect(client.updatePoolRoles).toBeUndefined()
    expect(RATE_SCALE).toBe(100_000)
  })

  test('SynatraClient supports latest IDL target and cluster override', () => {
    const devProgram = Keypair.generate().publicKey.toBase58()
    const client = new SynatraClient(RPC_URL, null, undefined, 0, false, {
      idlTarget: 'latest',
      programAddress: devProgram,
    })
    expect(client.idlTarget).toBe('latest')
    expect(client.programPublicKey.toBase58()).toBe(devProgram)
    expect(client.idl.address).toBe(devProgram)
    expect(client.idl.instructions.map((i) => i.name)).toEqual(['stake_sol', 'stake_token', 'unstake'])
  })

  test('SynatraAdminClient loads full deployed IDL and blocks undeployed main instructions cleanly', async () => {
    const admin = new SynatraAdminClient(RPC_URL)
    expect(admin.surface).toBe('admin')
    expect(admin.idlTarget).toBe('deployed')
    expect(admin.idl.instructions.length).toBe(11)

    const signer = Keypair.generate().publicKey
    await expect(admin.buildUpdateConfigInstruction(signer, true, { signer })).rejects.toThrow(
      'idlTarget: "latest"'
    )
    await expect(admin.buildUpdatePoolRolesInstruction(0, signer, null, { signer })).rejects.toThrow(
      'idlTarget: "latest"'
    )
  })

  test('SynatraAdminClient builds unsigned instructions for all admin methods with zero private keys', async () => {
    const admin = new SynatraAdminClient(RPC_URL, null, undefined, 0, false, {
      idlTarget: 'latest',
    })
    expect(admin.idl.instructions.length).toBe(13)

    const signer = Keypair.generate().publicKey
    const manager = Keypair.generate().publicKey
    const oracle = Keypair.generate().publicKey
    const stakeToken = Keypair.generate().publicKey
    const receiptToken = Keypair.generate().publicKey
    const claimer = Keypair.generate().publicKey
    const destination = Keypair.generate().publicKey

    const initIx = await admin.buildInitializeInstruction(signer, 0, false, { signer })
    expect(initIx.programId.equals(admin.programPublicKey)).toBe(true)

    const createIx = await admin.buildCreatePoolInstruction(
      {
        poolId: 2,
        manager,
        oracle,
        stakeToken,
        receiptToken,
        stakeRate: 100_000,
        unstakeRate: 100_000,
        receiptMaxSupply: 1_000_000_000,
        nonce: 0,
      },
      { signer }
    )
    expect(createIx.keys.some((k) => k.pubkey.equals(getPoolPda(admin.programPublicKey, 2)))).toBe(true)

    const ratesIx = await admin.buildSetRatesInstruction(0, 105_000, 104_500, { signer })
    expect(ratesIx.programId.equals(admin.programPublicKey)).toBe(true)

    const limitIx = await admin.buildUpdateLimitInstruction(0, 5_000_000, { manager })
    expect(limitIx.programId.equals(admin.programPublicKey)).toBe(true)

    const fulfillSolIx = await admin.buildFulfillInstruction(0, 4, {
      signer,
      pool: { stakeToken: new PublicKey(SOL_MINT), receiptToken },
      claimRecord: { claimer },
    })
    expect(
      fulfillSolIx.keys.some((k) => k.pubkey.equals(getClaimRecordPda(admin.programPublicKey, 0, 4)))
    ).toBe(true)

    const fulfillTokIx = await admin.buildFulfillInstruction(1, 7, {
      signer,
      pool: { stakeToken, receiptToken },
      claimRecord: { claimer },
    })
    expect(fulfillTokIx.keys.length).toBe(10)

    const withdrawSolIx = await admin.buildWithdrawInstruction(0, 500_000, destination, {
      manager,
      pool: { stakeToken: new PublicKey(SOL_MINT), receiptToken },
    })
    expect(withdrawSolIx.keys.some((k) => k.pubkey.equals(destination))).toBe(true)

    const withdrawTokIx = await admin.buildWithdrawInstruction(1, 500_000, destination, {
      manager,
      pool: { stakeToken, receiptToken },
    })
    expect(withdrawTokIx.keys.some((k) => k.pubkey.equals(destination))).toBe(true)

    const cfgIx = await admin.buildUpdateConfigInstruction(signer, true, { signer })
    expect(cfgIx.programId.equals(admin.programPublicKey)).toBe(true)

    const rolesIx = await admin.buildUpdatePoolRolesInstruction(0, manager, oracle, { signer })
    expect(rolesIx.programId.equals(admin.programPublicKey)).toBe(true)
  })

  test('public client builds unsigned stake/unstake instructions and composes Jupiter compute budget', async () => {
    const client = new SynatraClient(RPC_URL, null, undefined, 2500)
    const user = Keypair.generate().publicKey
    const receiptToken = Keypair.generate().publicKey

    const stakeIx = await client.buildStakeInstruction(0, 1_000_000, {
      userPublicKey: user,
      pool: { stakeToken: new PublicKey(SOL_MINT), receiptToken, nonce: 0 },
    })
    expect(stakeIx.programId.equals(client.programPublicKey)).toBe(true)

    const unstakeIx = await client.buildUnstakeInstruction(0, 500_000, {
      userPublicKey: user,
      pool: { stakeToken: new PublicKey(SOL_MINT), receiptToken, nonce: 3 },
    })
    expect(
      unstakeIx.keys.some((k) => k.pubkey.equals(getClaimRecordPda(client.programPublicKey, 0, 3)))
    ).toBe(true)

    const limitIx = ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 })
    const priceIx = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 999 })
    const encoded = [limitIx, priceIx].map((ix) => ({
      programId: ix.programId.toBase58(),
      accounts: ix.keys.map((k) => ({
        pubkey: k.pubkey.toBase58(),
        isSigner: k.isSigner,
        isWritable: k.isWritable,
      })),
      data: Buffer.from(ix.data).toString('base64'),
    }))
    const composed = client._composeComputeBudget(encoded)
    expect(composed.length).toBe(2)
  })

  test('getPools reads dynamically from API without hardcoded [0, 1] filter', async () => {
    const client = new SynatraClient(RPC_URL, null, 'https://api.example.test')
    const origFetch = globalThis.fetch
    const mockPools = [0, 1, 2, 3, 4, 5].map((id) => ({ id }))
    globalThis.fetch = async (url) => {
      expect(url).toBe('https://api.example.test/pools')
      return { ok: true, json: async () => mockPools }
    }
    try {
      const pools = await client.getPools()
      expect(pools).toHaveLength(6)
    } finally {
      globalThis.fetch = origFetch
    }
  })

  test('getPools on-chain fallback batches pools and known receipt mints in one getMultipleAccountsInfo call', async () => {
    const client = new SynatraClient(RPC_URL, null, '')
    const receipt0 = Keypair.generate().publicKey
    const receipt1 = Keypair.generate().publicKey
    const makePool = async (id, receiptToken) => ({
      data: await client.program.coder.accounts.encode('pool', {
        id: new BN(id),
        manager: PublicKey.default,
        oracle: PublicKey.default,
        stakeToken: new PublicKey(SOL_MINT),
        receiptToken,
        stakeRate: new BN(105_000),
        unstakeRate: new BN(104_500),
        receiptMaxSupply: new BN(5_000_000),
        nonce: new BN(id),
      }),
      owner: client.programPublicKey,
      lamports: 1,
      executable: false,
    })
    const makeMint = (supply) => {
      const data = Buffer.alloc(MINT_SIZE)
      MintLayout.encode(
        {
          mintAuthorityOption: 0,
          mintAuthority: PublicKey.default,
          supply: BigInt(supply),
          decimals: 6,
          isInitialized: true,
          freezeAuthorityOption: 0,
          freezeAuthority: PublicKey.default,
        },
        data
      )
      return { data, owner: TOKEN_PROGRAM_ID, lamports: 1, executable: false }
    }
    const accounts = new Map([
      [client._getPoolPublicKey(0).toBase58(), await makePool(0, receipt0)],
      [client._getPoolPublicKey(1).toBase58(), await makePool(1, receipt1)],
      [receipt0.toBase58(), makeMint(1234)],
      [receipt1.toBase58(), makeMint(5678)],
    ])
    const rpcCalls = []
    client.connection.getMultipleAccountsInfo = async (keys) => {
      rpcCalls.push(keys.length)
      return keys.map((k) => accounts.get(k.toBase58()) ?? null)
    }
    const pools = await client.getPools([0, 1], {
      knownReceiptMints: [receipt0.toBase58(), receipt1.toBase58()],
    })
    expect(rpcCalls).toEqual([4])
    expect(pools.map((p) => [p.id, p.currentSupply])).toEqual([
      [0, 1234],
      [1, 5678],
    ])
  })

  test('zap accepts string stakeAmount and rejects with signature/txError/failedProgramId/logs on on-chain failure', async () => {
    const user = Keypair.generate()
    const receiptToken = Keypair.generate().publicKey
    const client = new SynatraClient(RPC_URL, user, '')
    client.getPool = async () => ({
      stakeToken: new PublicKey(SOL_MINT),
      receiptToken,
      nonce: 0,
    })
    client.provider.wallet = { signTransaction: async (tx) => tx }
    const swapIx = SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: user.publicKey, lamports: 1 })
    const swapInstructions = {
      swapInstruction: {
        programId: swapIx.programId.toBase58(),
        accounts: swapIx.keys.map((k) => ({ ...k, pubkey: k.pubkey.toBase58() })),
        data: Buffer.from(swapIx.data).toString('base64'),
      },
      addressLookupTableAddresses: [],
    }
    const sig = '5j7s8K9wQ2nR4tY6uV8xZ1aB3cD5eF7gH9iJ1kL3mN5oP7qR9sT2uV4wX6yZ8aB'
    const err = { InstructionError: [1, { Custom: 6001 }] }
    client.connection.getLatestBlockhash = async () => ({
      blockhash: Keypair.generate().publicKey.toBase58(),
      lastValidBlockHeight: 100,
    })
    client.connection.sendRawTransaction = async () => sig
    client.connection.confirmTransaction = async () => ({ value: { err } })
    client.connection.getTransaction = async () => ({ meta: { logMessages: ['Program failed'] } })

    let caught
    try {
      await client.zap(0, swapInstructions, '1000000')
    } catch (e) {
      caught = e
    }
    expect(caught).toBeDefined()
    expect(caught.signature).toBe(sig)
    expect(caught.txError).toEqual(err)
    expect(caught.failedProgramId).toBe(SystemProgram.programId.toBase58())
    expect(caught.logs).toEqual(['Program failed'])
  })
})
