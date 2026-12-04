import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DEFAULT_SPEC_PATH = path.join(ROOT, 'openapi', 'synatra-api.json')
const DEFAULT_OUT_PATH = path.join(ROOT, 'types', 'api.d.ts')

function refName(ref) {
  const prefix = '#/components/schemas/'
  if (!ref.startsWith(prefix)) {
    throw new Error(`Unsupported $ref: ${ref}`)
  }
  return ref.slice(prefix.length)
}

function escapePropKey(key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key)
}

function renderLiteral(value) {
  return JSON.stringify(value)
}

function schemaToTs(schema, indent = 0) {
  if (!schema || typeof schema !== 'object') return 'unknown'
  if (schema.$ref) return refName(schema.$ref)

  if (Array.isArray(schema.oneOf)) {
    return schema.oneOf.map((item) => schemaToTs(item, indent)).join(' | ')
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map((item) => schemaToTs(item, indent)).join(' | ')
  }
  if (Array.isArray(schema.allOf)) {
    return schema.allOf.map((item) => schemaToTs(item, indent)).join(' & ')
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map(renderLiteral).join(' | ')
  }
  if ('const' in schema) {
    return renderLiteral(schema.const)
  }

  if (Array.isArray(schema.type)) {
    const types = schema.type.map((t) => schemaToTs({ ...schema, type: t }, indent))
    return [...new Set(types)].join(' | ')
  }

  switch (schema.type) {
    case 'null':
      return 'null'
    case 'string':
      return 'string'
    case 'integer':
    case 'number':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'array': {
      if (Array.isArray(schema.prefixItems)) {
        const elems = schema.prefixItems.map((item) => schemaToTs(item, indent))
        return `[${elems.join(', ')}]`
      }
      const elem = schemaToTs(schema.items, indent)
      return elem.includes(' ') || elem.includes('|') || elem.includes('&')
        ? `Array<${elem}>`
        : `${elem}[]`
    }
    case 'object': {
      const props = schema.properties || {}
      const propKeys = Object.keys(props)
      const required = new Set(schema.required || [])
      if (propKeys.length === 0) {
        if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
          return `Record<string, ${schemaToTs(schema.additionalProperties, indent)}>`
        }
        return 'Record<string, unknown>'
      }
      const pad = ' '.repeat(indent + 2)
      const closePad = ' '.repeat(indent)
      const lines = propKeys.map((key) => {
        const opt = required.has(key) ? '' : '?'
        const valueType = schemaToTs(props[key], indent + 2)
        return `${pad}${escapePropKey(key)}${opt}: ${valueType};`
      })
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        lines.push(`${pad}[key: string]: ${schemaToTs(schema.additionalProperties, indent + 2)};`)
      }
      return `{\n${lines.join('\n')}\n${closePad}}`
    }
    default:
      if (schema.properties) {
        return schemaToTs({ ...schema, type: 'object' }, indent)
      }
      return 'unknown'
  }
}

export function generateApiDts(spec) {
  const schemas = spec?.components?.schemas || {}
  const names = Object.keys(schemas).sort()

  const lines = [
    '// AUTO-GENERATED from openapi/synatra-api.json (synatraxyz/api).',
    '// Do not edit by hand — run `npm run api:types` to regenerate.',
    '',
  ]

  for (const name of names) {
    const def = schemas[name]
    const ts = schemaToTs(def, 0)
    lines.push(`export type ${name} = ${ts};`)
    lines.push('')
  }

  lines.push(`export interface SynatraApiClientOptions {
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
`)

  return `${lines.join('\n')}`
}

export function runGenerate({ specPath = DEFAULT_SPEC_PATH, outPath = DEFAULT_OUT_PATH } = {}) {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'))
  const content = generateApiDts(spec)
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, content, 'utf8')
  console.log(`Generated ${path.relative(ROOT, outPath)} from ${path.relative(ROOT, specPath)}`)
}

export function runCheck({ specPath = DEFAULT_SPEC_PATH, outPath = DEFAULT_OUT_PATH } = {}) {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'))
  const expected = generateApiDts(spec)
  if (!fs.existsSync(outPath)) {
    throw new Error(`Missing ${path.relative(ROOT, outPath)}; run "npm run api:types"`)
  }
  const actual = fs.readFileSync(outPath, 'utf8')
  if (actual !== expected) {
    throw new Error(
      `${path.relative(ROOT, outPath)} is out of sync with ${path.relative(ROOT, specPath)}; run "npm run api:types"`
    )
  }
  console.log(`API types check passed: ${path.relative(ROOT, outPath)} matches ${path.relative(ROOT, specPath)}`)
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = process.argv.slice(2)
  const specIdx = args.indexOf('--spec')
  const specPath = specIdx !== -1 && args[specIdx + 1] ? path.resolve(process.cwd(), args[specIdx + 1]) : DEFAULT_SPEC_PATH
  if (args.includes('--check')) {
    runCheck({ specPath })
  } else {
    runGenerate({ specPath })
  }
}
