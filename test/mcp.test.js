import { Keypair, PublicKey, Transaction } from '@solana/web3.js'
import {
  SOLANA_TOKEN_ADDRESS,
  SYNATRA_PROGRAM_ADDRESS,
  SynatraClient,
  getClaimRecordPda,
} from '../SynatraClient.js'
import {
  McpToolError,
  createSynatraMcpRuntime,
  decodeIdlProgramError,
  sanitizeErrorMessage,
} from '../mcp/tools.js'
import { createJsonRpcHandler, parseConfigFromEnvAndArgs } from '../mcp/server.js'

const LIVE_POOLS = [
  { id: 0, symbol: 'ySOL', stakeToken: SOLANA_TOKEN_ADDRESS, receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 198290, unstakeRate: 198000, receiptMaxSupply: 10_000_000_000_000, nonce: 12 },
  { id: 1, symbol: 'yUSD', stakeToken: Keypair.generate().publicKey.toBase58(), receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 179272, unstakeRate: 179000, receiptMaxSupply: 10_000_000_000_000, nonce: 42 },
  { id: 2, symbol: 'yBTC', stakeToken: Keypair.generate().publicKey.toBase58(), receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 105000, unstakeRate: 104900, receiptMaxSupply: 1_000_000_000_000, nonce: 3 },
  { id: 3, symbol: 'yETH', stakeToken: Keypair.generate().publicKey.toBase58(), receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 103200, unstakeRate: 103000, receiptMaxSupply: 1_000_000_000_000, nonce: 5 },
  { id: 4, symbol: 'yHYPE', stakeToken: Keypair.generate().publicKey.toBase58(), receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 101500, unstakeRate: 101200, receiptMaxSupply: 1_000_000_000_000, nonce: 7 },
  { id: 5, symbol: 'yZEC', stakeToken: Keypair.generate().publicKey.toBase58(), receiptToken: Keypair.generate().publicKey.toBase58(), stakeRate: 100500, unstakeRate: 100200, receiptMaxSupply: 1_000_000_000_000, nonce: 9 },
]

function makeFixtures({ enableBuild = false, simResult = null, maxRequestsPerMinute = 120, idlTarget = 'deployed' } = {}) {
  const wallet = Keypair.generate().publicKey
  const manager = Keypair.generate().publicKey
  const oracle = Keypair.generate().publicKey
  const fakeBlockhash = '11111111111111111111111111111111'

  const client = new SynatraClient('http://127.0.0.1:8899', null, 'https://api.example.test', 0, false, {
    idlTarget,
  })
  let poolReads = 0
  client.getPool = async (poolId) => {
    poolReads++
    const meta = LIVE_POOLS.find((p) => p.id === poolId)
    if (!meta) return null
    return {
      id: meta.id,
      manager,
      oracle,
      stakeToken: new PublicKey(meta.stakeToken),
      receiptToken: new PublicKey(meta.receiptToken),
      stakeRate: meta.stakeRate,
      unstakeRate: meta.unstakeRate,
      receiptMaxSupply: meta.receiptMaxSupply,
      nonce: meta.nonce,
    }
  }
  client.getCurrentSupply = async () => 500_000_000
  client.connection = {
    getLatestBlockhash: async () => ({ blockhash: fakeBlockhash, lastValidBlockHeight: 999999 }),
    getTokenAccountBalance: async () => ({ value: { amount: '2000000', decimals: 6 } }),
    simulateTransaction: async () =>
      simResult || { value: { err: null, unitsConsumed: 42000, logs: ['Program log: ok'] } },
  }

  const claims = [
    { poolId: 1, nonce: 41, receiptAmount: '1000000', claimAmount: '1790000', fulfilled: false },
    { poolId: 5, nonce: 8, receiptAmount: '500000', claimAmount: '501000', fulfilled: true },
  ]
  const apiClient = {
    getPools: async () => LIVE_POOLS,
    getUserClaims: async () => claims,
    getPoolUserClaims: async (poolId) => claims.filter((c) => c.poolId === poolId),
  }

  const runtime = createSynatraMcpRuntime({
    enableBuild,
    maxRequestsPerMinute,
    client,
    apiClient,
    nowFn: () => 1_796_300_000_000,
  })

  return { runtime, client, wallet, getPoolReads: () => poolReads }
}

describe('Synatra MCP server (read-only + opt-in unsigned build)', () => {
  test('read-only default exposes 6 read tools across all 6 pools (ySOL..yZEC) and blocks build tools', async () => {
    const { runtime, wallet } = makeFixtures({ enableBuild: false })
    const toolNames = runtime.listTools().map((t) => t.name)
    expect(toolNames).toEqual([
      'list_pools',
      'get_pool',
      'get_rates',
      'get_user_position',
      'get_pending_claims',
      'get_pool_config',
    ])

    const list = await runtime.callTool('list_pools', {})
    expect(list.count).toBe(6)
    expect(list.pools.map((p) => p.symbol)).toEqual(['ySOL', 'yUSD', 'yBTC', 'yETH', 'yHYPE', 'yZEC'])

    const zecPool = await runtime.callTool('get_pool', { pool: 'yZEC' })
    expect(zecPool.poolId).toBe(5)
    expect(zecPool.symbol).toBe('yZEC')
    expect(zecPool.currentSupply).toBe('500000000')

    const rates = await runtime.callTool('get_rates', {
      pool: 'yZEC',
      stakeAmount: '1005000',
      unstakeReceiptAmount: '1000000',
    })
    expect(rates.stakePreview.expectedReceipt).toBe('1000000')
    expect(rates.unstakePreview.expectedOwed).toBe('1002000')

    const pos = await runtime.callTool('get_user_position', { wallet: wallet.toBase58() })
    expect(pos.positions).toHaveLength(6)
    expect(pos.positions[5].symbol).toBe('yZEC')

    const pending = await runtime.callTool('get_pending_claims', { wallet: wallet.toBase58() })
    expect(pending.count).toBe(1)
    expect(pending.claims[0].poolId).toBe(1)

    const allClaims = await runtime.callTool('get_pending_claims', {
      wallet: wallet.toBase58(),
      includeFulfilled: true,
    })
    expect(allClaims.count).toBe(2)

    const cfg = await runtime.callTool('get_pool_config', { pool: 5 })
    expect(cfg.programAddress).toBe(SYNATRA_PROGRAM_ADDRESS)
    expect(cfg.nonce).toBe(9)

    await expect(
      runtime.callTool('build_stake_tx', { pool: 0, wallet: wallet.toBase58(), amount: '1000000' })
    ).rejects.toMatchObject({ code: 'READ_ONLY_MODE' })
  })

  test('opt-in enableBuild returns valid UNSIGNED base64 stake/unstake transactions with simulation', async () => {
    const { runtime, wallet } = makeFixtures({ enableBuild: true })
    expect(runtime.listTools().map((t) => t.name)).toContain('build_stake_tx')
    expect(runtime.listTools().map((t) => t.name)).toContain('build_unstake_tx')
    expect(runtime.listTools().map((t) => t.name)).toContain('simulate_tx')

    const stakeRes = await runtime.callTool('build_stake_tx', {
      pool: 'ySOL',
      wallet: wallet.toBase58(),
      amount: '1000000000',
      priorityFeeMicroLamports: 1500,
    })
    expect(stakeRes.unsigned).toBe(true)
    expect(stakeRes.signed).toBe(false)
    expect(stakeRes.instructionName).toBe('stake_sol')
    expect(stakeRes.simulation.ok).toBe(true)
    const stakeTx = Transaction.from(Buffer.from(stakeRes.unsignedTransactionBase64, 'base64'))
    expect(stakeTx.signatures.every((s) => s.signature === null)).toBe(true)
    expect(stakeTx.instructions).toHaveLength(2) // priority fee + stake_sol

    const unstakeRes = await runtime.callTool('build_unstake_tx', {
      pool: 'yZEC',
      wallet: wallet.toBase58(),
      receiptAmount: '250000',
    })
    expect(unstakeRes.unsigned).toBe(true)
    expect(unstakeRes.instructionName).toBe('unstake')
    expect(unstakeRes.claimRecordAddress).toBe(
      getClaimRecordPda(SYNATRA_PROGRAM_ADDRESS, 5, 9).toBase58()
    )
    const unstakeTx = Transaction.from(Buffer.from(unstakeRes.unsignedTransactionBase64, 'base64'))
    expect(unstakeTx.signatures.every((s) => s.signature === null)).toBe(true)
  })

  test('simulate_tx decodes latest IDL program errors (6015 ZeroReceiptAmount)', async () => {
    const { runtime, client, wallet } = makeFixtures({
      enableBuild: true,
      idlTarget: 'latest',
      simResult: {
        value: {
          err: { InstructionError: [0, { Custom: 6015 }] },
          unitsConsumed: 12000,
          logs: ['Program log: AnchorError occurred. Error Code: ZeroReceiptAmount. Error Number: 6015.'],
        },
      },
    })
    const built = await runtime.callTool('build_stake_tx', {
      pool: 0,
      wallet: wallet.toBase58(),
      amount: '1',
      simulate: false,
    })
    const sim = await runtime.callTool('simulate_tx', {
      unsignedTransactionBase64: built.unsignedTransactionBase64,
    })
    expect(sim.ok).toBe(false)
    expect(sim.decodedProgramError).toMatchObject({ code: 6015, name: 'ZeroReceiptAmount' })
    expect(decodeIdlProgramError(client.idl, null, ['custom program error: 0x1782'])).toMatchObject({
      code: 6018,
      name: 'PoolTypeMismatch',
    })
  })

  test('strict schema validation rejects bad pubkeys, unknown fields, and rate limits excess calls', async () => {
    const { runtime } = makeFixtures({ enableBuild: true, maxRequestsPerMinute: 3 })
    await expect(runtime.callTool('list_pools', { extra: true })).rejects.toBeInstanceOf(McpToolError)
    await expect(
      runtime.callTool('get_user_position', { wallet: 'not-a-pubkey' })
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(
      runtime.callTool('build_stake_tx', { pool: 0, wallet: Keypair.generate().publicKey.toBase58(), amount: '0' })
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(runtime.callTool('list_pools', {})).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  test('JSON-RPC stdio handler supports initialize, tools/list, tools/call and sanitizes secrets', async () => {
    const { runtime } = makeFixtures({ enableBuild: false })
    const handle = createJsonRpcHandler(runtime)

    const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    expect(init.result.serverInfo.name).toBe('synatra-client-mcp')

    const listed = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(listed.result.tools).toHaveLength(6)

    const called = await handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'list_pools', arguments: {} },
    })
    expect(called.result.isError).toBe(false)
    expect(called.result.structuredContent.count).toBe(6)

    expect(sanitizeErrorMessage('RPC failed at https://rpc.helius.xyz/?api-key=supersecret123')).toBe(
      'RPC failed at https://rpc.helius.xyz/?api-key=[REDACTED]'
    )
    expect(parseConfigFromEnvAndArgs(['--enable-build'], {}).enableBuild).toBe(true)
    expect(parseConfigFromEnvAndArgs([], {}).enableBuild).toBe(false)
  })

  test('preserves exact u64 BigInt precision above MAX_SAFE_INTEGER and bounds pool IDs', async () => {
    const { runtime, wallet } = makeFixtures({ enableBuild: true })
    const bigAmount = '9007199254740993'

    const stakeRes = await runtime.callTool('build_stake_tx', {
      pool: 0,
      wallet: wallet.toBase58(),
      amount: bigAmount,
      simulate: false,
    })
    const stakeTx = Transaction.from(Buffer.from(stakeRes.unsignedTransactionBase64, 'base64'))
    expect(stakeTx.instructions[0].data.readBigUInt64LE(8)).toBe(9007199254740993n)

    const unstakeRes = await runtime.callTool('build_unstake_tx', {
      pool: 0,
      wallet: wallet.toBase58(),
      receiptAmount: bigAmount,
      simulate: false,
    })
    const unstakeTx = Transaction.from(Buffer.from(unstakeRes.unsignedTransactionBase64, 'base64'))
    expect(unstakeTx.instructions[0].data.readBigUInt64LE(8)).toBe(9007199254740993n)

    await expect(runtime.callTool('get_pool', { pool: 10001 })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    })
  })
})
