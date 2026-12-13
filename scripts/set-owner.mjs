import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const PLACEHOLDER = 'YOUR-GITHUB-USER'

const user = process.argv[2]
const dryRun = process.argv.includes('--dry-run')

if (user === undefined || user.trim() === '') {
  console.error('usage: node scripts/set-owner.mjs <github-user> [--dry-run]')
  process.exit(1)
}

const owner = user.trim()
if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/u.test(owner)) {
  console.error('github user must be 1-39 characters of letters, digits or hyphens')
  process.exit(1)
}

const TARGETS = ['package.json', 'README.md', 'marketplace/index.json']

let changed = 0
for (const relative of TARGETS) {
  const file = path.join(ROOT, relative)
  const before = await readFile(file, 'utf8')
  const after = before.split(PLACEHOLDER).join(owner)
  if (before === after) {
    console.log(`${relative}: no placeholder left`)
    continue
  }
  const hits = before.split(PLACEHOLDER).length - 1
  changed += hits
  console.log(`${relative}: ${hits} replacement(s)${dryRun ? ' (dry-run)' : ''}`)
  if (!dryRun) await writeFile(file, after, 'utf8')
}

console.log(dryRun ? `dry-run: ${changed} replacement(s) pending` : `done: ${changed} replacement(s)`)
if (!dryRun && changed > 0) {
  console.log('next: git add -A && git commit -m "chore: set repository owner" && pnpm run market')
}