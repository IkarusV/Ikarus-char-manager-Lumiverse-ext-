/**
 * Host data access for the character panel.
 *
 * All of it goes through the host's own session API (`/api/v1/...`, cookie auth)
 * rather than the Spindle `characters` surface, because that surface is a
 * whitelist and `folder` is not on it (`worker-host-content-api.ts`). The routes
 * used here are the ones the host's own character browser and editor call, so
 * behaviour and permissions are identical to the user doing it by hand.
 */

const API = '/api/v1'

import { UNSORTED, needsUnsorted } from './folders'

export interface CharacterRecord {
  id: string
  name: string
  folder: string
  tags: string[]
  avatar: string | null
  creator: string
  updatedAt: number
}

export interface WriteResult {
  ok: boolean
  moved: number
  failed: Array<{ id: string; reason: string }>
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    ...init,
  })
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body?.error) detail = body.error
    } catch {
      /* keep the status line */
    }
    throw new Error(detail)
  }
  const text = await response.text()
  return (text ? JSON.parse(text) : null) as T
}

/** The avatar URL the host resolves for a card, with a route fallback. */
function avatarOf(record: Record<string, unknown>): string | null {
  const direct = record.avatar_url
  if (typeof direct === 'string' && direct.trim()) return direct
  // `avatar_path` is the stored filename, not a URL; the image route is reliable.
  const imageId = record.image_id
  if (typeof imageId === 'string' && imageId.trim()) return `${API}/images/${imageId}`
  const id = record.id
  if (typeof id === 'string' && id) return `${API}/characters/${id}/avatar`
  return null
}

/** Every character the user owns, following pagination to the end. */
export async function listCharacters(signal?: AbortSignal): Promise<CharacterRecord[]> {
  const pageSize = 200
  const out: CharacterRecord[] = []
  // Bounded: a host that repeats a page must not hang the panel.
  for (let page = 0; page < 60; page++) {
    const batch = await request<{ data?: Array<Record<string, unknown>> }>(
      `/characters?limit=${pageSize}&offset=${out.length}`,
      signal ? { signal } : {},
    )
    const data = batch?.data ?? []
    for (const record of data) {
      const id = typeof record.id === 'string' ? record.id : ''
      if (!id) continue
      out.push({
        id,
        name: typeof record.name === 'string' && record.name.trim() ? record.name : '(unnamed)',
        folder: typeof record.folder === 'string' ? record.folder : '',
        tags: Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        avatar: avatarOf(record),
        creator: typeof record.creator === 'string' ? record.creator : '',
        updatedAt: typeof record.updated_at === 'number' ? record.updated_at : 0,
      })
    }
    if (data.length < pageSize) break
  }
  return out
}

/** The host's own folder list, including ones that hold no character. */
export async function listFolders(): Promise<string[]> {
  try {
    const row = await request<{ value?: unknown }>('/settings/characterFolders')
    const value = row?.value
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

/**
 * Create a folder **in this panel only**.
 *
 * One-way by design: we read the host's folder list, we never write to it.
 *
 * The host's own character tab builds its list from `storedFolders ∪ every
 * folder found on a character` (frontend/src/hooks/useFolders.ts), so anything
 * we PUT into `characterFolders` shows up there forever, as a flat row, with no
 * nesting. A library that looks tidy here would turn the native tab into a wall
 * of `Cartoon/WinxClub/Stella` entries. Our own empties live in the panel's
 * settings (`emptyFolders`) instead, which the host never reads.
 */
export function createFolder(path: string): Promise<boolean> {
  return Promise.resolve(String(path ?? '').trim().length > 0)
}

/**
 * Publish a folder name to the host's own list — opt-in only.
 *
 * The one legitimate use is a flat, top-level name you actually want to see in
 * the native tab and its dropdowns. Anything containing `/` must never go here.
 */
export async function publishFolderToHost(path: string): Promise<boolean> {
  const clean = String(path ?? '').trim()
  if (!clean || clean.includes('/')) return false
  const existing = await listFolders()
  if (existing.some((entry) => entry.toLowerCase() === clean.toLowerCase())) return true
  await request('/settings/characterFolders', {
    method: 'PUT',
    body: JSON.stringify({ value: [...existing, clean] }),
  })
  // The host's folder hook listens for this to refresh every dropdown.
  window.dispatchEvent(new CustomEvent('lumiverse:folders-updated', {
    detail: { settingsKey: 'characterFolders', folders: [...existing, clean] },
  }))
  return true
}

/**
 * Remove names from the host's own folder list.
 *
 * Used only to undo the mess this extension used to make: nested paths written
 * into `characterFolders`. Characters are untouched — a character's folder
 * string stays valid whether or not the list mentions it.
 */
export async function dropFoldersFromHost(paths: string[]): Promise<number> {
  const drop = new Set(paths.map((entry) => String(entry).toLowerCase()).filter(Boolean))
  if (!drop.size) return 0
  const existing = await listFolders()
  const next = existing.filter((entry) => !drop.has(entry.toLowerCase()))
  const removed = existing.length - next.length
  if (!removed) return 0
  await request('/settings/characterFolders', { method: 'PUT', body: JSON.stringify({ value: next }) })
  window.dispatchEvent(new CustomEvent('lumiverse:folders-updated', {
    detail: { settingsKey: 'characterFolders', folders: next },
  }))
  return removed
}

/**
 * File one character under a folder.
 *
 * `PUT /characters/:id` takes the whole update body and writes `folder`; that is
 * the same call the character editor makes. It is read back afterwards because a
 * silent no-op is indistinguishable from success by return value.
 */
export async function setCharacterFolder(id: string, folder: string): Promise<{ ok: boolean; reason?: string }> {
  const clean = String(folder ?? '').trim()
  try {
    await request(`/characters/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ folder: clean }),
    })
  } catch (error) {
    return { ok: false, reason: String((error as Error)?.message ?? error) }
  }
  try {
    const after = await request<Record<string, unknown>>(`/characters/${encodeURIComponent(id)}`)
    const landed = typeof after?.folder === 'string' ? after.folder : null
    if (landed !== null && landed.trim() !== clean) return { ok: false, reason: `the folder stayed "${landed}"` }
    return { ok: true }
  } catch {
    return { ok: true }
  }
}

/** File many characters, reporting each refusal. */
export async function setManyFolders(
  ids: string[],
  folder: string,
  onProgress?: (done: number, total: number) => void,
): Promise<WriteResult> {
  const failed: WriteResult['failed'] = []
  let moved = 0
  for (let i = 0; i < ids.length; i++) {
    const result = await setCharacterFolder(ids[i], folder)
    if (result.ok) moved += 1
    else failed.push({ id: ids[i], reason: result.reason ?? 'unknown error' })
    onProgress?.(i + 1, ids.length)
  }
  return { ok: failed.length === 0, moved, failed }
}

/**
 * Replace a character's avatar image.
 *
 * `POST /characters/:id/avatar` is multipart, not JSON: the same route the
 * character editor uses. Sent without `original_avatar`, so the host treats the
 * upload as BOTH the full picture and the crop - which is what we want, since we
 * are handing it a finished image rather than a crop of a larger one.
 */
export async function uploadCharacterAvatar(characterId: string, blob: Blob, filename: string): Promise<boolean> {
  const form = new FormData()
  form.append('avatar', blob, filename)
  const response = await fetch(`${API}/characters/${encodeURIComponent(characterId)}/avatar`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body?.error) detail = body.error
    } catch {
      /* keep the status line */
    }
    throw new Error(detail)
  }
  return true
}

/** The host's own favourites list. The native tab writes the same setting. */
export async function listFavourites(): Promise<string[]> {
  try {
    const row = await request<{ value?: unknown }>('/settings/favorites')
    return Array.isArray(row?.value) ? row.value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** Toggle one character's favourite state, agreeing with the host's own tab. */
export async function setFavourite(id: string, favourite: boolean): Promise<boolean> {
  const current = await listFavourites()
  const has = current.includes(id)
  if (has === favourite) return favourite
  const next = favourite ? [...current, id] : current.filter((entry) => entry !== id)
  await request('/settings/favorites', { method: 'PUT', body: JSON.stringify({ value: next }) })
  return favourite
}

/** File every character that has no folder into `Unsorted`, in the host. */
export async function fileUnsorted(
  characters: Array<{ id: string; folder: string }>,
  onProgress?: (done: number, total: number) => void,
): Promise<WriteResult> {
  const loose = characters.filter((character) => needsUnsorted(character.folder))
  if (!loose.length) return { ok: true, moved: 0, failed: [] }
  // The folder must exist in the host's own list too, or the native browser shows
  // the characters once the group is rebuilt from them anyway.
  try {
    await createFolder(UNSORTED)
  } catch {
    /* the write below still files them */
  }
  return setManyFolders(loose.map((character) => character.id), UNSORTED, onProgress)
}

export interface ChatSummary {
  id: string
  name: string
  updatedAt: number
}

/** A character's chats, newest first. */
export async function listChats(characterId: string, signal?: AbortSignal): Promise<ChatSummary[]> {
  try {
    const page = await request<{ data?: Array<Record<string, unknown>> }>(
      `/chats?characterId=${encodeURIComponent(characterId)}&limit=50`,
      signal ? { signal } : {},
    )
    return (page?.data ?? [])
      .map((row) => ({
        id: typeof row.id === 'string' ? row.id : '',
        name: typeof row.name === 'string' ? row.name : '',
        updatedAt: typeof row.updated_at === 'number' ? row.updated_at : 0,
      }))
      .filter((chat) => chat.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

/** Reuse the newest chat, or start one, then open it in the app. */
export async function openCharacterChat(characterId: string): Promise<{ ok: boolean; reason?: string }> {
  let chatId = ''
  try {
    const chats = await listChats(characterId)
    chatId = chats[0]?.id ?? ''
    if (!chatId) {
      const created = await request<Record<string, unknown>>('/chats', {
        method: 'POST',
        body: JSON.stringify({ character_id: characterId }),
      })
      chatId = typeof created?.id === 'string' ? created.id : ''
    }
  } catch (error) {
    return { ok: false, reason: String((error as Error)?.message ?? error) }
  }
  if (!chatId) return { ok: false, reason: 'the host returned no chat for this character' }
  navigateToChat(chatId)
  return { ok: true }
}

/**
 * Open a chat route.
 *
 * `history.pushState` alone does not make React re-render, so the app is nudged
 * with a `popstate`; if it did not take, the route is loaded for real. This is
 * the same sequence the community switcher uses, and it is the only reliable way
 * to change route from outside the router.
 */
export function navigateToChat(chatId: string): void {
  const target = `/chat/${chatId}`
  if (location.pathname === target) return
  try {
    history.pushState({}, '', target)
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }))
  } catch {
    location.assign(target)
    return
  }
  // If the router ignored the nudge, navigate properly.
  window.setTimeout(() => {
    if (location.pathname !== target) location.assign(target)
  }, 1200)
}
