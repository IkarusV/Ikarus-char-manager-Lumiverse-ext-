import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import type { PanelHost } from './panel'

/**
 * Registers the character panel as a drawer tab.
 *
 * ## The width trap
 *
 * The host wraps a drawer tab's root in a plain `display: block` container. A
 * `flex: 1` child of a block container gets its *content* width, which is why the
 * first build only used a third of the panel — it looked like the extension had a
 * fixed narrow layout. Stretching the wrapper itself is what makes the panel use
 * the whole sidebar at any width.
 *
 * The wrapper is marked with `data-icm-root` so it can be restyled without
 * touching host nodes, and so teardown can find its own element.
 */

let ctxRef: SpindleFrontendContext | null = null

export function bindContext(ctx: SpindleFrontendContext): void {
  ctxRef = ctx
}

const ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v2H3V6zm0 5h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7z"/></svg>'

export type PanelFactory = (saveSettings: (patch: Record<string, unknown>) => void, savePrefs: (patch: Record<string, unknown>) => void, initial: { settings?: unknown; prefs?: unknown }) => PanelHost

/** Fill a tab root so the panel owns the whole drawer, at any width. */
function stretch(root: HTMLElement): void {
  root.dataset.icmRoot = '1'
  // The wrapper the host gives us is block-level; stretch both it and its parent
  // chain up to the panel content, using only inline styles on our own element.
  root.style.display = 'flex'
  root.style.flexDirection = 'column'
  root.style.flex = '1 1 auto'
  root.style.width = '100%'
  root.style.maxWidth = 'none'
  root.style.minWidth = '0'
  root.style.height = '100%'
  root.style.minHeight = '0'
  root.style.boxSizing = 'border-box'
  root.style.alignSelf = 'stretch'
}

export function registerPanelPage(factory: PanelFactory): () => void {
  const ctx = ctxRef
  if (!ctx) return () => undefined

  const handle = ctx.ui.registerDrawerTab({
    id: 'char_manager',
    title: 'Characters',
    shortName: 'Chars',
    headerTitle: 'Characters',
    description: 'Browse, organise and batch-edit your character library',
    keywords: ['character', 'folder', 'library', 'nested', 'organise', 'batch', 'sort', 'filter'],
    iconSvg: ICON,
  })

  stretch(handle.root)
  // The host puts a block wrapper between the tab root and the panel content;
  // a 100%-wide child of it is what actually spans the sidebar.
  handle.root.style.alignSelf = 'stretch'

  const panel = factory(
    (patch) => {
      try {
        ctx.sendToBackend({ type: 'save_settings', patch } as never)
      } catch {
        /* the panel keeps its state in memory if the backend is asleep */
      }
    },
    (patch) => {
      try {
        ctx.sendToBackend({ type: 'save_prefs', patch } as never)
      } catch {
        /* ditto */
      }
    },
    { settings: undefined, prefs: undefined },
  )

  handle.root.appendChild(panel.root)
  panel.paint()
  void panel.reload()

  const off = handle.onActivate(() => {
    void panel.reload()
  })

  return () => {
    try {
      off()
    } catch {
      /* already gone */
    }
    panel.destroy()
    try {
      handle.destroy()
    } catch {
      /* host already removed it */
    }
  }
}
