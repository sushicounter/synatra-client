import { jest } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SYNATRA_API_URL, SynatraApiClient } from '../api.js'
import { generateApiDts, runCheck } from '../scripts/generate-api-types.mjs'
import { SynatraClient, resolveIdl } from '../SynatraClient.js'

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

  test('SynatraClient coalesces concurrent GETs and exposes getApys, getLatestPrices, and getSignatureSlot', async () => {
    const originalFetch = globalThis.fetch
    let fetchCalls = 0
    let resolveFetch
    globalThis.fetch = jest.fn(
      (url) =>
        new Promise((resolve) => {
          fetchCalls += 1
          resolveFetch = () =>
            resolve({
              ok: true,
              status: 200,
              json: async () => ({ url, calls: fetchCalls }),
            })
          if (!String(url).endsWith('/apys')) resolveFetch()
        })
    )
    try {
      const client = new SynatraClient('http://127.0.0.1:8899', null, 'https://api.example')
      const p1 = client.getApys()
      const p2 = client.getApys()
      expect(fetchCalls).toBe(1)
      resolveFetch()
      const [r1, r2] = await Promise.all([p1, p2])
      expect(r1).toEqual(r2)
      expect(r1.url).toBe('https://api.example/apys')

      const latestPrices = await client.getLatestPrices()
      expect(latestPrices.url).toBe('https://api.example/prices')

      const history = await client.getPoolsHistory(90)
      expect(history.url).toMatch(/^https:\/\/api\.example\/pools\/history\?from=\d+$/)

      client.connection.getSignatureStatus = jest.fn(async () => ({ value: { slot: 123456 } }))
      expect(await client.getSignatureSlot('sig1')).toBe(123456)
      client.connection.getSignatureStatus = jest.fn(async () => ({ value: null }))
      expect(await client.getSignatureSlot('sig2')).toBeNull()
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
