import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(import.meta.url))
const project = path.resolve(root, '..')

const PURE_ANNOTATION = /\/\* @__(?:PURE|NO_SIDE_EFFECTS)__ \*\/\s*/gu

const LINE_COMMENT = /^\s*\/\/.*$/gmu

async function stripAnnotations(file) {
  const text = await readFile(file, 'utf8')
  const cleaned = text.replace(PURE_ANNOTATION, '').replace(LINE_COMMENT, '')
  await writeFile(file, cleaned, 'utf8')
  if (cleaned.includes('@__PURE__') || cleaned.includes('@__NO_SIDE_EFFECTS__')) {
    throw new Error(`${path.basename(file)} still carries bundler annotations`)
  }
  if (/^\s*\/\/ /mu.test(cleaned)) {
    throw new Error(`${path.basename(file)} still carries bundler path comments`)
  }
}

async function bundleClient() {
  await build({
    entryPoints: [path.join(project, 'src/entry/client.ts')],
    outfile: path.join(project, 'client.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'warning',
  })
}

async function bundleHost() {
  await build({
    entryPoints: [path.join(project, 'src/entry/host.ts')],
    outfile: path.join(project, 'index.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    packages: 'external',
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'warning',
  })
}

await bundleClient()
await stripAnnotations(path.join(project, 'client.js'))
console.log('client.js built')

await bundleHost()
await stripAnnotations(path.join(project, 'index.js'))
console.log('index.js built')