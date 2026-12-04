import { web3 } from '@coral-xyz/anchor'
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from '@solana/spl-token'
import {
  BN,
  RATE_SCALE,
  SOLANA_TOKEN_ADDRESS,
  SYNATRA_API_URL,
  SYNATRA_PROGRAM_ADDRESS,
  SynatraCore,
  asPublicKey,
  getAta,
  getClaimRecordPda,
  getGlobalPda,
  getPda,
  getPoolPda,
  previewStake,
  previewUnstake,
  resolveIdl,
  toExactU64,
} from './src/core.js'

const { SystemProgram } = web3

export {
  RATE_SCALE,
  SOLANA_TOKEN_ADDRESS,
  SYNATRA_API_URL,
  SYNATRA_PROGRAM_ADDRESS,
  getAta,
  getClaimRecordPda,
  getGlobalPda,
  getPda,
  getPoolPda,
  previewStake,
  previewUnstake,
  resolveIdl,
  toExactU64,
}

/**
 * Full-featured Synatra admin/manager/oracle client (uses full IDL; supports both
 * unsigned instruction building for multisig/Observatory proposals and direct RPC signing).
 */
export class SynatraAdminClient extends SynatraCore {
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
    const normalized = typeof options === 'string' ? { programAddress: options } : options || {}
    super(rpcUrl, userKeypair, synatraApiUrl, priorityFeeMicroLamports, enableLogging, {
      ...normalized,
      surface: 'admin',
    })
  }

  _requireMethod(methodName) {
    const fn = this.program.methods?.[methodName]
    if (!fn) {
      throw new Error(
        `Instruction "${methodName}" is not available on IDL target "${this.idlTarget}". Pass { idlTarget: "latest" } to target undeployed main instructions.`
      )
    }
    return fn
  }

  /**
   * @returns {Promise<Object>}
   */
  async getGlobal() {
    const global = await this.program.account.global.fetch(this.globalPublicKey)
    return {
      ...global,
      count: toExactU64(global.count),
    }
  }

  /**
   * @param {number} poolId
   * @returns {Promise<number>}
   */
  async getPoolBalance(poolId) {
    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    const poolPublicKey = this._getPoolPublicKey(poolId)
    if (pool.stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.connection.getBalance(poolPublicKey)
    }
    const poolAta = this._getAta(poolPublicKey, pool.stakeToken)
    try {
      const balance = await this.connection.getTokenAccountBalance(poolAta)
      return Number(balance.value.amount)
    } catch {
      return 0
    }
  }

  /**
   * @param {number} poolId
   * @returns {Promise<number>}
   */
  async getWithdrawableSol(poolId) {
    this._validatePoolId(poolId)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const accountInfo = await this.connection.getAccountInfo(poolPublicKey)
    if (!accountInfo) throw new Error('Pool account not found')
    const rentExempt = await this.connection.getMinimumBalanceForRentExemption(
      accountInfo.data.length
    )
    return Math.max(0, accountInfo.lamports - rentExempt)
  }

  async _sendWithPriority(builder) {
    return builder.preInstructions([this._addPriorityFee()]).rpc()
  }

  async buildInitializeInstruction(adminPublicKey, count, allowPublicPoolCreation = false, opts = {}) {
    const signer = this._validateWallet(opts.signer)
    const admin = asPublicKey(adminPublicKey, 'adminPublicKey')
    return this._requireMethod('initialize')(admin, new BN(count), Boolean(allowPublicPoolCreation))
      .accounts({
        signer,
        global: this.globalPublicKey,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async initialize(adminPublicKey, count, allowPublicPoolCreation = false) {
    const signer = this._validateWallet()
    const admin = asPublicKey(adminPublicKey, 'adminPublicKey')
    return this._sendWithPriority(
      this._requireMethod('initialize')(admin, new BN(count), Boolean(allowPublicPoolCreation)).accounts({
        signer,
        global: this.globalPublicKey,
        systemProgram: SystemProgram.programId,
      })
    )
  }

  async buildCreatePoolInstruction(params, opts = {}) {
    const signer = this._validateWallet(opts.signer)
    const {
      manager,
      oracle,
      stakeToken,
      receiptToken,
      stakeRate,
      unstakeRate,
      receiptMaxSupply,
      nonce = 0,
      poolId,
    } = params
    const resolvedPoolId =
      poolId !== undefined ? Number(poolId) : Number((await this.getGlobal()).count)
    this._validatePoolId(resolvedPoolId)
    const poolPublicKey = this._getPoolPublicKey(resolvedPoolId)

    return this._requireMethod('createPool')(
      asPublicKey(manager, 'manager'),
      asPublicKey(oracle, 'oracle'),
      asPublicKey(stakeToken, 'stakeToken'),
      new BN(stakeRate),
      new BN(unstakeRate),
      new BN(receiptMaxSupply),
      new BN(nonce)
    )
      .accounts({
        signer,
        global: this.globalPublicKey,
        pool: poolPublicKey,
        receiptToken: asPublicKey(receiptToken, 'receiptToken'),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async createPool(params) {
    const ix = await this.buildCreatePoolInstruction(params)
    const tx = new web3.Transaction().add(this._addPriorityFee(), ix)
    return this.provider.sendAndConfirm(tx)
  }

  async buildSetRatesInstruction(poolId, stakeRate, unstakeRate, opts = {}) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet(opts.signer)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    return this._requireMethod('setRates')(new BN(stakeRate), new BN(unstakeRate))
      .accounts({
        signer,
        pool: poolPublicKey,
      })
      .instruction()
  }

  async setRates(poolId, stakeRate, unstakeRate) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet()
    return this._sendWithPriority(
      this._requireMethod('setRates')(new BN(stakeRate), new BN(unstakeRate)).accounts({
        signer,
        pool: this._getPoolPublicKey(poolId),
      })
    )
  }

  async buildUpdateLimitInstruction(poolId, newLimit, opts = {}) {
    this._validatePoolId(poolId)
    const manager = this._validateWallet(opts.manager || opts.signer)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    return this._requireMethod('updateLimit')(new BN(newLimit))
      .accounts({
        manager,
        pool: poolPublicKey,
      })
      .instruction()
  }

  async updateLimit(poolId, newLimit) {
    this._validatePoolId(poolId)
    const manager = this._validateWallet()
    return this._sendWithPriority(
      this._requireMethod('updateLimit')(new BN(newLimit)).accounts({
        manager,
        pool: this._getPoolPublicKey(poolId),
      })
    )
  }

  async buildFulfillSolInstruction(poolId, nonce, opts = {}) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet(opts.signer)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const claimRecordPublicKey = this._getClaimRecordPublicKey(poolId, nonce)
    const record = opts.claimRecord || (await this.getClaimRecord(poolId, nonce))
    if (!record) throw new Error('Claim record not found')
    return this._requireMethod('fulfillSol')()
      .accounts({
        signer,
        pool: poolPublicKey,
        claimRecord: claimRecordPublicKey,
        claimer: asPublicKey(record.claimer, 'claimer'),
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async fulfillSol(poolId, nonce) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet()
    const record = await this.getClaimRecord(poolId, nonce)
    if (!record) throw new Error('Claim record not found')
    return this._sendWithPriority(
      this._requireMethod('fulfillSol')().accounts({
        signer,
        pool: this._getPoolPublicKey(poolId),
        claimRecord: this._getClaimRecordPublicKey(poolId, nonce),
        claimer: asPublicKey(record.claimer, 'claimer'),
        systemProgram: SystemProgram.programId,
      })
    )
  }

  async buildFulfillTokenInstruction(poolId, nonce, opts = {}) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet(opts.signer)
    const pool = opts.pool || (await this.getPool(poolId))
    if (!pool) throw new Error('Pool not found')
    const record = opts.claimRecord || (await this.getClaimRecord(poolId, nonce))
    if (!record) throw new Error('Claim record not found')

    const poolPublicKey = this._getPoolPublicKey(poolId)
    const claimRecordPublicKey = this._getClaimRecordPublicKey(poolId, nonce)
    const stakeToken = asPublicKey(pool.stakeToken, 'stakeToken')
    const claimer = asPublicKey(record.claimer, 'claimer')

    return this._requireMethod('fulfillToken')()
      .accounts({
        signer,
        pool: poolPublicKey,
        claimRecord: claimRecordPublicKey,
        stakeToken,
        claimer,
        fulfillerStakeAta: this._getAta(signer, stakeToken),
        claimerStakeAta: this._getAta(claimer, stakeToken),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async fulfillToken(poolId, nonce) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet()
    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    const record = await this.getClaimRecord(poolId, nonce)
    if (!record) throw new Error('Claim record not found')
    const stakeToken = asPublicKey(pool.stakeToken, 'stakeToken')
    const claimer = asPublicKey(record.claimer, 'claimer')
    return this._sendWithPriority(
      this._requireMethod('fulfillToken')().accounts({
        signer,
        pool: this._getPoolPublicKey(poolId),
        claimRecord: this._getClaimRecordPublicKey(poolId, nonce),
        stakeToken,
        claimer,
        fulfillerStakeAta: this._getAta(signer, stakeToken),
        claimerStakeAta: this._getAta(claimer, stakeToken),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
    )
  }

  async buildFulfillInstruction(poolId, nonce, opts = {}) {
    const pool = opts.pool || (await this.getPool(poolId))
    if (!pool) throw new Error('Pool not found')
    if (pool.stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.buildFulfillSolInstruction(poolId, nonce, opts)
    }
    return this.buildFulfillTokenInstruction(poolId, nonce, { ...opts, pool })
  }

  async fulfill(poolId, nonce) {
    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    if (pool.stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.fulfillSol(poolId, nonce)
    }
    return this.fulfillToken(poolId, nonce)
  }

  async buildWithdrawSolInstruction(poolId, amount, destination, opts = {}) {
    this._validatePoolId(poolId)
    this._validateAmount(amount)
    const manager = this._validateWallet(opts.manager || opts.signer)
    return this._requireMethod('withdrawSol')(new BN(amount))
      .accounts({
        manager,
        pool: this._getPoolPublicKey(poolId),
        destination: asPublicKey(destination, 'destination'),
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async withdrawSol(poolId, amount, destination) {
    this._validatePoolId(poolId)
    this._validateAmount(amount)
    const manager = this._validateWallet()
    return this._sendWithPriority(
      this._requireMethod('withdrawSol')(new BN(amount)).accounts({
        manager,
        pool: this._getPoolPublicKey(poolId),
        destination: asPublicKey(destination, 'destination'),
        systemProgram: SystemProgram.programId,
      })
    )
  }

  async buildWithdrawTokenInstruction(poolId, amount, tokenMint, destination, opts = {}) {
    this._validatePoolId(poolId)
    this._validateAmount(amount)
    const manager = this._validateWallet(opts.manager || opts.signer)
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const tokenPublicKey = asPublicKey(tokenMint, 'tokenMint')
    const destinationPublicKey = asPublicKey(destination, 'destination')
    return this._requireMethod('withdrawToken')(new BN(amount))
      .accounts({
        manager,
        pool: poolPublicKey,
        token: tokenPublicKey,
        destination: destinationPublicKey,
        poolAta: this._getAta(poolPublicKey, tokenPublicKey),
        destinationAta: this._getAta(destinationPublicKey, tokenPublicKey),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction()
  }

  async withdrawToken(poolId, amount, tokenMint, destination) {
    this._validatePoolId(poolId)
    this._validateAmount(amount)
    const manager = this._validateWallet()
    const poolPublicKey = this._getPoolPublicKey(poolId)
    const tokenPublicKey = asPublicKey(tokenMint, 'tokenMint')
    const destinationPublicKey = asPublicKey(destination, 'destination')
    return this._sendWithPriority(
      this._requireMethod('withdrawToken')(new BN(amount)).accounts({
        manager,
        pool: poolPublicKey,
        token: tokenPublicKey,
        destination: destinationPublicKey,
        poolAta: this._getAta(poolPublicKey, tokenPublicKey),
        destinationAta: this._getAta(destinationPublicKey, tokenPublicKey),
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
    )
  }

  async buildWithdrawInstruction(poolId, amount, destination, opts = {}) {
    const pool = opts.pool || (await this.getPool(poolId))
    if (!pool) throw new Error('Pool not found')
    if (pool.stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.buildWithdrawSolInstruction(poolId, amount, destination, opts)
    }
    return this.buildWithdrawTokenInstruction(poolId, amount, pool.stakeToken, destination, opts)
  }

  async withdraw(poolId, amount, destination) {
    const pool = await this.getPool(poolId)
    if (!pool) throw new Error('Pool not found')
    if (pool.stakeToken.toString() === SOLANA_TOKEN_ADDRESS) {
      return this.withdrawSol(poolId, amount, destination)
    }
    return this.withdrawToken(poolId, amount, pool.stakeToken, destination)
  }

  async buildUpdateConfigInstruction(newAdminPublicKey = null, allowPublicPoolCreation = null, opts = {}) {
    const signer = this._validateWallet(opts.signer)
    const admin = newAdminPublicKey ? asPublicKey(newAdminPublicKey, 'newAdminPublicKey') : null
    const flag = allowPublicPoolCreation === null ? null : Boolean(allowPublicPoolCreation)
    return this._requireMethod('updateConfig')(admin, flag)
      .accounts({
        signer,
        global: this.globalPublicKey,
      })
      .instruction()
  }

  async updateConfig(newAdminPublicKey = null, allowPublicPoolCreation = null) {
    const signer = this._validateWallet()
    const admin = newAdminPublicKey ? asPublicKey(newAdminPublicKey, 'newAdminPublicKey') : null
    const flag = allowPublicPoolCreation === null ? null : Boolean(allowPublicPoolCreation)
    return this._sendWithPriority(
      this._requireMethod('updateConfig')(admin, flag).accounts({
        signer,
        global: this.globalPublicKey,
      })
    )
  }

  async buildUpdatePoolRolesInstruction(
    poolId,
    newManagerPublicKey = null,
    newOraclePublicKey = null,
    opts = {}
  ) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet(opts.signer)
    const manager = newManagerPublicKey
      ? asPublicKey(newManagerPublicKey, 'newManagerPublicKey')
      : null
    const oracle = newOraclePublicKey
      ? asPublicKey(newOraclePublicKey, 'newOraclePublicKey')
      : null
    return this._requireMethod('updatePoolRoles')(manager, oracle)
      .accounts({
        signer,
        global: this.globalPublicKey,
        pool: this._getPoolPublicKey(poolId),
      })
      .instruction()
  }

  async updatePoolRoles(poolId, newManagerPublicKey = null, newOraclePublicKey = null) {
    this._validatePoolId(poolId)
    const signer = this._validateWallet()
    const manager = newManagerPublicKey
      ? asPublicKey(newManagerPublicKey, 'newManagerPublicKey')
      : null
    const oracle = newOraclePublicKey
      ? asPublicKey(newOraclePublicKey, 'newOraclePublicKey')
      : null
    return this._sendWithPriority(
      this._requireMethod('updatePoolRoles')(manager, oracle).accounts({
        signer,
        global: this.globalPublicKey,
        pool: this._getPoolPublicKey(poolId),
      })
    )
  }
}
