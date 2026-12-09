/**
 * Preferences and the pure list logic behind the panel's toolbar.
 *
 * Kept out of the DOM on purpose: sorting, filtering and grouping decide what the
 * user sees on every click, and they are the easiest thing to get subtly wrong
 * (case, accents, numeric names, "excluded" tags). Pure functions make that
 * testable without a host.
 */

import { isInside, normalizePath, pathKey } from './folders'

export const SORT_FIELDS = ['name', 'recent', 'folder', 'most_chats'] as const
export type SortField = (typeof SORT_FIELDS)[number]

export const VIEW_MODES = ['grid', 'compact', 'list'] as const
export type ViewMode = (typeof VIEW_MODES)[number]

export const SEARCH_SCOPES = ['metadata', 'name', 'all'] as const
export type SearchScope = (typeof SEARCH_SCOPES)[number]

export interface Prefs {
  view: ViewMode
  sort: SortField
  direction: 'asc' | 'desc'
  /** 0 = auto-fill; 2–6 = a fixed number of columns. */
  columns: number
  /** Card width in px for the auto grid; drives the size slider. */
  cardSize: number
  showNames: boolean
  showTagsOnCard: boolean
  showAvatars: boolean
  searchScope: SearchScope
  /** Show the folder a character is in, under its name (search results). */
  showPath: boolean
  perPage: number
  /**
   * Folder row height, as a multiplier of the default row.
   *
   * At 1 a folder is a compact row. Past about 1.6 it becomes a real banner, so
   * an uploaded logo has somewhere to live; the glyph, the name and the count
   * all scale with it rather than staying tiny inside a big row.
   */
  folderScale: number
  /**
   * How tall the folder area is allowed to grow, in px.
   *
   * It was a fixed 34% of the panel, which showed barely three banners at a large
   * folder size and left no way to give the zone more room. A px budget is what
   * actually caps it; the list still stops short of eating the character grid.
   */
  folderAreaHeight: number
  /**
   * Do not re-layout while the sidebar is being dragged.
   *
   * Chrome repaints the whole panel on every pixel of a drag, and with a few
   * hundred thumbnails that is what makes the handle feel like it teleports
   * behind the cursor. Freezing the panel's width during the drag and applying
   * the final size on release is the same trick SillyTavern extensions use for
   * this ("Chrome lag fix"). Optional, because on a fast machine live resizing
   * looks better.
   */
  freezeWhileResizing: boolean
}

export const DEFAULT_PREFS: Prefs = {
  view: 'grid',
  sort: 'name',
  direction: 'asc',
  columns: 0,
  cardSize: 108,
  showNames: true,
  showTagsOnCard: true,
  showAvatars: true,
  searchScope: 'metadata',
  showPath: false,
  perPage: 200,
  folderScale: 1,
  folderAreaHeight: 260,
  freezeWhileResizing: true,
}

export const CARD_SIZE_MIN = 72
export const CARD_SIZE_MAX = 220
export const FOLDER_SCALE_MIN = 0.9
export const FOLDER_SCALE_MAX = 3
/** The folder area's height budget, in px. Generous on purpose: 100% is a cap. */
export const FOLDER_AREA_MIN = 80
export const FOLDER_AREA_MAX = 900

/** A folder area height in px, clamped and rounded. */
export function clampFolderArea(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_PREFS.folderAreaHeight
  return Math.round(Math.min(FOLDER_AREA_MAX, Math.max(FOLDER_AREA_MIN, n)))
}

/** A folder height multiplier, clamped and rounded to a tenth. */
export function clampScale(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_PREFS.folderScale
  return Math.round(Math.min(FOLDER_SCALE_MAX, Math.max(FOLDER_SCALE_MIN, n)) * 10) / 10
}

export function sanitizePrefs(raw: unknown): Prefs {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Prefs>
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
  const num = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(value)
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback
  }
  return {
    view: oneOf(src.view, VIEW_MODES, DEFAULT_PREFS.view),
    sort: oneOf(src.sort, SORT_FIELDS, DEFAULT_PREFS.sort),
    direction: src.direction === 'desc' ? 'desc' : 'asc',
    columns: num(src.columns, 0, 6, DEFAULT_PREFS.columns),
    cardSize: num(src.cardSize, CARD_SIZE_MIN, CARD_SIZE_MAX, DEFAULT_PREFS.cardSize),
    showNames: typeof src.showNames === 'boolean' ? src.showNames : DEFAULT_PREFS.showNames,
    showTagsOnCard: typeof src.showTagsOnCard === 'boolean' ? src.showTagsOnCard : DEFAULT_PREFS.showTagsOnCard,
    showAvatars: typeof src.showAvatars === 'boolean' ? src.showAvatars : DEFAULT_PREFS.showAvatars,
    searchScope: oneOf(src.searchScope, SEARCH_SCOPES, DEFAULT_PREFS.searchScope),
    showPath: typeof src.showPath === 'boolean' ? src.showPath : DEFAULT_PREFS.showPath,
    perPage: num(src.perPage, 24, 500, DEFAULT_PREFS.perPage),
    folderScale: clampScale(src.folderScale),
    folderAreaHeight: clampFolderArea(src.folderAreaHeight),
    freezeWhileResizing:
      typeof src.freezeWhileResizing === 'boolean' ? src.freezeWhileResizing : DEFAULT_PREFS.freezeWhileResizing,
  }
}

export interface Filterable {
  id: string
  name: string
  folder: string
  tags: string[]
  creator: string
  updatedAt: number
}

export interface FilterState {
  query: string
  scope: SearchScope
  /** Folder to include; '' = everywhere. */
  folder: string
  /**
   * When true, only characters filed directly in `folder` — the level you are
   * looking at. When false, the whole subtree. Browsing a folder behaves like a
   * file manager; a folder row already shows its own nested total.
   */
  exactFolder?: boolean
  /** Tags that must all be present, lower-cased. */
  includeTags: string[]
  /** Tags that must not be present, lower-cased. */
  excludeTags: string[]
  favouritesOnly: boolean
  favourites: Set<string>
}

/** Fold accents and case so "pokémon" matches "pokemon". */
export function foldText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/**
 * Does one character match the current filter?
 *
 * `scope` mirrors the host's own "Search in" control: name only, metadata (name,
 * creator, tags, folder) or everything including the description-ish fields the
 * card shows. Tags are ANDed when included and ANY when excluded, which is what
 * people expect from a tag filter.
 */
export function matches(character: Filterable, filter: FilterState): boolean {
  if (filter.favouritesOnly && !filter.favourites.has(character.id)) return false

  if (filter.folder) {
    const same = pathKey(character.folder) === pathKey(filter.folder)
    const inside = !filter.exactFolder && isInside(character.folder, filter.folder)
    if (!same && !inside) return false
  }

  if (filter.includeTags.length) {
    const tags = new Set(character.tags.map(foldText))
    if (!filter.includeTags.every((tag) => tags.has(foldText(tag)))) return false
  }
  if (filter.excludeTags.length) {
    const tags = new Set(character.tags.map(foldText))
    if (filter.excludeTags.some((tag) => tags.has(foldText(tag)))) return false
  }

  const query = foldText(filter.query).trim()
  if (!query) return true
  const words = query.split(/\s+/).filter(Boolean)
  const haystack =
    filter.scope === 'name'
      ? foldText(character.name)
      : filter.scope === 'metadata'
        ? foldText(`${character.name} ${character.creator} ${character.folder} ${character.tags.join(' ')}`)
        : foldText(`${character.name} ${character.creator} ${character.folder} ${character.tags.join(' ')} ${character.id}`)
  return words.every((word) => haystack.includes(word))
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Sort a copy; never mutates the input (the panel re-uses its list). */
export function sortList<T extends Filterable>(items: T[], prefs: Pick<Prefs, 'sort' | 'direction'>): T[] {
  const dir = prefs.direction === 'desc' ? -1 : 1
  const sorted = [...items]
  sorted.sort((a, b) => {
    let result = 0
    if (prefs.sort === 'recent') result = (a.updatedAt || 0) - (b.updatedAt || 0)
    else if (prefs.sort === 'folder') {
      result = collator.compare(normalizePath(a.folder), normalizePath(b.folder)) || collator.compare(a.name, b.name)
    } else result = collator.compare(a.name, b.name)
    // A stable tiebreak on name keeps the order from shuffling between paints.
    if (result === 0 && prefs.sort !== 'name') result = collator.compare(a.name, b.name)
    return result * dir
  })
  return sorted
}

/** Every tag in the library with how many characters carry it, most used first. */
export function tagIndex(characters: Array<{ tags: string[] }>): Array<{ tag: string; count: number }> {
  const seen = new Map<string, { tag: string; count: number }>()
  for (const character of characters) {
    for (const tag of character.tags) {
      const key = foldText(tag)
      if (!key) continue
      const entry = seen.get(key)
      if (entry) entry.count += 1
      else seen.set(key, { tag, count: 1 })
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || collator.compare(a.tag, b.tag))
}

/** The next state of a tag chip: neutral → include → exclude → neutral. */
export function cycleTag(
  tag: string,
  include: string[],
  exclude: string[],
): { include: string[]; exclude: string[] } {
  const key = foldText(tag)
  const isIn = include.some((entry) => foldText(entry) === key)
  const isOut = exclude.some((entry) => foldText(entry) === key)
  if (!isIn && !isOut) return { include: [...include, tag], exclude }
  if (isIn) {
    return {
      include: include.filter((entry) => foldText(entry) !== key),
      exclude: [...exclude, tag],
    }
  }
  return {
    include,
    exclude: exclude.filter((entry) => foldText(entry) !== key),
  }
}

/** The CSS grid template for the chosen columns/size. */
export function gridTemplate(prefs: Prefs): string {
  if (prefs.columns > 0) return `repeat(${prefs.columns}, minmax(0, 1fr))`
  return `repeat(auto-fill, minmax(${prefs.cardSize}px, 1fr))`
}
