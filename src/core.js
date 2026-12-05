import * as anchor from '@coral-xyz/anchor'
import { getMint, unpackMint, ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import deployedFullIdl from '../idl/deployed.json' with { type: 'json' }
import deployedPublicIdl from '../idl/deployed-public.json' with { type: 'json' }
import latestFullIdl from '../idl/latest.json' with { type: 'json' }
import latestPublicIdl from '../idl/latest-public.json' with { type: 'json' }

// Read optional CJS-interop (.default) and Node-only (Wallet) properties off a
// shallow copy so browser ESM bundlers (Rollup/Vite) do not emit missing-export
// warnings against @coral-xyz/anchor's browser entry.
const anchorNs = { ...anchor }
const anchorMod = anchorNs.default || anchorNs
const { Program, web3, setProvider, AnchorProvider } = anchorMod
const BN = anchorMod.BN || anchorNs.BN
const Wallet = anchorMod.Wallet || anchorNs.Wallet
const {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} = web3

export { BN, Wallet }

export const SOLANA_TOKEN_ADDRESS = 'So11111111111111111111111111111111111111111'
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112'
export const SYNATRA_API_URL = 'https://api.synatra.xyz'
export const SYNATRA_PROGRAM_ADDRESS = 'synatfE5AvWtbDT9sSvDsF9gmeqR9qeq3FA84bhxWur'
export const RATE_SCALE = 100_000

const SET_COMPUTE_UNIT_LIMIT = 2
const SET_COMPUTE_UNIT_PRICE = 3
const STAKE_COMPUTE_UNITS = 120_000

const IDL_MATRIX = {
  deployed: {
    public: deployedPublicIdl,
    admin: deployedFullIdl,
  },
  latest: {
    public: latestPublicIdl,
    admin: latestFullIdl,
  },
}

/**
 * Convert a BN, bigint, number, or numeric string to a safe JS number when <= MAX_SAFE_INTEGER,
 * otherwise return an exact base-10 string.
 * @param {bigint|number|string|{toString(radix?: number): string}} value
 * @returns {number|string}
 */
export function toExactU64(value) {
  const exact = typeof value === 'bigint' ? value : BigInt(value.toString(10))
  return exact <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(exact) : exact.toString(10)
}

function toPositiveBigInt(value, label) {
  let n
  if (typeof value === 'bigint') {
    n = value
  } else if (typeof value === 'number') {
    if (!Number.isInteger(value)) throw new Error(`${label} must be an integer`)
    n = BigInt(value)
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    n = BigInt(value)
  } else {
    throw new Error(`${label} must be a positive integer`)
  }
  if (n <= 0n) throw new Error(`${label} must be positive`)
  return n
}

/**
 * Preview minted receipt token base units for a deposit using exact on-chain integer math:
 * `floor(amount * RATE_SCALE / stakeRate)`.
 * @param {number|bigint|string} amount
 * @param {number|bigint|string} stakeRate
 * @returns {bigint}
 */
export function previewStake(amount, stakeRate) {
  const amt = toPositiveBigInt(amount, 'amount')
  const rate = toPositiveBigInt(stakeRate, 'stakeRate')
  return (amt * BigInt(RATE_SCALE)) / rate
}

/**
 * Preview underlying base units owed for an unstake using exact on-chain integer math:
 * `floor(receiptAmount * unstakeRate / RATE_SCALE)`.
 * @param {number|bigint|string} receiptAmount
 * @param {number|bigint|string} unstakeRate
 * @returns {bigint}
 */
export function previewUnstake(receiptAmount, unstakeRate) {
  const amt = toPositiveBigInt(receiptAmount, 'receiptAmount')
  const rate = toPositiveBigInt(unstakeRate, 'unstakeRate')
  return (amt * rate) / BigInt(RATE_SCALE)
}

/**
 * Resolve a cluster-agnostic IDL artifact for a target release and client surface.
 * @param {Object} [opts]
 * @param {'deployed'|'latest'} [opts.target='deployed']
 * @param {'public'|'admin'} [opts.surface='public']
 * @param {string|PublicKey} [opts.programAddress=SYNATRA_PROGRAM_ADDRESS]
 * @returns {Object}
 */
export function resolveIdl({
  target = 'deployed',
  surface = 'public',
  programAddress = SYNATRA_PROGRAM_ADDRESS,
} = {}) {
  const group = IDL_MATRIX[target]
  if (!group) {
    throw new Error(`Invalid IDL target "${target}". Expected "deployed" or "latest".`)
  }
  const base = group[surface]
  if (!base) {
    throw new Error(`Invalid IDL surface "${surface}". Expected "public" or "admin".`)
  }
  const address =
    programAddress instanceof PublicKey
      ? programAddress.toBase58()
      : String(programAddress || SYNATRA_PROGRAM_ADDRESS)
  return { ...structuredClone(base), address }
}

/**
 * Derive a Synatra program PDA from a UTF-8 seed string.
 * @param {PublicKey|string} programId
 * @param {string} seed
 * @returns {PublicKey}
 */
export function getPda(programId, seed) {
  const key = programId instanceof PublicKey ? programId : new PublicKey(programId)
  const encoder = new TextEncoder()
  const [pdaPublicKey] = PublicKey.findProgramAddressSync([encoder.encode(seed)], key)
  return pdaPublicKey
}

/**
 * Derive the Global PDA (`"global"`).
 * @param {PublicKey|string} programId
 * @returns {PublicKey}
 */
export function getGlobalPda(programId) {
  return getPda(programId, 'global')
}

/**
 * Derive a Pool PDA (`"pool-{id}"`).
 * @param {PublicKey|string} programId
 * @param {number|bigint|string} poolId
 * @returns {PublicKey}
 */
export function getPoolPda(programId, poolId) {
  return getPda(programId, `pool-${poolId}`)
}

/**
 * Derive a ClaimRecord PDA (`"claim-{poolId}-{nonce}"`).
 * @param {PublicKey|string} programId
 * @param {number|bigint|string} poolId
 * @param {number|bigint|string} nonce
 * @returns {PublicKey}
 */
export function getClaimRecordPda(programId, poolId, nonce) {
  return getPda(programId, `claim-${poolId}-${nonce}`)
}

/**
 * Derive the SPL Associated Token Account address.
 * @param {PublicKey|string} owner
 * @param {PublicKey|string} mint
 * @returns {PublicKey}
 */
export function getAta(owner, mint) {
  const ownerKey = owner instanceof PublicKey ? owner : new PublicKey(owner)
  const mintKey = mint instanceof PublicKey ? mint : new PublicKey(mint)
  const [ataPublicKey] = PublicKey.findProgramAddressSync(
    [ownerKey.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mintKey.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )
  return ataPublicKey
}

export function asPublicKey(value, label = 'publicKey') {
  if (!value) throw new Error(`Missing ${label}`)
  return value instanceof PublicKey ? value : new PublicKey(value)
}

export class SynatraCore {
  /**
   * @param {string} rpcUrl
   * @param {import('@solana/web3.js').Keypair|null} [userKeypair=null]
   * @param {string} [synatraApiUrl=SYNATRA_API_URL]
   * @param {number} [priorityFeeMicroLamports=0]
   * @param {boolean} [enableLogging=false]
   * @param {Object|string} [options={}]
   */
  constructor(
    rpcUrl,
    userKeypair = null,
    synatraApiUrl = SYNATRA_API_URL,
    priorityFeeMicroLamports = 0,
    enableLogging = false,
    options = {}
  ) {
    const opts = typeof options === 'string' ? { programAddress: options } : options || {}
    const {
      programAddress = SYNATRA_PROGRAM_ADDRESS,
      idlTarget = 'deployed',
      surface = 'public',
      commitment = 'confirmed',
    } = opts

    /** @type {'deployed'|'latest'} */
    this.idlTarget = idlTarget
    /** @type {'public'|'admin'} */
    this.surface = surface
    /** @type {import('@solana/web3.js').PublicKey} */
    this.programPublicKey = asPublicKey(programAddress, 'programAddress')
    /** @type {Object} */
    this.idl = resolveIdl({
      target: idlTarget,
      surface,
      programAddress: this.programPublicKey,
    })
    /** @type {import('@solana/web3.js').Connection} */
    this.connection = new Connection(rpcUrl, commitment)
    /** @type {import('@coral-xyz/anchor').AnchorProvider} */
    this.provider = new AnchorProvider(
      this.connection,
      userKeypair ? new Wallet(userKeypair) : {},
      { commitment }
    )
    /** @type {import('@coral-xyz/anchor').Program} */
    this.program = new Program(this.idl, this.provider)
    /** @type {number} */
    this.priorityFeeMicroLamports = priorityFeeMicroLamports
    /** @type {import('@solana/web3.js').PublicKey} */
    this.globalPublicKey = this._getPda('global')
    /** @type {import('@solana/web3.js').PublicKey|undefined} */
    this.userPublicKey = userKeypair ? userKeypair.publicKey : undefined
    /** @type {string} */
    this.synatraApiUrl = synatraApiUrl
    /** @type {boolean} */
    this.enableLogging = enableLogging
    /** @type {number} */
    this.apiTimeoutMs = opts.apiTimeoutMs ?? 10_000
    /** @type {Map<string, Promise<any>>} */
    this._inflight = new Map()
    setProvider(this.provider)
  }

  /**
   * @param {import('@coral-xyz/anchor').Wallet} wallet
   * @returns {void}
   */
  setWallet(wallet) {
    this.provider.wallet = wallet
    this.userPublicKey = wallet?.publicKey
  }

  /**
   * @returns {void}
   */
  removeWallet() {
    this.provider.wallet = {}
    this.userPublicKey = undefined
  }

  /**
   * @param {import('@coral-xyz/anchor').Provider} provider
   * @returns {void}
   */
  setProvider(provider) {
    this.provider = provider
    this.program = new Program(this.idl, this.provider)
    if (provider.connection) this.connection = provider.connection
    if (provider.wallet?.publicKey) this.userPublicKey = provider.wallet.publicKey
    else if (provider.publicKey) this.userPublicKey = provider.publicKey
    setProvider(this.provider)
  }

  /**
   * @param {number} priorityFeeMicroLamports
   * @returns {void}
   */
  setPriorityFee(priorityFeeMicroLamports) {
    this.priorityFeeMicroLamports = priorityFeeMicroLamports
  }

  /**
   * @returns {import('@solana/web3.js').TransactionInstruction}
   */
  _addPriorityFee() {
    return ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: this.priorityFeeMicroLamports,
    })
  }

  /**
   * @param {string} seed
   * @returns {import('@solana/web3.js').PublicKey}
   */
  _getPda(seed) {
    return getPda(this.programPublicKey, seed)
  }

  _validateWallet(overrideKey) {
    const key = overrideKey ? asPublicKey(overrideKey, 'userPublicKey') : this.userPublicKey
    if (!key) throw new Error('No wallet set')
    return key
  }

  _validatePoolId(poolId) {
    if (typeof poolId !== 'number' || !Number.isInteger(poolId) || poolId < 0) {
      throw new Error('Invalid pool ID')
    }
  }

  _validateAmount(amount) {
    if (typeof amount === 'number') {
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be positive')
      return
    }
    if (typeof amount === 'bigint') {
      if (amount <= 0n) throw new Error('Amount must be positive')
      return
    }
    if (typeof amount === 'string' && /^\d+$/.test(amount) && BigInt(amount) > 0n) {
      return
    }
    throw new Error('Amount must be positive')
  }

  _toBn(value) {
    return new BN(typeof value === 'bigint' ? value.toString(10) : value)
  }

  async _validateTokenBalance(tokenMint, requiredAmount) {
    const required = BigInt(typeof requiredAmount === 'number' ? Math.trunc(requiredAmount) : requiredAmount)
    if (tokenMint.toString() === SOLANA_TOKEN_ADDRESS) {
      const balance = BigInt(await this.connection.getBalance(this.userPublicKey))
      if (balance < required) throw new Error('Insufficient SOL balance')
    } else {
      const userTokenAta = this._getAta(this.userPublicKey, tokenMint)
      try {
        const balance = await this.connection.getTokenAccountBalance(userTokenAta)
        if (BigInt(balance.value.amount) < required) {
          throw new Error('Insufficient token balance')
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'Insufficient token balance') throw err
        throw new Error('Token account not found or insufficient balance')
      }
    }
  }

  /**
   * @param {import('@solana/web3.js').PublicKey} userPublicKey
   * @param {import('@solana/web3.js').PublicKey} tokenPublicKey
   * @returns {import('@solana/web3.js').PublicKey}
   */
  _getAta(userPublicKey, tokenPublicKey) {
    return getAta(userPublicKey, tokenPublicKey)
  }

  /**
   * @param {number} poolId
   * @returns {import('@solana/web3.js').PublicKey}
   */
  _getPoolPublicKey(poolId) {
    return getPoolPda(this.programPublicKey, poolId)
  }

  /**
   * @param {number} poolId
   * @param {number} nonce
   * @returns {import('@solana/web3.js').PublicKey}
   */
  _getClaimRecordPublicKey(poolId, nonce) {
    return getClaimRecordPda(this.programPublicKey, poolId, nonce)
  }

  /**
   * @param {number} poolId
   * @returns {Promise<Object|null>}
   */
  async getPool(poolId) {
    this._validatePoolId(poolId)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    let pool = null
    try {
      pool = await this.program.account.pool.fetch(poolPublicKey)
      pool.id = Number(pool.id)
      pool.stakeRate = Number(pool.stakeRate)
      pool.unstakeRate = Number(pool.unstakeRate)
      pool.receiptMaxSupply = Number(pool.receiptMaxSupply)
      pool.nonce = Number(pool.nonce)
    } catch (err) {
      if (this.enableLogging) {
        console.error('pool not found:', err)
      }
    }
    return pool
  }

  /**
   * @param {number} poolId
   * @param {number} nonce
   * @returns {Promise<Object|null>}
   */
  async getClaimRecord(poolId, nonce) {
    this._validatePoolId(poolId)
    const claimRecordPublicKey = this._getClaimRecordPublicKey(poolId, nonce)
    try {
      const record = await this.program.account.claimRecord.fetch(claimRecordPublicKey)
      return {
        poolId: Number(record.poolId),
        claimer: record.claimer,
        nonce: Number(record.nonce),
        receiptAmount: Number(record.receiptAmount),
        unstakeRate: Number(record.unstakeRate),
        fulfilled: record.fulfilled,
      }
    } catch (err) {
      if (this.enableLogging) {
        console.error('claim record not found:', err)
      }
      return null
    }
  }

  /**
   * The slot a confirmed transaction landed in, or null if the node has no status.
   * @param {string} signature
   * @returns {Promise<number|null>}
   */
  async getSignatureSlot(signature) {
    const { value } = await this.connection.getSignatureStatus(signature)
    return value?.slot ?? null
  }

  /**
   * Fetch current receipt token supply by pool ID (number) or mint PublicKey/address.
   * @param {number|PublicKey|string} poolIdOrMint
   * @returns {Promise<number>}
   */
  async getCurrentSupply(poolIdOrMint) {
    let mintKey
    if (poolIdOrMint instanceof PublicKey || typeof poolIdOrMint === 'string') {
      mintKey = asPublicKey(poolIdOrMint, 'receiptTokenMint')
    } else {
      const pool = await this.getPool(poolIdOrMint)
      if (!pool) throw new Error('Pool not found')
      mintKey = pool.receiptToken
    }
    const tokenMint = await getMint(this.connection, mintKey)
    return Number(tokenMint.supply)
  }

  async _fetchPoolCountFromChain() {
    const info = await this.connection.getAccountInfo(this.globalPublicKey)
    if (!info || info.data.length < 48) return 0
    // Global layout: 8-byte discriminator + 32-byte admin pubkey + 8-byte u64 count.
    return Number(info.data.readBigUInt64LE(40))
  }

  /**
   * Build an unsigned stake instruction without requiring a private key or connected wallet.
   * @param {number} poolId
   * @param {number} amount
   * @param {Object} [opts]
   * @param {PublicKey|string} [opts.userPublicKey]
   * @param {PublicKey|string} [opts.payerPublicKey]
   * @param {Object} [opts.pool]
   * @returns {Promise<TransactionInstruction>}
   */
  async buildStakeInstruction(poolId, amount, opts = {}) {
    this._validatePoolId(poolId)
    this._validateAmount(amount)
    const signer = this._validateWallet(opts.userPublicKey)
    const payer = opts.payerPublicKey ? asPublicKey(opts.payerPublicKey, 'payerPublicKey') : signer
    const pool = opts.pool || (await this.getPool(poolId))
    if (!pool) throw new Error('Pool not found')

    const poolPublicKey = this._getPoolPublicKey(poolId)
    const stakeToken = asPublicKey(pool.stakeToken, 'stakeToken')
    const receiptToken = asPublicKey(pool.receiptToken, 'receiptToken')
    const userReceiptAta = this._getAta(signer, receiptToken)

    if (stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.program.methods
        .stakeSol(this._toBn(amount))
        .accounts({
          signer,
          payer,
          pool: poolPublicKey,
          receiptToken,
          userReceiptAta,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction()
    }

    return this.program.methods
      .stakeToken(this._toBn(amount))
      .accounts({
        signer,
        payer,
        pool: poolPublicKey,
        stakeToken,
        receiptToken,
        userStakeAta: this._getAta(signer, stakeToken),
        userReceiptAta,
        poolStakeAta: this._getAta(poolPublicKey, stakeToken),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  /**
   * Build an unsigned unstake instruction without requiring a private key or connected wallet.
   * @param {number} poolId
   * @param {number} receiptAmount
   * @param {Object} [opts]
   * @param {PublicKey|string} [opts.userPublicKey]
   * @param {PublicKey|string} [opts.payerPublicKey]
   * @param {Object} [opts.pool]
   * @returns {Promise<TransactionInstruction>}
   */
  async buildUnstakeInstruction(poolId, receiptAmount, opts = {}) {
    this._validatePoolId(poolId)
    this._validateAmount(receiptAmount)
    const signer = this._validateWallet(opts.userPublicKey)
    const payer = opts.payerPublicKey ? asPublicKey(opts.payerPublicKey, 'payerPublicKey') : signer
    const pool = opts.pool || (await this.getPool(poolId))
    if (!pool) throw new Error('Pool not found')

    const poolPublicKey = this._getPoolPublicKey(poolId)
    const receiptToken = asPublicKey(pool.receiptToken, 'receiptToken')
    const claimRecordPublicKey = this._getClaimRecordPublicKey(poolId, pool.nonce)
    const userReceiptAta = this._getAta(signer, receiptToken)

    return this.program.methods
      .unstake(this._toBn(receiptAmount))
      .accounts({
        signer,
        payer,
        pool: poolPublicKey,
        receiptToken,
        userReceiptAta,
        claimRecord: claimRecordPublicKey,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  /**
   * @param {number} poolId
   * @param {number} amount
   * @returns {Promise<string>} Transaction signature
   */
  async stake(poolId, amount) {
    this._validateWallet()
    this._validatePoolId(poolId)
    this._validateAmount(amount)

    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const { stakeToken, receiptToken } = pool
    await this._validateTokenBalance(stakeToken, amount)
    const userReceiptAta = this._getAta(this.userPublicKey, receiptToken)

    if (stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.program.methods
        .stakeSol(this._toBn(amount))
        .accounts({
          signer: this.userPublicKey,
          payer: this.userPublicKey,
          pool: poolPublicKey,
          receiptToken,
          userReceiptAta,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .preInstructions([this._addPriorityFee()])
        .rpc()
    }

    return this.program.methods
      .stakeToken(this._toBn(amount))
      .accounts({
        signer: this.userPublicKey,
        payer: this.userPublicKey,
        pool: poolPublicKey,
        stakeToken,
        receiptToken,
        userStakeAta: this._getAta(this.userPublicKey, stakeToken),
        userReceiptAta,
        poolStakeAta: this._getAta(poolPublicKey, stakeToken),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .preInstructions([this._addPriorityFee()])
      .rpc()
  }

  /**
   * @param {number} poolId
   * @param {number} receiptAmount
   * @returns {Promise<string>} Transaction signature
   */
  async unstake(poolId, receiptAmount) {
    this._validateWallet()
    this._validatePoolId(poolId)
    this._validateAmount(receiptAmount)

    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const { receiptToken, nonce } = pool
    await this._validateTokenBalance(receiptToken, receiptAmount)
    const claimRecordPublicKey = this._getClaimRecordPublicKey(poolId, nonce)
    const userReceiptAta = this._getAta(this.userPublicKey, receiptToken)

    return this.program.methods
      .unstake(this._toBn(receiptAmount))
      .accounts({
        signer: this.userPublicKey,
        payer: this.userPublicKey,
        pool: poolPublicKey,
        receiptToken,
        userReceiptAta,
        claimRecord: claimRecordPublicKey,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .preInstructions([this._addPriorityFee()])
      .rpc()
  }

  _deserializeInstruction(instruction) {
    return new TransactionInstruction({
      programId: new PublicKey(instruction.programId),
      keys: instruction.accounts.map((account) => ({
        pubkey: new PublicKey(account.pubkey),
        isSigner: account.isSigner,
        isWritable: account.isWritable,
      })),
      data: Buffer.from(instruction.data, 'base64'),
    })
  }

  async _getAddressLookupTables(addresses = []) {
    if (!addresses.length) return []
    const keys = addresses.map((address) => new PublicKey(address))
    const accounts = await this.connection.getMultipleAccountsInfo(keys)
    return accounts
      .map((account, i) =>
        account
          ? new AddressLookupTableAccount({
              key: keys[i],
              state: AddressLookupTableAccount.deserialize(account.data),
            })
          : null
      )
      .filter(Boolean)
  }

  _composeComputeBudget(jupiterInstructions = []) {
    const budget = [this._addPriorityFee()]
    for (const instruction of jupiterInstructions) {
      const data = Buffer.from(instruction.data, 'base64')
      if (data[0] === SET_COMPUTE_UNIT_PRICE) continue
      if (data[0] === SET_COMPUTE_UNIT_LIMIT) {
        budget.push(
          ComputeBudgetProgram.setComputeUnitLimit({
            units: data.readUInt32LE(1) + STAKE_COMPUTE_UNITS,
          })
        )
        continue
      }
      budget.push(this._deserializeInstruction(instruction))
    }
    return budget
  }

  /**
   * Swap through Jupiter and stake the proceeds in a single versioned transaction.
   * @param {number} poolId
   * @param {Object} swapInstructions
   * @param {number} stakeAmount
   * @returns {Promise<string>} Transaction signature
   */
  async zap(poolId, swapInstructions, stakeAmount) {
    this._validateWallet()
    const instructions = [
      ...this._composeComputeBudget(swapInstructions.computeBudgetInstructions),
      ...(swapInstructions.setupInstructions ?? []).map((i) => this._deserializeInstruction(i)),
      this._deserializeInstruction(swapInstructions.swapInstruction),
    ]
    if (swapInstructions.cleanupInstruction) {
      instructions.push(this._deserializeInstruction(swapInstructions.cleanupInstruction))
    }
    instructions.push(await this.buildStakeInstruction(poolId, stakeAmount))

    const lookupTables = await this._getAddressLookupTables(
      swapInstructions.addressLookupTableAddresses
    )
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash()
    const message = new TransactionMessage({
      payerKey: this.userPublicKey,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message(lookupTables)

    const signed = await this.provider.wallet.signTransaction(new VersionedTransaction(message))
    const signature = await this.connection.sendRawTransaction(signed.serialize())
    const confirmation = await this.connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      'confirmed'
    )
    if (confirmation?.value?.err) {
      const error = new Error(`Transaction failed on-chain: ${signature}`)
      error.signature = signature
      error.txError = confirmation.value.err
      const failedIndex = confirmation.value.err?.InstructionError?.[0]
      const failedProgram =
        typeof failedIndex === 'number' ? instructions[failedIndex]?.programId : undefined
      if (failedProgram) error.failedProgramId = failedProgram.toBase58()
      if (typeof this.connection.getTransaction === 'function') {
        try {
          const tx = await this.connection.getTransaction(signature, {
            commitment: 'confirmed',
            maxSupportedTransactionVersion: 0,
          })
          const logs = tx?.meta?.logMessages
          if (Array.isArray(logs)) error.logs = logs
        } catch {
          // Best-effort log attribution; preserve the on-chain error.
        }
      }
      throw error
    }
    return signature
  }

  async _fetchJson(path) {
    if (!this.synatraApiUrl) return null
    const base = this.synatraApiUrl.replace(/\/+$/, '')
    const url = `${base}${path}`
    let request = this._inflight.get(url)
    if (!request) {
      const init =
        this.apiTimeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
          ? { signal: AbortSignal.timeout(this.apiTimeoutMs) }
          : undefined
      request = (init ? fetch(url, init) : fetch(url))
        .then((response) => {
          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`)
          }
          return response.json()
        })
        .finally(() => {
          if (this._inflight.get(url) === request) this._inflight.delete(url)
        })
      this._inflight.set(url, request)
    }
    return request
  }

  /**
   * @param {PublicKey|string} [address]
   * @returns {Promise<Array>}
   */
  async getClaims(address) {
    const owner = address ? asPublicKey(address, 'address') : this._validateWallet()
    if (!this.synatraApiUrl) return []
    try {
      return await this._fetchJson(`/claims/users/${owner.toString()}`)
    } catch (err) {
      if (err instanceof TypeError) {
        throw new Error('Network error: Unable to fetch claims')
      }
      throw err
    }
  }

  /**
   * Fetch all pools from the Synatra API, or read them from chain in a batched
   * `getMultipleAccountsInfo` fallback (discovering pool IDs dynamically from `Global.count`
   * when `poolIds` is omitted).
   * @param {number[]|null} [poolIds=null]
   * @param {{ knownReceiptMints?: Array<string|PublicKey> }} [opts={}]
   * @returns {Promise<Array>}
   */
  async getPools(poolIds = null, opts = {}) {
    if (this.synatraApiUrl) {
      try {
        return await this._fetchJson('/pools')
      } catch (err) {
        if (this.enableLogging) {
          console.error('Could not retrieve pool data from API:', err)
        }
      }
    }
    return this._getPoolsFromChain(poolIds, opts)
  }

  async _getPoolsFromChain(poolIds = null, opts = {}) {
    let ids = poolIds
    if (!Array.isArray(ids)) {
      const count = await this._fetchPoolCountFromChain()
      if (!count) return []
      ids = Array.from({ length: count }, (_, i) => i)
    }
    if (!ids.length) return []

    const poolKeys = ids.map((id) => this._getPoolPublicKey(id))
    const knownMints = [
      ...new Set((opts?.knownReceiptMints || []).filter(Boolean).map((m) => String(m))),
    ]
    let infos
    try {
      infos = await this.connection.getMultipleAccountsInfo([
        ...poolKeys,
        ...knownMints.map((m) => new PublicKey(m)),
      ])
    } catch (err) {
      if (this.enableLogging) {
        console.error('pools not readable from chain:', err)
      }
      return []
    }

    const supplies = new Map()
    knownMints.forEach((mint, i) => {
      const info = infos[poolKeys.length + i]
      if (info) {
        try {
          supplies.set(mint, Number(unpackMint(new PublicKey(mint), info).supply))
        } catch {
          // Ignore unreadable mint account.
        }
      }
    })

    const pools = []
    poolKeys.forEach((_key, i) => {
      if (!infos[i]) return
      try {
        pools.push(this.program.coder.accounts.decode('pool', infos[i].data))
      } catch (err) {
        if (this.enableLogging) {
          console.error(`pool ${ids[i]} not decodable:`, err)
        }
      }
    })

    const missing = [
      ...new Set(pools.map((p) => p.receiptToken.toString()).filter((m) => !supplies.has(m))),
    ]
    if (missing.length) {
      try {
        const extra = await this.connection.getMultipleAccountsInfo(
          missing.map((m) => new PublicKey(m))
        )
        missing.forEach((mint, i) => {
          if (extra[i]) {
            try {
              supplies.set(mint, Number(unpackMint(new PublicKey(mint), extra[i]).supply))
            } catch {
              // Ignore unreadable mint account.
            }
          }
        })
      } catch (err) {
        if (this.enableLogging) {
          console.error('receipt mints not readable from chain:', err)
        }
      }
    }

    return pools.map((pool) => {
      const receiptTokenMint = pool.receiptToken.toString()
      return {
        id: Number(pool.id),
        stakeRate: Number(pool.stakeRate),
        unstakeRate: Number(pool.unstakeRate),
        nonce: Number(pool.nonce),
        maxSupply: Number(pool.receiptMaxSupply),
        stakeTokenMint: pool.stakeToken.toString(),
        receiptTokenMint,
        currentSupply: supplies.get(receiptTokenMint),
      }
    })
  }

  async getTransactions(address, limit = 20, offset = 0) {
    if (!this.synatraApiUrl || !address) return []
    return this._fetchJson(`/transactions/users/${address}?limit=${limit}&offset=${offset}`)
  }

  async getApys() {
    if (!this.synatraApiUrl) return null
    return this._fetchJson('/apys')
  }

  async getPoolApy(poolId) {
    if (!this.synatraApiUrl) return null
    return this._fetchJson(`/pools/${poolId}/apy`)
  }

  async getPoolsHistory(days = 90) {
    if (!this.synatraApiUrl) return null
    if (days === null || days === undefined) {
      return this._fetchJson('/pools/history')
    }
    const DAY = 86400
    const from = Math.floor(Date.now() / 1000 / DAY) * DAY - days * DAY
    return this._fetchJson(`/pools/history?from=${from}`)
  }

  async getStats() {
    if (!this.synatraApiUrl) return []
    return this._fetchJson('/stats/pools')
  }

  async getPrices() {
    if (!this.synatraApiUrl) return null
    return this._fetchJson('/history/floors/pools')
  }

  async getLatestPrices() {
    if (!this.synatraApiUrl) return null
    return this._fetchJson('/prices')
  }
}
