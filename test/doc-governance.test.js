import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseConfigFromEnvAndArgs } from '../mcp/server.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const FORBIDDEN_TAG = 'sushicounter' + '/'
const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', '.cargo-home'])

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
}

function walkFiles(dir, { stopAtSubmodules = false } = {}) {
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      if (stopAtSubmodules) {
        const dotGit = path.join(full, '.git')
        if (fs.existsSync(dotGit) && fs.lstatSync(dotGit).isFile()) continue
      }
      out.push(...walkFiles(full, { stopAtSubmodules }))
    } else if (entry.isFile()) {
      out.push(path.relative(ROOT, full).replace(/\\/g, '/'))
    }
  }
  return out.sort()
}

describe('Doc governance & repo invariants', () => {
  test('CLAUDE.md points strictly to @AGENTS.md and AGENTS.md is pruned within cap', () => {
    const claude = readUtf8('CLAUDE.md')
    expect(claude.trim()).toBe('@AGENTS.md')

    const agents = readUtf8('AGENTS.md')
    expect(agents).toMatch(/^Leader:\s*@counter$/m)
    expect(agents).toContain('synatraxyz/agents')
    expect(Buffer.byteLength(agents, 'utf8')).toBeLessThanOrEqual(3500)

    for (const banned of ['Lead agent:', 'MERGE_AUTHORITY:', FORBIDDEN_TAG]) {
      expect(agents).not.toContain(banned)
    }
  })

  test('forbidden governance docs and GitHub Actions workflows are absent', () => {
    for (const rel of [
      'ARCHITECTURE.md',
      'PROJECTS.md',
      'COMMUNICATION.md',
      'docs/AGENT_RULES.md',
      '.github/workflows',
    ]) {
      expect(fs.existsSync(path.join(ROOT, rel))).toBe(false)
    }
  })

  test('every relative link and cited skill/doc path in AGENTS.md exists', () => {
    const agents = readUtf8('AGENTS.md')

    for (const match of agents.matchAll(/\[[^\]]+\]\(([^)#?\s]+)\)/g)) {
      const target = match[1]
      if (/^https?:\/\//.test(target)) continue
      expect(fs.existsSync(path.join(ROOT, target))).toBe(true)
    }

    for (const match of agents.matchAll(/`((?:\.claude\/skills|docs)\/[^`\s]+?\.md)`/g)) {
      expect(fs.existsSync(path.join(ROOT, match[1]))).toBe(true)
    }
  })

  test('.gitignore blocks local secrets/keypairs and npm package files isolate JS/TS artifacts', () => {
    const gitignoreLines = readUtf8('.gitignore')
      .split(/\r?\n/)
      .map((line) => line.trim())
    for (const pattern of ['.env', '*.keypair', '*.key', 'devnet-wallet.json']) {
      expect(gitignoreLines).toContain(pattern)
    }

    const pkg = JSON.parse(readUtf8('package.json'))
    expect(Array.isArray(pkg.files)).toBe(true)
    for (const entry of pkg.files) {
      const clean = entry.replace(/\/+$/, '')
      expect(['python', 'rust', 'mcp', 'docs']).not.toContain(clean)
      expect(fs.existsSync(path.join(ROOT, entry))).toBe(true)
    }
  })

  test('.claude/skills/*/SKILL.md contain no stale governance headers or org refs', () => {
    const skillsDir = path.join(ROOT, '.claude', 'skills')
    if (!fs.existsSync(skillsDir)) return
    const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory())

    for (const dir of dirs) {
      const skillPath = path.join(skillsDir, dir.name, 'SKILL.md')
      if (!fs.existsSync(skillPath)) continue
      const skillText = fs.readFileSync(skillPath, 'utf8')
      for (const banned of [FORBIDDEN_TAG, 'Lead agent:', 'MERGE_AUTHORITY:']) {
        expect(skillText).not.toContain(banned)
      }
    }
  })

  test('Python files stay strictly confined to python/', () => {
    const pyFiles = walkFiles(ROOT, { stopAtSubmodules: true }).filter((rel) => rel.endsWith('.py'))
    expect(pyFiles.length).toBeGreaterThan(0)
    for (const rel of pyFiles) {
      expect(rel.startsWith('python/')).toBe(true)
    }
  })

  test('MCP server defaults to devnet + read-only and never imports/calls signing or broadcast APIs', () => {
    const defaults = parseConfigFromEnvAndArgs([], {})
    expect(defaults.rpcUrl).toBe('https://api.devnet.solana.com')
    expect(defaults.enableBuild).toBe(false)

    for (const rel of ['mcp/server.js', 'mcp/tools.js']) {
      const src = readUtf8(rel)
      for (const forbidden of [
        'sendTransaction',
        'sendRawTransaction',
        'Keypair.fromSecretKey',
        'signTransaction',
      ]) {
        expect(src).not.toContain(forbidden)
      }
    }
  })

  test('offline Python and Rust codecs contain zero network, RPC, or signing imports', () => {
    const pyCodecFiles = walkFiles(path.join(ROOT, 'python', 'synatra_client')).filter((rel) =>
      rel.endsWith('.py')
    )
    const rsCodecFiles = walkFiles(path.join(ROOT, 'rust', 'src')).filter((rel) =>
      rel.endsWith('.rs')
    )
    expect(pyCodecFiles.length).toBeGreaterThan(0)
    expect(rsCodecFiles.length).toBeGreaterThan(0)

    const forbiddenPattern = /\b(urllib|requests|httpx|aiohttp|reqwest|solana_client)\b/
    for (const rel of [...pyCodecFiles, ...rsCodecFiles]) {
      expect(readUtf8(rel)).not.toMatch(forbiddenPattern)
    }
  })
})
