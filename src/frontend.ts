import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { bindContext, registerPanelPage, type PanelFactory } from './page'
import { mountPanel, type PanelHost } from './panel'
import { DEFAULT_PANEL_SETTINGS, sanitizePanelSettings, type PanelSettings } from './folders'
import { DEFAULT_PREFS, sanitizePrefs, type Prefs } from './prefs'
import { PANEL_CSS } from './styles'

/**
 * Ikarus Char Manager.
 *
 * A character panel that owns its own DOM instead of patching the host's browser.
 * The host's own folder list is left completely alone — nothing in this extension
 * reads or rewrites it, so it cannot cause the native tab to misbehave, and
 * removing the extension changes nothing there.
 *
 * Settings are split in two on purpose:
 *  - `panel` — library data this extension created (folder icons, empty folders);
 *  - `prefs` — how the panel looks and behaves, saved on every tweak.
 * Separate keys, so a preference change can never rewrite library data.
 */

let panelSettings: PanelSettings = { ...DEFAULT_PANEL_SETTINGS }
let prefs: Prefs = { ...DEFAULT_PREFS }
let disposed = false
/** Set once the user changes something, so a late `state` reply cannot undo it. */
let panelSettingsEdited = false
let prefsEdited = false
let panel: PanelHost | null = null
let repaint: (() => void) | null = null

const PREFS_CACHE = 'ikarus_char_manager:prefs'

export function setup(ctx: SpindleFrontendContext): (() => void) | Promise<() => void> {
  bindContext(ctx)
  disposed = false
  const removeStyle = ctx.dom.addStyle(PANEL_CSS)

  // A local cache so the panel opens in the user's layout before the backend
  // answers. Corrupt or absent cache is ignored rather than resetting anything.
  try {
    const cached = localStorage.getItem(PREFS_CACHE)
    if (cached) prefs = sanitizePrefs(JSON.parse(cached))
  } catch {
    /* ignore */
  }

  const factory: PanelFactory = (saveSettings, savePrefs) => {
    const host = mountPanel(
      (patch) => {
        panelSettingsEdited = true
        panelSettings = sanitizePanelSettings({ ...panelSettings, ...patch })
        saveSettings(panelSettings as unknown as Record<string, unknown>)
      },
      (patch) => {
        prefsEdited = true
        prefs = sanitizePrefs({ ...prefs, ...patch })
        savePrefs(prefs as unknown as Record<string, unknown>)
        try {
          localStorage.setItem(PREFS_CACHE, JSON.stringify(prefs))
        } catch {
          /* storage blocked: the layout still holds for this session */
        }
      },
      { settings: panelSettings, prefs },
    )
    panel = host
    repaint = host.paint
    return host
  }

  const offBackend = ctx.onBackendMessage?.((raw: unknown) => {
    if (disposed) return
    const message = raw as { type?: string; settings?: unknown; prefs?: unknown }
    if (message?.type !== 'state') return
    // Adopt stored values only where this session has not changed them.
    let changed = false
    if (!prefsEdited && message.prefs && typeof message.prefs === 'object' && Object.keys(message.prefs).length) {
      prefs = sanitizePrefs(message.prefs)
      changed = true
    }
    if (!panelSettingsEdited && message.settings && typeof message.settings === 'object' && Object.keys(message.settings).length) {
      panelSettings = sanitizePanelSettings(message.settings)
      changed = true
    }
    if (!changed) return
    // Not `repaint`: the panel holds its own copy, so it has to take the new
    // settings and re-derive what it shows from them.
    panel?.adopt(panelSettings, prefs)
  })

  try {
    ctx.sendToBackend({ type: 'hello' } as never)
  } catch {
    /* backend asleep: the cached prefs still apply */
  }

  try {
    registerPanelPage(factory)
  } catch (error) {
    console.error(`[ikarus_char_manager] could not register the tab: ${String((error as Error)?.message ?? error)}`)
  }

  console.info('[ikarus_char_manager] Characters tab ready.')

  return () => {
    disposed = true
    try {
      offBackend?.()
    } catch {
      /* already gone */
    }
    panel = null
    repaint = null
    try {
      removeStyle()
    } catch {
      /* style already removed */
    }
  }
}
