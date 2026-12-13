import type { ElementNode } from '../react.ts'
import type { QuotaSnapshot } from '../data/quota-store.ts'
import { quotaStore } from '../data/quota-store.ts'
import { isRecord, readBoolean } from '../data/http.ts'
import { formatMoney } from '../core/money.ts'
import { beijingClock } from '../core/period.ts'
import { QuotaBadge } from './QuotaBadge.ts'
import { periodView } from '../core/period-view.ts'
import { useNowMs } from './use-now.ts'
import { useQuota } from './use-quota.ts'
import { useReact } from './runtime.ts'
import { C } from './theme.ts'

interface Draft {
  readonly cookie: string
  readonly host: string
  readonly intervalMs: string
}

interface SettingsInput {
  readonly snapshot: QuotaSnapshot
  readonly draft: Draft
  readonly saving: boolean
  readonly saveNote: string
  readonly copied: boolean
  readonly bookmarklet: string
  readonly onCookie: (value: string) => void
  readonly onHost: (value: string) => void
  readonly onInterval: (value: string) => void
  readonly onSave: () => void
  readonly onCopy: () => void
}

const S = {
  root: {
    height: '100%',
    overflowY: 'auto',
    boxSizing: 'border-box',
    padding: '28px 24px 40px',
    color: 'inherit',
    fontFamily: 'inherit',
  },
  inner: { maxWidth: '760px', margin: '0 auto' },
  head: { display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '20px' },
  titleWrap: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0' },
  title: { fontSize: '18px', fontWeight: 600, lineHeight: '26px', margin: 0 },
  subtitle: { fontSize: '12px', lineHeight: '18px', color: C.muted },
  headActions: { marginLeft: 'auto', display: 'flex', gap: '8px', flex: 'none' },
  btn: {
    appearance: 'none',
    cursor: 'pointer',
    borderRadius: '8px',
    border: `1px solid ${C.line}`,
    background: C.fill,
    color: 'inherit',
    font: 'inherit',
    fontSize: '12px',
    lineHeight: '18px',
    padding: '6px 12px',
  },
  btnPrimary: {
    appearance: 'none',
    cursor: 'pointer',
    borderRadius: '8px',
    border: '1px solid rgba(16,185,129,.45)',
    background: 'rgba(16,185,129,.14)',
    color: 'inherit',
    font: 'inherit',
    fontSize: '12px',
    lineHeight: '18px',
    padding: '6px 12px',
    fontWeight: 500,
  },
  card: {
    border: `1px solid ${C.line}`,
    borderRadius: '14px',
    background: C.fill,
    padding: '20px 22px',
  },
  amountLabel: { fontSize: '12px', lineHeight: '18px', color: C.muted, display: 'flex', gap: '8px', alignItems: 'center' },
  amount: { fontSize: '38px', lineHeight: '46px', fontWeight: 700, letterSpacing: '-.5px', fontVariantNumeric: 'tabular-nums' },
  amountUnit: { fontSize: '17px', fontWeight: 500, marginRight: '2px', opacity: 0.8 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '10px', marginTop: '18px' },
  cell: { border: `1px solid ${C.lineSoft}`, borderRadius: '10px', padding: '10px 12px', background: 'transparent' },
  cellLabel: { fontSize: '11px', lineHeight: '16px', color: C.muted, marginBottom: '2px' },
  cellValue: { fontSize: '15px', lineHeight: '22px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  statusRow: { display: 'flex', alignItems: 'center', gap: '7px', fontSize: '11px', lineHeight: '16px', color: C.muted, flexWrap: 'wrap' },
  dot: { width: '7px', height: '7px', borderRadius: '50%', flex: 'none' },
  err: {
    marginTop: '16px',
    border: '1px solid rgba(239,68,68,.4)',
    background: 'rgba(239,68,68,.1)',
    borderRadius: '12px',
    padding: '12px 14px',
    fontSize: '12px',
    lineHeight: '19px',
  },
  hint: { marginTop: '16px', fontSize: '12px', lineHeight: '20px', color: C.muted },
  field: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '14px' },
  label: { fontSize: '12px', fontWeight: 500, lineHeight: '18px' },
  desc: { fontSize: '11px', lineHeight: '17px', color: C.muted },
  input: {
    boxSizing: 'border-box',
    width: '100%',
    borderRadius: '8px',
    border: `1px solid ${C.line}`,
    background: C.fillStrong,
    color: 'inherit',
    font: 'inherit',
    fontSize: '12px',
    lineHeight: '18px',
    padding: '8px 10px',
    outline: 'none',
  },
  textarea: {
    boxSizing: 'border-box',
    width: '100%',
    minHeight: '76px',
    resize: 'vertical',
    borderRadius: '8px',
    border: `1px solid ${C.line}`,
    background: C.fillStrong,
    color: 'inherit',
    font: 'inherit',
    fontSize: '12px',
    lineHeight: '18px',
    padding: '8px 10px',
    outline: 'none',
  },
  settingsFoot: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '16px' },
  list: { margin: '6px 0 0', paddingLeft: '18px', fontSize: '12px', lineHeight: '21px', color: C.muted },
}

function clockText(atMs: number | null): string {
  if (atMs === null) return ''
  return beijingClock(atMs)
}

function statusOf(snapshot: QuotaSnapshot): { text: string; color: string } {
  if (snapshot.phase === 'loading' || snapshot.phase === 'boot') return { text: '正在同步…', color: C.warn }
  if (snapshot.phase === 'ready') {
    if (snapshot.source === 'snapshot') return { text: '快照 · 点书签可更新', color: C.warn }
    return { text: `实时 · 每 ${Math.round(snapshot.intervalMs / 1000)} 秒刷新`, color: C.ok }
  }
  if (snapshot.phase === 'unconfigured') return { text: '待配置凭据', color: C.warn }
  return { text: snapshot.configured ? '同步失败' : '待配置凭据', color: C.bad }
}

function buildBookmarklet(origin: string): string {
  const target = JSON.stringify(`${origin}/plugins/cysuo-quota/api/ingest`)
  const code = `(async()=>{try{const r=await fetch("/kog/v1/te/wallet/account/balance",{credentials:"include",headers:{accept:"application/json"}});const t=await r.text();if(!r.ok){alert("取余额失败 HTTP "+r.status);return}const b=btoa(unescape(encodeURIComponent(t)));window.open(${target},"_blank","width=420,height=200")}catch(e){alert("同步出错: "+e.message)}})()`
  return `javascript:${code}`
}

function buildCells(snapshot: QuotaSnapshot): Array<[string, string]> {
  const cells: Array<[string, string]> = []
  if (snapshot.cash !== null) cells.push(['现金余额', formatMoney(snapshot.cash)])
  if (snapshot.gift !== null) cells.push(['赠送 / 返点', formatMoney(snapshot.gift)])
  if (snapshot.pending !== null) cells.push(['待结算', formatMoney(snapshot.pending)])
  if (snapshot.debt !== null) cells.push(['欠费', formatMoney(snapshot.debt)])
  if (snapshot.host !== '') cells.push(['余额接口', snapshot.host.replace(/^https?:\/\//, '')])
  return cells
}

function settingsView(react: ReturnType<typeof useReact>, input: SettingsInput): ElementNode {
  const snapshot = input.snapshot
  return react.createElement('div', { style: { ...S.card, marginTop: '16px' } },
    react.createElement('div', { style: { fontSize: '13px', fontWeight: 600 } }, '凭据与刷新'),
    react.createElement('div', { style: S.field },
      react.createElement('div', { style: S.label }, '会话 Cookie'),
      react.createElement('textarea', {
        style: S.textarea,
        placeholder: snapshot.cookieHint === ''
          ? '粘贴形如 SESSION=...; __Host-csrf=... 的整段 Cookie'
          : `已保存（${snapshot.cookieHint}）；留空则不改动`,
        value: input.draft.cookie,
        onChange: (event: { target: { value: string } }) => { input.onCookie(event.target.value) },
      }),
      react.createElement('div', { style: S.desc }, '获取：浏览器登录 www.cysuo.com → 开发者中心 → F12 打开 Network → 点任意 /kog/ 请求 → 复制请求头里的 Cookie 整行。凭据只写在本机状态文件。')),
    react.createElement('div', { style: S.field },
      react.createElement('div', { style: S.label }, '刷新间隔（秒）'),
      react.createElement('input', {
        style: S.input,
        type: 'number',
        min: '15',
        max: '1800',
        value: input.draft.intervalMs,
        onChange: (event: { target: { value: string } }) => { input.onInterval(event.target.value) },
      }),
      react.createElement('div', { style: S.desc }, '最短 15 秒，最长 1800 秒。页面不可见时暂停轮询，切回来会立即补一次。')),
    react.createElement('div', { style: S.field },
      react.createElement('div', { style: S.label }, '站点地址（高级）'),
      react.createElement('input', {
        style: S.input,
        placeholder: 'https://www.cysuo.com',
        value: input.draft.host,
        onChange: (event: { target: { value: string } }) => { input.onHost(event.target.value) },
      })),
    react.createElement('div', { style: S.settingsFoot },
      react.createElement('button', { style: S.btnPrimary, onClick: input.onSave, disabled: input.saving }, input.saving ? '保存中…' : '保存并立即同步'),
      input.saveNote === '' ? null : react.createElement('span', { style: { fontSize: '12px', color: input.saveNote === '已保存' ? C.ok : C.bad } }, input.saveNote)),
    react.createElement('div', { style: { marginTop: '16px', paddingTop: '16px', borderTop: `1px solid ${C.lineSoft}` } },
      react.createElement('div', { style: { fontSize: '12px', fontWeight: 600, marginBottom: '6px' } }, '连 F12 都免了：拖一个书签'),
      react.createElement('div', { style: S.desc }, '把下面这个按钮拖到浏览器书签栏（或右键「添加到书签」）。之后在已登录的词元所任意页面点它，余额就会同步到这里 —— 不用开 DevTools、不用复制任何东西。'),
      react.createElement('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px', flexWrap: 'wrap' } },
        react.createElement('a', {
          href: input.bookmarklet,
          draggable: 'true',
          onClick: (event: { preventDefault: () => void }) => { event.preventDefault(); input.onCopy() },
          style: {
            ...S.btn,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            textDecoration: 'none',
            cursor: 'grab',
            borderColor: 'rgba(16,185,129,.45)',
            background: 'rgba(16,185,129,.14)',
          },
          title: '拖到书签栏，或点击复制',
        }, '一键同步到词元所额度'),
        react.createElement('button', { style: S.btn, onClick: input.onCopy }, input.copied ? '已复制' : '复制脚本')),
      react.createElement('div', { style: { ...S.desc, marginTop: '8px' } }, '同步的是「当下这一刻」的余额快照；要持续实时刷新，仍需上面的会话凭据。两者可共存，有凭据时以实时数据为准。')))
}

function debtView(react: ReturnType<typeof useReact>, snapshot: QuotaSnapshot): ElementNode | null {
  const hasDebt = snapshot.arrears || (snapshot.debt !== null && snapshot.debt > 0)
  if (!hasDebt) return null
  const amount = snapshot.debt === null ? '' : ` ${formatMoney(-Math.abs(snapshot.debt))}`
  return react.createElement('div', { style: { marginTop: '6px', fontSize: '12px', lineHeight: '18px', color: C.bad } },
    `已欠费${amount}，调用前请先充值。`)
}

export function QuotaPanel(): ElementNode {
  const react = useReact()
  const snapshot = useQuota()
  const nowMs = useNowMs()
  const view = periodView(nowMs)

  const settingsState = react.useState<boolean>(false)
  const showSettings = settingsState[0]
  const setShowSettings = settingsState[1]

  const draftState = react.useState<Draft>(() => ({
    cookie: '',
    host: snapshot.host,
    intervalMs: String(Math.round(snapshot.intervalMs / 1000)),
  }))
  const draft = draftState[0]
  const setDraft = draftState[1]

  const savingState = react.useState<boolean>(false)
  const saving = savingState[0]
  const setSaving = savingState[1]

  const noteState = react.useState<string>('')
  const saveNote = noteState[0]
  const setSaveNote = noteState[1]

  const copiedState = react.useState<boolean>(false)
  const copied = copiedState[0]
  const setCopied = copiedState[1]

  react.useEffect(() => {
    setDraft((previous) => ({
      cookie: previous.cookie,
      host: snapshot.host,
      intervalMs: String(Math.round(snapshot.intervalMs / 1000)),
    }))
  }, [snapshot.host, snapshot.intervalMs])

  const usableSource = snapshot.configured || snapshot.hasSnapshot
  const status = statusOf(snapshot)
  const refreshed = clockText(snapshot.fetchedAtMs)
  const hasValue = snapshot.available !== null
  const bookmarklet = buildBookmarklet(window.location.origin)

  const saveConfig = (): void => {
    setSaving(true)
    setSaveNote('')
    const seconds = Math.round(Number(draft.intervalMs) || snapshot.intervalMs / 1000)
    quotaStore
      .saveConfig({ cookie: draft.cookie.trim(), host: draft.host.trim(), intervalMs: seconds * 1000 })
      .then((response) => {
        const body = response.json
        if (!isRecord(body) || !readBoolean(body, 'ok')) {
          setSaveNote('保存失败')
          return
        }
        setDraft((previous) => ({ ...previous, cookie: '' }))
        setSaveNote('已保存')
        setShowSettings(false)
        quotaStore.refresh(true)
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        setSaveNote(`保存失败：${message}`)
      })
      .finally(() => {
        setSaving(false)
      })
  }

  const copyBookmarklet = (): void => {
    try {
      navigator.clipboard.writeText(bookmarklet).then(() => {
        setCopied(true)
      }, () => {
        setCopied(false)
      })
    } catch {
      setCopied(false)
    }
  }

  const cells = buildCells(snapshot)

  const header = react.createElement('div', { style: S.head },
    react.createElement('div', { style: S.titleWrap },
      react.createElement('h1', { style: S.title }, '词元所额度'),
      react.createElement('div', { style: S.subtitle }, 'cysuo.com · API 账户剩余额度（宿主侧代理，凭据不出本机）')),
    react.createElement('div', { style: S.headActions },
      react.createElement('button', {
        style: S.btn,
        onClick: (): void => { quotaStore.refresh(false) },
        disabled: !usableSource && snapshot.phase !== 'ready',
      }, '刷新'),
      react.createElement('button', {
        style: S.btn,
        onClick: (): void => { setShowSettings(!showSettings); setSaveNote('') },
      }, showSettings ? '收起设置' : '设置')))

  const bigAmount = react.createElement('div', { style: { display: 'flex', alignItems: 'baseline', gap: '6px' } },
    hasValue ? react.createElement('span', { style: S.amountUnit }, '¥') : null,
    react.createElement('span', { style: S.amount }, hasValue ? formatMoney(snapshot.available).replace('¥', '') : '—'))

  const debtLine = debtView(react, snapshot)

  const grid = cells.length === 0
    ? null
    : react.createElement('div', { style: S.grid }, cells.map((pair, index) => react.createElement('div', { key: `c${index}`, style: S.cell },
      react.createElement('div', { style: S.cellLabel }, pair[0]),
      react.createElement('div', { style: S.cellValue }, pair[1]))))

  const statusRow = react.createElement('div', { style: S.statusRow },
    react.createElement('span', { style: { ...S.dot, background: status.color } }),
    react.createElement('span', null, status.text),
    refreshed === '' ? null : react.createElement('span', null, `· 更新于 ${refreshed}`),
    snapshot.cookieHint === '' ? null : react.createElement('span', null, `· Cookie ${snapshot.cookieHint}`),
    react.createElement('span', { style: { marginLeft: 'auto', display: 'inline-flex', gap: '6px', alignItems: 'center' } },
      react.createElement(QuotaBadge, { view, compact: true }),
      react.createElement('span', null, `${view.nextLabel} ${view.nextInText}`)))

  const card = react.createElement('div', { style: S.card },
    react.createElement('div', { style: S.amountLabel }, '可用余额',
      react.createElement('span', { style: { opacity: 0.55 } }, '含现金与返点')),
    bigAmount,
    debtLine,
    grid,
    react.createElement('div', { style: { marginTop: '16px' } }, statusRow))

  const errorBox = snapshot.message === null
    ? null
    : react.createElement('div', { style: S.err },
      react.createElement('div', null, snapshot.message),
      snapshot.phase === 'unconfigured' || /Cookie|凭据|配置/.test(snapshot.message)
        ? react.createElement('div', { style: { marginTop: '8px', opacity: 0.8 } }, '点右上角「设置」粘贴会话 Cookie 后即可实时同步。')
        : null)

  const emptyHint = snapshot.phase === 'unconfigured' && snapshot.message === null
    ? react.createElement('div', { style: S.hint }, '还没有配置凭据。点右上角「设置」，按说明粘贴 www.cysuo.com 的会话 Cookie。')
    : null

  const settings = !showSettings
    ? null
    : settingsView(react, {
      snapshot,
      draft,
      saving,
      saveNote,
      copied,
      bookmarklet,
      onCookie: (value) => { setDraft({ ...draft, cookie: value }) },
      onHost: (value) => { setDraft({ ...draft, host: value }) },
      onInterval: (value) => { setDraft({ ...draft, intervalMs: value }) },
      onSave: saveConfig,
      onCopy: copyBookmarklet,
    })

  const footer = react.createElement('div', { style: { marginTop: '18px' } },
    react.createElement('ul', { style: S.list },
      react.createElement('li', null, '余额来源：开发者中心「资金账户」同一接口，与网页显示一致。'),
      react.createElement('li', null, 'Cookie 过期后会显示 401，重新粘贴即可；轮询失败不会清空上次数值。'),
      react.createElement('li', null, `时段按北京时间（UTC+8）判定：工作日 09:00-12:00、14:00-18:00 为高峰，其余为低谷。当前 ${view.badgeText}。`)))

  return react.createElement('div', { style: S.root },
    react.createElement('div', { style: S.inner }, header, card, errorBox, emptyHint, settings, footer))
}