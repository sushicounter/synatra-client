// AUTO-GENERATED from openapi/synatra-api.json (synatraxyz/api).
// Do not edit by hand — run `npm run api:types` to regenerate.

export type Adjustment = {
  amount: number;
  categories: string;
  description?: string;
  slug: string;
  ticker: string;
};

export type ApyHistory = {
  "1y": Array<[number, number]>;
  "30d": Array<[number, number]>;
  "7d": Array<[number, number]>;
  "90d": Array<[number, number]>;
  alltime: Array<[number, number]>;
};

export type Apys = Record<string, CurrentApy>;

export type Category = {
  class: string;
  func?: string | null;
  label: string;
  source: string;
  ticker: string;
  type: string;
  wallet: string;
  weight: number;
};

export type Challenge = {
  challenge: string;
  expiresAt: number;
  message: string;
};

export type Channel = "staking" | "transfers" | "prices" | "positions";

export type Charts = {
  rate: number[][];
  supply: number[][];
};

export type CheckBody = {
  code?: string | null;
  durationMs?: number | null;
  lateAfter: number;
  name: string;
  reason?: string | null;
  status: Status;
};

export type CheckView = {
  badMs?: number | null;
  badReason: string;
  code: string;
  durationMs?: number | null;
  fails: number;
  lateAfterMs: number;
  name: string;
  okMs?: number | null;
  reason: string;
  reportMs?: number | null;
  reports: number;
  sinceMs?: number | null;
  state: string;
};

export type Claim = {
  address: string;
  caller?: string | null;
  claimAmount?: number | null;
  claimed: boolean;
  claimedDate?: string | null;
  claimedTransaction?: string | null;
  fulfilled: boolean;
  fulfilledDate?: string | null;
  fulfilledTransaction?: string | null;
  nonce: number;
  poolAddress: string;
  poolId: number;
  receiptAmount: number;
  unstakeDate: string;
  unstakeRate?: number | null;
  unstakeTransaction: string;
  user: string;
};

export type ConfigReply = {
  changed: boolean;
  sha256: string;
  strategy: string;
  version: number;
};

export type ConfigView = {
  config: Record<string, unknown>;
  latest?: number;
  receivedMs: number;
  sha256: string;
  strategy: string;
  version: number;
};

export type CurrentApy = {
  "1y"?: number | null;
  "30d"?: number | null;
  "7d"?: number | null;
  "90d"?: number | null;
  alltime?: number | null;
};

export type ErrorBody = {
  error: string;
};

export type Flows = {
  burned: number;
  inTok: number;
  minted: number;
  nIn: number;
  nOut: number;
  outTok: number;
  rates: number;
  wIn: number;
  wOut: number;
};

export type FormattedPoolStats = {
  address: string;
  categories: Record<string, number>;
  id: number;
  prices: Record<string, number | null>;
  supply?: number | null;
  timestamp?: number | null;
};

export type Grant = {
  role: Role;
  strategy: string;
};

export type HealthBody = {
  checks: CheckBody[];
};

export type HealthReply = {
  changed: number;
  stored: number;
  strategy: string;
};

export type HealthView = {
  checks: CheckView[];
  strategy: string;
};

export type Holders = {
  prices: Record<string, number>;
  users: UserHolding[];
};

export type HoldersSummary = {
  holders: number;
  pools: Record<string, PoolSummary>;
  totalProfitUsd: number;
  totalValueUsd: number;
};

export type Kind = "month" | "quarter" | "year";

export type LiveCommandId = number | string;

export type LiveData = {
  claims?: Claim[];
  pools?: Pool[];
  positions?: UserHolding[];
  prices?: Price[];
  transactions?: ParsedTx[];
  transfers?: Transfer[];
};

export type LiveErrorCode = "invalid_json" | "unknown_command" | "invalid_id" | "invalid_channels" | "unknown_channel" | "invalid_user" | "invalid_snapshot" | "user_not_allowed" | "too_many_subscriptions" | "rate_limited" | "snapshot_failed";

export type LiveMessage = {
  channel: Channel;
  data: LiveData;
  id?: LiveCommandId;
  type: "snapshot";
  user?: string;
} | {
  channels: string[];
  id?: LiveCommandId;
  type: "subscribed";
  user?: string;
} | {
  channels: string[];
  id?: LiveCommandId;
  type: "unsubscribed";
  user?: string;
} | {
  action: string;
  channel: Channel;
  data: LiveData;
  type: "update";
} | {
  at: number;
  type: "heartbeat";
} | {
  dropped: number;
  type: "lagged";
} | {
  code: LiveErrorCode;
  id?: LiveCommandId;
  message: string;
  type: "error";
};

export type LoginBody = {
  challenge: string;
  signature: string;
};

export type MethodCount = {
  count: number;
  method: ParsedTxMethod;
};

export type MethodCounts = {
  methods: MethodCount[];
};

export type MethodPage = {
  limit: number;
  method: ParsedTxMethod;
  offset: number;
  total: number;
  transactions: MethodTx[];
};

export type MethodPageBody = MethodPage | ErrorBody;

export type MethodTx = {
  blockTime: number;
  hash: string;
};

export type MonthRow = PoolReport & {
  period: PeriodInfo;
};

export type NotFound = {
  message: string;
};

export type ParsedTx = {
  amount?: number | null;
  caller?: string | null;
  claimAddress?: string | null;
  claimAmount?: number | null;
  index: number;
  manager?: string | null;
  method: ParsedTxMethod;
  newLimit?: number | null;
  nonce?: number | null;
  oracle?: string | null;
  poolAddress?: string | null;
  poolId?: number | null;
  receiptAmount?: number | null;
  receiptMaxSupply?: number | null;
  receiptToken?: string | null;
  signature: string;
  signer?: string | null;
  stakeRate?: number | null;
  stakeToken?: string | null;
  unix: number;
  unstakeRate?: number | null;
  user?: string | null;
};

export type ParsedTxMethod = "stake" | "unstake" | "fulfill" | "claim" | "withdraw" | "set-rates" | "update-limit" | "create-pool";

export type PeriodInfo = {
  kind: Kind;
  label: string;
  slug: string;
  t0: number;
  t1: number;
};

export type PeriodReports = {
  period: PeriodInfo;
  pools: PoolReport[];
};

export type Periods = {
  first?: number | null;
  nowMs: number;
  years: number[];
};

export type Pool = {
  address: string;
  apy?: number | null;
  currentSupply: number;
  decimals?: number | null;
  description?: string | null;
  id: number;
  manager: string;
  maxSupply: number;
  name?: string | null;
  nonce: number;
  oracle: string;
  receiptToken?: string | null;
  receiptTokenMint: string;
  stakeRate: number;
  stakeToken?: string | null;
  stakeTokenMint: string;
  treasury: number;
  unstakeRate: number;
};

export type PoolDetail = PoolReport & {
  charts: Charts;
  months: MonthRow[];
  period: PeriodInfo;
};

export type PoolHistories = Record<string, PoolHistory>;

export type PoolHistory = {
  apy?: ApyHistory;
  currentSupply: Array<[number, number]>;
  maxSupply: Array<[number, number]>;
  stakeRate: Array<[number, number]>;
  unstakeRate: Array<[number, number]>;
};

export type PoolHistoryOf = PoolHistory & {
  pool_id: number;
};

export type PoolHolding = {
  poolId: number;
  profitUsd: number;
  tokenBalance: number;
  valueUsd: number;
};

export type PoolReport = Stats & {
  flows: Flows;
  poolId: number;
  receipt: string;
  stake: string;
  usd0?: number | null;
  usd1?: number | null;
};

export type PoolReports = PeriodReports | YearReports;

export type PoolStats = {
  address: string;
  adjustments?: Adjustment[];
  categories?: Category[];
  date?: number | null;
  id: number;
  positions?: Position[];
  prices?: Record<string, number>;
  supply?: number | null;
  wallets?: string[];
};

export type PoolStatsBody = FormattedPoolStats | PoolStats;

export type PoolSummary = {
  holders: number;
  profitUsd: number;
  valueUsd: number;
};

export type Portfolio = {
  address: string;
  [key: string]: PortfolioDays;
};

export type PortfolioDayEntry = {
  balance?: number | null;
  costBasis?: number | null;
  date?: string | null;
  pnlTokens?: number | null;
  pnlUsd?: number | null;
  rate?: number | null;
  valueUsd?: number | null;
};

export type PortfolioDays = Record<string, PortfolioDayEntry>;

export type Position = {
  address?: string | null;
  amount: number;
  apr?: number;
  class: string;
  decimals?: number | null;
  price: number;
  source: string;
  ticker: string;
  type: string;
  wallet?: string | null;
};

export type Price = {
  pair: string;
  unix: number;
  value: number;
};

export type PriceDay = {
  date: string;
  [key: string]: number;
};

export type PriceHistory = Record<string, PriceDay>;

export type Role = "driver" | "admin";

export type RpcErrorObject = {
  code: number;
  data?: unknown;
  message: string;
};

export type RpcFailure = {
  error: RpcErrorObject;
  id: unknown;
  jsonrpc: string;
};

export type RpcMethod = "getBalance" | "getAccountInfo" | "getMultipleAccounts" | "getTokenAccountsByOwner" | "getLatestBlockhash" | "getMinimumBalanceForRentExemption" | "getSignatureStatuses" | "getRecentPrioritizationFees" | "getBlockHeight" | "sendTransaction" | "simulateTransaction";

export type RpcRequest = {
  id: unknown;
  jsonrpc: string;
  method: RpcMethod;
  params?: unknown[] | null;
};

export type RpcResponse = RpcResult | RpcFailure;

export type RpcResult = {
  id: unknown;
  jsonrpc: string;
  result: unknown;
};

export type Session = {
  address: string;
  admin: boolean;
  expiresAt: number;
  name: string;
  strategies: Grant[];
  token: string;
};

export type Stats = {
  apy: number;
  cap: number;
  days: number;
  end: number;
  r0: number;
  r1: number;
  ret: number;
  running: boolean;
  s0: number;
  s1: number;
  tvl0: number;
  tvl1: number;
  yieldTok: number;
};

export type Status = "ok" | "degraded" | "down";

export type Transfer = {
  amount: number;
  key?: string | null;
  poolAddress?: string | null;
  poolId: number;
  signature?: string | null;
  tokenAddress?: string | null;
  unix: number;
  user: string;
};

export type User = {
  address?: string | null;
  claims?: Claim[] | null;
  portfolio?: Record<string, PortfolioDays> | null;
  transactions?: ParsedTx[] | null;
  transfers?: Transfer[] | null;
};

export type UserHolding = {
  address: string;
  pools: PoolHolding[];
  totalProfitUsd: number;
  totalValueUsd: number;
};

export type YearReports = {
  periods: PeriodReports[];
  year: number;
};

export interface SynatraApiClientOptions {
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
}

export interface ApiRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface ClaimsQuery {
  fulfilled?: boolean;
  limit?: number;
  offset?: number;
}

export interface PoolHistoryQuery {
  window?: string;
}

export interface HoldersQuery {
  pool?: number | string;
  limit?: number;
  offset?: number;
}

export interface TransactionsQuery {
  limit?: number;
  offset?: number;
}

export declare const SYNATRA_API_URL: string;

export declare class SynatraApiClient {
  readonly baseUrl: string;
  constructor(options?: string | SynatraApiClientOptions);

  getPools(options?: ApiRequestOptions): Promise<PoolSummary[]>;
  getPool(pool: number | string, options?: ApiRequestOptions): Promise<PoolDetail>;
  getPoolApy(pool: number | string, options?: ApiRequestOptions): Promise<ApyHistory>;
  getPoolHistory(pool: number | string, query?: PoolHistoryQuery, options?: ApiRequestOptions): Promise<PoolHistoryOf>;
  getPoolsHistory(query?: PoolHistoryQuery, options?: ApiRequestOptions): Promise<PoolHistories>;
  getApys(options?: ApiRequestOptions): Promise<Apys>;
  getStatsPools(options?: ApiRequestOptions): Promise<Stats>;
  getPoolStats(pool: number | string, options?: ApiRequestOptions): Promise<PoolStatsBody>;
  getPrices(options?: ApiRequestOptions): Promise<Record<string, Price>>;
  getPoolFloorHistory(options?: ApiRequestOptions): Promise<Record<string, PriceHistory>>;
  getClaims(query?: ClaimsQuery, options?: ApiRequestOptions): Promise<Claim[]>;
  getPoolClaims(pool: number | string, query?: ClaimsQuery, options?: ApiRequestOptions): Promise<Claim[]>;
  getUserClaims(address: string, query?: ClaimsQuery, options?: ApiRequestOptions): Promise<Claim[]>;
  getPoolUserClaims(pool: number | string, address: string, query?: ClaimsQuery, options?: ApiRequestOptions): Promise<Claim[]>;
  getRecentClaims(query?: ClaimsQuery, options?: ApiRequestOptions): Promise<Claim[]>;
  getHolders(query?: HoldersQuery, options?: ApiRequestOptions): Promise<Holders>;
  getHoldersSummary(options?: ApiRequestOptions): Promise<HoldersSummary>;
  getPortfolio(address: string, options?: ApiRequestOptions): Promise<Portfolio>;
  getUser(address: string, options?: ApiRequestOptions): Promise<User>;
  getTransactions(query?: TransactionsQuery, options?: ApiRequestOptions): Promise<ParsedTx[]>;
  getUserTransactions(address: string, query?: TransactionsQuery, options?: ApiRequestOptions): Promise<ParsedTx[]>;
  getPoolTransactions(poolId: number | string, query?: TransactionsQuery, options?: ApiRequestOptions): Promise<ParsedTx[]>;
  getTransaction(signature: string, options?: ApiRequestOptions): Promise<ParsedTx>;
  getStakingTransactions(options?: ApiRequestOptions): Promise<MethodCounts>;
  getStakingTransactionsByMethod(method: string, query?: TransactionsQuery, options?: ApiRequestOptions): Promise<MethodPageBody>;
  getReportPeriods(options?: ApiRequestOptions): Promise<Periods>;
  getPoolReports(options?: ApiRequestOptions): Promise<PoolReports>;
  getPoolReport(poolId: number | string, options?: ApiRequestOptions): Promise<PoolReport>;
  getPartners(options?: ApiRequestOptions): Promise<unknown>;
  getStrategyConfig(name: string, options?: ApiRequestOptions): Promise<ConfigReply>;
  getStrategyHealth(name: string, options?: ApiRequestOptions): Promise<HealthReply>;
}
