import { readFile, writeFile } from 'node:fs/promises'
import { parser } from 'typescript-eslint'

const targets = process.argv.slice(2)
if (targets.length === 0) {
  console.error('usage: node scripts/strip-comments.mjs <file...>')
  process.exit(1)
}

for (const file of targets) {
  const text = await readFile(file, 'utf8')
  const parsed = parser.parseForESLint(text, {
    range: true,
    loc: true,
    comment: true,
    tokens: true,
    sourceType: file.endsWith('.cjs') ? 'script' : 'module',
    ecmaVersion: 'latest',
  })
  const comments = parsed.ast.comments ?? []
  if (comments.length === 0) {
    console.log(file + ': clean')
    continue
  }
  let out = ''
  let cursor = 0
  for (const comment of comments) {
    out += text.slice(cursor, comment.range[0])
    cursor = comment.range[1]
  }
  out += text.slice(cursor)
  const cleaned = out
    .replace(/[ \t]+$/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .replace(/^\n+/u, '')
  await writeFile(file, cleaned, 'utf8')
  console.log(file + ': removed ' + comments.length + ' comment(s)')
}
