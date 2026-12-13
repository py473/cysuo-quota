import type { ClientContext, SlotOwnerProps } from '../data/host-ports.ts'
import { loaderOf } from '../data/host-ports.ts'
import type { ElementNode, HostRequire } from '../react.ts'
import { requireReact } from '../react.ts'
import { bindReactApi } from '../ui/runtime.ts'
import { QuotaIcon } from '../ui/QuotaIcon.ts'
import { QuotaPanel } from '../ui/QuotaPanel.ts'
import { QuotaStrip } from '../ui/QuotaStrip.ts'

export const PANEL_ID = 'cysuo-quota'

export const STRIP_ID = 'cysuo-quota-strip'

export const STRIP_SLOT = 'sidebar.footer.action'

export const STRIP_ORDER = 10

export interface ModuleExports {
  readonly name: string
  readonly inject: readonly string[]
  readonly apply: (ctx: ClientContext) => void
}

export function stripComponent(ctx: ClientContext): (owner: SlotOwnerProps) => ElementNode {
  return (owner) => QuotaStrip({
    wide: owner.wide === true,
    openPanel: (): void => {
      ctx.layout.selectPanel(PANEL_ID)
    },
  })
}

export function createModule(): ModuleExports {
  return {
    name: 'cysuo-quota',
    inject: ['slots', 'layout'],
    apply: (ctx): void => {
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, QuotaPanel))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => '词元所额度',
      }, QuotaIcon))
      ctx.slots.inject(STRIP_SLOT, () => ctx.slots.register({
        name: STRIP_SLOT,
        id: STRIP_ID,
        order: STRIP_ORDER,
      }, stripComponent(ctx)))
    },
  }
}

export function factoryFor(hostRequire: HostRequire): ModuleExports {
  bindReactApi(requireReact(hostRequire))
  return createModule()
}

const loader = loaderOf(window)

loader.load({
  id: PANEL_ID,
  factory: factoryFor,
})