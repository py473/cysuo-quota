import type { ElementNode } from '../react.ts'
import { useReact } from './runtime.ts'

export interface IconProps {
  readonly size?: number
  readonly active?: boolean
}

export function QuotaIcon(props: IconProps = {}): ElementNode {
  const react = useReact()
  const size = props.size ?? 18
  const active = props.active === true
  return react.createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    style: { opacity: active ? 1 : 0.78 },
  },
  react.createElement('path', { d: 'M3.2 7.6A2.6 2.6 0 0 1 5.8 5h10.4A2.6 2.6 0 0 1 18.8 7.6' }),
  react.createElement('rect', { x: 3.2, y: 7.6, width: 17.6, height: 11.6, rx: 2.6 }),
  react.createElement('circle', { cx: 16.3, cy: 13.4, r: 1.5 }),
  react.createElement('path', { d: 'M7 13.4h5.4' }))
}