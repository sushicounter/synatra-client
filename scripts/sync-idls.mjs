#!/usr/bin/env node
/**
 * Sync canonical cluster-agnostic IDL artifacts (`idl/{deployed,deployed-public,latest,latest-public}.json`)
 * and legacy `synatra-idl.json` into `python/synatra_client/` and `rust/`.
 *
 * Usage:
 *   node scripts/sync-idls.mjs          # copy canonical IDLs into python/ and rust/
 *   node scripts/sync-idls.mjs --check  # fail with non-zero exit code if any copy drifted
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const CANONICAL_IDLS = [
  'deployed.json',
  'deployed-public.json',
  'latest.json',
  'latest-public.json',
]

const TARGETS = [
  { label: 'python', idlDir: resolve(ROOT, 'python/synatra_client/idl'), legacy: resolve(ROOT, 'python/synatra_client/synatra-idl.json') },
  { label: 'rust', idlDir: resolve(ROOT, 'rust/idl'), legacy: resolve(ROOT, 'rust/synatra-idl.json') },
]

export function syncIdls({ check = false } = {}) {
  const drifted = []
  const pairs = []

  for (const name of CANONICAL_IDLS) {
    const src = resolve(ROOT, 'idl', name)
    for (const target of TARGETS) {
      pairs.push({ src, dst: resolve(target.idlDir, name), label: `${target.label}/idl/${name}` })
    }
  }
  const legacySrc = resolve(ROOT, 'synatra-idl.json')
  for (const target of TARGETS) {
    pairs.push({ src: legacySrc, dst: target.legacy, label: `${target.label}/synatra-idl.json` })
  }

  for (const { src, dst, label } of pairs) {
    const srcBuf = readFileSync(src)
    const dstBuf = existsSync(dst) ? readFileSync(dst) : null
    const matches = dstBuf !== null && srcBuf.equals(dstBuf)
    if (check) {
      if (!matches) drifted.push(label)
    } else if (!matches) {
      mkdirSync(dirname(dst), { recursive: true })
      copyFileSync(src, dst)
    }
  }

  if (check && drifted.length > 0) {
    throw new Error(
      `IDL copies drifted (${drifted.join(', ')}). Run \`npm run idl:sync\` to update.`
    )
  }
  return { count: pairs.length, drifted }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  try {
    const { count } = syncIdls({ check })
    console.log(
      check
        ? `IDL sync check passed: ${count} Python/Rust IDL copies match canonical sources`
        : `Synced ${count} IDL copies into python/synatra_client/ and rust/`
    )
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
