import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const OUT_DIR = path.join(ROOT, 'marketplace')

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
}

function normalizeRemote(remote) {
  let text = remote.trim()
  if (text.startsWith('git@')) text = text.replace(/^git@([^:]+):/u, 'https://$1/')
  if (text.startsWith('ssh://git@')) text = text.replace(/^ssh:\/\/git@/u, 'https://')
  if (text.endsWith('.git')) text = text.slice(0, -4)
  return text.replace(/\/+$/u, '')
}

async function main() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
  const remote = process.env['MARKET_REPO'] ?? git(['remote', 'get-url', 'origin'])
  const url = normalizeRemote(remote)
  const commit = process.env['MARKET_COMMIT'] ?? git(['rev-parse', 'HEAD'])
  if (!/^[a-f0-9]{40}$/u.test(commit)) throw new Error('commit must be a 40-hex SHA')
  if (!url.startsWith('https://')) throw new Error('repository URL must be https')

  const title = { en: 'Cysuo Quota', zh: '词元所额度' }
  const description = {
    en: 'Balance of the cysuo.com API account and the current Beijing-time peak window, rendered above the account row in the DSH sidebar.',
    zh: pkg.description ?? '在 DSH 侧栏登录账号上方显示词元所 API 账户余额，并标注北京时间的当前时段。',
  }

  const index = {
    format: 1,
    title,
    description,
    metadata: { categories: {}, labels: {}, sortKeys: {} },
    plugins: [
      {
        name: pkg.name,
        title,
        description,
        icon: '../icon.svg',
        author: pkg.author ?? 'cysuo-quota contributors',
        homepage: pkg.homepage,
        repository: { url },
        metadata: {
          keywords: Array.isArray(pkg.keywords) ? pkg.keywords : [],
          labels: [],
          sortKeys: {},
        },
        versions: [
          {
            version: pkg.version,
            publishTimestamp: Math.floor(Date.now() / 1000),
            source: { type: 'git', url, commit },
            engines: { dsh: pkg.dsh?.engines?.dsh ?? pkg.engines?.dsh ?? '>=0.2.1 <0.3.0-0' },
          },
        ],
      },
    ],
  }

  await mkdir(OUT_DIR, { recursive: true })
  const target = path.join(OUT_DIR, 'index.json')
  await writeFile(target, JSON.stringify(index, null, 2) + '\n', 'utf8')
  console.log(`marketplace/index.json written for ${pkg.name}@${pkg.version}`)
  console.log(`commit ${commit}`)
  console.log(`repository ${url}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})