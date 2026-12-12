import {
  buildTree,
  DEFAULT_PANEL_SETTINGS,
  DEFAULT_FACE_OPACITY,
  FACE_OPACITY_MIN,
  FACE_OPACITY_MAX,
  FACE_ZOOM_MIN,
  FACE_ZOOM_MAX,
  flatten,
  homeFolder,
  isInside,
  moveStyles,
  needsUnsorted,
  normalizePath,
  parentOf,
  pathKey,
  planRename,
  sanitizePanelSettings,
  segmentsOf,
  setStyle,
  styleOf,
  trailFor,
  UNSORTED,
  type FolderNode,
  type FolderStyle,
  type PanelSettings,
} from './folders'
import {
  CARD_SIZE_MIN,
  CARD_SIZE_MAX,
  FOLDER_SCALE_MIN,
  FOLDER_SCALE_MAX,
  FOLDER_AREA_MIN,
  FOLDER_AREA_MAX,
  clampScale,
  clampFolderArea,
  DEFAULT_PREFS,
  SORT_FIELDS,
  VIEW_MODES,
  cycleTag,
  foldText,
  gridTemplate,
  matches,
  sanitizePrefs,
  sortList,
  tagIndex,
  type Prefs,
  type SearchScope,
  type SortField,
  type ViewMode,
} from './prefs'
import {
  createFolder,
  dropFoldersFromHost,
  fileUnsorted,
  listCharacters,
  listChats,
  listFavourites,
  listFolders,
  openCharacterChat,
  setFavourite,
  setManyFolders,
  uploadCharacterAvatar,
  type CharacterRecord,
} from './api'

/**
 * The character panel.
 *
 * Built as a real application surface rather than a list of images: a toolbar
 * with view/sort/size/filter, folder navigation with a breadcrumb, a tag filter,
 * batch mode with a persistent action bar, per-card chat counts, and a settings
 * page for everything that is a preference rather than a one-off action.
 *
 * It owns its DOM and state. Nothing here reads or writes the host's own
 * character browser; the only shared things are the folder strings and the
 * favourites setting, so the two views agree without depending on each other.
 */

export interface PanelHost {
  root: HTMLElement
  paint: () => void
  reload: () => Promise<void>
  /** Take over settings that arrived from storage after the panel mounted. */
  adopt: (settings: PanelSettings, prefs: Prefs) => void
  destroy: () => void
}

interface State {
  settings: PanelSettings
  prefs: Prefs
  characters: CharacterRecord[]
  /**
   * Every character as this panel sees it: its own sub-folder assignment
   * (`state.settings.assignments`) folded into the host's real folder, so the
   * whole panel can keep working with one path per card.
   */
  cards: CharacterRecord[]
  folders: string[]
  favourites: Set<string>
  /** Newest chat name + time per character, filled lazily. */
  chats: Map<string, { count: number; last: number; name: string }>
  loading: boolean
  busy: string
  error: string
  notice: string
  query: string
  includeTags: string[]
  excludeTags: string[]
  favouritesOnly: boolean
  selection: Set<string>
  batch: boolean
  /** Folder being browsed; '' = root, null = show everything (search). */
  folder: string | null
  page: number
  showSettings: boolean
  tagMenuOpen: boolean
}

export function mountPanel(
  saveSettings: (patch: Partial<PanelSettings>) => void,
  savePrefs: (patch: Partial<Prefs>) => void,
  initial: { settings?: unknown; prefs?: unknown },
): PanelHost {
  const state: State = {
    settings: sanitizePanelSettings(initial.settings),
    prefs: sanitizePrefs(initial.prefs),
    characters: [],
    cards: [],
    folders: [],
    favourites: new Set(),
    chats: new Map(),
    loading: false,
    busy: '',
    error: '',
    notice: '',
    query: '',
    includeTags: [],
    excludeTags: [],
    favouritesOnly: false,
    selection: new Set(),
    batch: false,
    folder: '',
    page: 0,
    showSettings: false,
    tagMenuOpen: false,
  }

  const root = document.createElement('div')
  root.className = 'icm'

  let disposed = false
  const timers: ReturnType<typeof setTimeout>[] = []
  /** Filtered+sorted list, keyed by the inputs that produced it. */
  let visibleCache: { key: string; list: CharacterRecord[] } = { key: '', list: [] }
  /** True while the one-time `Unsorted` sweep is running. */
  let filing = false
  /** True while the sidebar is being dragged and the layout is frozen. */
  let frozen = false
  let frozenWidth = ''
  /** The `Unsorted` sweep runs once per mounted panel. */
  let filedOnce = false

  // ------------------------------------------------------------- helpers ----

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined) node.textContent = text
    return node
  }

  const button = (label: string, cls = 'icm-btn'): HTMLButtonElement => {
    const node = el('button', cls, label)
    node.type = 'button'
    return node
  }

  const icon = (path: string, size = 14): SVGSVGElement => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', String(size))
    svg.setAttribute('height', String(size))
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    for (const d of path.split('|')) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      p.setAttribute('d', d)
      svg.appendChild(p)
    }
    return svg
  }

  /** A creator string that can reasonably be used as a folder name. */
  const NAME_LIKE = /^[^,<>{}\[\]|]{1,40}$/

  const ICONS = {
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    plus: 'M12 5v14|M5 12h14',
    refresh: 'M21 12a9 9 0 1 1-3-6.7|M21 3v6h-6',
    grid: 'M3 3h7v7H3z|M14 3h7v7h-7z|M3 14h7v7H3z|M14 14h7v7h-7z',
    compact: 'M3 3h4v4H3z|M9 3h4v4H9z|M15 3h4v4h-4z|M21 3h0|M3 9h4v4H3z|M9 9h4v4H9z|M15 9h4v4h-4z|M3 15h4v4H3z|M9 15h4v4H9z|M15 15h4v4h-4z',
    list: 'M8 6h13|M8 12h13|M8 18h13|M3 6h.01|M3 12h.01|M3 18h.01',
    sort: 'M3 6h18|M7 12h10|M11 18h2',
    star: 'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.4-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 1.1 1.6 1.7 1.7 0 0 0 1.9-.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.4 1.9V11a2 2 0 1 1 0 4z',
    batch: 'M9 11l3 3L22 4|M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    chevron: 'M9 18l6-6-6-6',
    up: 'M18 15l-6-6-6 6',
    down: 'M6 9l6 6 6-6',
    tag: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0l-7.2-7.2A2 2 0 0 1 3 12V5a2 2 0 0 1 2-2h7a2 2 0 0 1 1.4.6l7.2 7.2a2 2 0 0 1 0 2.6z|M7 7h.01',
    trash: 'M3 6h18|M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2|M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14',
    pencil: 'M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    palette: 'M12 21a9 9 0 1 1 0-18c5 0 9 3.6 9 8 0 2.5-2 4-4 4h-1a2 2 0 0 0-1 3.7A2 2 0 0 1 12 21z',
    move: 'M5 9l-3 3 3 3|M9 5l3-3 3 3|M15 19l-3 3-3-3|M19 9l3 3-3 3|M2 12h20|M12 2v20',
    chat: 'M21 11.5a8.4 8.4 0 0 1-9 8.5 9 9 0 0 1-4-1L3 21l1.9-5a8.4 8.4 0 0 1-.9-3.5 8.4 8.4 0 0 1 9-8.5 8.4 8.4 0 0 1 8 7.5z',
    close: 'M18 6L6 18|M6 6l12 12',
    freeze: 'M12 3v18|M8 7l8 4|M8 17l8-4|M4 4l3 3|M20 4l-3 3',
  }

  // -------------------------------------------------------------- loading ----

  async function reload(): Promise<void> {
    state.loading = true
    state.error = ''
    paint()
    try {
      const [characters, folders, favourites] = await Promise.all([listCharacters(), listFolders(), listFavourites()])
      state.characters = characters
      state.cards = materialise(characters)
      state.folders = folders
      state.favourites = new Set(favourites)
      state.page = 0
    } catch (error) {
      state.error = `Could not read your library: ${String((error as Error)?.message ?? error)}`
    } finally {
      state.loading = false
      paint()
    }
    void loadChats()
    // After the first paint: undo what older versions wrote into the host's own
    // folder list, and put back any card they stranded in an invented folder.
    if (!filedOnce) {
      filedOnce = true
      void unpolluteHostFolders().then(() => rescueOrphans())
      void fileLooseCharacters()
    }
  }

  /**
   * Undo the nested rows this extension used to write into the host's folder
   * list.
   *
   * Every `A/B` entry there was ours: the host's own create-folder button refuses
   * nested names, and it never nested anything itself. They show up as flat rows
   * in the native tab, so they are removed once, silently, on first load. A
   * flat name is left alone, because a person may well have made it by hand.
   */
  async function unpolluteHostFolders(): Promise<void> {
    const nested = state.folders.filter((entry) => entry.includes('/'))
    if (!nested.length) return
    try {
      const removed = await dropFoldersFromHost(nested)
      if (removed) {
        state.folders = state.folders.filter((entry) => !entry.includes('/'))
        paint()
      }
    } catch {
      /* never block the panel over a cleanup */
    }
  }

  /**
   * Put back the characters an earlier version of this extension stranded.
   *
   * It used to file cards by putting them in a folder *it* invented, and it also
   * wrote those invented names into the host's own folder list. Both were wrong:
   * the only folder structure this panel owns is `emptyFolders`, which the host
   * never reads. A side effect of fixing that is that a card left in
   * `Cartoon/winxClub/Stella`, where `Cartoon/winxClub` is a real folder and
   * `Stella` was ours alone, would never appear in the native tab again.
   *
   * So on first load, any card sitting in a subfolder that has no host folder of
   * its own is moved up to the nearest real host folder, and the notice says
   * exactly how many and where to. Only runs when the host list shows no nested
   * names at all, i.e. only for libraries this bug touched.
   */
  /**
   * Adopt the cards an earlier version stranded in a folder of its own making.
   *
   * Before assignments existed, this panel filed a card by writing
   * `Cartoon/WinxClub/Stella` into the host — a folder name Lumiverse itself
   * cannot make, and one it then lists as a flat row. Those cards belong back in
   * the real host folder, with `WinxClub/Stella` kept as *our* assignment, so the
   * layout survives and the host is clean again.
   *
   * Runs once, and only when the host list shows no nested names of its own.
   */
  async function rescueOrphans(): Promise<void> {
    const host = new Set(state.folders.filter((entry) => !entry.includes('/')).map((entry) => pathKey(entry)))
    if (!host.size) return
    const stranded = new Map<string, { host: string; sub: string; ids: string[] }>()
    for (const character of state.characters) {
      const folder = normalizePath(String(character.folder ?? ''))
      if (!folder || !folder.includes('/')) continue
      const segments = segmentsOf(folder)
      // Walk up until a segment run IS a real host folder.
      let cut = 0
      for (let at = segments.length; at > 0; at--) {
        if (host.has(pathKey(segments.slice(0, at).join('/')))) {
          cut = at
          break
        }
      }
      if (!cut || cut === segments.length) continue
      const target = segments.slice(0, cut).join('/')
      const sub = segments.slice(cut).join('/')
      const key = `${pathKey(target)}|${pathKey(sub)}`
      const entry = stranded.get(key) ?? { host: target, sub, ids: [] }
      entry.ids.push(character.id)
      stranded.set(key, entry)
    }
    if (!stranded.size) return
    const total = [...stranded.values()].reduce((sum, entry) => sum + entry.ids.length, 0)
    try {
      for (const entry of stranded.values()) {
        await setManyFolders(entry.ids, entry.host)
        assign(entry.ids, entry.sub)
      }
      state.notice = `Moved ${total} character(s) back into their real Lumiverse folder, keeping the nested placement in this panel.`
      await reload()
    } catch (error) {
      state.error = `Could not move stranded characters back: ${String((error as Error)?.message ?? error)}`
      paint()
    }
  }

  /** Chat counts and last-used times, in the background, a few at a time. */
  async function loadChats(): Promise<void> {
    const wanted = state.characters.map((character) => character.id).filter((id) => !state.chats.has(id))
    if (!wanted.length) return
    const queue = [...wanted]
    const worker = async (): Promise<void> => {
      for (;;) {
        const id = queue.shift()
        if (!id || disposed) return
        const chats = await listChats(id)
        state.chats.set(id, {
          count: chats.length,
          last: chats[0]?.updatedAt ?? 0,
          name: chats[0]?.name ?? '',
        })
      }
    }
    // Four at a time: enough to feel instant, not enough to hammer the host.
    await Promise.all([worker(), worker(), worker(), worker()])
    if (!disposed) paint()
  }

  // ------------------------------------------------------------- the tree ----

  /**
   * The panel's own view of every character.
   *
   * A card's path here is its real host folder plus the sub-folder this panel
   * assigned to it. The host is never told about the second part, which is what
   * keeps the native Characters tab flat and usable: `Cartoon/WinxClub/Stella`
   * exists for us, `Cartoon` is all the host ever sees.
   */
  function materialise(characters: CharacterRecord[]): CharacterRecord[] {
    const map = state.settings.assignments
    return characters.map((character) => {
      const base = normalizePath(String(character.folder ?? ''))
      const sub = String(map[character.id] ?? '').trim()
      if (!sub) return { ...character, folder: base }
      return { ...character, folder: normalizePath([base, sub].filter(Boolean).join('/')) }
    })
  }

  /** Remember where a card sits in this panel, without writing it to the host. */
  function assign(ids: string[], sub: string): void {
    const map = { ...state.settings.assignments }
    for (const id of ids) {
      if (sub) map[id] = sub
      else delete map[id]
    }
    state.settings.assignments = map
    saveSettings({ assignments: map })
  }

  function tree(): FolderNode[] {
    const counts = new Map<string, number>()
    for (const character of state.cards) {
      // An unfiled character counts under `Unsorted`, never at the top level.
      const folder = homeFolder(character.folder)
      counts.set(folder, (counts.get(folder) ?? 0) + 1)
    }
    // `Unsorted` is where loose cards land, not a folder anyone creates. It must
    // never sit in the empty list, or the panel keeps showing it after the last
    // character in it is deleted — which looks exactly like the extension
    // inventing a folder out of nothing.
    const empty = state.settings.emptyFolders.filter(
      (path) => !counts.has(normalizePath(path)) && pathKey(path) !== pathKey(UNSORTED),
    )
    return buildTree(counts, empty)
  }

  /**
   * File every unfiled character into `Unsorted`, once per session.
   *
   * The panel already SHOWS them under `Unsorted`, but the host itself still has
   * `folder: ''` for them, so the native browser keeps them loose. Doing the real
   * write means both views agree and the cards stop appearing on the landing
   * level. It runs once, only when there is something to file.
   */
  async function fileLooseCharacters(): Promise<void> {
    if (filing) return
    const loose = state.characters.filter((character) => needsUnsorted(character.folder))
    if (!loose.length) return
    filing = true
    state.busy = `Filing ${loose.length} unfiled character(s) into ${UNSORTED}…`
    const line = root.querySelector('.icm-busy')
    if (line) line.textContent = state.busy
    else paint()
    try {
      const result = await fileUnsorted(loose, (done) => {
        const node = root.querySelector('.icm-busy')
        const text = `Filing ${done} / ${loose.length} into ${UNSORTED}…`
        if (node) node.textContent = text
      })
      if (result.moved) state.notice = `Filed ${result.moved} character(s) into ${UNSORTED}.`
      await reload()
    } catch (error) {
      state.error = `Could not file unfiled characters: ${String((error as Error)?.message ?? error)}`
    } finally {
      filing = false
      state.busy = ''
      paint()
    }
  }

  /**
   * The characters the current view should show, already sorted.
   *
   * Two different questions, deliberately answered differently:
   *  - **browsing a folder** shows only the characters filed DIRECTLY in it, like
   *    a file manager; nested folders are separate rows with their own totals.
   *  - **searching** looks through the whole library, because a search that
   *    ignored subfolders would be useless.
   */
  function visible(): CharacterRecord[] {
    const signature = JSON.stringify([
      state.query, state.prefs.searchScope, state.folder,
      state.includeTags, state.excludeTags, state.favouritesOnly,
      state.prefs.sort, state.prefs.direction,
      state.characters.length, state.chats.size, [...state.favourites].length,
    ])
    if (signature === visibleCache.key) return visibleCache.list

    const searching = Boolean(state.query.trim())
    const filter = {
      query: state.query,
      scope: state.prefs.searchScope,
      // Browsing: exact folder. Searching: everywhere the other filters allow.
      folder: searching ? '' : state.folder === null ? '' : state.folder,
      exactFolder: true,
      includeTags: state.includeTags,
      excludeTags: state.excludeTags,
      favouritesOnly: state.favouritesOnly,
      favourites: state.favourites,
    }
    const list = state.cards.filter((character) => matches(character, filter))
    // `most_chats` is not a character field (it lives in the chat counts), so it
    // sorts here and skips the generic pass; everything else uses sortList.
    let sorted: CharacterRecord[]
    if (state.prefs.sort === 'most_chats') {
      const dir = state.prefs.direction === 'desc' ? -1 : 1
      sorted = [...list].sort((a, b) => {
        const diff = (state.chats.get(a.id)?.count ?? 0) - (state.chats.get(b.id)?.count ?? 0)
        return diff !== 0 ? diff * dir : a.name.localeCompare(b.name)
      })
    } else {
      sorted = sortList(list, { sort: state.prefs.sort, direction: state.prefs.direction })
    }
    visibleCache = { key: signature, list: sorted }
    return sorted
  }

  // -------------------------------------------------------------- painting ----

  function paint(): void {
    if (disposed) return
    const focused = document.activeElement
    const focusKey = focused instanceof HTMLElement ? focused.dataset.icmFocus : undefined
    const caret = focused instanceof HTMLInputElement ? focused.selectionStart : null

    root.textContent = ''
    if (state.showSettings) {
      paintSettings()
      return
    }

    paintToolbar()
    paintFolderBar()
    if (state.loading) {
      root.appendChild(el('div', 'icm-empty', 'Reading your library…'))
      return
    }
    if (state.error) root.appendChild(el('div', 'icm-err icm-pad', state.error))
    paintBody()
    paintBatchBar()

    if (focusKey) {
      const node = root.querySelector<HTMLElement>(`[data-icm-focus="${focusKey}"]`)
      node?.focus()
      if (node instanceof HTMLInputElement && caret !== null) node.setSelectionRange(caret, caret)
    }
  }

  /** Re-apply the current card size to the existing grid, without a rebuild. */
  function applyCardSize(): void {
    const grid = root.querySelector<HTMLElement>('.icm-grid')
    if (!grid) return
    grid.style.gridTemplateColumns = gridTemplate(state.prefs)
    grid.style.setProperty('--icm-card', `${state.prefs.cardSize}px`)
  }

  /**
   * How many characters to put in the DOM for the chosen card size.
   *
   * A panel can hold hundreds of characters; putting every card in the DOM means
   * hundreds of images and layers to re-lay-out on every frame while the sidebar
   * is dragged. The window grows with the card size so the visible area is always
   * covered, and the rest is one click away on the pager. This is what keeps
   * resizing smooth, which matters more than rendering off-screen cards.
   */
  function renderLimit(): number {
    const base = 160
    const scale = Math.round(3200 / Math.max(1, state.prefs.cardSize))
    return Math.min(state.prefs.perPage, Math.max(48, Math.min(base, scale)))
  }

  function paintToolbar(): void {
    const bar = el('div', 'icm-toolbar')

    const searchWrap = el('div', 'icm-searchwrap')
    searchWrap.appendChild(icon(ICONS.search, 14))
    const search = el('input', 'icm-search') as HTMLInputElement
    search.type = 'search'
    search.placeholder = 'Search characters…'
    search.value = state.query
    search.dataset.icmFocus = 'search'
    search.addEventListener('input', () => {
      state.query = search.value
      if (state.query.trim()) state.folder = null
      else if (state.folder === null) state.folder = ''
      state.page = 0
      paint()
    })
    searchWrap.appendChild(search)
    if (state.query) {
      const clear = button('', 'icm-iconbtn')
      clear.appendChild(icon(ICONS.close, 12))
      clear.title = 'Clear search'
      clear.addEventListener('click', () => {
        state.query = ''
        state.folder = ''
        paint()
      })
      searchWrap.appendChild(clear)
    }
    bar.appendChild(searchWrap)

    const add = button('', 'icm-iconbtn')
    add.appendChild(icon(ICONS.plus, 15))
    add.title = 'New folder — a / nests it'
    add.addEventListener('click', () => void newFolder())
    bar.appendChild(add)

    const refresh = button('', 'icm-iconbtn')
    refresh.appendChild(icon(ICONS.refresh, 14))
    refresh.title = 'Reload the library'
    refresh.addEventListener('click', () => void reload())
    bar.appendChild(refresh)

    root.appendChild(bar)

    // Row two: scope · view · sort · size · filters
    const tools = el('div', 'icm-tools')

    const scope = el('select', 'icm-select icm-scope') as HTMLSelectElement
    for (const [value, label] of [
      ['metadata', 'Names, creators & tags'],
      ['name', 'Names only'],
      ['all', 'Everything'],
    ] as Array<[SearchScope, string]>) {
      const option = el('option') as HTMLOptionElement
      option.value = value
      option.textContent = label
      scope.appendChild(option)
    }
    scope.value = state.prefs.searchScope
    scope.title = 'What the search looks at'
    scope.addEventListener('change', () => {
      state.prefs = { ...state.prefs, searchScope: scope.value as SearchScope }
      savePrefs({ searchScope: state.prefs.searchScope })
      paint()
    })
    tools.appendChild(scope)

    const views: Array<[ViewMode, string, string]> = [
      ['grid', 'Grid', ICONS.grid],
      ['compact', 'Small tiles', ICONS.compact],
      ['list', 'List', ICONS.list],
    ]
    const viewGroup = el('div', 'icm-seg')
    for (const [mode, title, glyph] of views) {
      const node = button('', `icm-segbtn${state.prefs.view === mode ? ' on' : ''}`)
      node.appendChild(icon(glyph, 14))
      node.title = title
      node.addEventListener('click', () => {
        state.prefs = { ...state.prefs, view: mode }
        savePrefs({ view: mode })
        paint()
      })
      viewGroup.appendChild(node)
    }
    tools.appendChild(viewGroup)

    const direction = button('', 'icm-iconbtn')
    direction.appendChild(icon(state.prefs.direction === 'asc' ? ICONS.up : ICONS.down, 14))
    direction.title = state.prefs.direction === 'asc' ? 'Ascending' : 'Descending'
    direction.addEventListener('click', () => {
      state.prefs = { ...state.prefs, direction: state.prefs.direction === 'asc' ? 'desc' : 'asc' }
      savePrefs({ direction: state.prefs.direction })
      paint()
    })
    tools.appendChild(direction)

    const sort = el('select', 'icm-select') as HTMLSelectElement
    for (const [value, label] of [
      ['name', 'Name'],
      ['recent', 'Last updated'],
      ['folder', 'Folder'],
      ['most_chats', 'Most chats'],
    ] as Array<[SortField, string]>) {
      const option = el('option') as HTMLOptionElement
      option.value = value
      option.textContent = label
      sort.appendChild(option)
    }
    sort.value = state.prefs.sort
    sort.title = 'Sort by'
    sort.addEventListener('change', () => {
      state.prefs = { ...state.prefs, sort: sort.value as SortField }
      savePrefs({ sort: state.prefs.sort })
      paint()
    })
    tools.appendChild(sort)

    // Size slider: the quickest way to make the panel feel yours.
    if (state.prefs.view !== 'list') {
      const size = el('input', 'icm-slider') as HTMLInputElement
      size.type = 'range'
      size.min = String(CARD_SIZE_MIN)
      size.max = String(CARD_SIZE_MAX)
      size.step = '4'
      size.value = String(state.prefs.cardSize)
      size.title = `Card size (${state.prefs.cardSize}px)`
      size.dataset.icmFocus = 'size'
      size.addEventListener('input', () => {
        // Live resizing must not rebuild the whole panel mid-drag: restyling the
        // grid is one layout pass, a rebuild is hundreds of nodes and images.
        state.prefs = { ...state.prefs, cardSize: Number(size.value), columns: 0 }
        applyCardSize()
        size.title = `Card size (${state.prefs.cardSize}px)`
      })
      size.addEventListener('change', () => savePrefs({ cardSize: state.prefs.cardSize, columns: 0 }))
      tools.appendChild(size)
    }

    const starFilter = button('', `icm-iconbtn${state.favouritesOnly ? ' on' : ''}`)
    starFilter.appendChild(icon(ICONS.star, 14))
    starFilter.title = state.favouritesOnly ? 'Showing favourites only' : 'Show favourites only'
    starFilter.addEventListener('click', () => {
      state.favouritesOnly = !state.favouritesOnly
      paint()
    })
    tools.appendChild(starFilter)

    const tagBtn = button('', `icm-iconbtn${state.includeTags.length || state.excludeTags.length ? ' on' : ''}`)
    tagBtn.appendChild(icon(ICONS.tag, 14))
    tagBtn.title = 'Filter by tag'
    tagBtn.addEventListener('click', () => {
      state.tagMenuOpen = !state.tagMenuOpen
      paint()
    })
    tools.appendChild(tagBtn)

    const batchBtn = button('', `icm-iconbtn${state.batch ? ' on' : ''}`)
    batchBtn.appendChild(icon(ICONS.batch, 14))
    batchBtn.title = state.batch ? 'Leave batch select' : 'Batch select'
    batchBtn.addEventListener('click', () => {
      state.batch = !state.batch
      if (!state.batch) state.selection.clear()
      paint()
    })
    tools.appendChild(batchBtn)

    const gear = button('', 'icm-iconbtn')
    gear.appendChild(icon(ICONS.gear, 14))
    gear.title = 'Panel settings'
    gear.addEventListener('click', () => {
      state.showSettings = true
      paint()
    })
    tools.appendChild(gear)

    // Freeze toggle: the escape hatch when the automatic grip detection misses.
    const freezeBtn = button('', `icm-iconbtn${state.prefs.freezeWhileResizing ? ' on' : ''}`)
    freezeBtn.appendChild(icon(ICONS.freeze, 14))
    freezeBtn.title = state.prefs.freezeWhileResizing
      ? 'Smooth resize is ON — the grid holds still while you drag the sidebar'
      : 'Smooth resize is OFF — the grid resizes live'
    freezeBtn.addEventListener('click', toggleFreeze)
    tools.appendChild(freezeBtn)

    root.appendChild(tools)

    if (state.tagMenuOpen) paintTagMenu()
    if (state.includeTags.length || state.excludeTags.length) {
      const chips = el('div', 'icm-chips icm-pad')
      for (const tag of state.includeTags) chips.appendChild(tagChip(tag, 'in'))
      for (const tag of state.excludeTags) chips.appendChild(tagChip(tag, 'out'))
      const clear = button('Clear', 'icm-chipbtn')
      clear.addEventListener('click', () => {
        state.includeTags = []
        state.excludeTags = []
        paint()
      })
      chips.appendChild(clear)
      root.appendChild(chips)
    }
  }

  function tagChip(tag: string, kind: 'in' | 'out'): HTMLElement {
    const chip = el('button', `icm-chip ${kind === 'in' ? 'icm-chip-in' : 'icm-chip-out'}`)
    chip.append(el('span', undefined, tag), el('span', 'icm-chipx', kind === 'in' ? '✓' : '⊘'))
    chip.title = kind === 'in' ? 'Required — click to exclude' : 'Excluded — click to clear'
    chip.addEventListener('click', () => {
      const next = cycleTag(tag, state.includeTags, state.excludeTags)
      state.includeTags = next.include
      state.excludeTags = next.exclude
      paint()
    })
    return chip
  }

  function paintTagMenu(): void {
    const menu = el('div', 'icm-tagmenu')
    const tags = tagIndex(state.cards)
    if (!tags.length) {
      menu.appendChild(el('div', 'icm-hint', 'No tags in your library.'))
      root.appendChild(menu)
      return
    }
    const scroll = el('div', 'icm-tagscroll')
    for (const { tag, count } of tags) {
      const isIn = state.includeTags.some((entry) => foldText(entry) === foldText(tag))
      const isOut = state.excludeTags.some((entry) => foldText(entry) === foldText(tag))
      const row = button('', `icm-tagrow${isIn ? ' in' : ''}${isOut ? ' out' : ''}`)
      row.append(el('span', 'icm-tagname', tag), el('span', 'icm-count', String(count)))
      row.addEventListener('click', () => {
        const next = cycleTag(tag, state.includeTags, state.excludeTags)
        state.includeTags = next.include
        state.excludeTags = next.exclude
        paint()
      })
      scroll.appendChild(row)
    }
    menu.appendChild(scroll)
    root.appendChild(menu)
  }

  /** Breadcrumb + the folder list for the level being browsed. */
  function paintFolderBar(): void {
    const nodes = tree()
    const here = state.folder
    const crumbs = el('div', 'icm-crumbs icm-pad')

    const all = button('All', 'icm-crumb')
    if (here === '' && !state.query) all.classList.add('icm-cur')
    all.addEventListener('click', () => {
      state.folder = ''
      state.query = ''
      state.page = 0
      paint()
    })
    crumbs.appendChild(all)

    if (here) {
      for (const node of trailFor(nodes, here)) {
        crumbs.appendChild(icon(ICONS.chevron, 10))
        const link = button(node.name, 'icm-crumb')
        if (pathKey(node.path) === pathKey(here)) link.classList.add('icm-cur')
        link.addEventListener('click', () => {
          state.folder = node.path
          state.page = 0
          paint()
        })
        crumbs.appendChild(link)
      }
    }
    if (state.query) {
      crumbs.appendChild(el('span', 'icm-crumbnote', `· ${place()}`))
    }
    root.appendChild(crumbs)
  }

  function place(): string {
    if (state.query) return `results for "${state.query}"`
    const level = state.folder ? trailFor(tree(), state.folder).map((n) => n.name).join(' / ') : 'All folders'
    return level
  }

  /** The main area: subfolders, then the characters at this level. */
  function paintBody(): void {
    const nodes = tree()
    const here = state.folder
    const trail = here ? trailFor(nodes, here) : []
    const children = here === null ? [] : trail.length ? trail[trail.length - 1].children : nodes

    // Subfolders only when browsing, never during a search: a search is a list.
    // Every level gets a "New folder" row, so the plus button is not the only way
    // in: inside winxClub you see the affordance right there, where it is needed.
    if (!state.query) {
      const list = el('div', 'icm-folderlist icm-pad')
      // A px budget, not a percentage: at a large folder size a 34% cap showed
      // about three banners and there was no way to give the zone more room.
      // It stays scrollable, so this is a ceiling and never a stretched box.
      list.style.maxHeight = `${clampFolderArea(state.prefs.folderAreaHeight)}px`
      for (const node of children) list.appendChild(folderRow(node))
      list.appendChild(newFolderRow())
      root.appendChild(list)
      // Drag the bottom edge to resize the zone; the setting mirrors it.
      if (!state.query) root.appendChild(folderGrip(list))
    }

    // Browsing the top level is a list of folders: showing every character there
    // as well made the page feel like one long wall instead of a library, and it
    // is the same choice the native browser makes.
    const browsingRoot = !state.query && !here && children.length > 0

    const list = browsingRoot ? [] : visible()
    if (!list.length) {
      if (!browsingRoot) {
        root.appendChild(el('div', 'icm-empty', state.query ? 'Nothing matches those filters.' : 'No characters in this folder yet.'))
      }
      if (state.notice) root.appendChild(el('div', 'icm-hint icm-pad', state.notice))
      return
    }

    const pageSize = Math.min(state.prefs.perPage, renderLimit())
    const windowed = list.length > pageSize
    const start = windowed ? state.page * pageSize : 0
    const slice = list.slice(start, start + pageSize)
    root.appendChild(state.prefs.view === 'list' ? listView(slice) : gridView(slice))
    if (windowed) root.appendChild(pager(list.length, pageSize))
  }

  /**
   * The drag handle under the folder area.
   *
   * Personalisation should not need a trip to settings: grab the edge and pull.
   * The height is measured from the list itself, so whatever the folder size is,
   * the drag starts from what is actually on screen.
   */
  function folderGrip(list: HTMLElement): HTMLElement {
    const grip = el('div', 'icm-fgrip')
    grip.title = 'Drag to resize the folder area'
    grip.setAttribute('role', 'separator')
    grip.setAttribute('aria-orientation', 'horizontal')
    let startY = 0
    let startH = 0
    grip.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      // Can throw for a pointer that is not active; the drag must not depend on it.
      try {
        grip.setPointerCapture(event.pointerId)
      } catch {
        /* capture is a nicety, the document listeners below do the real work */
      }
      grip.classList.add('icm-fgripdrag')
      startY = event.clientY
      startH = list.getBoundingClientRect().height
    })
    grip.addEventListener('pointermove', (event) => {
      if (!grip.classList.contains('icm-fgripdrag')) return
      const next = clampFolderArea(startH + (event.clientY - startY))
      list.style.maxHeight = `${next}px`
      state.prefs = { ...state.prefs, folderAreaHeight: next }
    })
    const end = (): void => {
      if (!grip.classList.contains('icm-fgripdrag')) return
      grip.classList.remove('icm-fgripdrag')
      document.removeEventListener('pointerup', end, true)
      document.removeEventListener('pointercancel', end, true)
      savePrefs({ folderAreaHeight: state.prefs.folderAreaHeight })
    }
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
    // Also listen on the document: a fast drag can release the pointer outside
    // the 9px handle, and then the grip never hears the pointerup and the new
    // height would look right but never be saved.
    grip.addEventListener('pointerdown', () => {
      document.addEventListener('pointerup', end, true)
      document.addEventListener('pointercancel', end, true)
    })
    return grip
  }

  function newFolderRow(): HTMLElement {
    const here = state.folder ?? ''
    const row = el('div', 'icm-frow icm-fnewrow')
    row.style.setProperty('--icm-fs', String(clampScale(state.prefs.folderScale)))
    const open = button('', 'icm-fopen')
    open.appendChild(icon(ICONS.plus, 14))
    const label = here ? 'New folder inside this one' : 'New folder'
    open.append(el('span', 'icm-fname icm-fnewlabel', label))
    open.addEventListener('click', () => void newFolder())
    row.appendChild(open)
    return row
  }

  function folderRow(node: FolderNode): HTMLElement {
    const style = styleOf(state.settings.styles, node.path)
    const row = el('div', 'icm-frow')
    row.style.paddingLeft = `${Math.max(0, node.depth - 1) * 10}px`
    // The global folder height. Everything inside is sized in `em` against this,
    // so a tall folder is a banner with big art rather than a small row in a
    // big box.
    const scale = clampScale(state.prefs.folderScale)
    row.style.setProperty('--icm-fs', String(scale))

    const open = button('', 'icm-fopen')
    // An uploaded icon replaces the built-in folder glyph; otherwise the glyph,
    // and the emoji picked in the dialog, are what you get.
    if (style.iconImage) {
      const mark = el('img', 'icm-ficon') as HTMLImageElement
      mark.src = style.iconImage
      mark.alt = ''
      mark.loading = 'lazy'
      mark.addEventListener('error', () => mark.replaceWith(icon(ICONS.folder, 14)))
      open.appendChild(mark)
    } else {
      open.appendChild(icon(ICONS.folder, 14))
    }
    const name = el('span', 'icm-fname', node.name)
    if (style.color) name.style.color = style.color
    // Never both: the uploaded badge and the emoji are the same slot.
    if (style.icon && !style.iconImage) name.prepend(document.createTextNode(`${style.icon} `))

    // The banner sits behind the row. Focus and zoom are what make it useful:
    // a full character shot can be pushed up to the face instead of showing a
    // random slice of shoulder.
    const face = style.image
      ? imageFace(style)
      : null
    if (face) row.appendChild(face)

    open.append(name, el('span', 'icm-count', String(node.total)))
    open.addEventListener('click', () => {
      state.folder = node.path
      state.query = ''
      state.page = 0
      paint()
    })
    row.appendChild(open)

    const actions = el('div', 'icm-facts')
    const add = button('', 'icm-mini')
    add.appendChild(icon(ICONS.palette, 13))
    add.title = 'Icon and colour'
    add.addEventListener('click', (event) => {
      event.stopPropagation()
      void editFolderStyle(node.path)
    })
    const rename = button('', 'icm-mini')
    rename.appendChild(icon(ICONS.pencil, 13))
    rename.title = 'Rename or move this branch'
    rename.addEventListener('click', (event) => {
      event.stopPropagation()
      void renameFolder(node.path)
    })
    const del = button('', 'icm-mini icm-danger')
    del.appendChild(icon(ICONS.trash, 13))
    del.title = 'Delete this folder'
    del.addEventListener('click', (event) => {
      event.stopPropagation()
      void deleteFolder(node.path)
    })
    actions.append(add, rename, del)
    row.appendChild(actions)
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      showFolderMenu(node.path, event.clientX, event.clientY)
    })
    return row
  }

  function gridView(characters: CharacterRecord[]): HTMLElement {
    const grid = el('div', 'icm-grid')
    grid.style.gridTemplateColumns = gridTemplate(state.prefs)
    grid.style.setProperty('--icm-card', `${state.prefs.cardSize}px`)
    for (const character of characters) grid.appendChild(card(character))
    return grid
  }

  function listView(characters: CharacterRecord[]): HTMLElement {
    const list = el('div', 'icm-list')
    for (const character of characters) {
      const row = el('div', 'icm-lrow')
      row.dataset.icmId = character.id
      if (state.selection.has(character.id)) row.classList.add('icm-sel')
      if (state.prefs.showAvatars) {
        const thumb = el('div', 'icm-lthumb')
        if (character.avatar) {
          const img = el('img') as HTMLImageElement
          img.loading = 'lazy'
          img.src = character.avatar
          img.alt = ''
          img.addEventListener('error', () => img.remove())
          thumb.appendChild(img)
        }
        row.appendChild(thumb)
      }
      const body = el('div', 'icm-lbody')
      body.appendChild(el('div', 'icm-lname', character.name))
      const meta = el('div', 'icm-lmeta')
      const info = state.chats.get(character.id)
      if (character.folder) meta.appendChild(el('span', 'icm-pill', character.folder))
      if (info?.count) meta.appendChild(el('span', 'icm-lsub', `${info.count} chat${info.count === 1 ? '' : 's'}`))
      else if (state.prefs.showPath) meta.appendChild(el('span', 'icm-lsub', character.folder || 'no folder'))
      body.appendChild(meta)
      row.appendChild(body)
      row.addEventListener('click', (event) => {
        if (state.batch || event.ctrlKey || event.metaKey || event.shiftKey) toggleSelect(character.id)
        else void openChat(character)
      })
      if (state.favourites.has(character.id)) row.appendChild(favStar(character, true))
      list.appendChild(row)
    }
    return list
  }

  function card(character: CharacterRecord): HTMLElement {
    // `icm-view-*`, never `icm-grid`/`icm-list`: those are the container classes
    // and a card carrying one inherits its grid display and own scrollbox.
    const node = el('div', `icm-card icm-view-${state.prefs.view}`)
    node.dataset.icmId = character.id
    if (state.selection.has(character.id)) node.classList.add('icm-sel')
    const info = state.chats.get(character.id)

    const thumb = el('div', 'icm-thumb')
    if (state.prefs.showAvatars && character.avatar) {
      const img = el('img') as HTMLImageElement
      img.loading = 'lazy'
      img.src = character.avatar
      img.alt = character.name
      img.addEventListener('error', () => img.remove())
      thumb.appendChild(img)
    } else {
      thumb.appendChild(el('span', 'icm-initial', character.name.slice(0, 1).toUpperCase()))
    }

    thumb.addEventListener('click', (event) => {
      if (state.batch || event.ctrlKey || event.metaKey || event.shiftKey) toggleSelect(character.id)
      else void openChat(character)
    })
    thumb.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      showCardMenu(character, event.clientX, event.clientY)
    })
    node.appendChild(thumb)

    // Hover controls: the actions people actually use, always in the same corner.
    const tools = el('div', 'icm-ctools')
    const pick = button('', 'icm-mini')
    pick.appendChild(icon(ICONS.move, 13))
    pick.title = 'Move to a folder'
    pick.addEventListener('click', (event) => {
      event.stopPropagation()
      moveCharacters([character.id])
    })
    const select = button('', 'icm-mini')
    select.appendChild(icon(ICONS.batch, 13))
    select.title = 'Select'
    select.addEventListener('click', (event) => {
      event.stopPropagation()
      if (!state.batch) state.batch = true
      toggleSelect(character.id)
    })
    tools.append(select, pick)
    thumb.appendChild(tools)
    if (state.batch || state.selection.has(character.id)) node.appendChild(el('span', 'icm-tick', state.selection.has(character.id) ? '✓' : ''))
    if (state.favourites.has(character.id)) node.appendChild(favStar(character, true))
    else if (!state.batch) {
      const star = favStar(character, false)
      star.classList.add('icm-star-soft')
      node.appendChild(star)
    }

    if (state.prefs.showNames) node.appendChild(el('div', 'icm-cname', character.name))
    if (state.prefs.showTagsOnCard || state.prefs.showPath) {
      const meta = el('div', 'icm-cmeta')
      if (state.prefs.showPath && character.folder) meta.appendChild(el('span', 'icm-pill', character.folder))
      else if (state.prefs.showTagsOnCard) for (const tag of character.tags.slice(0, 2)) meta.appendChild(el('span', 'icm-pill', tag))
      if (info?.count && state.prefs.view === 'grid') meta.appendChild(el('span', 'icm-lsub', `${info.count}💬`))
      node.appendChild(meta)
    }
    return node
  }

  function favStar(character: CharacterRecord, on: boolean): HTMLButtonElement {
    const star = button('', `icm-star${on ? ' on' : ''}`)
    star.appendChild(icon(ICONS.star, 13))
    star.title = on ? 'Remove from favourites' : 'Add to favourites'
    star.addEventListener('click', async (event) => {
      event.stopPropagation()
      const next = !state.favourites.has(character.id)
      if (next) state.favourites.add(character.id)
      else state.favourites.delete(character.id)
      paint()
      try {
        await setFavourite(character.id, next)
      } catch (error) {
        state.error = `Favourite not saved: ${String((error as Error)?.message ?? error)}`
        paint()
      }
    })
    return star
  }

  function pager(total: number, pageSize = state.prefs.perPage): HTMLElement {
    const bar = el('div', 'icm-pager')
    const pages = Math.max(1, Math.ceil(total / pageSize))
    const prev = button('‹', 'icm-btn')
    prev.disabled = state.page === 0
    prev.addEventListener('click', () => {
      state.page = Math.max(0, state.page - 1)
      paint()
    })
    const next = button('›', 'icm-btn')
    next.disabled = state.page >= pages - 1
    next.addEventListener('click', () => {
      state.page = Math.min(pages - 1, state.page + 1)
      paint()
    })
    bar.append(prev, el('span', 'icm-hint', `${state.page + 1} / ${pages} · ${total} total`), next)
    return bar
  }

  function paintBatchBar(): void {
    if (!state.batch) return
    const bar = el('div', 'icm-batchbar')
    const count = state.selection.size
    bar.appendChild(el('span', 'icm-batchcount', count ? `${count} selected` : 'Tap characters to select'))

    const all = button('Select all', 'icm-btn')
    all.addEventListener('click', () => {
      for (const character of visible()) state.selection.add(character.id)
      applySelectionToDom()
    })
    bar.appendChild(all)

    const none = button('Clear', 'icm-btn')
    none.dataset.icmClear = '1'
    none.disabled = !count
    none.addEventListener('click', () => {
      state.selection.clear()
      applySelectionToDom()
    })
    bar.appendChild(none)

    const move = button('Move…', 'icm-btn icm-primary')
    move.dataset.icmMove = '1'
    move.disabled = !count
    move.addEventListener('click', () => moveCharacters([...state.selection]))
    bar.appendChild(move)

    const done = button('Done', 'icm-btn')
    done.addEventListener('click', () => {
      state.batch = false
      state.selection.clear()
      paint()
    })
    bar.appendChild(done)

    // Avatar tools: operate on exactly the selected characters, one image each.
    const keyed = button('Make transparent…', 'icm-btn')
    keyed.title = 'Remove a flat white backdrop from the chosen avatars'
    keyed.disabled = !count
    keyed.addEventListener('click', () => void keySelectedAvatars([...state.selection]))
    bar.appendChild(keyed)

    root.appendChild(bar)
  }

  /**
   * Key out a flat white backdrop on the selected characters' avatars.
   *
   * Runs on the image the host already serves, so what you judge in the panel is
   * exactly what gets edited. Each result is uploaded back through the host's own
   * avatar route, and every refusal is reported rather than swallowed.
   */
  async function keySelectedAvatars(ids: string[]): Promise<void> {
    const targets = state.cards.filter((card) => ids.includes(card.id) && card.avatar)
    if (!targets.length) {
      state.error = 'None of the selected characters has an avatar to edit.'
      paint()
      return
    }
    let changed = 0
    const skipped: string[] = []
    for (const card of targets) {
      try {
        const response = await fetch(card.avatar ?? '', { credentials: 'include' })
        if (!response.ok) throw new Error(`${response.status}`)
        const bitmap = await createImageBitmap(await response.blob())
        const surface = document.createElement('canvas')
        surface.width = bitmap.width
        surface.height = bitmap.height
        surface.getContext('2d')?.drawImage(bitmap, 0, 0)
        const keyedUrl = keyOutBackdropFromCanvas(surface)
        if (!keyedUrl) {
          skipped.push(card.name)
          continue
        }
        const blob = await (await fetch(keyedUrl)).blob()
        await uploadCharacterAvatar(card.id, blob, `avatar-${card.id}.png`)
        changed += 1
      } catch (err) {
        skipped.push(`${card.name} (${String((err as Error)?.message ?? err)})`)
      }
    }
    state.error = changed
      ? `Made ${changed} avatar${changed === 1 ? '' : 's'} transparent${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}.`
      : `Nothing to key: no flat white backdrop found${skipped.length ? ` (${skipped.join(', ')})` : ''}.`
    await reload()
    paint()
  }

  /** `keyOutBackdrop` for an already-drawn canvas, so the batch path avoids Image. */
  function keyOutBackdropFromCanvas(surface: HTMLCanvasElement, tolerance = 18): string | null {
    const ctx = surface.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    const width = surface.width
    const height = surface.height
    const frame = ctx.getImageData(0, 0, width, height)
    const data = frame.data
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return null
    const at = (x: number, y: number): number => (y * width + x) * 4
    const isWhite = (i: number): boolean =>
      data[i] >= 255 - tolerance && data[i + 1] >= 255 - tolerance && data[i + 2] >= 255 - tolerance
    const stack: number[] = []
    for (let x = 0; x < width; x++) {
      for (const y of [0, height - 1]) if (isWhite(at(x, y))) stack.push(x, y)
    }
    for (let y = 0; y < height; y++) {
      for (const x of [0, width - 1]) if (isWhite(at(x, y))) stack.push(x, y)
    }
    if (!stack.length) return null
    const seen = new Uint8Array(width * height)
    let cleared = 0
    while (stack.length) {
      const y = stack.pop() as number
      const x = stack.pop() as number
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const flat = y * width + x
      if (seen[flat]) continue
      seen[flat] = 1
      const i = at(x, y)
      if (!isWhite(i)) continue
      data[i + 3] = 0
      cleared += 1
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1)
    }
    if (cleared < width * height * 0.05) return null
    ctx.putImageData(frame, 0, 0)
    return surface.toDataURL('image/png')
  }

  /**
   * Repaint while keeping the two scroll positions the panel owns.
   *
   * `paint()` rebuilds the DOM, and the scrollers are our own elements
   * (`.icm-grid`, `.icm-list`, `.icm-folderlist`, `.icm-settings`), so every
   * rebuild snapped them back to the top. That made picking cards one at a time
   * painful: each tick jumped you to the start of the library.
   */
  const SCROLLERS = '.icm-grid, .icm-list, .icm-folderlist, .icm-settings'

  function paintKeepingScroll(): void {
    const before = new Map<Element, number>()
    for (const node of root.querySelectorAll(SCROLLERS)) before.set(node, node.scrollTop)
    paint()
    // Restore on the next frame, not immediately: cards use
    // `content-visibility: auto`, so right after the rebuild the scroller still
    // reports a tiny scrollHeight and assigning scrollTop gets clamped to 0.
    // One frame later the grid has its real height and the value sticks.
    const restore = (): void => {
      for (const node of root.querySelectorAll(SCROLLERS)) {
        const was = before.get(node)
        if (was) node.scrollTop = was
      }
    }
    requestAnimationFrame(() => {
      restore()
      requestAnimationFrame(restore)
    })
  }

  /**
   * Show the current selection on the cards already in the DOM.
   *
   * Deliberately no repaint: a tick is a class and a counter, and rebuilding the
   * grid for it threw the scroll position away every single click. The old
   * restore-on-next-frame trick also failed whenever the tab was not visible,
   * because browsers throttle animation frames.
   */
  function applySelectionToDom(): void {
    for (const node of root.querySelectorAll<HTMLElement>('.icm-card, .icm-lrow')) {
      const id = node.dataset.icmId
      if (!id) continue
      const on = state.selection.has(id)
      node.classList.toggle('icm-sel', on)
      const tick = node.querySelector('.icm-tick')
      if (tick) tick.textContent = on ? 'V' : ''
    }
    const count = state.selection.size
    const label = root.querySelector('.icm-batchcount')
    if (label) label.textContent = count ? `${count} selected` : 'Tap characters to select'
    const clear = root.querySelector<HTMLButtonElement>('[data-icm-clear]')
    if (clear) clear.disabled = !count
    const move = root.querySelector<HTMLButtonElement>('[data-icm-move]')
    if (move) move.disabled = !count
  }

  function toggleSelect(id: string): void {
    if (state.selection.has(id)) state.selection.delete(id)
    else state.selection.add(id)
    applySelectionToDom()
  }

  // ------------------------------------------------------------ the menus ----

  /**
   * An in-panel text prompt.
   *
   * `window.prompt` is not reliable inside the host page: it can be suppressed by
   * the embedding shell and then simply returns `null`, so a "create folder" click
   * appeared to do nothing at all with no error anywhere. A dialog we draw
   * ourselves cannot be suppressed and is themed like the rest of the panel.
   */
  function askText(options: {
    title: string
    hint?: string
    value?: string
    placeholder?: string
    confirm?: string
    /** Offer a row of one-click values, e.g. suggested folder paths. */
    suggestions?: string[]
    /** An optional checkbox under the field, e.g. "also move the matching cards". */
    checkbox?: string
    checkboxOn?: boolean
  }): Promise<{ value: string; checked: boolean } | null> {
    return new Promise((resolve) => {
      const back = el('div', 'icm-modalback')
      const box = el('div', 'icm-modal icm-modal-sm')
      box.appendChild(el('div', 'icm-mtitle', options.title))
      if (options.hint) box.appendChild(el('div', 'icm-hint', options.hint))

      const input = el('input', 'icm-search') as HTMLInputElement
      input.value = options.value ?? ''
      input.placeholder = options.placeholder ?? ''
      box.appendChild(input)

      let tick: HTMLInputElement | null = null
      if (options.checkbox) {
        const label = el('label', 'icm-mcheck')
        tick = el('input') as HTMLInputElement
        tick.type = 'checkbox'
        tick.checked = options.checkboxOn ?? true
        label.append(tick, el('span', undefined, options.checkbox))
        box.appendChild(label)
      }

      if (options.suggestions?.length) {
        const row = el('div', 'icm-suggest')
        for (const suggestion of options.suggestions.slice(0, 12)) {
          const leaf = suggestion.split('/').filter(Boolean).pop() ?? suggestion
          const chip = button(leaf, 'icm-chip')
          chip.title = suggestion
          chip.addEventListener('click', () => {
            input.value = suggestion
            input.focus()
          })
          row.appendChild(chip)
        }
        box.appendChild(row)
      }

      const foot = el('div', 'icm-mfoot')
      const ok = button(options.confirm ?? 'Create', 'icm-btn icm-primary')
      const done = (value: string | null): void => {
        back.remove()
        resolve(value === null ? null : { value, checked: tick ? tick.checked : false })
      }
      ok.addEventListener('click', () => done(input.value))
      foot.appendChild(ok)
      const cancel = button('Cancel', 'icm-btn')
      cancel.addEventListener('click', () => done(null))
      foot.appendChild(cancel)
      box.appendChild(foot)

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          done(input.value)
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          done(null)
        }
      })

      back.appendChild(box)
      back.addEventListener('click', (event) => {
        if (event.target === back) done(null)
      })
      document.body.appendChild(back)
      input.focus()
      input.select()
    })
  }

  /** An in-panel confirmation; resolves false on cancel, Escape or backdrop click. */
  function askConfirm(message: string, confirmLabel = 'Delete', danger = true): Promise<boolean> {
    return new Promise((resolve) => {
      const back = el('div', 'icm-modalback')
      const box = el('div', 'icm-modal icm-modal-sm')
      // `white-space: pre-line` so a message with blank lines keeps its layout.
      const text = el('div', 'icm-mtext', message)
      box.appendChild(text)
      const foot = el('div', 'icm-mfoot')
      const ok = button(confirmLabel, `icm-btn ${danger ? 'icm-danger-solid' : 'icm-primary'}`)
      const done = (value: boolean): void => {
        back.remove()
        resolve(value)
      }
      ok.addEventListener('click', () => done(true))
      foot.appendChild(ok)
      const cancel = button('Cancel', 'icm-btn')
      cancel.addEventListener('click', () => done(false))
      foot.appendChild(cancel)
      box.appendChild(foot)
      back.appendChild(box)
      back.addEventListener('click', (event) => {
        if (event.target === back) done(false)
      })
      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          document.removeEventListener('keydown', onKey, true)
          done(false)
        }
      }
      document.addEventListener('keydown', onKey, true)
      document.body.appendChild(back)
      ok.focus()
    })
  }

  function closeMenus(): void {
    for (const node of document.querySelectorAll('.icm-menu')) node.remove()
  }

  function menu(items: Array<{ label: string; icon?: string; run: () => void; danger?: boolean }>, x: number, y: number): void {
    closeMenus()
    const box = el('div', 'icm-menu')
    for (const item of items) {
      const row = button('', `icm-menuitem${item.danger ? ' icm-danger' : ''}`)
      if (item.icon) row.appendChild(icon(item.icon, 13))
      row.appendChild(el('span', undefined, item.label))
      row.addEventListener('click', () => {
        box.remove()
        item.run()
      })
      box.appendChild(row)
    }
    document.body.appendChild(box)
    const rect = box.getBoundingClientRect()
    box.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`
    box.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`
    const dismiss = (event: MouseEvent): void => {
      if (!box.contains(event.target as Node)) {
        box.remove()
        document.removeEventListener('mousedown', dismiss, true)
      }
    }
    setTimeout(() => document.addEventListener('mousedown', dismiss, true), 0)
  }

  function showCardMenu(character: CharacterRecord, x: number, y: number): void {
    menu([
      { label: 'Open chat', icon: ICONS.chat, run: () => void openChat(character) },
      { label: 'Move to folder…', icon: ICONS.move, run: () => moveCharacters([character.id]) },
      {
        label: state.favourites.has(character.id) ? 'Remove from favourites' : 'Add to favourites',
        icon: ICONS.star,
        run: () => {
          const next = !state.favourites.has(character.id)
          if (next) state.favourites.add(character.id)
          else state.favourites.delete(character.id)
          paint()
          void setFavourite(character.id, next)
        },
      },
      {
        label: state.selection.has(character.id) ? 'Deselect' : 'Select',
        icon: ICONS.batch,
        run: () => {
          if (!state.batch) state.batch = true
          toggleSelect(character.id)
        },
      },
    ], x, y)
  }

  function showFolderMenu(path: string, x: number, y: number): void {
    menu([
      { label: 'Open', icon: ICONS.folder, run: () => { state.folder = path; paint() } },
      {
        label: 'Select characters in here',
        icon: ICONS.batch,
        run: () => {
          state.batch = true
          state.folder = path
          for (const character of state.cards) {
            if (pathKey(character.folder) === pathKey(path) || isInside(character.folder, path)) {
              state.selection.add(character.id)
            }
          }
          paint()
        },
      },
      { label: 'Icon and colour…', icon: ICONS.palette, run: () => void editFolderStyle(path) },
      { label: 'Rename or move…', icon: ICONS.pencil, run: () => void renameFolder(path) },
      { label: 'Delete folder', icon: ICONS.trash, danger: true, run: () => void deleteFolder(path) },
    ], x, y)
  }

  // --------------------------------------------------------- the settings ----

  function paintSettings(): void {
    const head = el('div', 'icm-settingshead')
    const back = button('', 'icm-iconbtn')
    back.appendChild(icon(ICONS.chevron, 14))
    back.style.transform = 'rotate(180deg)'
    back.title = 'Back'
    back.addEventListener('click', () => {
      state.showSettings = false
      paint()
    })
    head.append(back, el('b', undefined, 'Panel settings'))
    root.appendChild(head)

    const body = el('div', 'icm-settings')
    const group = (title: string, ...rows: HTMLElement[]): void => {
      const box = el('div', 'icm-setgroup')
      box.appendChild(el('div', 'icm-setlabel', title))
      for (const row of rows) box.appendChild(row)
      body.appendChild(box)
    }

    const toggle = (label: string, hint: string, checked: boolean, commit: (value: boolean) => void): HTMLElement => {
      const row = el('label', 'icm-setrow')
      const text = el('div', 'icm-settext')
      text.append(el('span', undefined, label), el('span', 'icm-hint', hint))
      row.appendChild(text)
      const box = el('input') as HTMLInputElement
      box.type = 'checkbox'
      box.checked = checked
      box.addEventListener('change', () => commit(box.checked))
      row.appendChild(box)
      return row
    }

    const choice = <T extends string>(label: string, hint: string, value: T, options: Array<[T, string]>, commit: (value: T) => void): HTMLElement => {
      const row = el('label', 'icm-setrow')
      const text = el('div', 'icm-settext')
      text.append(el('span', undefined, label), el('span', 'icm-hint', hint))
      row.appendChild(text)
      const select = el('select', 'icm-select') as HTMLSelectElement
      for (const [optionValue, optionLabel] of options) {
        const option = el('option') as HTMLOptionElement
        option.value = optionValue
        option.textContent = optionLabel
        select.appendChild(option)
      }
      select.value = value
      select.addEventListener('change', () => commit(select.value as T))
      row.appendChild(select)
      return row
    }

    group(
      'Layout',
      choice('View', 'Grid, small tiles or a list', state.prefs.view, [
        ['grid', 'Grid'],
        ['compact', 'Small tiles'],
        ['list', 'List'],
      ], (value) => {
        state.prefs = { ...state.prefs, view: value }
        savePrefs({ view: value })
        paint()
      }),
      choice('Columns', 'Fixed count, or Auto to fill the width', String(state.prefs.columns) as never, [
        ['0', 'Auto (fill)'],
        ['2', '2'],
        ['3', '3'],
        ['4', '4'],
        ['5', '5'],
        ['6', '6'],
      ], (value) => {
        state.prefs = { ...state.prefs, columns: Number(value) }
        savePrefs({ columns: state.prefs.columns })
        paint()
      }),
      choice('Per page', 'Characters per page', String(state.prefs.perPage) as never, [
        ['50', '50'],
        ['100', '100'],
        ['200', '200'],
        ['500', '500'],
      ], (value) => {
        state.prefs = { ...state.prefs, perPage: Number(value) }
        savePrefs({ perPage: state.prefs.perPage })
        paint()
      }),
      (() => {
        const row = el('div', 'icm-setrow')
        const text = el('div', 'icm-settext')
        text.append(el('span', undefined, 'Card size'), el('span', 'icm-hint', `${state.prefs.cardSize}px — also on the toolbar`))
        row.appendChild(text)
        const slider = el('input', 'icm-slider') as HTMLInputElement
        slider.type = 'range'
        slider.min = String(CARD_SIZE_MIN)
        slider.max = String(CARD_SIZE_MAX)
        slider.step = '4'
        slider.value = String(state.prefs.cardSize)
        slider.addEventListener('input', () => {
          state.prefs = { ...state.prefs, cardSize: Number(slider.value) }
          savePrefs({ cardSize: state.prefs.cardSize })
        })
        row.appendChild(slider)
        return row
      })(),
      (() => {
        const row = el('div', 'icm-setrow')
        const text = el('div', 'icm-settext')
        const label = el('span', undefined, 'Folder height')
        const hint = el('span', 'icm-hint', `${Math.round(clampScale(state.prefs.folderScale) * 100)}%`)
        text.append(label, hint)
        row.appendChild(text)
        const slider = el('input', 'icm-slider') as HTMLInputElement
        slider.type = 'range'
        slider.min = String(Math.round(FOLDER_SCALE_MIN * 100))
        slider.max = String(Math.round(FOLDER_SCALE_MAX * 100))
        slider.step = '5'
        slider.value = String(Math.round(clampScale(state.prefs.folderScale) * 100))
        slider.addEventListener('input', () => {
          const next = clampScale(Number(slider.value) / 100)
          hint.textContent = `${Math.round(next * 100)}%`
          state.prefs = { ...state.prefs, folderScale: next }
          // Live, so a tall banner can be judged while dragging rather than
          // after letting go. Only the rows change, never the grid.
          for (const node of root.querySelectorAll<HTMLElement>('.icm-frow')) {
            node.style.setProperty('--icm-fs', String(next))
          }
        })
        slider.addEventListener('change', () => savePrefs({ folderScale: state.prefs.folderScale }))
        row.appendChild(slider)
        return row
      })(),
      (() => {
        const row = el('div', 'icm-setrow')
        const text = el('div', 'icm-settext')
        const hint = el('span', 'icm-hint', `${clampFolderArea(state.prefs.folderAreaHeight)}px — or drag the edge`)
        text.append(el('span', undefined, 'Folder area height'), hint)
        row.appendChild(text)
        const slider = el('input', 'icm-slider') as HTMLInputElement
        slider.type = 'range'
        slider.min = String(FOLDER_AREA_MIN)
        slider.max = String(FOLDER_AREA_MAX)
        slider.step = '10'
        slider.value = String(clampFolderArea(state.prefs.folderAreaHeight))
        slider.addEventListener('input', () => {
          const next = clampFolderArea(Number(slider.value))
          hint.textContent = `${next}px — or drag the edge`
          state.prefs = { ...state.prefs, folderAreaHeight: next }
          const list = root.querySelector<HTMLElement>('.icm-folderlist')
          if (list) list.style.maxHeight = `${next}px`
        })
        slider.addEventListener('change', () => savePrefs({ folderAreaHeight: state.prefs.folderAreaHeight }))
        row.appendChild(slider)
        return row
      })(),
    )

    group(
      'What a card shows',
      toggle('Names', 'The character name under the image', state.prefs.showNames, (value) => {
        state.prefs = { ...state.prefs, showNames: value }
        savePrefs({ showNames: value })
        paint()
      }),
      toggle('Tags', 'The first two tags, as chips', state.prefs.showTagsOnCard, (value) => {
        state.prefs = { ...state.prefs, showTagsOnCard: value }
        savePrefs({ showTagsOnCard: value })
        paint()
      }),
      toggle('Folder path', 'The folder instead of the tags', state.prefs.showPath, (value) => {
        state.prefs = { ...state.prefs, showPath: value }
        savePrefs({ showPath: value })
        paint()
      }),
      toggle('Avatars', 'Off shows the initial letter instead', state.prefs.showAvatars, (value) => {
        state.prefs = { ...state.prefs, showAvatars: value }
        savePrefs({ showAvatars: value })
        paint()
      }),
    )

    group(
      'Behaviour',
      toggle(
        'Freeze while resizing the sidebar',
        'Applies the new width when you release the drag instead of live — smoother with a large library',
        state.prefs.freezeWhileResizing,
        (value) => {
          state.prefs = { ...state.prefs, freezeWhileResizing: value }
          savePrefs({ freezeWhileResizing: value })
          paint()
        },
      ),
      choice('Default sort', 'The order the panel opens in', state.prefs.sort, [
        ['name', 'Name'],
        ['recent', 'Last updated'],
        ['folder', 'Folder'],
        ['most_chats', 'Most chats'],
      ], (value) => {
        state.prefs = { ...state.prefs, sort: value }
        savePrefs({ sort: value })
        paint()
      }),
      choice('Direction', 'Ascending or descending', state.prefs.direction, [
        ['asc', 'Ascending'],
        ['desc', 'Descending'],
      ], (value) => {
        state.prefs = { ...state.prefs, direction: value === 'desc' ? 'desc' : 'asc' }
        savePrefs({ direction: state.prefs.direction })
        paint()
      }),
    )

    const about = el('div', 'icm-setgroup')
    about.appendChild(el('div', 'icm-setlabel', 'About'))
    about.appendChild(
      el('div', 'icm-hint', 'Nested folders are folder names containing "/". Nothing in the host is modified: remove this extension and Lumiverse is unchanged.'),
    )
    const reset = button('Reset panel settings', 'icm-btn icm-danger')
    reset.addEventListener('click', async () => {
      if (!(await askConfirm('Reset the panel layout to its defaults?', 'Reset'))) return
      state.prefs = { ...DEFAULT_PREFS }
      savePrefs(state.prefs)
      paint()
    })
    about.appendChild(reset)
    body.appendChild(about)

    root.appendChild(body)
  }

  // ------------------------------------------------------------- actions ----

  function openFolder(path: string): void {
    state.folder = path
    state.query = ''
    state.page = 0
    paint()
  }

  async function openChat(character: CharacterRecord): Promise<void> {
    state.busy = `Opening ${character.name}…`
    paint()
    const result = await openCharacterChat(character.id)
    state.busy = ''
    if (!result.ok) {
      state.error = `Could not open ${character.name}: ${result.reason}. Opening it from the native browser still works.`
      paint()
    }
  }

  /**
   * Folder name suggestions for the prompt.
   *
   * What the cards in this folder are actually grouped by: their tags
   * ("Stella", "Bloom", "Musa", …) and the child folders that already exist.
   * That makes "one folder per character" two clicks and a typing-free enter.
   */
  function folderSuggestions(here: string): string[] {
    const out: string[] = []
    const base = here ? `${here}/` : ''
    const seen = new Set<string>()
    const childFolders = new Set<string>()
    for (const path of state.folders) {
      if (!here) continue
      if (!isInside(here, path)) continue
      const rest = path.slice(here.length + 1)
      if (rest && !rest.includes('/')) childFolders.add(rest.toLowerCase())
    }
    const push = (name: string | undefined): void => {
      const clean = String(name ?? '').trim().replace(/[\\/]+/g, '-')
      if (!clean) return
      // Creators and tags are free text: some cards carry a whole prompt blob in
      // one of them, which made the suggestion row useless. Only name-like ones.
      if (!NAME_LIKE.test(clean)) return
      if (childFolders.has(clean.toLowerCase())) return
      if (seen.has(clean.toLowerCase())) return
      seen.add(clean.toLowerCase())
      out.push(`${base}${clean}`)
    }
    // Tags first: in a hand-made library they are the per-character grouping.
    const pool = visible()
    for (const character of pool) {
      const folder = String(character.folder ?? '')
      if (here && pathKey(folder) !== pathKey(here)) continue
      if (!here && folder) continue
      for (const tag of character.tags.slice(0, 3)) push(tag)
      if (out.length >= 10) break
    }
    // Then creators, for libraries that use them that way.
    if (out.length < 10) {
      for (const character of pool) {
        if (out.length >= 10) break
        const folder = String(character.folder ?? '')
        if (here && pathKey(folder) !== pathKey(here)) continue
        if (!here && folder) continue
        push(character.creator)
      }
    }
    return out.filter((path) => !!normalizePath(path))
  }

  async function newFolder(): Promise<void> {
    const here = state.folder ?? ''
    const answer = await askText({
      title: here ? `New folder inside “${here}”` : 'New folder',
      hint: 'Pick a suggested name, or type your own — a / nests it (Stella/Chibi).',
      value: here ? `${here}/` : '',
      placeholder: 'Folder name',
      confirm: 'Create',
      suggestions: folderSuggestions(here),
      checkbox: 'Also move the matching cards into it',
      checkboxOn: true,
    })
    if (answer === null) return
    const path = normalizePath(String(answer.value).trim())
    if (!path) return
    try {
      // Already there? Open it instead of creating a duplicate entry.
      const known = state.folders.some((entry) => pathKey(entry) === pathKey(path))
        || state.settings.emptyFolders.some((entry) => pathKey(entry) === pathKey(path))
        || state.characters.some((character) => pathKey(character.folder) === pathKey(path))
      if (known) {
        state.notice = `“${path}” already exists — opened it.`
        openFolder(path)
        return
      }
      // The folder lives in this panel's settings only (see createFolder).
      // `Unsorted` is reserved: it appears when there is something unfiled, so
      // it is never stored as an empty folder of ours.
      const reserved = pathKey(path) === pathKey(UNSORTED)
      if (!reserved && !state.settings.emptyFolders.some((entry) => pathKey(entry) === pathKey(path))) {
        state.settings.emptyFolders = [...state.settings.emptyFolders, path]
        saveSettings({ emptyFolders: state.settings.emptyFolders })
      }
      const moved = answer.checked ? await fileMatching(here, path) : 0
      state.notice = moved
        ? `Created ${path} and moved ${moved} card(s) in.`
        : `Created ${path}`
      openFolder(path)
    } catch (error) {
      state.error = `Could not create the folder: ${String((error as Error)?.message ?? error)}`
      paint()
    }
  }

  /**
   * Move the cards that belong to a folder name into it.
   *
   * The fast path the user asked for: standing in `Cartoon/winxClub`, clicking the
   * "Stella" suggestion and pressing Create should leave Stella's cards in
   * `Cartoon/winxClub/Stella`, not just make an empty folder.
   *
   * A card belongs to the name when its leaf name, one of its tags, or its creator
   * equals `Stella` (case-insensitive). Only cards directly in `parent` are
   * considered, so this never steals from a sibling folder.
   */
  async function fileMatching(parent: string, target: string): Promise<number> {
    const leaf = (target.split('/').filter(Boolean).pop() ?? '').toLowerCase()
    if (!leaf) return 0
    // The parent has to be a real folder first, or on first run everything loose
    // in the library would be pulled into the brand new folder.
    if (!parent) return 0
    const parentIsReal = state.folders.some((entry) => pathKey(entry) === pathKey(parent))
      || state.cards.some((character) => pathKey(character.folder) === pathKey(parent))
    if (!parentIsReal) return 0
    const isBrowsing = !state.query.trim() && state.folder !== null && pathKey(state.folder) === pathKey(parent)
    const pool = isBrowsing
      ? state.cards.filter((character) => pathKey(character.folder) === pathKey(parent))
      : []
    const picked = pool.filter((character) => (
      character.name.trim().toLowerCase() === leaf
      || String(character.creator ?? '').trim().toLowerCase() === leaf
      || character.tags.some((tag) => tag.trim().toLowerCase() === leaf)
    ))
    if (!picked.length) return 0
    // Goes through runMove, so the new sub-folder stays ours and the host keeps
    // its flat folder.
    await runMove(picked.map((character) => ({ id: character.id, to: target })), '')
    return picked.length
  }

  async function editFolderStyle(path: string): Promise<void> {
    const current = styleOf(state.settings.styles, path)
    const pick = await pickIconAndColour(path, current)
    if (!pick) return
    state.settings.styles = setStyle(state.settings.styles, path, pick)
    saveSettings({ styles: state.settings.styles })
    paintKeepingScroll()
  }

  /**
   * A folder's banner, drawn behind its row.
   *
   * `object-position` plus `transform: scale()` is the Discord profile-picture
   * idea: the focus point says which part of the art to keep, the zoom says how
   * tight. Both stay in the style data so the row looks the same every reload.
   */
  function imageFace(style: FolderStyle): HTMLElement {
    const face = el('div', 'icm-fface')
    const img = el('img') as HTMLImageElement
    img.src = style.image ?? ''
    img.alt = ''
    img.loading = 'lazy'
    img.addEventListener('error', () => face.remove())
    const x = Math.round((style.focusX ?? 0.5) * 100)
    const y = Math.round((style.focusY ?? 0.5) * 100)
    img.style.objectPosition = `${x}% ${y}%`
    // Scaling from the focus point keeps the chosen area centred while zooming.
    img.style.transformOrigin = `${x}% ${y}%`
    img.style.transform = `scale(${Math.max(1, style.zoom ?? 1)})`
    face.style.opacity = String(Math.min(1, Math.max(0.05, style.opacity ?? DEFAULT_FACE_OPACITY)))
    face.appendChild(img)
    return face
  }

  /** A folder's look: a banner (with focus and zoom), an icon, and a colour. */
  function pickIconAndColour(path: string, current: FolderStyle): Promise<FolderStyle | null> {
    const leaf = path.split('/').filter(Boolean).pop() ?? path
    return new Promise((resolve) => {
      const back = el('div', 'icm-modalback')
      const box = el('div', 'icm-modal')
      box.appendChild(el('div', 'icm-mtitle', `Folder look · ${leaf}`))

      let chosenIcon = current.icon ?? ''
      let chosenColour = current.color ?? ''
      let chosenImage = current.image ?? ''
      let chosenOpacity = current.opacity ?? DEFAULT_FACE_OPACITY
      let chosenIconImage = current.iconImage ?? ''
      let focusX = current.focusX ?? 0.5
      let focusY = current.focusY ?? 0.5
      let zoom = current.zoom ?? FACE_ZOOM_MIN

      /**
       * The reframe area.
       *
       * A tall box showing the banner exactly as the row would show it, so the
       * focus point and zoom can be judged on something big enough to see. Drag
       * anywhere in it to move the focus, which is the whole point: pushing a
       * character shot up until the face is in the row.
       */
      const frame = el('div', 'icm-crop')
      const cropImg = el('img', 'icm-cropimg') as HTMLImageElement
      cropImg.alt = ''
      cropImg.draggable = false
      const crossX = el('div', 'icm-cropline icm-cropline-x')
      const crossY = el('div', 'icm-cropline icm-cropline-y')
      const hint = el('div', 'icm-crophint', 'Drag to move the focus')
      frame.append(cropImg, crossX, crossY, hint)
      box.appendChild(frame)

      // A live row, exactly what the sidebar will paint.
      const preview = el('div', 'icm-fpreview')
      const face = el('div', 'icm-fface')
      const faceImg = el('img') as HTMLImageElement
      faceImg.alt = ''
      face.appendChild(faceImg)
      const inner = el('div', 'icm-fpreviewrow')
      const glyph = el('span', 'icm-fpreviewicon', chosenIcon || '📁')
      const iconMark = el('img', 'icm-ficon') as HTMLImageElement
      iconMark.alt = ''
      inner.append(iconMark, glyph, el('span', 'icm-fpreviewname', leaf), el('span', 'icm-count', '12'))
      preview.append(face, inner)
      box.appendChild(preview)

      const paintCrop = (): void => {
        const has = Boolean(chosenImage)
        frame.style.display = has ? '' : 'none'
        if (!has) return
        const x = Math.round(focusX * 100)
        const y = Math.round(focusY * 100)
        cropImg.src = chosenImage
        cropImg.style.objectPosition = `${x}% ${y}%`
        cropImg.style.transformOrigin = `${x}% ${y}%`
        cropImg.style.transform = `scale(${zoom})`
        crossX.style.top = `${y}%`
        crossY.style.left = `${x}%`
      }

      const paintPreview = (): void => {
        if (chosenImage) {
          faceImg.src = chosenImage
          face.style.display = ''
          face.style.opacity = String(chosenOpacity)
          const x = Math.round(focusX * 100)
          const y = Math.round(focusY * 100)
          faceImg.style.objectPosition = `${x}% ${y}%`
          faceImg.style.transformOrigin = `${x}% ${y}%`
          faceImg.style.transform = `scale(${zoom})`
        } else {
          face.style.display = 'none'
          faceImg.removeAttribute('src')
        }
        if (chosenIconImage) {
          iconMark.src = chosenIconImage
          iconMark.style.display = ''
          glyph.style.display = 'none'
        } else {
          iconMark.style.display = 'none'
          glyph.style.display = ''
          glyph.textContent = chosenIcon || '📁'
        }
      }
      paintCrop()
      paintPreview()
      preview.style.color = chosenColour

      // ---- dragging the focus ----
      const moveFocus = (clientX: number, clientY: number): void => {
        const rect = frame.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        focusX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
        focusY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))
        paintCrop()
        paintPreview()
      }
      frame.addEventListener('pointerdown', (event) => {
        if (!chosenImage) return
        event.preventDefault()
        frame.setPointerCapture(event.pointerId)
        frame.classList.add('icm-cropdrag')
        moveFocus(event.clientX, event.clientY)
      })
      frame.addEventListener('pointermove', (event) => {
        if (!frame.classList.contains('icm-cropdrag')) return
        moveFocus(event.clientX, event.clientY)
      })
      const stopDrag = (): void => frame.classList.remove('icm-cropdrag')
      frame.addEventListener('pointerup', stopDrag)
      frame.addEventListener('pointercancel', stopDrag)

      // ---- the banner ----
      box.appendChild(el('div', 'icm-mlabel', 'Folder banner'))
      const logoRow = el('div', 'icm-logorow')
      const pick = button('Upload an image', 'icm-btn')
      const file = el('input') as HTMLInputElement
      file.type = 'file'
      file.accept = 'image/*'
      file.style.display = 'none'
      pick.addEventListener('click', () => file.click())
      file.addEventListener('change', () => {
        const chosen = file.files?.[0]
        if (!chosen) return
        pick.textContent = 'Reading…'
        void shrinkImage(chosen, 900)
          .then((dataUrl) => {
            chosenImage = dataUrl
            drop.disabled = false
            strength.disabled = false
            zoomInput.disabled = false
            paintCrop()
            paintPreview()
            pick.textContent = 'Change image'
          })
          .catch(() => {
            pick.textContent = 'Upload an image'
          })
      })
      const drop = button('Remove image', 'icm-btn')
      drop.disabled = !chosenImage
      drop.addEventListener('click', () => {
        chosenImage = ''
        file.value = ''
        drop.disabled = true
        strength.disabled = true
        zoomInput.disabled = true
        pick.textContent = 'Upload an image'
        paintCrop()
        paintPreview()
      })
      logoRow.append(pick, drop, file)
      box.appendChild(logoRow)

      const strengthLabel = el('span', 'icm-hint', `Logo strength · ${Math.round(chosenOpacity * 100)}%`)
      const strength = el('input') as HTMLInputElement
      strength.type = 'range'
      strength.min = String(Math.round(FACE_OPACITY_MIN * 100))
      strength.max = String(Math.round(FACE_OPACITY_MAX * 100))
      strength.step = '1'
      strength.value = String(Math.round(chosenOpacity * 100))
      strength.disabled = !chosenImage
      strength.addEventListener('input', () => {
        chosenOpacity = Number(strength.value) / 100
        strengthLabel.textContent = `Logo strength · ${strength.value}%`
        face.style.opacity = String(chosenOpacity)
      })
      const strengthRow = el('div', 'icm-sliderrow')
      strengthRow.append(strengthLabel)
      box.appendChild(strengthRow)
      box.appendChild(strength)

      const zoomLabel = el('span', 'icm-hint', `Zoom · ${zoom.toFixed(1)}×`)
      const zoomInput = el('input') as HTMLInputElement
      zoomInput.type = 'range'
      zoomInput.min = String(FACE_ZOOM_MIN)
      zoomInput.max = String(FACE_ZOOM_MAX)
      zoomInput.step = '0.1'
      zoomInput.value = String(zoom)
      zoomInput.disabled = !chosenImage
      zoomInput.addEventListener('input', () => {
        zoom = Number(zoomInput.value)
        zoomLabel.textContent = `Zoom · ${zoom.toFixed(1)}×`
        paintCrop()
        paintPreview()
      })
      const zoomRow = el('div', 'icm-sliderrow')
      zoomRow.append(zoomLabel)
      box.appendChild(zoomRow)
      box.appendChild(zoomInput)

      // ---- the icon ----
      box.appendChild(el('div', 'icm-mlabel', 'Icon image'))
      const iconRow = el('div', 'icm-logorow')
      const pickIcon = button('Upload an icon', 'icm-btn')
      // Crop is offered after an upload, on the same file. Kept separate from
      // "Upload" because most icons are already the right shape, and a crop step
      // forced on everyone would be noise.
      const cropIcon = button('Lasso…', 'icm-btn')
      cropIcon.disabled = true
      const decheckIcon = button('Strip checkerboard', 'icm-btn')
      decheckIcon.disabled = true
      decheckIcon.title = 'Turn a painted white/grey checkerboard into real transparency'
      const iconFile = el('input') as HTMLInputElement
      iconFile.type = 'file'
      iconFile.accept = 'image/*'
      iconFile.style.display = 'none'
      pickIcon.addEventListener('click', () => iconFile.click())
      // The raw pixels of the current upload, kept so Crop can start from the
      // original rather than from an already-shrunk copy.
      let iconSource: HTMLImageElement | null = null
      let iconFileName = 'icon.png'
      iconFile.addEventListener('change', () => {
        const chosen = iconFile.files?.[0]
        if (!chosen) return
        pickIcon.textContent = 'Reading…'
        iconFileName = chosen.name || 'icon.png'
        // Decoded once and kept: Crop and Strip both start from the original
        // pixels, not from an already-shrunk copy, so repeated edits do not
        // compound the resampling.
        const reader = new FileReader()
        reader.onerror = () => {
          pickIcon.textContent = 'Upload an icon'
        }
        reader.onload = () => {
          const probe = new Image()
          probe.onerror = () => {
            pickIcon.textContent = 'Upload an icon'
          }
          probe.onload = () => {
            iconSource = probe
            cropIcon.disabled = false
            decheckIcon.disabled = false
            // Icons keep alpha: PNG, not WebP, so a logo's edges stay clean.
            void shrinkImage(chosen, 128, true)
              .then((dataUrl) => {
                chosenIconImage = dataUrl
                // An uploaded icon IS the icon. Keeping a previously chosen emoji
                // meant the row drew both: the badge and a stray 📁 next to it,
                // which is the "icon only works after picking a base icon" report.
                chosenIcon = ''
                for (const sibling of grid.children) sibling.classList.remove('on')
                manual.value = ''
                dropIcon.disabled = false
                paintPreview()
                pickIcon.textContent = 'Change icon'
              })
              .catch(() => {
                pickIcon.textContent = 'Upload an icon'
              })
          }
          probe.src = String(reader.result ?? '')
        }
        reader.readAsDataURL(chosen)
      })

      cropIcon.addEventListener('click', () => {
        if (!iconSource) return
        void askCrop(iconSource).then((shape) => {
          if (shape === 'cancel' || shape === null) return
          const cut = cropToLassoDataUrl(iconSource!, shape)
          if (!cut) return
          chosenIconImage = cut
          chosenIcon = ''
          dropIcon.disabled = false
          paintPreview()
          pickIcon.textContent = 'Change icon'
          cropIcon.textContent = 'Reshape…'
        })
      })

      decheckIcon.addEventListener('click', () => {
        if (!iconSource) return
        const fixed = stripPaintedCheckerboard(iconSource)
        if (!fixed) {
          decheckIcon.textContent = 'No checkerboard found'
          window.setTimeout(() => {
            decheckIcon.textContent = 'Strip checkerboard'
          }, 2200)
          return
        }
        chosenIconImage = fixed
        chosenIcon = ''
        dropIcon.disabled = false
        paintPreview()
        decheckIcon.textContent = 'Checkerboard stripped'
        window.setTimeout(() => {
          decheckIcon.textContent = 'Strip checkerboard'
        }, 2200)
      })
      const dropIcon = button('Remove icon', 'icm-btn')
      dropIcon.disabled = !chosenIconImage
      dropIcon.addEventListener('click', () => {
        chosenIconImage = ''
        iconFile.value = ''
        dropIcon.disabled = true
        pickIcon.textContent = 'Upload an icon'
        paintPreview()
      })
      iconRow.append(pickIcon, cropIcon, decheckIcon, dropIcon, iconFile)
      box.appendChild(iconRow)

      // ---- the glyph ----
      box.appendChild(el('div', 'icm-mlabel', 'Or pick an icon'))
      const grid = el('div', 'icm-glyphgrid')
      const choices = ['📁', '📂', '🎬', '🎮', '📺', '🎨', '📚', '👤', '💬', '⭐', '❤️', '🔥', '🌙', '🧚', '🗡️', '🏰', '🌸', '🎧', '🧪', '🌍', '💀', '✨']
      for (const glyphText of choices) {
        const node = button(glyphText, `icm-glyph${chosenIcon === glyphText ? ' on' : ''}`)
        node.addEventListener('click', () => {
          chosenIcon = chosenIcon === glyphText ? '' : glyphText
          // Choosing a glyph is a statement that the glyph is the icon.
          chosenIconImage = ''
          dropIcon.disabled = true
          pickIcon.textContent = 'Upload an icon'
          glyph.textContent = chosenIcon || '📁'
          for (const sibling of grid.children) sibling.classList.remove('on')
          if (chosenIcon) node.classList.add('on')
          paintPreview()
        })
        grid.appendChild(node)
      }
      box.appendChild(grid)

      // ---- the colour ----
      box.appendChild(el('div', 'icm-mlabel', 'Colour'))
      const colourRow = el('div', 'icm-colorrow')
      const colours = ['', '#e5484d', '#f76b15', '#ffb224', '#46a758', '#12a594', '#0091ff', '#8e4ec6', '#e93d82', '#8d8d8d']
      for (const colour of colours) {
        const swatch = button('', 'icm-swatch')
        swatch.style.background = colour || 'transparent'
        swatch.title = colour || 'No colour'
        if (colour === chosenColour) swatch.classList.add('on')
        swatch.addEventListener('click', () => {
          chosenColour = colour
          for (const sibling of colourRow.children) sibling.classList.remove('on')
          swatch.classList.add('on')
          preview.style.color = colour
        })
        colourRow.appendChild(swatch)
      }
      box.appendChild(colourRow)

      const manual = el('input', 'icm-search') as HTMLInputElement
      manual.placeholder = 'Or type an emoji'
      manual.dataset.icmFocus = 'style-icon'
      manual.value = chosenIcon
      manual.addEventListener('input', () => {
        chosenIcon = manual.value.trim().slice(0, 8)
        chosenIconImage = ''
        dropIcon.disabled = true
        paintPreview()
      })
      box.appendChild(manual)

      const foot = el('div', 'icm-mfoot')
      const save = button('Save', 'icm-btn icm-primary')
      save.addEventListener('click', () => {
        back.remove()
        resolve({
          icon: chosenIcon,
          color: chosenColour,
          ...(chosenImage ? { image: chosenImage, opacity: chosenOpacity, focusX, focusY, zoom } : {}),
          ...(chosenIconImage ? { iconImage: chosenIconImage } : {}),
        })
      })
      foot.appendChild(save)
      const clear = button('Clear', 'icm-btn')
      clear.addEventListener('click', () => {
        back.remove()
        resolve({ icon: '', color: '' })
      })
      foot.appendChild(clear)
      const cancel = button('Cancel', 'icm-btn')
      cancel.addEventListener('click', () => {
        back.remove()
        resolve(null)
      })
      foot.appendChild(cancel)
      box.appendChild(foot)

      back.appendChild(box)
      back.addEventListener('click', (event) => {
        if (event.target === back) {
          back.remove()
          resolve(null)
        }
      })
      document.body.appendChild(back)
      manual.focus()
    })
  }

  /**
   * Convert a painted checkerboard into real transparency.
   *
   * Many "transparent PNG" downloads are a screenshot of a transparency preview:
   * the alpha channel exists but every pixel is opaque 255, and the checkerboard
   * is painted into the RGB values as two alternating near-white greys. Dropped
   * into the sidebar that reads as a white box, which is exactly what it is.
   *
   * The check is deliberately conservative: both greys must be present, both must
   * be near-neutral and bright, and they must be *connected* in a repeating
   * pattern. A photo with a white wall and a grey shadow cannot match, because it
   * would need the same two exact values alternating across the whole image, and
   * any image whose corners disagree on the palette is left untouched.
   */
  function stripPaintedCheckerboard(img: HTMLImageElement): string | null {
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (!width || !height) return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0)
    const frame = ctx.getImageData(0, 0, width, height)
    const data = frame.data

    // Any real transparency: leave it alone.
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return null
    }

    // The two most common colours in the top-left corner define the palette.
    const counts = new Map<number, number>()
    const sample = Math.min(96, width, height)
    for (let y = 0; y < sample; y++) {
      for (let x = 0; x < sample; x++) {
        const i = (y * width + x) * 4
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
    if (ranked.length < 2) return null
    const [aKey, aCount] = ranked[0]
    const [bKey, bCount] = ranked[1]
    const area = sample * sample

    // Both must dominate the corner and be near-neutral and bright.
    if (aCount + bCount < area * 0.75) return null
    if (bCount < area * 0.15) return null
    const channels = (key: number): [number, number, number] => [
      (key >> 16) & 0xff,
      (key >> 8) & 0xff,
      key & 0xff,
    ]
    const [ar, ag, ab] = channels(aKey)
    const [br, bg, bb] = channels(bKey)
    const neutral = (r: number, g: number, b: number): boolean =>
      Math.max(r, g, b) - Math.min(r, g, b) <= 6 && Math.min(r, g, b) >= 195
    if (!neutral(ar, ag, ab) || !neutral(br, bg, bb)) return null

    // The greys must be *different* (a single flat white is a real background,
    // not a checkerboard) but close enough to be the same preview pattern.
    const delta = Math.abs(ar - br)
    if (delta < 4 || delta > 40) return null

    const near = (value: number, target: number): boolean => Math.abs(value - target) <= 4
    let converted = 0
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const matchesA = near(r, ar) && near(g, ag) && near(b, ab)
      const matchesB = near(r, br) && near(g, bg) && near(b, bb)
      if (matchesA || matchesB) {
        // Knock the paint out entirely. Partial alpha would leave a grey haze on
        // the dark sidebar, which is the artefact this is meant to remove.
        data[i + 3] = 0
        converted += 1
      }
    }
    if (converted < width * height * 0.05) return null
    ctx.putImageData(frame, 0, 0)
    return canvas.toDataURL('image/png')
  }

  /**
   * Extract the region inside a hand-drawn path, leaving everything outside
   * transparent.
   *
   * A bounding-box crop cannot cut out a silhouette: the corners of the box still
   * carry whatever was around the subject. Clipping to the drawn polygon is what
   * makes a logo or a character cut-out possible, and because nothing is ever
   * filled, the discarded area ends up with alpha 0 rather than a colour.
   *
   * Points are normalised (0..1) against the image, so the same path works no
   * matter how large the stage was on screen.
   */
  function cropToLassoDataUrl(
    img: HTMLImageElement,
    points: Array<{ x: number; y: number }>,
    maxEdge = 512,
  ): string {
    const srcW = img.naturalWidth || img.width
    const srcH = img.naturalHeight || img.height
    if (!srcW || !srcH || points.length < 3) return ''

    // Smooth the stroke. A freehand path is a stream of jittery samples; Chaikin
    // rounds those corners into what the hand actually meant. Two passes is
    // enough - more starts eating detail the user drew on purpose.
    let path = points.slice()
    for (let pass = 0; pass < 2; pass++) {
      const next: Array<{ x: number; y: number }> = []
      for (let i = 0; i < path.length; i++) {
        const a = path[i]
        const b = path[(i + 1) % path.length]
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 })
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 })
      }
      path = next
    }

    // Keep the result tight to the shape, not to the whole image: a 4000px sheet
    // with a face drawn in one corner should not produce a 4000px icon.
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const p of path) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    const boxW = Math.max(1, (maxX - minX) * srcW)
    const boxH = Math.max(1, (maxY - minY) * srcH)
    const scale = Math.min(1, maxEdge / Math.max(boxW, boxH))
    const outW = Math.max(1, Math.round(boxW * scale))
    const outH = Math.max(1, Math.round(boxH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.clearRect(0, 0, outW, outH)
    ctx.imageSmoothingQuality = 'high'

    // Map normalised points into the output canvas, then clip to the polygon.
    ctx.beginPath()
    for (let i = 0; i < path.length; i++) {
      const px = (path[i].x - minX) * srcW * scale
      const py = (path[i].y - minY) * srcH * scale
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.save()
    ctx.clip()
    ctx.drawImage(
      img,
      minX * srcW,
      minY * srcH,
      boxW,
      boxH,
      0,
      0,
      outW,
      outH,
    )
    ctx.restore()
    return canvas.toDataURL('image/png')
  }

  /**
   * Lasso the region to keep.
   *
   * Draw a closed shape freehand around the part you want; everything outside it
   * is discarded. This is the tool for a logo or a character cut-out, where a
   * rectangle would drag in the background at its corners.
   *
   * The stroke is drawn on a transparent canvas overlaid exactly on the picture,
   * so the line follows the pointer pixel for pixel, and the path is stored in
   * image coordinates as well as stage coordinates - the stage is resized, the
   * path is not.
   */
  function askCrop(img: HTMLImageElement): Promise<Array<{ x: number; y: number }> | 'cancel' | null> {
    return new Promise((resolve) => {
      const back = el('div', 'icm-modalback')
      const box = el('div', 'icm-modal icm-modal-crop')
      box.appendChild(el('div', 'icm-mtitle', 'Lasso the icon'))
      box.appendChild(
        el('div', 'icm-hint', 'Draw a closed shape around what to keep. Everything outside it becomes transparent.'),
      )

      const stage = el('div', 'icm-cropstage')
      const picture = el('img', 'icm-cropstageimg') as HTMLImageElement
      picture.src = img.src
      picture.alt = ''
      picture.draggable = false
      // The stroke lives on its own canvas so it can be redrawn every pointer
      // sample without touching the image, and cleared without a reflow.
      const ink = el('canvas', 'icm-lassocanvas') as HTMLCanvasElement
      stage.append(picture, ink)
      box.appendChild(stage)

      const readout = el('div', 'icm-hint', 'Nothing drawn yet - the whole image will be used.')
      box.appendChild(readout)

      const tools = el('div', 'icm-lassotools')
      const undo = button('Undo point', 'icm-btn')
      const clear = button('Clear', 'icm-btn')
      tools.append(undo, clear)
      box.appendChild(tools)

      /** Normalised points, in image space. */
      let points: Array<{ x: number; y: number }> = []
      let drawing = false
      let lastDrawnAt = 0

      const sizeInk = (): void => {
        const rect = stage.getBoundingClientRect()
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        ink.width = Math.max(1, Math.round(rect.width * dpr))
        ink.height = Math.max(1, Math.round(rect.height * dpr))
        ink.style.width = '100%'
        ink.style.height = '100%'
        ink.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
        draw()
      }

      /**
       * Where the picture actually sits inside the stage.
       *
       * `object-fit: contain` letterboxes it: the stage is a wide box, the image
       * keeps its own aspect, and the leftover space is empty. Treating the stage
       * as the image is what made a drawn circle come out as a rectangle, so every
       * pointer position is mapped through the real drawn rectangle first.
       */
      const pictureBox = (): { left: number; top: number; width: number; height: number } => {
        const rect = stage.getBoundingClientRect()
        const srcW = img.naturalWidth || img.width || 1
        const srcH = img.naturalHeight || img.height || 1
        const scale = Math.min(rect.width / srcW, rect.height / srcH)
        const width = srcW * scale
        const height = srcH * scale
        return {
          left: rect.left + (rect.width - width) / 2,
          top: rect.top + (rect.height - height) / 2,
          width,
          height,
        }
      }

      const toLocal = (event: PointerEvent): { x: number; y: number } => {
        const box = pictureBox()
        return {
          x: Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))),
          y: Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height))),
        }
      }

      const draw = (): void => {
        const ctx = ink.getContext('2d')
        if (!ctx) return
        const rect = stage.getBoundingClientRect()
        const box = pictureBox()
        ctx.clearRect(0, 0, rect.width, rect.height)
        if (points.length < 2) return
        // Points are normalised to the image, so convert through the letterboxed
        // box, never the stage rect.
        const offsetX = box.left - rect.left
        const offsetY = box.top - rect.top
        ctx.beginPath()
        for (let i = 0; i < points.length; i++) {
          const x = offsetX + points[i].x * box.width
          const y = offsetY + points[i].y * box.height
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        // Show the closing edge while drawing: the cut is always the closed
        // shape, so the user must see what that edge will be.
        ctx.closePath()
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
        ctx.lineWidth = 4
        ctx.stroke()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
        ctx.fill()
      }

      const updateReadout = (): void => {
        if (points.length < 3) {
          readout.textContent = 'Nothing drawn yet - the whole image will be used.'
          return
        }
        // Shoelace area, so the readout reports how much is actually kept.
        let area = 0
        for (let i = 0; i < points.length; i++) {
          const a = points[i]
          const b = points[(i + 1) % points.length]
          area += a.x * b.y - b.x * a.y
        }
        const srcW = img.naturalWidth || img.width
        const srcH = img.naturalHeight || img.height
        const kept = Math.abs(area / 2) * srcW * srcH
        const pct = ((100 * kept) / (srcW * srcH)).toFixed(1)
        readout.textContent = `Keeping ${Math.round(kept).toLocaleString()} px of ${srcW} × ${srcH} (${pct}%), ${points.length} points.`
      }

      stage.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        drawing = true
        points = [toLocal(event)]
        lastDrawnAt = 0
        try {
          stage.setPointerCapture(event.pointerId)
        } catch {
          /* synthetic pointers throw; drawing still works */
        }
        draw()
        updateReadout()
      })

      stage.addEventListener('pointermove', (event) => {
        if (!drawing) return
        const now = toLocal(event)
        const previous = points[points.length - 1]
        // Skip samples closer than a pixel or two: a dense path makes the smoothing
        // pass produce thousands of points for no visible gain.
        const dx = now.x - previous.x
        const dy = now.y - previous.y
        if (Math.hypot(dx, dy) < 0.002) return
        points.push(now)
        const stamp = performance.now()
        if (stamp - lastDrawnAt > 16) {
          lastDrawnAt = stamp
          draw()
        }
        updateReadout()
      })

      const finish = (): void => {
        if (!drawing) return
        drawing = false
        draw()
        updateReadout()
      }
      stage.addEventListener('pointerup', finish)
      stage.addEventListener('pointercancel', finish)

      undo.addEventListener('click', () => {
        if (!points.length) return
        points.pop()
        draw()
        updateReadout()
      })
      clear.addEventListener('click', () => {
        points = []
        draw()
        updateReadout()
      })

      window.addEventListener('resize', sizeInk, { once: true })
      // Measured after layout so the canvas matches the stage's real size.
      requestAnimationFrame(() => sizeInk())

      const foot = el('div', 'icm-modalrow')
      const apply = button('Cut out this shape', 'icm-btn icm-primary')
      apply.addEventListener('click', () => {
        if (points.length < 3) {
          readout.textContent = 'Draw a closed shape first - at least three points.'
          return
        }
        back.remove()
        resolve(points)
      })
      const whole = button('Use the whole image', 'icm-btn')
      whole.addEventListener('click', () => {
        back.remove()
        resolve(null)
      })
      const cancel = button('Cancel', 'icm-btn')
      cancel.addEventListener('click', () => {
        back.remove()
        resolve('cancel')
      })
      foot.append(apply, whole, cancel)
      box.appendChild(foot)

      back.appendChild(box)
      document.body.appendChild(back)
    })
  }

  /**
   * Drop a flat white backdrop from an avatar and keep only the artwork.
   *
   * Different problem from the painted checkerboard, and much riskier: an avatar
   * is a photo of artwork, so "white pixels" may be a white shirt rather than a
   * backdrop. Flood filling from the border is the safe version - only white that
   * is *connected to the edge* is removed, so an interior white never goes.
   *
   * Off by default and only ever applied on request for a single image.
   */
  function keyOutBackdrop(img: HTMLImageElement, tolerance = 18): string | null {
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (!width || !height) return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0)
    const frame = ctx.getImageData(0, 0, width, height)
    const data = frame.data

    // Already has alpha: nothing to key.
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return null

    const at = (x: number, y: number): number => (y * width + x) * 4
    const isWhite = (i: number): boolean =>
      data[i] >= 255 - tolerance && data[i + 1] >= 255 - tolerance && data[i + 2] >= 255 - tolerance

    // Every border pixel that is white seeds the fill.
    const stack: number[] = []
    for (let x = 0; x < width; x++) {
      for (const y of [0, height - 1]) {
        const i = at(x, y)
        if (isWhite(i)) stack.push(x, y)
      }
    }
    for (let y = 0; y < height; y++) {
      for (const x of [0, width - 1]) {
        const i = at(x, y)
        if (isWhite(i)) stack.push(x, y)
      }
    }
    if (!stack.length) return null

    const seen = new Uint8Array(width * height)
    let cleared = 0
    while (stack.length) {
      const y = stack.pop() as number
      const x = stack.pop() as number
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const flat = y * width + x
      if (seen[flat]) continue
      seen[flat] = 1
      const i = at(x, y)
      if (!isWhite(i)) continue
      data[i + 3] = 0
      cleared += 1
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1)
    }
    // A backdrop that is barely there is not worth the risk of a stray hole.
    if (cleared < width * height * 0.05) return null
    ctx.putImageData(frame, 0, 0)
    return canvas.toDataURL('image/png')
  }

  /**
   * Downscale an uploaded image and hand it back as a data URL.
   *
   * Images are stored in this extension's settings, which is rewritten as one
   * JSON object on every save, so the size matters twice over: a 4 MB screenshot
   * would bloat every write and the sidebar would have to decode it on paint.
   * Banners keep a 900px long edge (they are drawn up to ~60px tall, but a tall
   * folder zooms into them), icons 128px.
   *
   * `keepAlpha` switches to PNG so an uploaded icon's transparency survives: WebP
   * at 0.85 quantises alpha and leaves a grey fringe on a dark sidebar.
   */
  function shrinkImage(file: File, max = 900, keepAlpha = false, stripCheckerboard = true): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(new Error('unreadable image'))
      reader.onload = () => {
        const source = String(reader.result ?? '')
        const img = new Image()
        img.onerror = () => reject(new Error('not an image'))
        img.onload = () => {
          // A painted checkerboard is not transparency; convert it first so the
          // rest of the pipeline works on real alpha. Suppressed for character
          // avatars: those are photographs of artwork, and a flat grey studio
          // backdrop must not be mistaken for a preview pattern.
          const dechecked = stripCheckerboard ? stripPaintedCheckerboard(img) : null
          if (dechecked) {
            const again = new Image()
            again.onload = () => {
              const scaleOut = Math.min(1, max / Math.max(again.width || 1, again.height || 1))
              const w = Math.max(1, Math.round((again.width || max) * scaleOut))
              const h = Math.max(1, Math.round((again.height || max) * scaleOut))
              const c2 = document.createElement('canvas')
              c2.width = w
              c2.height = h
              const x2 = c2.getContext('2d')
              if (!x2) {
                resolve(dechecked)
                return
              }
              x2.clearRect(0, 0, w, h)
              x2.drawImage(again, 0, 0, w, h)
              resolve(c2.toDataURL('image/png'))
            }
            again.onerror = () => resolve(dechecked)
            again.src = dechecked
            return
          }

          const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1))
          const width = Math.max(1, Math.round((img.width || max) * scale))
          const height = Math.max(1, Math.round((img.height || max) * scale))
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(source)
            return
          }
          ctx.clearRect(0, 0, width, height)
          ctx.drawImage(img, 0, 0, width, height)
          // PNG when the caller cares about transparency, WebP otherwise. WebP
          // keeps a photographic banner far smaller, but its alpha is lossy and
          // leaves a grey fringe around a logo.
          if (keepAlpha) {
            resolve(canvas.toDataURL('image/png'))
            return
          }
          const webp = canvas.toDataURL('image/webp', 0.85)
          resolve(webp.startsWith('data:image/webp') ? webp : source)
        }
        img.src = source
      }
      reader.readAsDataURL(file)
    })
  }

  async function renameFolder(path: string): Promise<void> {
    const raw = await askText({
      title: `Rename or move “${path}”`,
      hint: 'Its whole branch follows. Change the parent part to move it elsewhere.',
      value: path,
      placeholder: 'New path',
      confirm: 'Rename',
    })
    if (raw === null) return
    const target = normalizePath(String(raw).trim())
    if (!target || pathKey(target) === pathKey(path)) return
    if (isInside(target, path)) {
      state.error = 'A folder cannot be moved inside itself.'
      paint()
      return
    }
    const plan = planRename(
      state.cards.map((character) => ({ id: character.id, folder: character.folder })),
      path,
      target,
    )
    if (plan.length) {
      await runMove(plan.map((entry) => ({ id: entry.id, to: entry.to })), `Renamed to ${target}`)
    }
    // Empty folders and icons travel with it either way.
    const emptyFolders = state.settings.emptyFolders.map((entry) =>
      pathKey(entry) === pathKey(path) || isInside(entry, path)
        ? normalizePath([target, ...segmentsOf(entry).slice(segmentsOf(path).length)].join('/'))
        : entry,
    )
    state.settings.emptyFolders = emptyFolders
    state.settings.styles = moveStyles(state.settings.styles, path, target)
    saveSettings({ emptyFolders, styles: state.settings.styles })
    state.folder = target
    await reload()
  }

  async function deleteFolder(path: string): Promise<void> {
    const members = state.cards.filter(
      (character) => pathKey(character.folder) === pathKey(path) || isInside(character.folder, path),
    )
    const message = members.length
      ? `Delete “${path}”?\n\n${members.length} character(s) move to “${parentOf(path) || 'no folder'}”. No character is deleted.`
      : `Delete the empty folder “${path}”?`
    if (!(await askConfirm(message, 'Delete folder'))) return
    if (members.length) {
      await runMove(members.map((character) => ({ id: character.id, to: parentOf(character.folder) })), '')
    }
    // Delete the folder in this panel only. `removeFolder` is deliberately not
    // used: it edits the host's own list, and we never write there.
    state.settings.emptyFolders = state.settings.emptyFolders.filter(
      (entry) => pathKey(entry) !== pathKey(path) && !isInside(entry, path),
    )
    const styles = { ...state.settings.styles }
    delete styles[pathKey(path)]
    state.settings.styles = styles
    saveSettings({ emptyFolders: state.settings.emptyFolders, styles })
    state.notice = `Deleted ${path}`
    state.folder = parentOf(path)
    await reload()
  }

  function moveCharacters(ids: string[]): void {
    if (!ids.length) return
    chooseFolder(ids.length, (target) => {
      void runMove(ids.map((id) => ({ id, to: target })), `Moved ${ids.length} to ${target || 'no folder'}`)
    })
  }

  /**
   * Move cards to a path as this panel understands it.
   *
   * `to` may be nested (`Cartoon/WinxClub/Stella`) but the host must only ever
   * receive a real, flat folder. So the move is split: the part of `to` that is
   * a host folder becomes `character.folder` (one write, the kind the character
   * editor does), and whatever is left over goes into this panel's
   * `assignments`. Nesting stays ours; the native tab stays flat.
   */
  async function runMove(moves: Array<{ id: string; to: string }>, done: string): Promise<void> {
    const known = new Set<string>()
    for (const entry of state.folders) if (!entry.includes('/')) known.add(pathKey(entry))
    // A card's own folder is real too, even if the list never mentioned it.
    for (const character of state.characters) {
      const folder = normalizePath(String(character.folder ?? ''))
      if (folder && !folder.includes('/')) known.add(pathKey(folder))
    }
    const split = (to: string): { host: string; sub: string } => {
      const path = normalizePath(to)
      if (!path) return { host: '', sub: '' }
      const segments = segmentsOf(path)
      for (let cut = segments.length; cut > 0; cut--) {
        const head = segments.slice(0, cut).join('/')
        if (known.has(pathKey(head)) || cut === 1) {
          return { host: head, sub: segments.slice(cut).join('/') }
        }
      }
      return { host: path, sub: '' }
    }

    const byHost = new Map<string, string[]>()
    for (const move of moves) {
      const { host } = split(move.to)
      const list = byHost.get(host) ?? []
      list.push(move.id)
      byHost.set(host, list)
    }

    let moved = 0
    const failures: string[] = []
    for (const [host, ids] of byHost) {
      // Only write the host when the real folder actually changes: a card moving
      // between two sub-folders of the same folder needs no host call at all.
      const needsWrite = ids.filter((id) => {
        const current = state.characters.find((character) => character.id === id)
        return pathKey(String(current?.folder ?? '')) !== pathKey(host)
      })
      if (!needsWrite.length) {
        moved += ids.length
      } else {
        const result = await setManyFolders(needsWrite, host, (n, total) => {
          if (total > 1) {
            state.busy = `Moving ${moved + n} / ${moves.length}…`
            const line = root.querySelector('.icm-busy')
            if (line) line.textContent = state.busy
            else paint()
          }
        })
        moved += result.moved + (ids.length - needsWrite.length)
        if (result.failed.length) failures.push(result.failed[0].reason)
      }
    }

    // Then record our own side of it: the leftover part of the path.
    for (const move of moves) {
      const { host, sub } = split(move.to)
      assign([move.id], host ? sub : '')
    }

    state.busy = ''
    state.selection.clear()
    await reload()
    if (failures.length) {
      state.error = `${moved} moved, ${failures.length} refused (${failures[0]}).`
      paint()
    } else if (done) {
      state.notice = done
      paint()
    }
  }

  /** Folder chooser: searchable, shows the tree, accepts a typed path. */
  function chooseFolder(count: number, onPick: (target: string) => void): void {
    const back = el('div', 'icm-modalback')
    const box = el('div', 'icm-modal')
    box.appendChild(el('div', 'icm-mtitle', `Move ${count} character${count === 1 ? '' : 's'} to…`))

    const input = el('input', 'icm-search') as HTMLInputElement
    input.placeholder = 'Search a folder, or type a path'
    box.appendChild(input)

    const list = el('div', 'icm-mlist')
    const nodes = flatten(tree())
    let query = ''
    const render = (): void => {
      list.textContent = ''
      const pick = (value: string): void => {
        back.remove()
        onPick(value)
      }
      const none = button('', 'icm-mitem')
      none.textContent = '(no folder)'
      none.addEventListener('click', () => pick(''))
      list.appendChild(none)
      const needle = foldText(query)
      const shown = nodes.filter((node) => !needle || foldText(node.path).includes(needle))
      for (const node of shown) {
        const item = button('', 'icm-mitem')
        item.textContent = node.name
        item.title = node.path
        item.style.paddingLeft = `${10 + (node.depth - 1) * 14}px`
        item.addEventListener('click', () => pick(node.path))
        list.appendChild(item)
      }
      if (needle && !shown.some((node) => foldText(node.path) === needle)) {
        const create = button('', 'icm-mitem icm-mitem-new')
        create.textContent = `Move to new folder “${normalizePath(query)}”`
        create.addEventListener('click', async () => {
          const path = normalizePath(query)
          try {
            await createFolder(path)
          } catch {
            /* the move itself creates it as a side effect of the folder string */
          }
          back.remove()
          onPick(path)
        })
        list.appendChild(create)
      }
    }
    input.addEventListener('input', () => {
      query = input.value
      render()
    })
    render()
    box.appendChild(list)

    const foot = el('div', 'icm-mfoot')
    const confirm = button('Move here', 'icm-btn icm-primary')
    confirm.addEventListener('click', () => {
      const value = normalizePath(input.value)
      back.remove()
      onPick(value)
    })
    foot.appendChild(confirm)
    const cancel = button('Cancel', 'icm-btn')
    cancel.addEventListener('click', () => back.remove())
    foot.appendChild(cancel)
    box.appendChild(foot)

    back.appendChild(box)
    back.addEventListener('click', (event) => {
      if (event.target === back) back.remove()
    })
    document.body.appendChild(back)
    input.focus()
  }

  // -------------------------------------------------------------- lifecycle ----

  /**
   * Stop working entirely while the panel is not the visible tab.
   *
   * The host keeps every drawer panel mounted and merely hides the inactive ones,
   * so our cards would otherwise be re-laid-out on every resize of the whole app
   * even when the user is looking at another tab. That is the "it lags even when
   * I'm not on the Char tab" report. Emptying the panel while off-screen leaves
   * nothing to lay out, and the tab repaints from state when it comes back.
   */
  let offScreen = false
  const offScreenObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const visible = entry.isIntersecting && entry.intersectionRect.width > 0
      if (visible === !offScreen) continue
      offScreen = !visible
      if (offScreen) {
        // Keep the DOM tiny: drop the grid, keep the shell.
        for (const node of root.querySelectorAll('.icm-grid, .icm-list, .icm-folderlist, .icm-pager, .icm-batchbar')) node.remove()
      } else {
        paint()
      }
    }
  }, { threshold: 0 })

  /**
   * Freeze the grid's width while the sidebar is dragged.
   *
   * Chrome re-lays-out the card grid on every pixel of a drag. Pinning the grid's
   * pixel width (not the panel's) stops that reflow entirely: the panel edge keeps
   * moving, the cards stay put, and the final width applies on release. This is
   * the "Chrome lag fix" idea from SillyTavern, applied to our own element only.
   *
   * Detection is deliberately forgiving — a resize cursor at the grab point, or a
   * grab near either edge of our box — and there is a toolbar toggle for the cases
   * it misses.
   */
  const onPointerDown = (event: PointerEvent): void => {
    if (!state.prefs.freezeWhileResizing || frozen) return
    const target = event.target
    const element = target instanceof HTMLElement ? target : null

    const cursor = (() => {
      const at = document.elementFromPoint(event.clientX, event.clientY)
      return at ? getComputedStyle(at).cursor : ''
    })()
    const nearEdge = (() => {
      const box = root.getBoundingClientRect()
      if (box.width < 10) return false
      return Math.abs(event.clientX - box.right) < 18 || Math.abs(event.clientX - box.left) < 18
    })()
    const isGrip = Boolean(
      element?.closest('[class*="resize" i], [class*="grip" i], [data-resize-handle]'),
    )
    if (!isGrip && !nearEdge && !/resize|col-resize|ew-resize/.test(cursor)) return

    const grid = root.querySelector<HTMLElement>('.icm-grid')
    if (!grid) return
    frozen = true
    frozenWidth = `${Math.round(grid.getBoundingClientRect().width)}px`
    grid.style.width = frozenWidth
    grid.style.maxWidth = frozenWidth
    root.classList.add('icm-freezing')
  }
  const onPointerUp = (): void => {
    if (!frozen) return
    frozen = false
    frozenWidth = ''
    root.classList.remove('icm-freezing')
    for (const grid of root.querySelectorAll<HTMLElement>('.icm-grid')) {
      grid.style.width = ''
      grid.style.maxWidth = ''
    }
  }

  /** Force the freeze on/off from the toolbar, for when auto-detection misses. */
  function toggleFreeze(): void {
    state.prefs = { ...state.prefs, freezeWhileResizing: !state.prefs.freezeWhileResizing }
    savePrefs({ freezeWhileResizing: state.prefs.freezeWhileResizing })
    paint()
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('pointerup', onPointerUp, true)
  document.addEventListener('pointercancel', onPointerUp, true)

  // Watch the panel's own box; the host hides an inactive tab by making it 0×0 or
  // display:none, both of which the observer reports as not intersecting.
  offScreenObserver.observe(root)

  const onKey = (event: KeyboardEvent): void => {
    if (!root.isConnected) return
    // A batch-friendly shortcut: Escape leaves the mode or the settings page.
    if (event.key === 'Escape') {
      if (state.showSettings) {
        state.showSettings = false
        paint()
      } else if (state.batch) {
        state.batch = false
        state.selection.clear()
        paint()
      }
    }
  }
  document.addEventListener('keydown', onKey)

  paint()

  return {
    root,
    paint,
    reload,
    /**
     * Adopt settings that arrived from storage after mount.
     *
     * The panel is mounted before the backend answers, so the stored library
     * data (folder assignments in particular) lands later. Painting again is not
     * enough: the state has to be replaced and the tree rebuilt, or every card
     * would silently read as unfiled until the next reload.
     */
    adopt: (next: PanelSettings, nextPrefs: Prefs) => {
      state.settings = next
      state.prefs = nextPrefs
      state.cards = materialise(state.characters)
      state.page = 0
      paint()
    },
    destroy: () => {
      disposed = true
      for (const timer of timers) clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointerup', onPointerUp, true)
      document.removeEventListener('pointercancel', onPointerUp, true)
      try {
        offScreenObserver.disconnect()
      } catch {
        /* already gone */
      }
      closeMenus()
      for (const node of document.querySelectorAll('.icm-modalback')) node.remove()
    },
  }
}

/** Tiny helper kept for readability at the call site. */
export type PanelSettingsShape = PanelSettings
export { DEFAULT_PREFS, SORT_FIELDS, VIEW_MODES, CARD_SIZE_MIN, CARD_SIZE_MAX }
