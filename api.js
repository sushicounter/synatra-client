export const SYNATRA_API_URL = 'https://api.synatra.xyz'

function buildQuery(params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null) continue
    search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

function encodeSegment(value, label) {
  if (value === undefined || value === null || String(value).length === 0) {
    throw new Error(`Missing ${label}`)
  }
  return encodeURIComponent(String(value))
}

/**
 * Lightweight, zero-dependency read-only REST client for the Synatra protocol API (api.synatra.xyz).
 * Types are generated deterministically from synatraxyz/api openapi.json (`types/api.d.ts`).
 */
export class SynatraApiClient {
  /**
   * @param {string | { baseUrl?: string, fetch?: typeof globalThis.fetch, headers?: Record<string, string> }} [options]
   */
  constructor(options = {}) {
    const normalized = typeof options === 'string' ? { baseUrl: options } : options || {}
    this.baseUrl = (normalized.baseUrl || SYNATRA_API_URL).replace(/\/+$/, '')
    this._fetch = normalized.fetch || globalThis.fetch
    this._headers = normalized.headers || {}
  }

  async _get(routePath, query, options = {}) {
    if (routePath.startsWith('/admin')) {
      throw new Error(`Refusing to call restricted admin path: ${routePath}`)
    }
    if (typeof this._fetch !== 'function') {
      throw new Error('No fetch implementation available')
    }
    const url = `${this.baseUrl}${routePath}${buildQuery(query)}`
    const headers = { ...this._headers, ...(options.headers || {}) }
    const init = { method: 'GET', headers }
    if (options.signal) init.signal = options.signal
    const response = await this._fetch(url, init)
    if (!response.ok) {
      throw new Error(`Synatra API GET ${routePath} failed with status ${response.status}`)
    }
    return response.json()
  }

  getPools(options) {
    return this._get('/pools', null, options)
  }

  getPool(pool, options) {
    return this._get(`/pools/${encodeSegment(pool, 'pool')}`, null, options)
  }

  getPoolApy(pool, options) {
    return this._get(`/pools/${encodeSegment(pool, 'pool')}/apy`, null, options)
  }

  getPoolHistory(pool, query, options) {
    return this._get(`/pools/${encodeSegment(pool, 'pool')}/history`, query, options)
  }

  getPoolsHistory(query, options) {
    return this._get('/pools/history', query, options)
  }

  getApys(options) {
    return this._get('/apys', null, options)
  }

  getStatsPools(options) {
    return this._get('/stats/pools', null, options)
  }

  getPoolStats(pool, options) {
    return this._get(`/stats/pools/${encodeSegment(pool, 'pool')}`, null, options)
  }

  getPrices(options) {
    return this._get('/prices', null, options)
  }

  getPoolFloorHistory(options) {
    return this._get('/history/floors/pools', null, options)
  }

  getClaims(query, options) {
    return this._get('/claims', query, options)
  }

  getPoolClaims(pool, query, options) {
    return this._get(`/claims/pools/${encodeSegment(pool, 'pool')}`, query, options)
  }

  getUserClaims(address, query, options) {
    return this._get(`/claims/users/${encodeSegment(address, 'address')}`, query, options)
  }

  getPoolUserClaims(pool, address, query, options) {
    return this._get(
      `/claims/pools/${encodeSegment(pool, 'pool')}/users/${encodeSegment(address, 'address')}`,
      query,
      options
    )
  }

  getRecentClaims(query, options) {
    return this._get('/claims/recent', query, options)
  }

  getHolders(query, options) {
    return this._get('/holders', query, options)
  }

  getHoldersSummary(options) {
    return this._get('/holders/summary', null, options)
  }

  getPortfolio(address, options) {
    return this._get(`/portfolio/${encodeSegment(address, 'address')}`, null, options)
  }

  getUser(address, options) {
    return this._get(`/users/${encodeSegment(address, 'address')}`, null, options)
  }

  getTransactions(query, options) {
    return this._get('/transactions', query, options)
  }

  getUserTransactions(address, query, options) {
    return this._get(`/transactions/users/${encodeSegment(address, 'address')}`, query, options)
  }

  getPoolTransactions(poolId, query, options) {
    return this._get(`/transactions/pools/${encodeSegment(poolId, 'poolId')}`, query, options)
  }

  getTransaction(signature, options) {
    return this._get(`/transactions/${encodeSegment(signature, 'signature')}`, null, options)
  }

  getStakingTransactions(options) {
    return this._get('/staking/transactions', null, options)
  }

  getStakingTransactionsByMethod(method, query, options) {
    return this._get(`/staking/transactions/${encodeSegment(method, 'method')}`, query, options)
  }

  getReportPeriods(options) {
    return this._get('/reports/periods', null, options)
  }

  getPoolReports(options) {
    return this._get('/reports/pools', null, options)
  }

  getPoolReport(poolId, options) {
    return this._get(`/reports/pools/${encodeSegment(poolId, 'poolId')}`, null, options)
  }

  getPartners(options) {
    return this._get('/partners', null, options)
  }

  getStrategyConfig(name, options) {
    return this._get(`/strategies/${encodeSegment(name, 'name')}/config`, null, options)
  }

  getStrategyHealth(name, options) {
    return this._get(`/strategies/${encodeSegment(name, 'name')}/health`, null, options)
  }
}
