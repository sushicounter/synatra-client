import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const FORBIDDEN_TAG = 'sushicounter' + '/'

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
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
    const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    expect(dirs.length).toBeGreaterThan(0)

    for (const dir of dirs) {
      const skillText = fs.readFileSync(path.join(skillsDir, dir.name, 'SKILL.md'), 'utf8')
      for (const banned of [FORBIDDEN_TAG, 'Lead agent:', 'MERGE_AUTHORITY:']) {
        expect(skillText).not.toContain(banned)
      }
    }
  })
})
