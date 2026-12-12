/**
 * The folder model behind the character panel.
 *
 * A character has one flat `folder` string, so nesting is expressed in the NAME
 * (`Cartoon/winxClub`). Everything that decides what the panel shows is here and
 * has no DOM, so it can be checked directly.
 */
import {
  buildTree,
  depthOf,
  findNode,
  flatten,
  hiddenByCollapse,
  isInside,
  joinPath,
  leafOf,
  moveStyles,
  normalizePath,
  parentOf,
  pathKey,
  planRename,
  sanitizePanelSettings,
  segmentsOf,
  setStyle,
  styleOf,
  trailFor,
} from '../src/folders'

let failed = 0
let passed = 0
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed += 1
    console.log(`ok   ${name}${detail ? ` — ${detail}` : ''}`)
  } else {
    failed += 1
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}
function eq(name: string, got: unknown, want: unknown): void {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  check(name, ok, ok ? '' : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

// ---- 1. paths ----------------------------------------------------------
{
  eq('a plain folder is one segment', segmentsOf('Cartoon'), ['Cartoon'])
  eq('a slash nests', segmentsOf('Cartoon/winxClub'), ['Cartoon', 'winxClub'])
  eq('a backslash nests', segmentsOf('Cartoon\\winxClub'), ['Cartoon', 'winxClub'])
  eq('three levels', segmentsOf('Anime/shonen/Naruto'), ['Anime', 'shonen', 'Naruto'])
  eq('spaces are trimmed', segmentsOf(' Anime / Naruto '), ['Anime', 'Naruto'])
  eq('empty segments are dropped', segmentsOf('A//B/'), ['A', 'B'])
  eq('a spaced chevron is part of the NAME', segmentsOf('A > B'), ['A > B'])
  eq('normalize rebuilds cleanly', normalizePath('Anime\\shonen/Naruto'), 'Anime/shonen/Naruto')
  eq('keys ignore case', pathKey('Cartoon/WINXCLUB'), 'cartoon/winxclub')
  eq('leaf', leafOf('Cartoon/winxClub'), 'winxClub')
  eq('parent', parentOf('Cartoon/winxClub'), 'Cartoon')
  eq('parent of a top folder is the root', parentOf('Cartoon'), '')
  eq('depth', depthOf('A/B/C'), 3)
  eq('join', joinPath(['A', 'B']), 'A/B')
  check('isInside a descendant', isInside('Cartoon/winxClub', 'Cartoon'))
  check('is not inside itself', !isInside('Cartoon', 'Cartoon'))
  check('is not inside another branch', !isInside('Anime/Naruto', 'Cartoon'))
  check('case-insensitive descent', isInside('cartoon/WINXCLUB', 'CARTOON'))
}

// ---- 2. the tree the library produces ----------------------------------
{
  // Exactly the user's library: flat host folders, one of them already nested.
  const counts = new Map<string, number>([
    ['Anime', 39],
    ['Cartoon', 25],
    ['Cartoon/winxClub', 15],
    ['Game', 14],
    ['Unsorted', 12],
  ])
  const nodes = buildTree(counts, [])
  eq('top level is sorted', nodes.map((node) => node.name), ['Anime', 'Cartoon', 'Game', 'Unsorted'])

  const cartoon = findNode(nodes, 'Cartoon')
  eq('the nested folder is a CHILD of Cartoon, not a sibling', cartoon?.children.map((c) => c.name), ['winxClub'])
  eq('the child counts its own', cartoon?.children[0].own, 15)
  eq('the parent rolls up', cartoon?.total, 40)
  eq('a folder with no children has none', findNode(nodes, 'Game')?.children, [])
  eq('the top level is not polluted by the nested name', nodes.some((node) => /winx/i.test(node.name)), false)

  eq('flatten is depth-first', flatten(nodes).map((n) => `${n.depth}:${n.path}`), [
    '1:Anime',
    '1:Cartoon',
    '2:Cartoon/winxClub',
    '1:Game',
    '1:Unsorted',
  ])

  // A folder with nothing in it must still exist.
  const withEmpty = buildTree(new Map([['Anime', 2]]), ['Anime/shonen/Naruto', 'Movies'])
  eq('an empty folder is created', flatten(withEmpty).map((n) => n.path), ['Anime', 'Anime/shonen', 'Anime/shonen/Naruto', 'Movies'])
  eq('and holds nothing', findNode(withEmpty, 'Anime/shonen/Naruto')?.own, 0)
  eq('its parent still exists with one member', findNode(withEmpty, 'Anime')?.total, 2)
}

// ---- 3. collapse hides children, never the folder itself --------------
{
  const collapsed = new Set(['cartoon'])
  check('a child of a collapsed folder hides', hiddenByCollapse(collapsed, 'Cartoon/winxClub'))
  check('the collapsed folder itself stays', !hiddenByCollapse(collapsed, 'Cartoon'))
  check('a deep descendant hides', hiddenByCollapse(new Set(['anime']), 'Anime/shonen/Naruto'))
  check('an adjacent branch stays', !hiddenByCollapse(collapsed, 'Anime/Naruto'))
  check('a collapsed leaf does not hide itself', !hiddenByCollapse(new Set(['game']), 'Game'))
}

// ---- 4. breadcrumbs ----------------------------------------------------
{
  const nodes = buildTree(new Map([['Cartoon/winxClub/Season 1', 3], ['Game', 1]]))
  eq('trail', trailFor(nodes, 'Cartoon/winxClub').map((n) => n.path), ['Cartoon', 'Cartoon/winxClub'])
  eq('trail stops at a missing level', trailFor(nodes, 'Cartoon/Nope/deep').map((n) => n.path), ['Cartoon'])
  eq('trail of an unknown path is empty', trailFor(nodes, 'Nope'), [])
}

// ---- 5. rename keeps every character's own subpath --------------------
{
  const characters = [
    { id: 'a', folder: 'Anime/Naruto' },
    { id: 'b', folder: 'Anime/Naruto/Boruto' },
    { id: 'c', folder: 'Game' },
  ]
  eq('renaming a branch preserves the subtree', planRename(characters, 'Anime', 'Manga'), [
    { id: 'a', from: 'Anime/Naruto', to: 'Manga/Naruto' },
    { id: 'b', from: 'Anime/Naruto/Boruto', to: 'Manga/Naruto/Boruto' },
  ])
  eq('other branches are untouched', planRename(characters, 'Anime', 'Manga').some((m) => m.id === 'c'), false)
  eq('renaming a leaf', planRename(characters, 'Anime/Naruto', 'Anime/Konoha'), [
    { id: 'a', from: 'Anime/Naruto', to: 'Anime/Konoha' },
    { id: 'b', from: 'Anime/Naruto/Boruto', to: 'Anime/Konoha/Boruto' },
  ])
  eq('moving to another branch', planRename(characters, 'Anime/Naruto', 'Media/Naruto')[0].to, 'Media/Naruto')
  eq('a folder cannot move into itself', planRename(characters, 'Anime', 'Anime/Naruto'), [])
  eq('a no-op rename does nothing', planRename(characters, 'Anime', 'anime'), [])
  eq('an empty folder has no plan', planRename([], 'Anime', 'Manga'), [])
}

// ---- 6. styles ---------------------------------------------------------
{
  const styles = setStyle({}, 'Cartoon/winxClub', { icon: '🧚', color: '#f0a' })
  eq('stored by lower-case path', Object.keys(styles), ['cartoon/winxclub'])
  eq('found regardless of case', styleOf(styles, 'CARTOON/WinXClub').icon, '🧚')
  eq('an unknown folder has none', styleOf(styles, 'Game'), {})
  eq('no map at all is safe', styleOf(undefined, 'Game'), {})
  eq('clearing both fields removes it', Object.keys(setStyle(styles, 'Cartoon/winxClub', {})), [])
  eq('an icon is length-capped', (setStyle({}, 'A', { icon: '🧚🧚🧚🧚🧚🧚🧚🧚🧚' }).a.icon ?? '').length, 8)

  const moved = moveStyles({ 'anime': { icon: '📺' }, 'anime/naruto': { icon: '🍥' }, 'game': { icon: '🎮' } }, 'Anime', 'Manga')
  eq('styles follow a rename', Object.keys(moved).sort(), ['game', 'manga', 'manga/naruto'])
  eq('the branch keeps its icon', moved['manga'].icon, '📺')
  eq('the child keeps its own', moved['manga/naruto'].icon, '🍥')
}

// ---- 7. settings sanitising -------------------------------------------
{
  const clean = sanitizePanelSettings(undefined)
  eq('missing settings are usable', [clean.emptyFolders.length, clean.collapsed.length, clean.showAvatars], [0, 0, true])
  eq('junk styles are dropped', Object.keys(sanitizePanelSettings({ styles: { a: null } }).styles), [])
  eq('an empty icon is dropped', Object.keys(sanitizePanelSettings({ styles: { a: { icon: '  ' } } }).styles), [])
  eq('a real style survives', sanitizePanelSettings({ styles: { A: { icon: 'X' } } }).styles, { a: { icon: 'X' } })
  eq('duplicate folders collapse', sanitizePanelSettings({ emptyFolders: ['A', 'A', ' '] }).emptyFolders, ['A'])
  eq('a stray type in a list is ignored', sanitizePanelSettings({ collapsed: ['a', 5, null] }).collapsed, ['a'])
  eq('the open path is normalised', sanitizePanelSettings({ current: 'A\\B' }).current, 'A/B')
}

// ---- 9. sorting, filtering and preferences ----------------------------
{
  const { DEFAULT_PREFS, sanitizePrefs, matches, sortList, tagIndex, cycleTag, gridTemplate, foldText, CARD_SIZE_MIN, CARD_SIZE_MAX } =
    await import('../src/prefs')

  const characters = [
    { id: 'a', name: 'Boruto', folder: 'Anime/Naruto', tags: ['Naruto', 'Shonen'], creator: 'x', updatedAt: 300 },
    { id: 'b', name: 'Amelia', folder: 'Cartoon', tags: ['Oc'], creator: 'y', updatedAt: 100 },
    { id: 'c', name: 'Naruto 2', folder: 'Anime/Naruto', tags: ['Naruto'], creator: 'z', updatedAt: 200 },
    { id: 'd', name: 'Naruto 10', folder: 'Anime', tags: ['Naruto'], creator: 'w', updatedAt: 400 },
  ]
  const base = {
    query: '', scope: 'metadata' as const, folder: '', includeTags: [], excludeTags: [],
    favouritesOnly: false, favourites: new Set<string>(),
  }

  // Sorting: names sort naturally, so 2 comes before 10.
  eq('names sort numerically', sortList(characters, { sort: 'name', direction: 'asc' }).map((c) => c.name), ['Amelia', 'Boruto', 'Naruto 2', 'Naruto 10'])
  eq('descending reverses it', sortList(characters, { sort: 'name', direction: 'desc' }).map((c) => c.name), ['Naruto 10', 'Naruto 2', 'Boruto', 'Amelia'])
  eq('recent sorts by time', sortList(characters, { sort: 'recent', direction: 'desc' }).map((c) => c.id), ['d', 'a', 'c', 'b'])
  eq('sorting never mutates the input', characters.map((c) => c.id), ['a', 'b', 'c', 'd'])

  // Filtering: folder scope includes the subtree, which is what "in Anime" means.
  eq('folder includes descendants', characters.filter((c) => matches(c, { ...base, folder: 'Anime' })).map((c) => c.id), ['a', 'c', 'd'])
  eq('a leaf folder excludes siblings', characters.filter((c) => matches(c, { ...base, folder: 'Cartoon' })).map((c) => c.id), ['b'])
  eq('tags are ANDed', characters.filter((c) => matches(c, { ...base, includeTags: ['naruto', 'shonen'] })).map((c) => c.id), ['a'])
  eq('excluded tags remove matches', characters.filter((c) => matches(c, { ...base, excludeTags: ['Shonen'] })).map((c) => c.id), ['b', 'c', 'd'])
  eq('search looks at tags', characters.filter((c) => matches(c, { ...base, query: 'shonen' })).map((c) => c.id), ['a'])
  eq('search looks at the folder', characters.filter((c) => matches(c, { ...base, query: 'cartoon' })).map((c) => c.id), ['b'])
  eq('name scope ignores tags', characters.filter((c) => matches(c, { ...base, query: 'shonen', scope: 'name' })).map((c) => c.id), [])
  eq('words are ANDed', characters.filter((c) => matches(c, { ...base, query: 'naruto 10' })).map((c) => c.id), ['d'])
  eq('accents are folded', foldText('Pokémon') === 'pokemon', true)
  eq('favourites only', characters.filter((c) => matches(c, { ...base, favouritesOnly: true, favourites: new Set(['b']) })).map((c) => c.id), ['b'])

  // Tag index: most used first.
  eq('tag index counts usage', tagIndex(characters)[0], { tag: 'Naruto', count: 3 })
  // Chip cycling: neutral -> include -> exclude -> neutral.
  const t1 = cycleTag('Naruto', [], [])
  eq('first click includes', t1, { include: ['Naruto'], exclude: [] })
  const t2 = cycleTag('Naruto', t1.include, t1.exclude)
  eq('second click excludes', t2, { include: [], exclude: ['Naruto'] })
  const t3 = cycleTag('Naruto', t2.include, t2.exclude)
  eq('third click clears', t3, { include: [], exclude: [] })

  // Preferences.
  const clean = sanitizePrefs(undefined)
  eq('missing prefs are usable', clean, DEFAULT_PREFS)
  eq('a junk view falls back', sanitizePrefs({ view: 'nope' as never }).view, 'grid')
  eq('the size slider is clamped low', sanitizePrefs({ cardSize: 1 }).cardSize, CARD_SIZE_MIN)
  eq('the size slider is clamped high', sanitizePrefs({ cardSize: 9999 }).cardSize, CARD_SIZE_MAX)
  eq('columns are capped', sanitizePrefs({ columns: 99 }).columns, 6)
  eq('booleans survive', sanitizePrefs({ showNames: false }).showNames, false)
  eq('auto grid uses the card size', gridTemplate({ ...DEFAULT_PREFS, columns: 0, cardSize: 120 }), 'repeat(auto-fill, minmax(120px, 1fr))')
  eq('fixed columns win', gridTemplate({ ...DEFAULT_PREFS, columns: 3 }), 'repeat(3, minmax(0, 1fr))')
}

// ---- 10. the panel stretches, and the host tab is left alone ----------
{
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const repo = join(import.meta.dir, '..')
  const page = readFileSync(join(repo, 'src', 'page.ts'), 'utf8')
  const css = readFileSync(join(repo, 'src', 'styles.ts'), 'utf8')
  const panel = readFileSync(join(repo, 'src', 'panel.ts'), 'utf8')

  check('the tab root is stretched to the full width', /root\.style\.width = '100%'/.test(page) && /alignSelf = 'stretch'/.test(page))
  check('the panel fills its host', /\.icm \{[^}]*flex: 1 1 auto[^}]*width: 100%/.test(css))
  check('the grid is driven by the size variable', /--icm-card/.test(css) && /gridTemplate\(state\.prefs\)/.test(panel))
  check('batch mode exists as an explicit mode', /state\.batch/.test(panel) && /Batch select/.test(panel))
  check('select all is available in batch mode', /Select all/.test(panel))
  check('there is a settings page', /function paintSettings/.test(panel))
  check('there is a size slider', /type = 'range'/.test(panel))
  check('there is a sort control', /'most_chats'/.test(panel) && /'recent'/.test(panel))
  check('there is a tag filter', /function paintTagMenu/.test(panel))
  check('favourites use the host setting', /settings\/favorites/.test(readFileSync(join(repo, 'src', 'api.ts'), 'utf8')))
  check('nothing reads the host folder list DOM', !/folderGroups_|folderGroup_/.test(panel) && !/folderGroups_/.test(page))
  check('nothing restructures host nodes', !/style\.order/.test(panel))

  // ---- performance regressions that were live bugs ----
  const styles = readFileSync(join(repo, 'src', 'styles.ts'), 'utf8')
  check('no backdrop-filter anywhere (it was re-rastered per card, per frame)', !/backdrop-filter/.test(styles))
  check('cards carry a view modifier, never a container class', /icm-view-\$\{state\.prefs\.view\}/.test(panel) && !/`icm-card icm-\$\{/.test(panel))
  check('the container class is not reused on cards', !/\.icm-compact\b/.test(styles))
  check('off-screen cards are not laid out', /content-visibility: auto/.test(styles))
  check('the DOM is windowed rather than rendering the whole library', /function renderLimit/.test(panel))
  check('the size slider restyles the grid instead of rebuilding it', /function applyCardSize/.test(panel))
  check('the filtered list is cached between paints', /visibleCache/.test(panel))
}

// ---- 12. unfiled characters, and the off-screen pause -----------------
{
  const { homeFolder, needsUnsorted, UNSORTED } = await import('../src/folders')

  eq('an unfiled character belongs to Unsorted', homeFolder(''), UNSORTED)
  eq('a filed character keeps its folder', homeFolder('Cartoon/winxClub'), 'Cartoon/winxClub')
  eq('whitespace counts as unfiled', needsUnsorted('   '), true)
  eq('a real folder does not', needsUnsorted('Dark'), false)

  // The panel's tree must not place unfiled cards at the top level.
  const counts = new Map<string, number>()
  const characters = [
    { folder: '' },
    { folder: '   ' },
    { folder: 'Anime' },
  ]
  for (const character of characters) {
    const folder = homeFolder(character.folder)
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  const nodes = buildTree(counts, [])
  eq('unfiled cards land under Unsorted, not the root', nodes.map((n) => n.name).sort(), ['Anime', 'Unsorted'])
  eq('the Unsorted folder holds them all', nodes.find((n) => n.name === 'Unsorted')?.own, 2)

  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const repo = join(import.meta.dir, '..')
  const panel = readFileSync(join(repo, 'src', 'panel.ts'), 'utf8')
  const api = readFileSync(join(repo, 'src', 'api.ts'), 'utf8')
  const prefsSrc = readFileSync(join(repo, 'src', 'prefs.ts'), 'utf8')

  check('the sweep writes through the host, not just the view', /export async function fileUnsorted/.test(api))
  check('the sweep runs once, on load', /filedOnce/.test(panel) && /void fileLooseCharacters\(\)/.test(panel))
  check('the panel pauses while off-screen', /IntersectionObserver/.test(panel) && /offScreen/.test(panel))
  check('off-screen drops the grid from the DOM', /\.icm-grid, \.icm-list, \.icm-folderlist/.test(panel))
  check('freeze-while-resizing is an option', /freezeWhileResizing/.test(prefsSrc) && /freezeWhileResizing/.test(panel))
  check('freeze pins the width on pointerdown', /frozenWidth/.test(panel) && /pointerdown/.test(panel))
  check('freeze releases on pointerup', /pointerup', onPointerUp/.test(panel))
}

// ---- 11. the wiring the panel depends on -------------------------------
{
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const repo = join(import.meta.dir, '..')
  const panel = readFileSync(join(repo, 'src', 'panel.ts'), 'utf8')
  const api = readFileSync(join(repo, 'src', 'api.ts'), 'utf8')
  const folders = readFileSync(join(repo, 'src', 'folders.ts'), 'utf8')
  const css = readFileSync(join(repo, 'src', 'styles.ts'), 'utf8')
  const prefsSrc = readFileSync(join(repo, 'src', 'prefs.ts'), 'utf8')
  const page = readFileSync(join(repo, 'src', 'page.ts'), 'utf8')
  const frontend = readFileSync(join(repo, 'src', 'frontend.ts'), 'utf8')

  check('the panel is a drawer tab of its own', /registerDrawerTab\(/.test(page))
  check('the tab has an icon and a short name', /iconSvg: ICON/.test(page) && /shortName:/.test(page))
  check('opening the tab reloads the library', /onActivate\(/.test(page))
  check('the panel renders folders, a grid and a list', /function paintBody/.test(panel) && /function gridView/.test(panel) && /function listView/.test(panel))
  check('folders can be created from the panel', /function newFolder/.test(panel))
  // Native dialogs are suppressed inside the host shell: window.prompt returned
  // null, so "New folder" did nothing at all and said nothing. Never use them.
  check('the panel never relies on a native prompt/confirm', !/window\.(prompt|confirm)\s*\(/.test(panel))
  check('its own prompt and confirm dialogs exist', /function askText/.test(panel) && /function askConfirm/.test(panel))
  check('new-folder suggestions come from the cards you are looking at', /function folderSuggestions/.test(panel))
  check('every folder level offers a new-folder row', /function newFolderRow/.test(panel))
  // One click should do the whole job, not just leave an empty folder behind.
  check('creating a folder can file the matching cards in the same step', /function fileMatching/.test(panel) && /answer\.checked/.test(panel))
  check('a card matches on its tag, its name or its creator', /character\.tags\.some\(\(tag\) => tag\.trim\(\)\.toLowerCase\(\) === leaf\)/.test(panel))
  check('folders can be renamed as a branch', /function renameFolder/.test(panel))
  check('deleting a folder keeps its characters', /move to "?\(parentOf/.test(panel) || /parentOf\(path\) \|\| 'no folder'/.test(panel))
  check('batch move asks for a destination', /function chooseFolder/.test(panel))
  check('selection is visible', /icm-tick/.test(panel))
  check('writes use the host session API', /credentials: 'include'/.test(api) && /method: 'PUT'/.test(api))
  check('a write is verified by reading it back', /the folder stayed/.test(api))
  // ONE-WAY. The host's own tab lists `storedFolders ∪ every folder found on a
  // character` (frontend/src/hooks/useFolders.ts), flat, with no nesting. If we
  // wrote our nested paths into `characterFolders`, a tidy library here would
  // fill the native tab with `Cartoon/WinxClub/Stella` rows. So: we read it,
  // never write it.
  const createBody = (api.match(/export function createFolder[\s\S]*?\n}/) ?? [''])[0]
  check('creating a folder does not write the host folder list', createBody.length > 0 && !/request\(/.test(createBody) && !/characterFolders/.test(createBody))
  check('creating a folder is local and synchronous', /export function createFolder\(path: string\): Promise<boolean>/.test(api))
  check('a host publish path exists but refuses nested names', /export async function publishFolderToHost[\s\S]{0,220}clean\.includes\('\/'\)/.test(api))
  check('nested rows written by older versions get cleaned up', /function unpolluteHostFolders/.test(panel) && /export async function dropFoldersFromHost/.test(api))
  check('the cleanup spares flat names, which a person may have made by hand', /entry\.includes\('\/'\)/.test(panel))
  check('deleting a folder no longer edits the host list', !/removeFolder\s*\(/.test(panel) && !/export async function removeFolder/.test(api))
  check('folders this panel creates are private to it', /emptyFolders = \[\.\.\.state\.settings\.emptyFolders, path\]/.test(panel))
  // The real invariant: the host must never see a nested folder, because it
  // lists `storedFolders ∪ every character's folder` as one flat column.
  check('a card\'s sub-folder is stored by the panel, not in the host', /assignments: Record<string, string>/.test(folders) && /function materialise/.test(panel) && /function assign\(ids: string\[\], sub: string\)/.test(panel))
  check('moves split the path into a real host folder plus our sub-folder', /const split = \(to: string\): \{ host: string; sub: string \}/.test(panel))
  check('a move that stays inside one folder never calls the host', /pathKey\(String\(current\?\.folder \?\? ''\)\) !== pathKey\(host\)/.test(panel))
  check('the panel reads its own view of the library', /state\.cards\.filter\(\(character\) => matches\(character, filter\)\)/.test(panel))
  check('assignments are sanitised on load', /const assignmentsOf = \(value: unknown\)/.test(folders))
  // Settings arrive from the backend AFTER the panel mounts, so the panel has to
  // be able to take them over. Repainting alone kept stale state, which made a
  // freshly installed build look like it had lost every folder.
  check('stored settings are handed to the mounted panel', /panel\?\.adopt\(panelSettings, prefs\)/.test(frontend))
  check('adopting rebuilds the tree instead of just repainting', /adopt: \(next: PanelSettings, nextPrefs: Prefs\) => \{[\s\S]{0,200}materialise\(state\.characters\)/.test(panel))
  // Selecting a card used to repaint the whole grid, which threw the scroll
  // position away on every tick. A tick is a class change, so it must not rebuild.
  check('ticking a card does not rebuild the grid', /function toggleSelect[\s\S]{0,300}applySelectionToDom\(\)/.test(panel) && !/function toggleSelect[\s\S]{0,300}paint\(\)/.test(panel))
  check('a selection repaint reaches the cards already in the DOM', /dataset\.icmId/.test(panel) && /function applySelectionToDom/.test(panel))
  // Folders can carry their own artwork behind the row, which is the visual
  // half of "make folders recognisable".
  check('a folder can store a logo image and its strength', /image\?: string/.test(folders) && /opacity\?: number/.test(folders))
  check('an uploaded image is downscaled before it is stored', /function shrinkImage\(file: File, max = 900, keepAlpha = false, stripCheckerboard = true\)/.test(panel) && /const scale = Math\.min\(1, max \//.test(panel))
  // Icons upload PNG so their transparency survives; banners stay WebP for size.
  check('a banner gets a bigger encode than an inline icon', /shrinkImage\(chosen, 900\)/.test(panel) && /shrinkImage\(chosen, 128, true\)/.test(panel))
  // Reported: a "transparent" PNG arrived as a white box. Its checkerboard was
  // painted pixels, not alpha, so the upload pipeline has to recognise it.
  check('a painted checkerboard is converted to real transparency', /function stripPaintedCheckerboard/.test(panel) && /data\[i \+ 3\] = 0/.test(panel))
  // And an icon may be cut to the exact shape worth keeping.
  check('an icon can be lassoed to a hand-drawn shape', /function askCrop/.test(panel) && /icm-cropstage/.test(panel) && /icm-lassocanvas/.test(css))
  check('the lasso clips to the drawn path instead of a box', /function cropToLassoDataUrl/.test(panel) && /ctx\.clip\(\)/.test(panel))
  check('the lasso smooths the stroke and refuses <3 points', /Chaikin|0\.75 \* b\.x/.test(panel) && /points\.length < 3/.test(panel))
  // Reported: a drawn circle came out as a squashed oval, because the stage
  // letterboxes the image and stage coordinates are not image coordinates.
  check('the lasso maps through the letterboxed picture box', /const pictureBox = \(\)/.test(panel) && /offsetX = box\.left - rect\.left/.test(panel))
  check('the logo is drawn behind the row, not over the name', /function imageFace/.test(panel) && /\.icm-fface \{ position: absolute/.test(css))
  check('the style dialog previews the logo at the chosen strength', /Logo strength/.test(panel) && /type = 'range'/.test(panel))
  // Discord-style reframing: the focus point is draggable and stored, so a
  // character shot can be pushed up to the face and stay there.
  check('the banner focus can be dragged and is persisted', /icm-crop/.test(panel) && /focusX/.test(folders) && /focusY/.test(folders))
  check('the banner can be zoomed', /FACE_ZOOM_MAX/.test(folders) && /Zoom · /.test(panel))
  check('the icon is separate from the banner', /iconImage/.test(folders) && /Upload an icon/.test(panel))
  check('a folder row scales globally, text and glyph included', /folderScale/.test(prefsSrc) && /calc\(13px \* var\(--icm-fs\)\)/.test(css))
  // Reported: deleting the last character left an empty "Unsorted" folder behind.
  // Unsorted is derived from loose cards, so it must never be a stored empty.
  check('Unsorted is never stored as an empty folder', /pathKey\(entry\) !== pathKey\(UNSORTED\)/.test(folders))
  check('the tree ignores a stored Unsorted even if an old build wrote one', /!counts\.has\(normalizePath\(path\)\) && pathKey\(path\) !== pathKey\(UNSORTED\)/.test(panel))
  check('creating a folder refuses to persist Unsorted', /const reserved = pathKey\(path\) === pathKey\(UNSORTED\)/.test(panel))
  // Reported: a custom icon only showed after picking a base icon first, because
  // the emoji and the uploaded badge were both kept and drawn together.
  check('an uploaded icon clears any chosen emoji', /chosenIconImage = dataUrl[\s\S]{0,320}chosenIcon = ''/.test(panel))
  check('the row never draws an emoji and a badge together', /style\.icon && !style\.iconImage/.test(panel))
  // The folder area was capped at 34% of the panel, so at a large folder size
  // only about three banners fit and there was no way to give it more room.
  check('the folder area has its own height budget', /folderAreaHeight/.test(prefsSrc) && /function clampFolderArea/.test(prefsSrc))
  check('that budget is applied as a max-height, so the list still scrolls', /list\.style\.maxHeight = `\$\{clampFolderArea/.test(panel))
  check('the folder area can be dragged taller', /function folderGrip/.test(panel) && /icm-fgrip/.test(css))
  check('the old percentage cap is gone', !/\.icm-folderlist \{[^}]*max-height: 34%/.test(css))
  check('a height slider exists in settings too', /Folder area height/.test(panel))
  check('opening a chat pushes the route and nudges the router', /PopStateEvent/.test(api))
  check('there is no second on/off switch to leave off', !/enabled:/.test(frontend))
  check('startup is reported, so a silent failure is visible', /Characters tab ready/.test(frontend))
}

console.log('')
if (failed > 0) {
  console.error(`${failed} failed, ${passed} passed`)
  process.exit(1)
}
console.log(`all ${passed} checks passed`)
