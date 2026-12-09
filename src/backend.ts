declare const spindle: import('lumiverse-spindle-types').SpindleAPI

import type { BackendToFrontend, FrontendToBackend } from './types'

/**
 * Persistence for the character panel.
 *
 * Two keys, deliberately separate:
 *  - `settings` — library data the extension created (folder icons, empty folders);
 *  - `prefs`    — how the panel looks (view, size, sort, what a card shows).
 *
 * They are stored as given, with no schema. An earlier build normalised the shape
 * through a shared type and quietly dropped fields the store did not know about;
 * a preference bag is not worth that risk. A preference write must never be able
 * to clobber library data, which is why they are not one blob.
 */

const LOG = '[ikarus_char_manager]'
const SETTINGS_FILE = 'settings.json'
const PREFS_FILE = 'prefs.json'

let settings: Record<string, unknown> = {}
let prefs: Record<string, unknown> = {}
let lastUserId: string | null = null

function send(payload: BackendToFrontend, userId?: string | null): void {
  const target = userId ?? lastUserId
  if (!target) return
  spindle.sendToFrontend(payload as unknown, target)
}

async function load(): Promise<void> {
  const [storedSettings, storedPrefs] = await Promise.all([
    spindle.storage.getJson<Record<string, unknown>>(SETTINGS_FILE, { fallback: {} }),
    spindle.storage.getJson<Record<string, unknown>>(PREFS_FILE, { fallback: {} }),
  ])
  settings = storedSettings && typeof storedSettings === 'object' ? storedSettings : {}
  prefs = storedPrefs && typeof storedPrefs === 'object' ? storedPrefs : {}
}

spindle.onFrontendMessage(async (raw: unknown, userId: string) => {
  const payload = raw as FrontendToBackend & Record<string, unknown>
  const type = String(payload?.type ?? '')
  if (userId) lastUserId = userId
  if (!userId) return

  if (type === 'hello') {
    send({ type: 'state', settings, prefs }, userId)
    return
  }

  if (type === 'save_settings') {
    const patch = (payload as unknown as { patch?: Record<string, unknown> }).patch
    if (patch && typeof patch === 'object') {
      settings = { ...settings, ...patch }
      await spindle.storage.setJson(SETTINGS_FILE, settings, { indent: 2 })
    }
    send({ type: 'state_saved', ok: true }, userId)
    return
  }

  if (type === 'save_prefs') {
    const patch = (payload as unknown as { patch?: Record<string, unknown> }).patch
    if (patch && typeof patch === 'object') {
      prefs = { ...prefs, ...patch }
      await spindle.storage.setJson(PREFS_FILE, prefs, { indent: 2 })
    }
    send({ type: 'state_saved', ok: true }, userId)
    return
  }
})

await load()
spindle.log.info(`${LOG} ready (${Object.keys(settings).length} setting(s), ${Object.keys(prefs).length} pref(s))`)

export { settings, prefs }
