import {
  RATE_SCALE,
  SOLANA_TOKEN_ADDRESS,
  SYNATRA_API_URL,
  SYNATRA_PROGRAM_ADDRESS,
  SynatraCore,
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
 * Public customer-facing Synatra staking client (reduced public IDL, zero admin mutators).
 */
export class SynatraClient extends SynatraCore {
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
      surface: 'public',
    })
  }
}
