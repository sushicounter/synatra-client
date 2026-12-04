import { jest } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SYNATRA_API_URL, SynatraApiClient } from '../api.js'
import { generateApiDts, runCheck } from '../scripts/generate-api-types.mjs'
import { resolveIdl } from '../SynatraClient.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

describe('SynatraApiClient & OpenAPI types', () => {
  test('constructs URLs, query parameters, and headers for read-only endpoints', async () => {
    const calls = []
    const mockFetch = jest.fn(async (url, init) => {
      calls.push({ url, init })
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      }
    })

    const api = new SynatraApiClient({
      baseUrl: `${SYNATRA_API_URL}/`,
      fetch: mockFetch,
      headers: { 'x-client': 'synatra-test' },
    })

    await api.getPools()
    await api.getPool(4)
    await api.getPoolHistory(0, { window: '30d' })
    await api.getPoolClaims(1, { fulfilled: false, limit: 25 })
    await api.getUserTransactions('Wallet111', { limit: 10, offset: 5 })
    await api.getStrategyHealth('ysol')

    expect(calls.map((c) => c.url)).toEqual([
      'https://api.synatra.xyz/pools',
      'https://api.synatra.xyz/pools/4',
      'https://api.synatra.xyz/pools/0/history?window=30d',
      'https://api.synatra.xyz/claims/pools/1?fulfilled=false&limit=25',
      'https://api.synatra.xyz/transactions/users/Wallet111?limit=10&offset=5',
      'https://api.synatra.xyz/strategies/ysol/health',
    ])
    for (const call of calls) {
      expect(call.init.method).toBe('GET')
      expect(call.init.headers['x-client']).toBe('synatra-test')
    }
  })

  test('fails closed on non-OK HTTP responses and blocks /admin routes', async () => {
    const api = new SynatraApiClient({
      fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    })
    await expect(api.getPools()).rejects.toThrow('status 503')
    await expect(api._get('/admin/secret')).rejects.toThrow('Refusing to call restricted admin path')
  })

  test('types/api.d.ts stays deterministically in sync with openapi/synatra-api.json', () => {
    expect(() => runCheck()).not.toThrow()
    const spec = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'openapi', 'synatra-api.json'), 'utf8')
    )
    const generated = generateApiDts(spec)
    expect(generated).toContain('export type PoolSummary =')
    expect(generated).toContain('export type Claim =')
    expect(generated).toContain('export type Portfolio =')
    expect(generated).toContain('export declare class SynatraApiClient')
  })

  test('latest-public IDL includes public main errors 6015, 6016, and 6018', () => {
    const latestPub = resolveIdl({ target: 'latest', surface: 'public' })
    const codes = new Map(latestPub.errors.map((e) => [e.name, e.code]))
    expect(codes.get('ZeroReceiptAmount')).toBe(6015)
    expect(codes.get('ZeroPayoutAmount')).toBe(6016)
    expect(codes.get('PoolTypeMismatch')).toBe(6018)
  })
})
