import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync,
  rmSync, symlinkSync, writeFileSync, lstatSync, readlinkSync,
} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(here, '..')
const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const profileFlag = argv.indexOf('--profile')
const profile = profileFlag === -1 ? 'desktop' : (argv[profileFlag + 1] ?? 'desktop')

const PLUGIN = 'cysuo-quota'
const dshHome = (process.env.DSH_HOME ?? '').trim() || path.join(os.homedir(), '.dsh')
const pluginsRoot = path.join(dshHome, 'plugins')
const dst = path.join(pluginsRoot, PLUGIN)
const profileDir = path.join(dshHome, 'profiles', profile)
const profilePkgPath = path.join(profileDir, 'package.json')
const profilePatchPath = path.join(profileDir, 'cordis.patch.yml')
const linkPath = path.join(profileDir, 'node_modules', PLUGIN)
const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
const DEP_SPEC = 'file:../../plugins/cysuo-quota'
const FILES = ['index.js', 'client.js', 'package.json', 'cordis.patch.yml', 'README.md', 'LICENSE', 'icon.svg']
const DIRS = ['locale', 'scripts']

if (!existsSync(profileDir)) {
  console.error(`找不到 profile 目录：${profileDir}`)
  process.exit(1)
}

console.log(`源：${src}`)
console.log(`目标：${dst}`)
console.log(`Profile：${profileDir}${dryRun ? '（dry-run，不落盘）' : ''}`)

if (!dryRun) {
  mkdirSync(pluginsRoot, { recursive: true })
  if (existsSync(dst)) {
    const backup = `${dst}.bak-${stamp}`
    renameSync(dst, backup)
    console.log(`旧版本已备份到 ${backup}`)
  }
  mkdirSync(dst, { recursive: true })
  for (const file of FILES) {
    const from = path.join(src, file)
    if (!existsSync(from)) {
      console.error(`缺少文件：${from}`)
      process.exit(1)
    }
    copyFileSync(from, path.join(dst, file))
  }
  for (const dir of DIRS) {
    const from = path.join(src, dir)
    if (!existsSync(from)) continue
    const to = path.join(dst, dir)
    mkdirSync(to, { recursive: true })
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      copyFileSync(path.join(from, entry.name), path.join(to, entry.name))
    }
  }
  console.log('插件文件已复制')
}

const nm = path.join(profileDir, 'node_modules')
if (dryRun) {
  console.log('[dry-run] 将创建 junction：' + linkPath)
} else {
  mkdirSync(nm, { recursive: true })
  let handled = false
  if (existsSync(linkPath) || isDanglingLink(linkPath)) {
    if (isDanglingLink(linkPath)) {
      rmSync(linkPath, { recursive: true, force: true })
    } else {
      const stat = lstatSync(linkPath)
      if (!stat.isSymbolicLink()) {
        console.error(`${linkPath} 已存在且不是链接，请人工确认后再装`)
        process.exit(1)
      }
      const target = readlinkSync(linkPath)
      const resolved = path.resolve(path.dirname(linkPath), target)
      if (resolved === dst) {
        console.log('junction 已存在且指向同一目录，跳过')
        handled = true
      } else {
        rmSync(linkPath, { recursive: true, force: true })
      }
    }
  }
  if (!handled) {
    symlinkSync(dst, linkPath, 'junction')
    console.log('junction 已建立')
  }
}

const pkg = JSON.parse(readFileSync(profilePkgPath, 'utf8'))
pkg.dependencies = pkg.dependencies ?? {}
if (pkg.dependencies[PLUGIN] === DEP_SPEC) {
  console.log('依赖已存在，跳过')
} else if (dryRun) {
  console.log(`[dry-run] 将写入依赖 ${PLUGIN} -> ${DEP_SPEC}`)
} else {
  copyFileSync(profilePkgPath, `${profilePkgPath}.bak-${stamp}`)
  pkg.dependencies[PLUGIN] = DEP_SPEC
  const ordered = {}
  for (const key of Object.keys(pkg.dependencies).sort()) ordered[key] = pkg.dependencies[key]
  pkg.dependencies = ordered
  writeFileSync(profilePkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
  console.log(`依赖已写入：${PLUGIN} -> ${DEP_SPEC}`)
}

const BEGIN = '# >>> cysuo-quota managed block (install) - do not edit inside'
const END = '# <<< cysuo-quota managed block'
const block = [BEGIN, '- insert:', `    - id: ${PLUGIN}`, `      name: '${PLUGIN}'`, END].join('\n')

let patchText = readFileSync(profilePatchPath, 'utf8')
if (patchText.includes(BEGIN)) {
  const pattern = new RegExp(`${escapeRe(BEGIN)}[\\s\\S]*?${escapeRe(END)}`)
  patchText = patchText.replace(pattern, block)
  if (!dryRun) writeFileSync(profilePatchPath, patchText, 'utf8')
  console.log(dryRun ? '[dry-run] 将刷新已有的 patch 块' : 'patch 块已刷新')
} else {
  if (!dryRun) copyFileSync(profilePatchPath, `${profilePatchPath}.bak-${stamp}`)
  if (!patchText.endsWith('\n')) patchText += '\n'
  patchText += `\n${block}\n`
  if (!dryRun) writeFileSync(profilePatchPath, patchText, 'utf8')
  console.log(dryRun ? '[dry-run] 将追加 patch 块' : 'patch 块已追加')
}

console.log('\n完成。重启 DSH 后，登录账号行上方会出现余额条。')
console.log(`备份后缀：.bak-${stamp}`)

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isDanglingLink(target) {
  try {
    const stat = lstatSync(target)
    return stat.isSymbolicLink() && !existsSync(target)
  } catch {
    return false
  }
}