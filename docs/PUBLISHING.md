# 发布与维护

本文件写给维护者，不属于插件使用文档。

## 分支模型

| 分支 | 角色 | 规则 |
|:--|:--|:--|
| `main` | 正式主干 | 受保护：只能经 Pull Request 合入，必须通过 `verify` 检查；不在本地直接提交 |
| `dev` | 日常开发 | 直接提交与推送，CI 同样跑一遍；功能完成后开 PR 到 `main` |

```
dev ──●──●──●──┐
               ├─ PR ─▶ main ── tag v1.x.y ─▶ 市场索引刷新
```

日常循环：

```powershell
git switch dev
git pull --ff-only

# 改代码

npm run gate
git add -A
git commit -m "feat: ..."
git push

gh pr create --base main --head dev --title "feat: ..." --body "## 变更

- ...

## 验证

- [x] npm run gate"

gh pr merge --merge --delete-branch=false
```

合并后把 `dev` 拉到与 `main` 一致：

```powershell
git switch dev
git fetch origin
git reset --hard origin/main
git push --force-with-lease
```

## 仓库现状

本仓库已发布在 GitHub，`main` 分支包含完整源码、构建产物与 CI。克隆后：

```powershell
npm install
npm run gate
```

`gate` = build → typecheck → lint → unit → host verify → client verify → browser probe，任何一步红就不该合并。

## 首次发布到自己的仓库

```powershell
node scripts/set-owner.mjs <your-github-user>

git add -A
git commit -m "chore: set repository owner"

git remote add origin https://github.com/<your-github-user>/cysuo-quota.git
git push -u origin main
```

- `set-owner.mjs` 把 `package.json` / `README.md` / `marketplace/index.json` 里的 `YOUR-GITHUB-USER` 一次性换掉；`--dry-run` 可预览。
- `npm run build` 必须在提交前跑过，否则 CI 的 `artifacts-are-committed` 步骤会红。

## 发版流程

发版在 `dev` 上准备，经 PR 合入 `main`，再在 `main` 上打 tag：

```powershell
git switch dev

node -e "const p=require('./package.json'); p.version='1.2.0'; p.dsh.version='1.2.0'; require('fs').writeFileSync('package.json', JSON.stringify(p,null,2)+'\n')"

npm run build
npm run gate

git add -A
git commit -m "release: 1.2.0"
git push

gh pr create --base main --head dev --title "release: 1.2.0"
gh pr merge --merge --delete-branch=false

git switch main
git pull --ff-only
git tag -a v1.2.0 -m "cysuo-quota 1.2.0"
git push origin v1.2.0
```

### DSH 升级后必须同步 `engines.dsh`

`engines.dsh` 存在时单独决定兼容性，DSH 的 peer 依赖不再参与判定。范围下界一律写成**当前运行的 DSH 版本**，预发布后缀照抄：

```json
{ "engines": { "dsh": "^0.3.0-rc.2" } }
```

运行版本可从 `cordis_inspect`（`platform: host`、`provider: Runtime`、`method: getVersion`）或启动器版本号读取。忘记改这一条，DSH 升级后插件行会被判为 `incompatible-version` 并静默停用；用版本豁免绕过去是风险接受，不是修复。

## 市场索引

索引只认 `main` 的提交，所以在 `main` 上生成：

```powershell
git switch main
git pull --ff-only
npm run market

git add marketplace/index.json
git commit -m "chore: publish market index"
git push origin main
```

`make-market-index.mjs` 读 `git remote get-url origin` 与 `HEAD`，生成 `marketplace/index.json`（format 1，`source.type = git` + 40 位 commit）。每次发版后重跑一次，刷新 commit 与版本号。

索引托管两种方式：

1. GitHub Pages —— Settings → Pages 选 `main` + `/`，索引地址是 `https://<owner>.github.io/cysuo-quota/marketplace/index.json`
2. raw 直链 —— `https://raw.githubusercontent.com/<owner>/cysuo-quota/main/marketplace/index.json`

把该 URL 加进 profile 的 `cordis.patch.yml`：

```yaml
- id: plugin-market
  name: "@deepseek-ai/dsh-plugin-market"
  config:
    indexes:
      - https://<owner>.github.io/cysuo-quota/marketplace/index.json
```

## CI

`.github/workflows/gate.yml` 在 `main` / `dev` 的每次 push，以及每个 PR 上跑：

1. `npm install`
2. `node scripts/build.mjs`
3. `git diff --exit-code -- client.js index.js`（产物必须与源码同步）
4. `tsc --noEmit`
5. `eslint src scripts eslint-rules eslint.config.mjs --max-warnings=0 --no-inline-config`
6. 四个测试文件
7. `verify.mjs` / `verify-client.mjs`
8. `probe-strip.mjs`（真实 Chromium）
9. 上传 `docs/screenshots/` 作为 artifact

`main` 的分支保护把 job `verify` 设为必需检查，所以红灯的 PR 合不进去。

## 安全与隐私清单

发布前自查，避免把本机状态带进仓库：

- `$DSH_HOME/cysuo-quota.state.json`（会话 Cookie）必须在 `.gitignore` 里
- 不提交本机绝对路径、用户名、账户状态、真实 Cookie 长度
- 截图只用合成页面（`scripts/probe-strip.mjs` 生成），不截用户真实界面
- `package-lock.json` 可以提交；`node_modules/` 不行
