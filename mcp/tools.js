import { ComputeBudgetProgram, PublicKey, Transaction } from '@solana/web3.js'
import { getMint } from '@solana/spl-token'
import {
  RATE_SCALE,
  SOLANA_TOKEN_ADDRESS,
  SYNATRA_API_URL,
  SYNATRA_PROGRAM_ADDRESS,
  SynatraClient,
  getAta,
  getClaimRecordPda,
  getPoolPda,
  previewStake,
  previewUnstake,
} from '../SynatraClient.js'
import { SynatraApiClient } from '../api.js'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const SYMBOL_RE = /^y[A-Za-z0-9]{1,12}$/
const U64_MAX = (1n << 64n) - 1n

export class McpToolError extends Error {
  constructor(code, message, { retryable = false, details = null } = {}) {
    super(message)
    this.name = 'McpToolError'
    this.code = code
    this.retryable = retryable
    this.details = details
  }

  toPayload() {
    const out = {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
    }
    if (this.details !== null) out.details = this.details
    return out
  }
}

export function sanitizeErrorMessage(message) {
  return String(message || 'Unknown error').replace(
    /(api[-_]?key|token|secret)=([^&\s]+)/gi,
    '$1=[REDACTED]'
  )
}

function assertPlainObject(args, allowedKeys) {
  if (args === undefined || args === null) return {}
  if (typeof args !== 'object' || Array.isArray(args)) {
    throw new McpToolError('INVALID_ARGUMENT', 'Tool arguments must be a JSON object')
  }
  const allowed = new Set(allowedKeys)
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_KEYS.has(key) || !allowed.has(key)) {
      throw new McpToolError('INVALID_ARGUMENT', `Unexpected argument "${key}"`)
    }
  }
  return args
}

function parsePubkey(value, label) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) {
    throw new McpToolError('INVALID_ARGUMENT', `Invalid ${label}: expected base58 Solana public key`)
  }
  try {
    const pk = new PublicKey(value)
    if (pk.toBase58() !== value) {
      throw new Error('non-canonical base58')
    }
    return pk
  } catch {
    throw new McpToolError('INVALID_ARGUMENT', `Invalid ${label}: expected base58 Solana public key`)
  }
}

function parsePositiveU64(value, label) {
  let parsed
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new McpToolError('INVALID_ARGUMENT', `Invalid ${label}: expected positive integer`)
    }
    parsed = BigInt(value)
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    parsed = BigInt(value)
  } else {
    throw new McpToolError(
      'INVALID_ARGUMENT',
      `Invalid ${label}: expected positive integer or base-10 integer string`
    )
  }
  if (parsed <= 0n || parsed > U64_MAX) {
    throw new McpToolError('INVALID_ARGUMENT', `Invalid ${label}: must be between 1 and 2^64 - 1`)
  }
  return parsed
}

function parseNonNegativeSafeInt(value, label, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new McpToolError('INVALID_ARGUMENT', `Invalid ${label}: expected integer in [0, ${max}]`)
  }
  return value
}

function parsePoolRef(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || value > 10000) {
      throw new McpToolError('INVALID_ARGUMENT', 'Invalid pool: expected non-negative pool ID')
    }
    return { kind: 'id', value }
  }
  if (typeof value === 'string') {
    if (/^\d+$/.test(value)) {
      const id = Number(value)
      if (!Number.isSafeInteger(id) || id < 0 || id > 10000) {
        throw new McpToolError('INVALID_ARGUMENT', 'Invalid pool: expected non-negative pool ID')
      }
      return { kind: 'id', value: id }
    }
    if (SYMBOL_RE.test(value)) {
      return { kind: 'symbol', value: value.toLowerCase() }
    }
  }
  throw new McpToolError(
    'INVALID_ARGUMENT',
    'Invalid pool: expected non-negative pool ID (0..N) or receipt symbol (e.g. "ySOL", "yZEC")'
  )
}

export function decodeIdlProgramError(idl, err, logs = []) {
  const errors = Array.isArray(idl?.errors) ? idl.errors : []
  const byCode = new Map(errors.map((e) => [e.code, e]))

  // 1. Anchor/Solana InstructionError: { InstructionError: [idx, { Custom: 6015 }] }
  let code = null
  if (err && typeof err === 'object' && Array.isArray(err.InstructionError)) {
    const inner = err.InstructionError[1]
    if (inner && typeof inner === 'object' && typeof inner.Custom === 'number') {
      code = inner.Custom
    }
  }
  // 2. Anchor log line: "Error Number: 6015." or "custom program error: 0x177f"
  if (code === null && Array.isArray(logs)) {
    for (const line of logs) {
      const decMatch = /Error Number:\s*(\d+)/.exec(line)
      if (decMatch) {
        code = Number(decMatch[1])
        break
      }
      const hexMatch = /custom program error:\s*0x([0-9a-f]+)/i.exec(line)
      if (hexMatch) {
        code = parseInt(hexMatch[1], 16)
        break
      }
    }
  }
  if (code !== null && byCode.has(code)) {
    const entry = byCode.get(code)
    return { code: entry.code, name: entry.name, msg: entry.msg || null }
  }
  return null
}

export const READ_TOOL_DEFINITIONS = [
  {
    name: 'list_pools',
    description:
      'List all live Synatra staking pools dynamically (e.g. ySOL, yUSD, yBTC, yETH, yHYPE, yZEC) with rates, supply, cap, and APY. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_pool',
    description:
      'Fetch on-chain and API state for a single Synatra pool by poolId (e.g. 0..5) or receipt symbol (e.g. "ySOL", "yZEC"). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        pool: {
          description: 'Pool ID (non-negative integer) or receipt symbol (e.g. ySOL, yUSD, yBTC, yETH, yHYPE, yZEC)',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
      },
      required: ['pool'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_rates',
    description:
      'Fetch stake/unstake rates (scaled by 100000) for a pool and optionally preview exact integer mint/redeem outputs. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        pool: {
          description: 'Pool ID or receipt symbol',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
        stakeAmount: {
          description: 'Optional deposit amount in underlying base units (positive integer or base-10 string)',
          oneOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^\\d+$' }],
        },
        unstakeReceiptAmount: {
          description: 'Optional receipt token amount in base units (positive integer or base-10 string)',
          oneOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^\\d+$' }],
        },
      },
      required: ['pool'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_user_position',
    description:
      'Read a wallet public address position across all live Synatra pools: receipt balances, redeemable value at unstakeRate, and open claims count. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        wallet: { type: 'string', description: 'Base58 Solana wallet public key (never a private key)' },
      },
      required: ['wallet'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_pending_claims',
    description:
      'List unstake claims for a wallet address (pending by default). In Synatra, claims are fulfilled automatically by the protocol rather than claimed by user tx. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        wallet: { type: 'string', description: 'Base58 Solana wallet public key' },
        pool: {
          description: 'Optional pool ID or receipt symbol filter',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
        includeFulfilled: {
          type: 'boolean',
          description: 'Include already-paid claims (default false)',
        },
      },
      required: ['wallet'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_pool_config',
    description:
      'Read on-chain pool configuration (PDAs, manager, oracle, stake/receipt mints, supply cap, nonce, programAddress, idlTarget). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        pool: {
          description: 'Pool ID or receipt symbol',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
      },
      required: ['pool'],
      additionalProperties: false,
    },
  },
]

export const BUILD_TOOL_DEFINITIONS = [
  {
    name: 'build_stake_tx',
    description:
      'Build an UNSIGNED base64 Solana transaction to stake underlying assets into a Synatra pool (and optionally simulate it). Never signs or holds keys.',
    inputSchema: {
      type: 'object',
      properties: {
        pool: {
          description: 'Pool ID or receipt symbol',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
        wallet: { type: 'string', description: 'Base58 user wallet public key' },
        payer: { type: 'string', description: 'Optional separate base58 fee-payer public key' },
        amount: {
          description: 'Deposit amount in base units (positive integer or base-10 string)',
          oneOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^\\d+$' }],
        },
        priorityFeeMicroLamports: {
          type: 'integer',
          minimum: 0,
          description: 'Optional compute unit price in microlamports (default 0)',
        },
        simulate: {
          type: 'boolean',
          description: 'Run RPC simulation on the unsigned transaction (default true)',
        },
      },
      required: ['pool', 'wallet', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'build_unstake_tx',
    description:
      'Build an UNSIGNED base64 Solana transaction to burn receipt tokens and open an unstake ClaimRecord (and optionally simulate it). Never signs or holds keys.',
    inputSchema: {
      type: 'object',
      properties: {
        pool: {
          description: 'Pool ID or receipt symbol',
          oneOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }],
        },
        wallet: { type: 'string', description: 'Base58 user wallet public key' },
        payer: { type: 'string', description: 'Optional separate base58 fee-payer public key' },
        receiptAmount: {
          description: 'Receipt token amount to burn in base units (positive integer or base-10 string)',
          oneOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^\\d+$' }],
        },
        priorityFeeMicroLamports: {
          type: 'integer',
          minimum: 0,
          description: 'Optional compute unit price in microlamports (default 0)',
        },
        simulate: {
          type: 'boolean',
          description: 'Run RPC simulation on the unsigned transaction (default true)',
        },
      },
      required: ['pool', 'wallet', 'receiptAmount'],
      additionalProperties: false,
    },
  },
  {
    name: 'simulate_tx',
    description:
      'Simulate an unsigned base64 Solana transaction against RPC (sigVerify: false) and decode Synatra IDL program errors if present. Never signs or sends.',
    inputSchema: {
      type: 'object',
      properties: {
        unsignedTransactionBase64: {
          type: 'string',
          description: 'Base64-encoded serialized Solana transaction',
        },
      },
      required: ['unsignedTransactionBase64'],
      additionalProperties: false,
    },
  },
]

const BUILD_TOOL_NAMES = new Set(BUILD_TOOL_DEFINITIONS.map((t) => t.name))

/**
 * Create a thin, zero-key MCP tool runtime wrapping `SynatraClient` + `SynatraApiClient`.
 */
export function createSynatraMcpRuntime(options = {}) {
  const {
    rpcUrl = 'https://api.devnet.solana.com',
    apiUrl = SYNATRA_API_URL,
    programAddress = SYNATRA_PROGRAM_ADDRESS,
    idlTarget = 'deployed',
    enableBuild = false,
    cacheTtlMs = 5000,
    maxRequestsPerMinute = 120,
    client: injectedClient = null,
    apiClient: injectedApi = null,
    getMintFn = getMint,
    nowFn = () => Date.now(),
  } = options

  // Never pass a keypair into SynatraClient.
  const client =
    injectedClient ||
    new SynatraClient(rpcUrl, null, apiUrl, 0, false, {
      programAddress,
      idlTarget,
    })
  const api = injectedApi || new SynatraApiClient({ baseUrl: apiUrl })

  const cache = new Map()
  const requestTimestamps = []

  function checkRateLimit() {
    const now = nowFn()
    const cutoff = now - 60_000
    while (requestTimestamps.length > 0 && requestTimestamps[0] < cutoff) {
      requestTimestamps.shift()
    }
    if (requestTimestamps.length >= maxRequestsPerMinute) {
      throw new McpToolError(
        'RATE_LIMITED',
        `Rate limit exceeded (${maxRequestsPerMinute} requests/min)`,
        { retryable: true }
      )
    }
    requestTimestamps.push(now)
  }

  async function cached(key, loader) {
    if (cacheTtlMs <= 0) return loader()
    const now = nowFn()
    const hit = cache.get(key)
    if (hit && hit.expiresAt > now) return hit.value
    const value = await loader()
    cache.set(key, { value, expiresAt: now + cacheTtlMs })
    return value
  }

  async function fetchLivePools() {
    return cached('pools:list', async () => {
      try {
        const list = await api.getPools()
        if (Array.isArray(list)) return { source: 'api', pools: list }
      } catch {
        // Fallback to dynamic on-chain discovery via Global.count
      }
      const pools = await client.getPools()
      return { source: 'rpc', pools: Array.isArray(pools) ? pools : [] }
    })
  }

  async function resolvePoolId(ref) {
    const parsed = parsePoolRef(ref)
    if (parsed.kind === 'id') return parsed.value
    const { pools } = await fetchLivePools()
    const match = pools.find((p) => {
      const candidates = [p.symbol, p.receiptSymbol, p.receipt_symbol, p.name]
        .filter((s) => typeof s === 'string')
        .map((s) => s.toLowerCase())
      return candidates.includes(parsed.value)
    })
    if (!match) {
      throw new McpToolError('POOL_NOT_FOUND', `Unknown pool symbol "${ref}"`)
    }
    const id = Number(match.id ?? match.poolId ?? match.pool_id)
    if (!Number.isInteger(id) || id < 0) {
      throw new McpToolError('POOL_NOT_FOUND', `Pool metadata for "${ref}" is missing a valid numeric ID`)
    }
    return id
  }

  function formatOnChainPool(pool, poolId, apiMeta = null) {
    return {
      poolId,
      symbol: apiMeta?.symbol ?? apiMeta?.receiptSymbol ?? null,
      poolAddress: getPoolPda(client.programPublicKey, poolId).toBase58(),
      manager: pool.manager.toBase58(),
      oracle: pool.oracle.toBase58(),
      stakeToken: pool.stakeToken.toBase58(),
      receiptToken: pool.receiptToken.toBase58(),
      isNativeSol: pool.stakeToken.toBase58() === SOLANA_TOKEN_ADDRESS,
      stakeRate: pool.stakeRate,
      unstakeRate: pool.unstakeRate,
      rateScale: RATE_SCALE,
      receiptMaxSupply: String(pool.receiptMaxSupply),
      nonce: pool.nonce,
    }
  }

  async function simulateUnsignedTx(tx) {
    const res = await client.connection.simulateTransaction(tx, undefined, false)
    const value = res?.value || res
    const logs = Array.isArray(value?.logs) ? value.logs : []
    const err = value?.err ?? null
    return {
      ok: err === null,
      err,
      decodedProgramError: err ? decodeIdlProgramError(client.idl, err, logs) : null,
      unitsConsumed: typeof value?.unitsConsumed === 'number' ? value.unitsConsumed : null,
      logs,
    }
  }

  function listTools() {
    return enableBuild
      ? [...READ_TOOL_DEFINITIONS, ...BUILD_TOOL_DEFINITIONS]
      : [...READ_TOOL_DEFINITIONS]
  }

  async function callTool(name, rawArgs = {}) {
    checkRateLimit()

    if (BUILD_TOOL_NAMES.has(name) && !enableBuild) {
      throw new McpToolError(
        'READ_ONLY_MODE',
        `Tool "${name}" is disabled in read-only mode. Start the MCP server with --enable-build to enable unsigned transaction building.`
      )
    }

    const asOf = new Date(nowFn()).toISOString()

    try {
      switch (name) {
        case 'list_pools': {
          assertPlainObject(rawArgs, [])
          const { source, pools } = await fetchLivePools()
          return {
            asOf,
            source,
            programAddress: client.programPublicKey.toBase58(),
            idlTarget: client.idlTarget,
            count: pools.length,
            pools,
          }
        }

        case 'get_pool': {
          const args = assertPlainObject(rawArgs, ['pool'])
          const poolId = await resolvePoolId(args.pool)
          const [pool, { pools }] = await Promise.all([
            cached(`pool:${poolId}`, () => client.getPool(poolId)),
            fetchLivePools(),
          ])
          if (!pool) {
            throw new McpToolError('POOL_NOT_FOUND', `Pool ${poolId} not found on-chain`)
          }
          const supply = await cached(`supply:${poolId}`, () =>
            client.getCurrentSupply(pool.receiptToken)
          )
          const apiMeta = pools.find((p) => Number(p.id ?? p.poolId ?? p.pool_id) === poolId) || null
          const cap = BigInt(pool.receiptMaxSupply)
          const supplyBn = BigInt(supply)
          return {
            asOf,
            source: apiMeta ? 'rpc+api' : 'rpc',
            ...formatOnChainPool(pool, poolId, apiMeta),
            currentSupply: supplyBn.toString(),
            remainingCapacity: (cap > supplyBn ? cap - supplyBn : 0n).toString(),
            api: apiMeta,
          }
        }

        case 'get_rates': {
          const args = assertPlainObject(rawArgs, ['pool', 'stakeAmount', 'unstakeReceiptAmount'])
          const poolId = await resolvePoolId(args.pool)
          const pool = await cached(`pool:${poolId}`, () => client.getPool(poolId))
          if (!pool) {
            throw new McpToolError('POOL_NOT_FOUND', `Pool ${poolId} not found on-chain`)
          }
          const result = {
            asOf,
            source: 'rpc',
            poolId,
            stakeRate: pool.stakeRate,
            unstakeRate: pool.unstakeRate,
            rateScale: RATE_SCALE,
            stakeRateDecimal: pool.stakeRate / RATE_SCALE,
            unstakeRateDecimal: pool.unstakeRate / RATE_SCALE,
          }
          if (args.stakeAmount !== undefined) {
            const amt = parsePositiveU64(args.stakeAmount, 'stakeAmount')
            result.stakePreview = {
              inputAmount: amt.toString(),
              expectedReceipt: previewStake(amt, BigInt(pool.stakeRate)).toString(),
            }
          }
          if (args.unstakeReceiptAmount !== undefined) {
            const amt = parsePositiveU64(args.unstakeReceiptAmount, 'unstakeReceiptAmount')
            result.unstakePreview = {
              receiptAmount: amt.toString(),
              expectedOwed: previewUnstake(amt, BigInt(pool.unstakeRate)).toString(),
            }
          }
          return result
        }

        case 'get_user_position': {
          const args = assertPlainObject(rawArgs, ['wallet'])
          const wallet = parsePubkey(args.wallet, 'wallet')
          const [{ pools }, claims] = await Promise.all([
            fetchLivePools(),
            api.getUserClaims(wallet.toBase58()).catch(() => []),
          ])
          const claimList = Array.isArray(claims) ? claims : []
          const positions = []
          for (const meta of pools) {
            const poolId = Number(meta.id ?? meta.poolId ?? meta.pool_id)
            if (!Number.isInteger(poolId) || poolId < 0) continue
            const pool = await cached(`pool:${poolId}`, () => client.getPool(poolId))
            if (!pool) continue
            const receiptAta = getAta(wallet, pool.receiptToken)
            let balance = 0n
            let decimals = null
            try {
              const bal = await client.connection.getTokenAccountBalance(receiptAta)
              balance = BigInt(bal.value.amount)
              decimals = bal.value.decimals
            } catch {
              // No ATA means 0 balance; fetch decimals if needed
              try {
                const mint = await cached(`mint:${pool.receiptToken.toBase58()}`, () =>
                  getMintFn(client.connection, pool.receiptToken)
                )
                decimals = mint.decimals
              } catch {
                decimals = null
              }
            }
            const redeemable =
              balance > 0n ? previewUnstake(balance, BigInt(pool.unstakeRate)) : 0n
            const poolClaims = claimList.filter(
              (c) => Number(c.poolId ?? c.pool_id) === poolId
            )
            const openClaims = poolClaims.filter((c) => !c.fulfilled)
            positions.push({
              poolId,
              symbol: meta.symbol ?? meta.receiptSymbol ?? null,
              receiptToken: pool.receiptToken.toBase58(),
              receiptAta: receiptAta.toBase58(),
              balance: balance.toString(),
              decimals,
              unstakeRate: pool.unstakeRate,
              rateScale: RATE_SCALE,
              redeemableUnderlying: redeemable.toString(),
              openClaimsCount: openClaims.length,
              totalClaimsCount: poolClaims.length,
            })
          }
          return {
            asOf,
            source: 'rpc+api',
            wallet: wallet.toBase58(),
            positions,
          }
        }

        case 'get_pending_claims': {
          const args = assertPlainObject(rawArgs, ['wallet', 'pool', 'includeFulfilled'])
          const wallet = parsePubkey(args.wallet, 'wallet')
          const includeFulfilled = Boolean(args.includeFulfilled)
          let claims
          if (args.pool !== undefined) {
            const poolId = await resolvePoolId(args.pool)
            claims = await api.getPoolUserClaims(poolId, wallet.toBase58())
          } else {
            claims = await api.getUserClaims(wallet.toBase58())
          }
          const list = Array.isArray(claims) ? claims : []
          const filtered = includeFulfilled ? list : list.filter((c) => !c.fulfilled)
          return {
            asOf,
            source: 'api',
            wallet: wallet.toBase58(),
            includeFulfilled,
            count: filtered.length,
            payoutNote:
              'Synatra unstake claims are fulfilled asynchronously by the protocol; no user claim transaction is required.',
            claims: filtered,
          }
        }

        case 'get_pool_config': {
          const args = assertPlainObject(rawArgs, ['pool'])
          const poolId = await resolvePoolId(args.pool)
          const [pool, { pools }] = await Promise.all([
            cached(`pool:${poolId}`, () => client.getPool(poolId)),
            fetchLivePools(),
          ])
          if (!pool) {
            throw new McpToolError('POOL_NOT_FOUND', `Pool ${poolId} not found on-chain`)
          }
          const apiMeta = pools.find((p) => Number(p.id ?? p.poolId ?? p.pool_id) === poolId) || null
          return {
            asOf,
            source: apiMeta ? 'rpc+api' : 'rpc',
            programAddress: client.programPublicKey.toBase58(),
            idlTarget: client.idlTarget,
            globalAddress: client.globalPublicKey.toBase58(),
            ...formatOnChainPool(pool, poolId, apiMeta),
          }
        }

        case 'build_stake_tx': {
          const args = assertPlainObject(rawArgs, [
            'pool',
            'wallet',
            'payer',
            'amount',
            'priorityFeeMicroLamports',
            'simulate',
          ])
          const poolId = await resolvePoolId(args.pool)
          const wallet = parsePubkey(args.wallet, 'wallet')
          const payer = args.payer !== undefined ? parsePubkey(args.payer, 'payer') : wallet
          const amount = parsePositiveU64(args.amount, 'amount')
          const priorityFee =
            args.priorityFeeMicroLamports !== undefined
              ? parseNonNegativeSafeInt(args.priorityFeeMicroLamports, 'priorityFeeMicroLamports', 10_000_000)
              : 0
          const shouldSimulate = args.simulate !== false

          // Fresh pool read (no stale cache)
          const pool = await client.getPool(poolId)
          if (!pool) {
            throw new McpToolError('POOL_NOT_FOUND', `Pool ${poolId} not found on-chain`)
          }
          const ix = await client.buildStakeInstruction(poolId, Number(amount), {
            userPublicKey: wallet,
            payerPublicKey: payer,
            pool,
          })
          const { blockhash, lastValidBlockHeight } = await client.connection.getLatestBlockhash()
          const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash })
          if (priorityFee > 0) {
            tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFee }))
          }
          tx.add(ix)

          const unsignedTransactionBase64 = tx
            .serialize({ requireAllSignatures: false, verifySignatures: false })
            .toString('base64')
          const simulation = shouldSimulate ? await simulateUnsignedTx(tx) : null
          const isSol = pool.stakeToken.toBase58() === SOLANA_TOKEN_ADDRESS

          return {
            asOf,
            unsigned: true,
            signed: false,
            instructionName: isSol ? 'stake_sol' : 'stake_token',
            poolId,
            programAddress: client.programPublicKey.toBase58(),
            idlTarget: client.idlTarget,
            wallet: wallet.toBase58(),
            payer: payer.toBase58(),
            amount: amount.toString(),
            expectedReceipt: previewStake(amount, BigInt(pool.stakeRate)).toString(),
            blockhash,
            lastValidBlockHeight,
            unsignedTransactionBase64,
            simulation,
          }
        }

        case 'build_unstake_tx': {
          const args = assertPlainObject(rawArgs, [
            'pool',
            'wallet',
            'payer',
            'receiptAmount',
            'priorityFeeMicroLamports',
            'simulate',
          ])
          const poolId = await resolvePoolId(args.pool)
          const wallet = parsePubkey(args.wallet, 'wallet')
          const payer = args.payer !== undefined ? parsePubkey(args.payer, 'payer') : wallet
          const receiptAmount = parsePositiveU64(args.receiptAmount, 'receiptAmount')
          const priorityFee =
            args.priorityFeeMicroLamports !== undefined
              ? parseNonNegativeSafeInt(args.priorityFeeMicroLamports, 'priorityFeeMicroLamports', 10_000_000)
              : 0
          const shouldSimulate = args.simulate !== false

          // Fresh pool read so `pool.nonce` is current for the ClaimRecord PDA
          const pool = await client.getPool(poolId)
          if (!pool) {
            throw new McpToolError('POOL_NOT_FOUND', `Pool ${poolId} not found on-chain`)
          }
          const ix = await client.buildUnstakeInstruction(poolId, Number(receiptAmount), {
            userPublicKey: wallet,
            payerPublicKey: payer,
            pool,
          })
          const { blockhash, lastValidBlockHeight } = await client.connection.getLatestBlockhash()
          const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash })
          if (priorityFee > 0) {
            tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFee }))
          }
          tx.add(ix)

          const unsignedTransactionBase64 = tx
            .serialize({ requireAllSignatures: false, verifySignatures: false })
            .toString('base64')
          const simulation = shouldSimulate ? await simulateUnsignedTx(tx) : null
          const claimRecordAddress = getClaimRecordPda(
            client.programPublicKey,
            poolId,
            pool.nonce
          ).toBase58()

          return {
            asOf,
            unsigned: true,
            signed: false,
            instructionName: 'unstake',
            poolId,
            programAddress: client.programPublicKey.toBase58(),
            idlTarget: client.idlTarget,
            wallet: wallet.toBase58(),
            payer: payer.toBase58(),
            receiptAmount: receiptAmount.toString(),
            nonce: pool.nonce,
            claimRecordAddress,
            expectedOwed: previewUnstake(receiptAmount, BigInt(pool.unstakeRate)).toString(),
            payoutNote:
              'Unstaking burns receipt tokens and opens a ClaimRecord; payout is fulfilled later by the protocol.',
            blockhash,
            lastValidBlockHeight,
            unsignedTransactionBase64,
            simulation,
          }
        }

        case 'simulate_tx': {
          const args = assertPlainObject(rawArgs, ['unsignedTransactionBase64'])
          if (
            typeof args.unsignedTransactionBase64 !== 'string' ||
            args.unsignedTransactionBase64.length === 0 ||
            !/^[A-Za-z0-9+/=]+$/.test(args.unsignedTransactionBase64)
          ) {
            throw new McpToolError(
              'INVALID_ARGUMENT',
              'Invalid unsignedTransactionBase64: expected non-empty base64 string'
            )
          }
          let tx
          try {
            tx = Transaction.from(Buffer.from(args.unsignedTransactionBase64, 'base64'))
          } catch {
            throw new McpToolError(
              'INVALID_ARGUMENT',
              'Invalid unsignedTransactionBase64: could not deserialize Solana Transaction'
            )
          }
          const simulation = await simulateUnsignedTx(tx)
          return { asOf, ...simulation }
        }

        default:
          throw new McpToolError('UNKNOWN_TOOL', `Unknown tool "${name}"`)
      }
    } catch (err) {
      if (err instanceof McpToolError) throw err
      throw new McpToolError('UPSTREAM_ERROR', sanitizeErrorMessage(err?.message || err), {
        retryable: true,
      })
    }
  }

  return {
    enableBuild,
    listTools,
    callTool,
    clearCache: () => cache.clear(),
  }
}
