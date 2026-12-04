#!/usr/bin/env node
/**
 * Thin zero-key MCP stdio server for `synatra-client`.
 *
 * Read-only by default. Pass `--enable-build` (or `SYNATRA_MCP_ENABLE_BUILD=1`) to expose
 * unsigned transaction build + simulate tools. Never holds keys, never signs, never sends.
 */
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { McpToolError, createSynatraMcpRuntime, sanitizeErrorMessage } from './tools.js'

const PROTOCOL_VERSION = '2024-11-05'
const SERVER_INFO = { name: 'synatra-client-mcp', version: '0.1.0' }

export function parseConfigFromEnvAndArgs(argv = process.argv.slice(2), env = process.env) {
  const flags = new Set()
  const kv = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--enable-build') {
      flags.add('enableBuild')
    } else if (arg.startsWith('--') && i + 1 < argv.length) {
      kv[arg.slice(2)] = argv[++i]
    }
  }

  const enableBuild =
    flags.has('enableBuild') ||
    env.SYNATRA_MCP_ENABLE_BUILD === '1' ||
    env.SYNATRA_MCP_ENABLE_BUILD === 'true'

  return {
    rpcUrl: kv['rpc-url'] || env.SYNATRA_RPC_URL || 'https://api.devnet.solana.com',
    apiUrl: kv['api-url'] || env.SYNATRA_API_URL || undefined,
    programAddress: kv['program-address'] || env.SYNATRA_PROGRAM_ADDRESS || undefined,
    idlTarget: kv['idl-target'] || env.SYNATRA_IDL_TARGET || 'deployed',
    enableBuild,
    cacheTtlMs: env.SYNATRA_MCP_CACHE_TTL_MS ? Number(env.SYNATRA_MCP_CACHE_TTL_MS) : 5000,
    maxRequestsPerMinute: env.SYNATRA_MCP_RATE_LIMIT_PER_MIN
      ? Number(env.SYNATRA_MCP_RATE_LIMIT_PER_MIN)
      : 120,
  }
}

export function createJsonRpcHandler(runtime) {
  return async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: msg?.id ?? null,
        error: { code: -32600, message: 'Invalid Request' },
      }
    }

    const { id, method, params } = msg
    const isNotification = id === undefined

    try {
      if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
        return null
      }
      if (method === 'ping') {
        return isNotification ? null : { jsonrpc: '2.0', id, result: {} }
      }
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        }
      }
      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: runtime.listTools() },
        }
      }
      if (method === 'tools/call') {
        const toolName = params?.name
        const toolArgs = params?.arguments ?? {}
        if (typeof toolName !== 'string') {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing params.name' },
          }
        }
        try {
          const data = await runtime.callTool(toolName, toolArgs)
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              structuredContent: data,
              isError: false,
            },
          }
        } catch (err) {
          const payload =
            err instanceof McpToolError
              ? err.toPayload()
              : { code: 'INTERNAL_ERROR', message: sanitizeErrorMessage(err?.message || err), retryable: false }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
              structuredContent: payload,
              isError: true,
            },
          }
        }
      }

      if (isNotification) return null
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      }
    } catch (err) {
      if (isNotification) return null
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: sanitizeErrorMessage(err?.message || err) },
      }
    }
  }
}

export function startStdioServer(runtime, { input = process.stdin, output = process.stdout } = {}) {
  const handle = createJsonRpcHandler(runtime)
  const rl = createInterface({ input, crlfDelay: Infinity })
  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      output.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) +
          '\n'
      )
      return
    }
    const response = await handle(parsed)
    if (response !== null) {
      output.write(JSON.stringify(response) + '\n')
    }
  })
  return rl
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = parseConfigFromEnvAndArgs()
  const runtime = createSynatraMcpRuntime(config)
  process.stderr.write(
    `[synatra-client-mcp] ready (idlTarget=${config.idlTarget}, mode=${
      config.enableBuild ? 'read+unsigned-build' : 'read-only'
    })\n`
  )
  startStdioServer(runtime)
}
