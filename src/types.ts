import type { PanelSettings } from './folders'
import type { Prefs } from './prefs'

/** The stored bags, echoed by the backend on hello. */
export interface StoredSettings {
  [key: string]: unknown
}

export type FrontendToBackend =
  | { type: 'hello' }
  | { type: 'save_settings'; patch: PanelSettings }
  | { type: 'save_prefs'; patch: Prefs }

export type BackendToFrontend =
  | { type: 'state'; settings: StoredSettings; prefs: StoredSettings }
  | { type: 'state_saved'; ok: boolean; error?: string }
