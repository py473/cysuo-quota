import type { ElementNode } from '../react.ts'
import { formatAmountForSpeech, formatBalanceText } from '../core/money.ts'
import { periodAriaText, periodView } from '../core/period-view.ts'
import { QuotaBadge } from './QuotaBadge.ts'
import { useNowMs } from './use-now.ts'
import { useQuota } from './use-quota.ts'
import { useReact } from './runtime.ts'
import { C, STRIP_HEIGHT } from './theme.ts'

export interface StripProps {
  readonly wide?: boolean
  readonly openPanel?: () => void
}

const S = {
  row: {
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    minWidth: 0,
    height: `${STRIP_HEIGHT}px`,
    padding: '0',
    color: 'inherit',
    fontFamily: 'inherit',
    borderBottom: `1px solid ${C.lineSoft}`,
  },
  dot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    flex: 'none',
  },
  label: {
    fontSize: '12px',
    lineHeight: '18px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    flex: 'none',
  },
  amount: {
    fontSize: '14px',
    lineHeight: '20px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    flex: 'none',
  },
  spacer: { flex: '1 1 auto', minWidth: '2px' },
  countdown: {
    fontSize: '11px',
    lineHeight: '16px',
    fontVariantNumeric: 'tabular-nums',
    color: C.muted,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  rail: {
    appearance: 'none',
    cursor: 'pointer',
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '36px',
    height: '36px',
    padding: 0,
    border: 'none',
    borderRadius: '8px',
    background: 'transparent',
    color: 'inherit',
  },
}

function dotColor(accent: string, soft: string): Record<string, string> {
  return { ...S.dot, background: accent, boxShadow: `0 0 0 3px ${soft}` }
}

export function QuotaStrip(props: StripProps = {}): ElementNode {
  const react = useReact()
  const snapshot = useQuota()
  const nowMs = useNowMs()
  const view = periodView(nowMs)
  const wide = props.wide ?? true
  const amountText = snapshot.phase === 'error'
    ? '同步失败'
    : snapshot.phase === 'unconfigured'
      ? '—'
      : formatBalanceText(snapshot.available)
  const ariaText = `词元所余额 ${formatAmountForSpeech(snapshot.available)}，${periodAriaText(view)}`
  const openPanel = (): void => {
    if (props.openPanel !== undefined) props.openPanel()
  }

  if (!wide) {
    return react.createElement('button', {
      'data-cysuo-strip': 'rail',
      type: 'button',
      title: ariaText,
      'aria-label': ariaText,
      onClick: openPanel,
      style: S.rail,
    }, react.createElement('span', { style: dotColor(view.accent, view.accentSoft), 'aria-hidden': 'true' }))
  }

  const amountStyle = snapshot.phase === 'error' ? { ...S.amount, color: C.bad } : S.amount

  return react.createElement('div', {
    'data-cysuo-strip': 'wide',
    role: 'status',
    'aria-live': 'polite',
    'aria-label': ariaText,
    title: ariaText,
    style: S.row,
  },
  react.createElement('span', { 'data-cysuo-dot': view.period, style: dotColor(view.accent, view.accentSoft), 'aria-hidden': 'true' }),
  react.createElement('span', { style: S.label }, '词元所'),
  react.createElement('span', { 'data-cysuo-amount': '', style: amountStyle }, amountText),
  react.createElement(QuotaBadge, { view, compact: false }),
  react.createElement('span', { style: S.spacer, 'aria-hidden': 'true' }),
  react.createElement('span', { style: S.countdown }, `至 ${view.endsAtText}`))
}