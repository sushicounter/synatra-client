import type { Keypair, PublicKey, TransactionInstruction } from '@solana/web3.js';
import type {
  BuildInstructionOptions,
  ClaimRecordAccount,
  IdlTarget,
  PoolAccount,
  ResolveIdlOptions,
  SynatraClient,
  SynatraClientOptions,
} from './index.d.ts';

export type {
  BuildInstructionOptions,
  ClaimRecordAccount,
  IdlTarget,
  PoolAccount,
  ResolveIdlOptions,
  SynatraClientOptions,
};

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
} from './index.d.ts';

export interface GlobalAccount {
  admin: PublicKey;
  count: number | string;
  allowPublicPoolCreation?: boolean;
  [key: string]: unknown;
}

export interface AdminSignerOptions {
  signer?: PublicKey | string;
  manager?: PublicKey | string;
  payer?: PublicKey | string;
}

export interface CreatePoolParams {
  poolId?: number;
  manager: PublicKey | string;
  oracle: PublicKey | string;
  stakeToken: PublicKey | string;
  receiptToken: PublicKey | string;
  stakeRate: number;
  unstakeRate: number;
  receiptMaxSupply: number;
  nonce?: number;
}

export declare class SynatraAdminClient extends SynatraClient {
  surface: 'admin';

  constructor(
    rpcUrl: string,
    userKeypair?: Keypair | null,
    synatraApiUrl?: string,
    priorityFeeMicroLamports?: number,
    enableLogging?: boolean,
    options?: SynatraClientOptions | string
  );

  getGlobal(): Promise<GlobalAccount>;
  getPoolBalance(poolId: number): Promise<number>;
  getWithdrawableSol(poolId: number): Promise<number>;

  buildInitializeInstruction(
    adminPublicKey: PublicKey | string,
    count: number,
    allowPublicPoolCreation?: boolean,
    opts?: AdminSignerOptions
  ): Promise<TransactionInstruction>;
  initialize(
    adminPublicKey: PublicKey | string,
    count: number,
    allowPublicPoolCreation?: boolean
  ): Promise<string>;

  buildCreatePoolInstruction(params: CreatePoolParams, opts?: AdminSignerOptions): Promise<TransactionInstruction>;
  createPool(params: CreatePoolParams): Promise<string>;

  buildSetRatesInstruction(
    poolId: number,
    stakeRate: number,
    unstakeRate: number,
    opts?: AdminSignerOptions & { pool?: PoolAccount }
  ): Promise<TransactionInstruction>;
  setRates(poolId: number, stakeRate: number, unstakeRate: number): Promise<string>;

  buildUpdateLimitInstruction(
    poolId: number,
    newLimit: number,
    opts?: AdminSignerOptions & { pool?: PoolAccount }
  ): Promise<TransactionInstruction>;
  updateLimit(poolId: number, newLimit: number): Promise<string>;

  buildFulfillSolInstruction(
    poolId: number,
    nonce: number,
    opts?: AdminSignerOptions & { claimRecord?: ClaimRecordAccount }
  ): Promise<TransactionInstruction>;
  fulfillSol(poolId: number, nonce: number): Promise<string>;

  buildFulfillTokenInstruction(
    poolId: number,
    nonce: number,
    opts?: AdminSignerOptions & { pool?: PoolAccount; claimRecord?: ClaimRecordAccount }
  ): Promise<TransactionInstruction>;
  fulfillToken(poolId: number, nonce: number): Promise<string>;

  buildFulfillInstruction(
    poolId: number,
    nonce: number,
    opts?: AdminSignerOptions & { pool?: PoolAccount; claimRecord?: ClaimRecordAccount }
  ): Promise<TransactionInstruction>;
  fulfill(poolId: number, nonce: number): Promise<string>;

  buildWithdrawSolInstruction(
    poolId: number,
    amount: number,
    destination: PublicKey | string,
    opts?: AdminSignerOptions
  ): Promise<TransactionInstruction>;
  withdrawSol(poolId: number, amount: number, destination: PublicKey | string): Promise<string>;

  buildWithdrawTokenInstruction(
    poolId: number,
    amount: number,
    tokenMint: PublicKey | string,
    destination: PublicKey | string,
    opts?: AdminSignerOptions
  ): Promise<TransactionInstruction>;
  withdrawToken(
    poolId: number,
    amount: number,
    tokenMint: PublicKey | string,
    destination: PublicKey | string
  ): Promise<string>;

  buildWithdrawInstruction(
    poolId: number,
    amount: number,
    destination: PublicKey | string,
    opts?: AdminSignerOptions & { pool?: PoolAccount }
  ): Promise<TransactionInstruction>;
  withdraw(poolId: number, amount: number, destination: PublicKey | string): Promise<string>;

  buildUpdateConfigInstruction(
    newAdminPublicKey?: PublicKey | string | null,
    allowPublicPoolCreation?: boolean | null,
    opts?: AdminSignerOptions
  ): Promise<TransactionInstruction>;
  updateConfig(
    newAdminPublicKey?: PublicKey | string | null,
    allowPublicPoolCreation?: boolean | null
  ): Promise<string>;

  buildUpdatePoolRolesInstruction(
    poolId: number,
    newManagerPublicKey?: PublicKey | string | null,
    newOraclePublicKey?: PublicKey | string | null,
    opts?: AdminSignerOptions
  ): Promise<TransactionInstruction>;
  updatePoolRoles(
    poolId: number,
    newManagerPublicKey?: PublicKey | string | null,
    newOraclePublicKey?: PublicKey | string | null
  ): Promise<string>;
}
