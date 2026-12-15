# 词元所额度 · cysuo-quota

> DSH 插件：在左侧栏**登录账号上方**直接显示 [词元所](https://www.cysuo.com) API 账户余额，并按北京时间标注当前时段（高峰红 / 低谷绿）。

[![gate](https://github.com/py473/cysuo-quota/actions/workflows/gate.yml/badge.svg)](https://github.com/py473/cysuo-quota/actions/workflows/gate.yml)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-10b981)
![node](https://img.shields.io/badge/node-%E2%89%A524.22.3-3b82f6)
![dsh](https://img.shields.io/badge/dsh-0.3.0--rc.2-0ea5e9)
![license](https://img.shields.io/badge/license-MIT-8b5cf6)

![侧栏余额条](docs/screenshots/strip-peak.png)

---

## 它长什么样

```
┌─────────────────────────────────────────────────────┐
│ ● 词元所  ¥128.46  [高峰期]          至 12:00 │  39px
└─────────────────────────────────────────────────────┘
  登录账号
```

- 挂在 `sidebar.footer.action`，也就是**登录账号行正上方**，高 39px、满列宽、底边一条分隔线。
- 左侧状态色点 + 「词元所」+ 金额 + 时段徽章 + 当前时段结束时刻（`至 12:00`），信息压到最短，窄侧栏也放得下。
- 窄侧栏（56px 图标栏）退化为 36×36 按钮，内含状态色点，`title` / `aria-label` 承载完整信息，点击打开面板。
- 点左侧栏钱包图标打开完整面板：可用余额大字、现金/赠送/待结算/欠费明细、实时/快照状态、刷新间隔、书签同步、Cookie 配置。

| 时钟 | 徽章 | 色点 |
|:--|:--|:--|
| 周一 10:00（北京） | 高峰期 | `#ef4444` |
| 周一 12:30 | 低谷期 | `#10b981` |
| 周六 11:00 | 低谷期 · 周末 | `#10b981` |
| 周五 18:00 | 低谷期 | `#10b981` |

## 安装

### 方式 A：一行命令（不需要先 clone）

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/py473/cysuo-quota/main/install.ps1 -UseBasicParsing))) -Repo https://github.com/py473/cysuo-quota
```

脚本会下载 `main` 分支的压缩包，解到临时目录，调用 `scripts/install.mjs` 落盘，然后清理临时文件。`-Profile web` 装到 web profile，`-DryRun` 只看计划。

### 方式 B：clone 后本地安装

```powershell
git clone https://github.com/py473/cysuo-quota
cd cysuo-quota
node scripts/install.mjs
```

### 方式 C：手动

1. 把仓库复制到 `%USERPROFILE%\.dsh\plugins\cysuo-quota`（macOS / Linux：`~/.dsh/plugins/cysuo-quota`）
2. 在 `~/.dsh/profiles/<profile>/node_modules/` 建名为 `cysuo-quota` 的目录链接，指向该目录
3. 在 profile 的 `package.json` 里加 `"cysuo-quota": "file:../../plugins/cysuo-quota"`
4. 在 profile 的 `cordis.patch.yml` 里插入 `- insert: [{ id: cysuo-quota, name: 'cysuo-quota' }]`

安装脚本做完了这四步，并且每个被改动的文件都会留下 `.bak-<时间戳>` 备份。**装完重启 DSH**，侧栏底部出现余额条即成功。

## 首次配置

余额来自网页会话体系，插件需要一次人工参与：

### ① 拖一个书签（推荐，零 F12）

面板 →「设置」→ 把「一键同步到词元所额度」拖进浏览器书签栏。之后在**已登录**的词元所任意页面点一下书签，余额就会推过来。

### ② 粘贴会话 Cookie（实时轮询的前提）

面板 →「设置」→ 粘贴整行 Cookie → 「保存并立即同步」。

获取：登录 www.cysuo.com → 开发者中心 → F12 → Network → 点任意 `/kog/` 请求 → 复制请求头里的 Cookie 整行。

- 书签推送的是**快照**，面板标注「快照 · 点书签可更新」
- 有 Cookie 才会**实时轮询**（默认 60 秒，可在 15–1800 秒之间调整），页面不可见时暂停、切回立即补一次
- 凭据只写在本机 `$DSH_HOME/cysuo-quota.state.json`，由宿主侧代理带出，不进页面脚本、不进日志
- 未配置显示 `—`，同步失败显示 `同步失败`，都不臆造 `¥0.00`；时段徽章照常显示（不依赖网络）

## 时段规则（严格北京时间）

设北京当日分钟数 `m = hh*60 + mm`，星期 `w`（0=周日 … 6=周六）：

```
isWeekday(w) = w ∈ {1,2,3,4,5}
isPeak      = isWeekday(w) ∧ ( 540 ≤ m < 720 ∨ 840 ≤ m < 1080 )
```

- `540/720/840/1080` = `09:00 / 12:00 / 14:00 / 18:00`，左闭右开
- `09:00` 高峰、`11:59:59` 高峰、`12:00` 低谷、`17:59:59` 高峰、`18:00` 低谷
- 周末全天低谷；只认星期，不认法定节假日与调休
- 实现走 `epoch ms + 28800000` 固定偏移与 `getUTCDate/getUTCHours/getUTCMinutes`，`Intl`、`toLocaleString`、宿主时区都不参与；同一绝对时刻在 UTC / 纽约 / 东八区 / UTC+14 / UTC-11 上判定一致（有测试钉住）

## 数据来源与代理

```
GET https://www.cysuo.com/kog/v1/te/wallet/account/balance
Cookie: <网页会话>
```

`www.cysuo.com` 的余额接口不返回 CORS 头，浏览器跨域直连会被拦，所以走宿主代理：

```
页面(同源 fetch) → /plugins/cysuo-quota/api/balance → 宿主半带上 Cookie → www.cysuo.com
```

归一化字段：`available` / `cash` / `gift` / `pending` / `debt` / `arrears` / `currency` / `fetchedAt`，并对候选字段名做了兜底。

宿主半路由：

| 方法 | 路径 | 作用 |
|:--|:--|:--|
| GET | `/api/state` | 配置摘要（是否已配置、间隔、Cookie 字符数；**不含凭据**） |
| GET | `/api/balance` | 取余额并归一化；无凭据时降级返回快照 |
| POST | `/api/config` | 保存 `cookie` / `host` / `intervalMs` |
| GET | `/api/ingest?d=<base64>` | 书签推送余额，返回自关闭回执 |

路由以 `kind: 'prefix'` 注册在 `/plugins/cysuo-quota` 下，并显式声明 `auth: 'anonymous'`：DSH 0.3.0-rc.2 起 `webServer.register` 默认 `auth: 'required'`，而本插件的处理函数本身不持有任何凭据（只代发本机保存的会话 Cookie），页面侧是同源 `fetch`、书签侧是顶层导航，两者都不带 DSH 的 Peer 凭据。匿名注册等于 0.3.0 之前的公开默认值，loopback 监听与 Connection 来源校验仍然生效。

## 代码架构

```
src/
├── core/     period.ts  period-view.ts  duration.ts  money.ts      纯计算：无 React、无 I/O、无全局时钟
├── data/     http.ts  quota-store.ts  clock.ts  host-ports.ts      端口与单例 store（引用计数、轮询、可见性、单飞）
├── ui/       QuotaStrip.ts  QuotaBadge.ts  QuotaPanel.ts  QuotaIcon.ts  hooks  theme
└── entry/    client.ts（ModuleLoader + 槽位）  host.ts（路由 + 上游 + 状态文件）
```

依赖单向：`core ← data ← ui ← entry`。产物是 `client.js`（IIFE，`window.__ModuleLoader__.load`）与 `index.js`（ESM），DSH 直接加载，运行期无构建。

## 工程质量门禁

四条约束由工具强制执行，不靠自觉：

| 约束 | 实现 |
|:--|:--|
| **源码零注释** | 自研 ESLint 规则 `eslint-rules/no-comments.cjs`（`sourceCode.getAllComments()` 全量报错）+ `--no-inline-config` + `--max-warnings=0`；`// @ts-ignore`、`eslint-disable` 一并失效；类型靠 TypeScript 语法，不用 JSDoc |
| **严格类型** | `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noPropertyAccessFromIndexSignature`、`noImplicitReturns`、`useUnknownInCatchVariables`；禁 `any`、非空断言、`as` 断言（端口边界除外） |
| **架构约束** | `core` 不许 import `data/ui/entry`、`node:*`、`react`；`data` 不许 import `ui/entry`、`react`；`ui` 不许调 `fetch`/`setInterval`/`setTimeout`；`new Date()` 无参与 `Date.now()` 全局禁用，时间只走 clock 端口 |
| **以测试为核心** | 26 条单测 + 30 项宿主自检 + 16 项客户端自检 + 真实 Chromium 渲染探针 |

```powershell
npm install
npm run gate
```

`gate` = build → typecheck → lint → unit → host verify → client verify → browser probe（脚本内全部是原生命令）。

| 自检 | 内容 |
|:--|:--|
| `tests/period.test.ts` | 21 个边界时刻（跨年、闰日、周五 18:00→周一 09:00、周末）+ 整周扫描（2100 高峰分钟 / 20 次切换）+ 2016 点单调性扫描 |
| `tests/timezone.test.mjs` | 5 个宿主时区跑同一批时刻，结果逐位一致 |
| `tests/model.test.ts` | 金额、时长、徽章文案与配色映射 |
| `tests/render.test.ts` | 最小 React 运行时驱动组件：槽位契约、金额、红/绿、39px、窄态、失败态、未配置态 |
| `scripts/verify.mjs` | 真实 HTTP 跑宿主半：路由契约、凭据不外泄、401 映射、间隔钳幅、ingest、快照降级 |
| `scripts/verify-client.mjs` | 模块契约与防回退（已移除端点不得回潮、产物无注释） |
| `scripts/probe-strip.mjs` | 起真实 Chromium（CDP），注入固定时钟，在 361px 侧栏骨架里渲染并读 `getComputedStyle` / `getBoundingClientRect`，截图落 `docs/screenshots/` |

## 目录

```
cysuo-quota/
├── index.js                 构建产物：宿主半（ESM）
├── client.js                构建产物：浏览器半（IIFE）
├── icon.svg                 插件图标
├── install.ps1              一键安装（无需 clone）
├── src/                     TypeScript 源码
├── tests/                   单元与渲染测试
├── scripts/
│   ├── build.mjs            esbuild 打包 + 打包器注释清除
│   ├── install.mjs          写入 plugins 目录 / junction / profile patch
│   ├── verify.mjs           宿主半自检
│   ├── verify-client.mjs    客户端半契约自检
│   ├── probe-strip.mjs      真实 Chromium 渲染探针
│   ├── make-market-index.mjs 生成插件市场索引
│   └── set-owner.mjs        替换 package.json / README 里的仓库所有者占位
├── eslint-rules/            自研规则
├── eslint.config.mjs        严格规则集
├── tsconfig.json            严格类型配置
├── marketplace/index.json   插件市场索引（Git 源）
├── docs/screenshots/        渲染截图（探针生成）
├── docs/PUBLISHING.md       发版与市场索引流程
├── package-lock.json        依赖锁定（npm）
├── cordis.patch.yml         组合包插入补丁
├── locale/                  zh / en 元数据
└── package.json             插件清单
```

## 插件市场索引

已发布（GitHub Pages）：

```
https://py473.github.io/cysuo-quota/marketplace/index.json
```

加进 profile 的 `cordis.patch.yml` 即可在 DSH 的插件市场里看到本插件：

```yaml
- id: plugin-market
  name: "@deepseek-ai/dsh-plugin-market"
  config:
    indexes:
      - https://py473.github.io/cysuo-quota/marketplace/index.json
```

索引文件是 `marketplace/index.json`（format 1，`source.type = git` + 40 位 commit），由 `npm run market` 生成。发版流程见 [docs/PUBLISHING.md](docs/PUBLISHING.md)。

## 分支模型

| 分支 | 用途 |
|:--|:--|
| `main` | 正式主干，受保护：只能经 Pull Request 合入，且必须通过 `verify` 检查 |
| `dev` | 日常开发分支，直接提交推送；功能完成后开 PR 到 `main` |

安装、自动更新与市场索引都以 `main` 为准；维护者流程见 [docs/PUBLISHING.md](docs/PUBLISHING.md)。

## 版本兼容

| 插件 | DeepSeek Harness | 说明 |
|:--|:--|:--|
| 1.2.0 | `^0.3.0-rc.2` | 适配 0.3.0 的 `webServer` 路由默认鉴权；`engines.dsh` 以运行版本为下界 |
| 1.1.0 | `>=0.2.1 <0.3.0-0` | 0.3.0 发布后被拒绝加载（`incompatible-version`） |

`engines.dsh` 一旦存在就单独决定兼容性判定，DSH peer 依赖不再参与；范围按下界取当前运行版本（含预发布后缀），因此 `^0.3.0-rc.2` 接受 `0.3.0-rc.2`、`0.3.0` 与 `0.3.x`，不跨到 `0.4.0`。

## 已知边界

- 余额依赖网页会话 Cookie：换密码或退出登录会失效，需重新粘贴
- 只读：不发起充值、不改平台配置
- 上游字段若调整，面板显示「上游返回里没有可用余额字段」而不是 0
- 时段只按星期判定，法定节假日与调休不参与（需求如此）
- 词元所若上线官方余额 API，改 `src/entry/host.ts` 的 `BALANCE_PATH` 即可

## License

[MIT](LICENSE)
