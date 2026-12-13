import type { ElementNode } from '../react.ts'
import type { PeriodView } from '../core/period-view.ts'
import { useReact } from './runtime.ts'

export interface BadgeProps {
  readonly view: PeriodView
  readonly compact: boolean
}

export function QuotaBadge(props: BadgeProps): ElementNode {
  const react = useReact()
  return react.createElement('span', {
    'data-cysuo-badge': props.view.period,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      height: '18px',
      padding: props.compact ? '0 5px' : '0 7px',
      borderRadius: '6px',
      fontSize: props.compact ? '10px' : '11px',
      lineHeight: '18px',
      fontWeight: 600,
      whiteSpace: 'nowrap',
      color: props.view.accent,
      background: props.view.accentSoft,
    },
  }, props.view.badgeText)
}