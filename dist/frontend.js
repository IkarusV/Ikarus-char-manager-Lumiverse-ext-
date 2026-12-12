// src/page.ts
var ctxRef = null;
function bindContext(ctx) {
  ctxRef = ctx;
}
var ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v2H3V6zm0 5h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7z"/></svg>';
function stretch(root) {
  root.dataset.icmRoot = "1";
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.flex = "1 1 auto";
  root.style.width = "100%";
  root.style.maxWidth = "none";
  root.style.minWidth = "0";
  root.style.height = "100%";
  root.style.minHeight = "0";
  root.style.boxSizing = "border-box";
  root.style.alignSelf = "stretch";
}
function registerPanelPage(factory) {
  const ctx = ctxRef;
  if (!ctx)
    return () => {
      return;
    };
  const handle = ctx.ui.registerDrawerTab({
    id: "char_manager",
    title: "Characters",
    shortName: "Chars",
    headerTitle: "Characters",
    description: "Browse, organise and batch-edit your character library",
    keywords: ["character", "folder", "library", "nested", "organise", "batch", "sort", "filter"],
    iconSvg: ICON
  });
  stretch(handle.root);
  handle.root.style.alignSelf = "stretch";
  const panel = factory((patch) => {
    try {
      ctx.sendToBackend({ type: "save_settings", patch });
    } catch {}
  }, (patch) => {
    try {
      ctx.sendToBackend({ type: "save_prefs", patch });
    } catch {}
  }, { settings: undefined, prefs: undefined });
  handle.root.appendChild(panel.root);
  panel.paint();
  panel.reload();
  const off = handle.onActivate(() => {
    panel.reload();
  });
  return () => {
    try {
      off();
    } catch {}
    panel.destroy();
    try {
      handle.destroy();
    } catch {}
  };
}

// src/folders.ts
var DEFAULT_FACE_OPACITY = 0.35;
var FACE_OPACITY_MIN = 0.05;
var FACE_OPACITY_MAX = 1;
var FACE_ZOOM_MIN = 1;
var FACE_ZOOM_MAX = 3;
var DEFAULT_PANEL_SETTINGS = {
  emptyFolders: [],
  assignments: {},
  styles: {},
  collapsed: [],
  current: "",
  favourites: [],
  showAvatars: true
};
function segmentsOf(name) {
  return String(name ?? "").split(/[\\/]/).map((part) => part.trim()).filter(Boolean);
}
function joinPath(segments) {
  return segments.filter(Boolean).join("/");
}
function normalizePath(name) {
  return joinPath(segmentsOf(name));
}
function dataImage(value) {
  return typeof value === "string" && value.startsWith("data:image/") ? value : "";
}
function fraction(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}
function pathKey(name) {
  return normalizePath(name).toLowerCase();
}
function parentOf(name) {
  const segments = segmentsOf(name);
  return segments.length > 1 ? joinPath(segments.slice(0, -1)) : "";
}
function isInside(child, parent) {
  if (!parent)
    return segmentsOf(child).length > 0;
  const c = segmentsOf(child).map((s) => s.toLowerCase());
  const p = segmentsOf(parent).map((s) => s.toLowerCase());
  return c.length > p.length && p.every((segment, i) => c[i] === segment);
}
var collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
function buildTree(folderCounts, emptyFolders = []) {
  const root = { path: "", name: "", depth: 0, own: 0, total: 0, children: [] };
  const byPath = new Map([["", root]]);
  const ensure = (segments) => {
    let node = root;
    for (let i = 0;i < segments.length; i++) {
      const path = joinPath(segments.slice(0, i + 1));
      const key = path.toLowerCase();
      let child = byPath.get(key);
      if (!child) {
        child = { path, name: segments[i], depth: i + 1, own: 0, total: 0, children: [] };
        byPath.set(key, child);
        node.children.push(child);
      }
      node = child;
    }
    return node;
  };
  for (const [folder, count] of folderCounts) {
    const segments = segmentsOf(folder);
    if (!segments.length)
      continue;
    ensure(segments).own += count;
  }
  for (const folder of emptyFolders) {
    const segments = segmentsOf(folder);
    if (segments.length)
      ensure(segments);
  }
  const rollUp = (node) => {
    node.children.sort((a, b) => collator.compare(a.name, b.name));
    let total = node.own;
    for (const child of node.children)
      total += rollUp(child);
    node.total = total;
    return total;
  };
  root.children.sort((a, b) => collator.compare(a.name, b.name));
  for (const child of root.children)
    rollUp(child);
  return root.children;
}
function flatten(nodes) {
  const out = [];
  const walk = (node) => {
    out.push(node);
    for (const child of node.children)
      walk(child);
  };
  for (const node of nodes)
    walk(node);
  return out;
}
function trailFor(nodes, path) {
  const trail = [];
  let level = nodes;
  let built = [];
  for (const segment of segmentsOf(path)) {
    const node = level.find((entry) => entry.name.toLowerCase() === segment.toLowerCase());
    if (!node)
      break;
    built = [...built, node.name];
    trail.push(node);
    level = node.children;
  }
  return trail;
}
function styleOf(styles, path) {
  if (!styles || typeof styles !== "object")
    return {};
  const value = styles[pathKey(path)];
  return value && typeof value === "object" ? value : {};
}
function setStyle(styles, path, style) {
  const key = pathKey(path);
  const next = { ...styles ?? {} };
  if (!key)
    return next;
  const icon = String(style.icon ?? "").trim().slice(0, 8);
  const color = String(style.color ?? "").trim().slice(0, 32);
  const image = dataImage(style.image);
  const iconImage = dataImage(style.iconImage);
  const rawOpacity = Number(style.opacity);
  const opacity = Number.isFinite(rawOpacity) ? Math.min(FACE_OPACITY_MAX, Math.max(FACE_OPACITY_MIN, rawOpacity)) : DEFAULT_FACE_OPACITY;
  const focusX = fraction(style.focusX, 0.5);
  const focusY = fraction(style.focusY, 0.5);
  const rawZoom = Number(style.zoom);
  const zoom = Number.isFinite(rawZoom) ? Math.min(FACE_ZOOM_MAX, Math.max(FACE_ZOOM_MIN, rawZoom)) : FACE_ZOOM_MIN;
  if (!icon && !color && !image && !iconImage)
    delete next[key];
  else {
    next[key] = {
      ...icon ? { icon } : {},
      ...color ? { color } : {},
      ...image ? { image, opacity, focusX, focusY, zoom } : {},
      ...iconImage ? { iconImage } : {}
    };
  }
  return next;
}
function planRename(characters, from, to) {
  const source = normalizePath(from);
  const target = normalizePath(to);
  if (!source || !target || pathKey(source) === pathKey(target))
    return [];
  if (isInside(target, source))
    return [];
  const out = [];
  for (const character of characters) {
    const current = normalizePath(character.folder);
    const same = pathKey(current) === pathKey(source);
    if (!same && !isInside(current, source))
      continue;
    const tail = same ? [] : segmentsOf(current).slice(segmentsOf(source).length);
    out.push({ id: character.id, from: current, to: joinPath([...segmentsOf(target), ...tail]) });
  }
  return out;
}
function moveStyles(styles, from, to) {
  const source = pathKey(from);
  const target = pathKey(to);
  const next = {};
  for (const [key, value] of Object.entries(styles ?? {})) {
    if (key === source || isInside(key, source)) {
      const tail = segmentsOf(key).slice(segmentsOf(source).length);
      next[joinPath([...segmentsOf(target), ...tail]).toLowerCase()] = value;
    } else {
      next[key] = value;
    }
  }
  return next;
}
var UNSORTED = "Unsorted";
function homeFolder(folder) {
  const clean = normalizePath(folder);
  return clean || UNSORTED;
}
function needsUnsorted(folder) {
  return normalizePath(folder) === "";
}
function sanitizePanelSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const styles = {};
  if (src.styles && typeof src.styles === "object") {
    for (const [key, value] of Object.entries(src.styles)) {
      const record = value ?? {};
      const icon = typeof record.icon === "string" ? record.icon.trim().slice(0, 8) : "";
      const color = typeof record.color === "string" ? record.color.trim().slice(0, 32) : "";
      const image = dataImage(record.image);
      const iconImage = dataImage(record.iconImage);
      const rawOpacity = Number(record.opacity);
      const opacity = Number.isFinite(rawOpacity) ? Math.min(FACE_OPACITY_MAX, Math.max(FACE_OPACITY_MIN, rawOpacity)) : DEFAULT_FACE_OPACITY;
      const rawZoom = Number(record.zoom);
      const zoom = Number.isFinite(rawZoom) ? Math.min(FACE_ZOOM_MAX, Math.max(FACE_ZOOM_MIN, rawZoom)) : FACE_ZOOM_MIN;
      if (key && (icon || color || image || iconImage)) {
        styles[key.toLowerCase()] = {
          ...icon ? { icon } : {},
          ...color ? { color } : {},
          ...image ? { image, opacity, focusX: fraction(record.focusX, 0.5), focusY: fraction(record.focusY, 0.5), zoom } : {},
          ...iconImage ? { iconImage } : {}
        };
      }
    }
  }
  const strings = (value) => Array.isArray(value) ? [...new Set(value.filter((v) => typeof v === "string" && v.trim().length > 0))] : [];
  const assignmentsOf = (value) => {
    const out = {};
    if (!value || typeof value !== "object")
      return out;
    for (const [id, sub] of Object.entries(value)) {
      if (!id || typeof sub !== "string")
        continue;
      const clean = normalizePath(sub);
      if (clean)
        out[id] = clean;
    }
    return out;
  };
  return {
    emptyFolders: strings(src.emptyFolders).map(normalizePath).filter((entry) => Boolean(entry) && pathKey(entry) !== pathKey(UNSORTED)),
    assignments: assignmentsOf(src.assignments),
    styles,
    collapsed: strings(src.collapsed).map((v) => v.toLowerCase()),
    current: typeof src.current === "string" ? normalizePath(src.current) : "",
    favourites: strings(src.favourites),
    showAvatars: typeof src.showAvatars === "boolean" ? src.showAvatars : DEFAULT_PANEL_SETTINGS.showAvatars
  };
}

// src/prefs.ts
var SORT_FIELDS = ["name", "recent", "folder", "most_chats"];
var VIEW_MODES = ["grid", "compact", "list"];
var SEARCH_SCOPES = ["metadata", "name", "all"];
var DEFAULT_PREFS = {
  view: "grid",
  sort: "name",
  direction: "asc",
  columns: 0,
  cardSize: 108,
  showNames: true,
  showTagsOnCard: true,
  showAvatars: true,
  searchScope: "metadata",
  showPath: false,
  perPage: 200,
  folderScale: 1,
  folderAreaHeight: 260,
  freezeWhileResizing: true
};
var CARD_SIZE_MIN = 72;
var CARD_SIZE_MAX = 220;
var FOLDER_SCALE_MIN = 0.9;
var FOLDER_SCALE_MAX = 3;
var FOLDER_AREA_MIN = 80;
var FOLDER_AREA_MAX = 900;
function clampFolderArea(value) {
  const n = Number(value);
  if (!Number.isFinite(n))
    return DEFAULT_PREFS.folderAreaHeight;
  return Math.round(Math.min(FOLDER_AREA_MAX, Math.max(FOLDER_AREA_MIN, n)));
}
function clampScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n))
    return DEFAULT_PREFS.folderScale;
  return Math.round(Math.min(FOLDER_SCALE_MAX, Math.max(FOLDER_SCALE_MIN, n)) * 10) / 10;
}
function sanitizePrefs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const oneOf = (value, allowed, fallback) => typeof value === "string" && allowed.includes(value) ? value : fallback;
  const num = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  };
  return {
    view: oneOf(src.view, VIEW_MODES, DEFAULT_PREFS.view),
    sort: oneOf(src.sort, SORT_FIELDS, DEFAULT_PREFS.sort),
    direction: src.direction === "desc" ? "desc" : "asc",
    columns: num(src.columns, 0, 6, DEFAULT_PREFS.columns),
    cardSize: num(src.cardSize, CARD_SIZE_MIN, CARD_SIZE_MAX, DEFAULT_PREFS.cardSize),
    showNames: typeof src.showNames === "boolean" ? src.showNames : DEFAULT_PREFS.showNames,
    showTagsOnCard: typeof src.showTagsOnCard === "boolean" ? src.showTagsOnCard : DEFAULT_PREFS.showTagsOnCard,
    showAvatars: typeof src.showAvatars === "boolean" ? src.showAvatars : DEFAULT_PREFS.showAvatars,
    searchScope: oneOf(src.searchScope, SEARCH_SCOPES, DEFAULT_PREFS.searchScope),
    showPath: typeof src.showPath === "boolean" ? src.showPath : DEFAULT_PREFS.showPath,
    perPage: num(src.perPage, 24, 500, DEFAULT_PREFS.perPage),
    folderScale: clampScale(src.folderScale),
    folderAreaHeight: clampFolderArea(src.folderAreaHeight),
    freezeWhileResizing: typeof src.freezeWhileResizing === "boolean" ? src.freezeWhileResizing : DEFAULT_PREFS.freezeWhileResizing
  };
}
function foldText(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function matches(character, filter) {
  if (filter.favouritesOnly && !filter.favourites.has(character.id))
    return false;
  if (filter.folder) {
    const same = pathKey(character.folder) === pathKey(filter.folder);
    const inside = !filter.exactFolder && isInside(character.folder, filter.folder);
    if (!same && !inside)
      return false;
  }
  if (filter.includeTags.length) {
    const tags = new Set(character.tags.map(foldText));
    if (!filter.includeTags.every((tag) => tags.has(foldText(tag))))
      return false;
  }
  if (filter.excludeTags.length) {
    const tags = new Set(character.tags.map(foldText));
    if (filter.excludeTags.some((tag) => tags.has(foldText(tag))))
      return false;
  }
  const query = foldText(filter.query).trim();
  if (!query)
    return true;
  const words = query.split(/\s+/).filter(Boolean);
  const haystack = filter.scope === "name" ? foldText(character.name) : filter.scope === "metadata" ? foldText(`${character.name} ${character.creator} ${character.folder} ${character.tags.join(" ")}`) : foldText(`${character.name} ${character.creator} ${character.folder} ${character.tags.join(" ")} ${character.id}`);
  return words.every((word) => haystack.includes(word));
}
var collator2 = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
function sortList(items, prefs) {
  const dir = prefs.direction === "desc" ? -1 : 1;
  const sorted = [...items];
  sorted.sort((a, b) => {
    let result = 0;
    if (prefs.sort === "recent")
      result = (a.updatedAt || 0) - (b.updatedAt || 0);
    else if (prefs.sort === "folder") {
      result = collator2.compare(normalizePath(a.folder), normalizePath(b.folder)) || collator2.compare(a.name, b.name);
    } else
      result = collator2.compare(a.name, b.name);
    if (result === 0 && prefs.sort !== "name")
      result = collator2.compare(a.name, b.name);
    return result * dir;
  });
  return sorted;
}
function tagIndex(characters) {
  const seen = new Map;
  for (const character of characters) {
    for (const tag of character.tags) {
      const key = foldText(tag);
      if (!key)
        continue;
      const entry = seen.get(key);
      if (entry)
        entry.count += 1;
      else
        seen.set(key, { tag, count: 1 });
    }
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || collator2.compare(a.tag, b.tag));
}
function cycleTag(tag, include, exclude) {
  const key = foldText(tag);
  const isIn = include.some((entry) => foldText(entry) === key);
  const isOut = exclude.some((entry) => foldText(entry) === key);
  if (!isIn && !isOut)
    return { include: [...include, tag], exclude };
  if (isIn) {
    return {
      include: include.filter((entry) => foldText(entry) !== key),
      exclude: [...exclude, tag]
    };
  }
  return {
    include,
    exclude: exclude.filter((entry) => foldText(entry) !== key)
  };
}
function gridTemplate(prefs) {
  if (prefs.columns > 0)
    return `repeat(${prefs.columns}, minmax(0, 1fr))`;
  return `repeat(auto-fill, minmax(${prefs.cardSize}px, 1fr))`;
}

// src/api.ts
var API = "/api/v1";
async function request(path, init = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    headers: { "content-type": "application/json", ...init.headers ?? {} },
    ...init
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body?.error)
        detail = body.error;
    } catch {}
    throw new Error(detail);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
function avatarOf(record) {
  const direct = record.avatar_url;
  if (typeof direct === "string" && direct.trim())
    return direct;
  const imageId = record.image_id;
  if (typeof imageId === "string" && imageId.trim())
    return `${API}/images/${imageId}`;
  const id = record.id;
  if (typeof id === "string" && id)
    return `${API}/characters/${id}/avatar`;
  return null;
}
async function listCharacters(signal) {
  const pageSize = 200;
  const out = [];
  for (let page = 0;page < 60; page++) {
    const batch = await request(`/characters?limit=${pageSize}&offset=${out.length}`, signal ? { signal } : {});
    const data = batch?.data ?? [];
    for (const record of data) {
      const id = typeof record.id === "string" ? record.id : "";
      if (!id)
        continue;
      out.push({
        id,
        name: typeof record.name === "string" && record.name.trim() ? record.name : "(unnamed)",
        folder: typeof record.folder === "string" ? record.folder : "",
        tags: Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === "string") : [],
        avatar: avatarOf(record),
        creator: typeof record.creator === "string" ? record.creator : "",
        updatedAt: typeof record.updated_at === "number" ? record.updated_at : 0
      });
    }
    if (data.length < pageSize)
      break;
  }
  return out;
}
async function listFolders() {
  try {
    const row = await request("/settings/characterFolders");
    const value = row?.value;
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}
function createFolder(path) {
  return Promise.resolve(String(path ?? "").trim().length > 0);
}
async function dropFoldersFromHost(paths) {
  const drop = new Set(paths.map((entry) => String(entry).toLowerCase()).filter(Boolean));
  if (!drop.size)
    return 0;
  const existing = await listFolders();
  const next = existing.filter((entry) => !drop.has(entry.toLowerCase()));
  const removed = existing.length - next.length;
  if (!removed)
    return 0;
  await request("/settings/characterFolders", { method: "PUT", body: JSON.stringify({ value: next }) });
  window.dispatchEvent(new CustomEvent("lumiverse:folders-updated", {
    detail: { settingsKey: "characterFolders", folders: next }
  }));
  return removed;
}
async function setCharacterFolder(id, folder) {
  const clean = String(folder ?? "").trim();
  try {
    await request(`/characters/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ folder: clean })
    });
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) };
  }
  try {
    const after = await request(`/characters/${encodeURIComponent(id)}`);
    const landed = typeof after?.folder === "string" ? after.folder : null;
    if (landed !== null && landed.trim() !== clean)
      return { ok: false, reason: `the folder stayed "${landed}"` };
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
async function setManyFolders(ids, folder, onProgress) {
  const failed = [];
  let moved = 0;
  for (let i = 0;i < ids.length; i++) {
    const result = await setCharacterFolder(ids[i], folder);
    if (result.ok)
      moved += 1;
    else
      failed.push({ id: ids[i], reason: result.reason ?? "unknown error" });
    onProgress?.(i + 1, ids.length);
  }
  return { ok: failed.length === 0, moved, failed };
}
async function uploadCharacterAvatar(characterId, blob, filename) {
  const form = new FormData;
  form.append("avatar", blob, filename);
  const response = await fetch(`${API}/characters/${encodeURIComponent(characterId)}/avatar`, {
    method: "POST",
    credentials: "include",
    body: form
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body?.error)
        detail = body.error;
    } catch {}
    throw new Error(detail);
  }
  return true;
}
async function listFavourites() {
  try {
    const row = await request("/settings/favorites");
    return Array.isArray(row?.value) ? row.value.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
async function setFavourite(id, favourite) {
  const current = await listFavourites();
  const has = current.includes(id);
  if (has === favourite)
    return favourite;
  const next = favourite ? [...current, id] : current.filter((entry) => entry !== id);
  await request("/settings/favorites", { method: "PUT", body: JSON.stringify({ value: next }) });
  return favourite;
}
async function fileUnsorted(characters, onProgress) {
  const loose = characters.filter((character) => needsUnsorted(character.folder));
  if (!loose.length)
    return { ok: true, moved: 0, failed: [] };
  try {
    await createFolder(UNSORTED);
  } catch {}
  return setManyFolders(loose.map((character) => character.id), UNSORTED, onProgress);
}
async function listChats(characterId, signal) {
  try {
    const page = await request(`/chats?characterId=${encodeURIComponent(characterId)}&limit=50`, signal ? { signal } : {});
    return (page?.data ?? []).map((row) => ({
      id: typeof row.id === "string" ? row.id : "",
      name: typeof row.name === "string" ? row.name : "",
      updatedAt: typeof row.updated_at === "number" ? row.updated_at : 0
    })).filter((chat) => chat.id).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}
async function openCharacterChat(characterId) {
  let chatId = "";
  try {
    const chats = await listChats(characterId);
    chatId = chats[0]?.id ?? "";
    if (!chatId) {
      const created = await request("/chats", {
        method: "POST",
        body: JSON.stringify({ character_id: characterId })
      });
      chatId = typeof created?.id === "string" ? created.id : "";
    }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) };
  }
  if (!chatId)
    return { ok: false, reason: "the host returned no chat for this character" };
  navigateToChat(chatId);
  return { ok: true };
}
function navigateToChat(chatId) {
  const target = `/chat/${chatId}`;
  if (location.pathname === target)
    return;
  try {
    history.pushState({}, "", target);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  } catch {
    location.assign(target);
    return;
  }
  window.setTimeout(() => {
    if (location.pathname !== target)
      location.assign(target);
  }, 1200);
}

// src/panel.ts
function mountPanel(saveSettings, savePrefs, initial) {
  const state = {
    settings: sanitizePanelSettings(initial.settings),
    prefs: sanitizePrefs(initial.prefs),
    characters: [],
    cards: [],
    folders: [],
    favourites: new Set,
    chats: new Map,
    loading: false,
    busy: "",
    error: "",
    notice: "",
    query: "",
    includeTags: [],
    excludeTags: [],
    favouritesOnly: false,
    selection: new Set,
    batch: false,
    folder: "",
    page: 0,
    showSettings: false,
    tagMenuOpen: false
  };
  const root = document.createElement("div");
  root.className = "icm";
  let disposed = false;
  const timers = [];
  let visibleCache = { key: "", list: [] };
  let filing = false;
  let frozen = false;
  let frozenWidth = "";
  let filedOnce = false;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls)
      node.className = cls;
    if (text !== undefined)
      node.textContent = text;
    return node;
  };
  const button = (label, cls = "icm-btn") => {
    const node = el("button", cls, label);
    node.type = "button";
    return node;
  };
  const icon = (path, size = 14) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const d of path.split("|")) {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  };
  const NAME_LIKE = /^[^,<>{}\[\]|]{1,40}$/;
  const ICONS = {
    search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3",
    folder: "M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    plus: "M12 5v14|M5 12h14",
    refresh: "M21 12a9 9 0 1 1-3-6.7|M21 3v6h-6",
    grid: "M3 3h7v7H3z|M14 3h7v7h-7z|M3 14h7v7H3z|M14 14h7v7h-7z",
    compact: "M3 3h4v4H3z|M9 3h4v4H9z|M15 3h4v4h-4z|M21 3h0|M3 9h4v4H3z|M9 9h4v4H9z|M15 9h4v4h-4z|M3 15h4v4H3z|M9 15h4v4H9z|M15 15h4v4h-4z",
    list: "M8 6h13|M8 12h13|M8 18h13|M3 6h.01|M3 12h.01|M3 18h.01",
    sort: "M3 6h18|M7 12h10|M11 18h2",
    star: "M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z",
    gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.4-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 1.1 1.6 1.7 1.7 0 0 0 1.9-.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.4 1.9V11a2 2 0 1 1 0 4z",
    batch: "M9 11l3 3L22 4|M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
    chevron: "M9 18l6-6-6-6",
    up: "M18 15l-6-6-6 6",
    down: "M6 9l6 6 6-6",
    tag: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0l-7.2-7.2A2 2 0 0 1 3 12V5a2 2 0 0 1 2-2h7a2 2 0 0 1 1.4.6l7.2 7.2a2 2 0 0 1 0 2.6z|M7 7h.01",
    trash: "M3 6h18|M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2|M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14",
    pencil: "M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
    palette: "M12 21a9 9 0 1 1 0-18c5 0 9 3.6 9 8 0 2.5-2 4-4 4h-1a2 2 0 0 0-1 3.7A2 2 0 0 1 12 21z",
    move: "M5 9l-3 3 3 3|M9 5l3-3 3 3|M15 19l-3 3-3-3|M19 9l3 3-3 3|M2 12h20|M12 2v20",
    chat: "M21 11.5a8.4 8.4 0 0 1-9 8.5 9 9 0 0 1-4-1L3 21l1.9-5a8.4 8.4 0 0 1-.9-3.5 8.4 8.4 0 0 1 9-8.5 8.4 8.4 0 0 1 8 7.5z",
    close: "M18 6L6 18|M6 6l12 12",
    freeze: "M12 3v18|M8 7l8 4|M8 17l8-4|M4 4l3 3|M20 4l-3 3"
  };
  async function reload() {
    state.loading = true;
    state.error = "";
    paint();
    try {
      const [characters, folders, favourites] = await Promise.all([listCharacters(), listFolders(), listFavourites()]);
      state.characters = characters;
      state.cards = materialise(characters);
      state.folders = folders;
      state.favourites = new Set(favourites);
      state.page = 0;
    } catch (error) {
      state.error = `Could not read your library: ${String(error?.message ?? error)}`;
    } finally {
      state.loading = false;
      paint();
    }
    loadChats();
    if (!filedOnce) {
      filedOnce = true;
      unpolluteHostFolders().then(() => rescueOrphans());
      fileLooseCharacters();
    }
  }
  async function unpolluteHostFolders() {
    const nested = state.folders.filter((entry) => entry.includes("/"));
    if (!nested.length)
      return;
    try {
      const removed = await dropFoldersFromHost(nested);
      if (removed) {
        state.folders = state.folders.filter((entry) => !entry.includes("/"));
        paint();
      }
    } catch {}
  }
  async function rescueOrphans() {
    const host = new Set(state.folders.filter((entry) => !entry.includes("/")).map((entry) => pathKey(entry)));
    if (!host.size)
      return;
    const stranded = new Map;
    for (const character of state.characters) {
      const folder = normalizePath(String(character.folder ?? ""));
      if (!folder || !folder.includes("/"))
        continue;
      const segments = segmentsOf(folder);
      let cut = 0;
      for (let at = segments.length;at > 0; at--) {
        if (host.has(pathKey(segments.slice(0, at).join("/")))) {
          cut = at;
          break;
        }
      }
      if (!cut || cut === segments.length)
        continue;
      const target = segments.slice(0, cut).join("/");
      const sub = segments.slice(cut).join("/");
      const key = `${pathKey(target)}|${pathKey(sub)}`;
      const entry = stranded.get(key) ?? { host: target, sub, ids: [] };
      entry.ids.push(character.id);
      stranded.set(key, entry);
    }
    if (!stranded.size)
      return;
    const total = [...stranded.values()].reduce((sum, entry) => sum + entry.ids.length, 0);
    try {
      for (const entry of stranded.values()) {
        await setManyFolders(entry.ids, entry.host);
        assign(entry.ids, entry.sub);
      }
      state.notice = `Moved ${total} character(s) back into their real Lumiverse folder, keeping the nested placement in this panel.`;
      await reload();
    } catch (error) {
      state.error = `Could not move stranded characters back: ${String(error?.message ?? error)}`;
      paint();
    }
  }
  async function loadChats() {
    const wanted = state.characters.map((character) => character.id).filter((id) => !state.chats.has(id));
    if (!wanted.length)
      return;
    const queue = [...wanted];
    const worker = async () => {
      for (;; ) {
        const id = queue.shift();
        if (!id || disposed)
          return;
        const chats = await listChats(id);
        state.chats.set(id, {
          count: chats.length,
          last: chats[0]?.updatedAt ?? 0,
          name: chats[0]?.name ?? ""
        });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (!disposed)
      paint();
  }
  function materialise(characters) {
    const map = state.settings.assignments;
    return characters.map((character) => {
      const base = normalizePath(String(character.folder ?? ""));
      const sub = String(map[character.id] ?? "").trim();
      if (!sub)
        return { ...character, folder: base };
      return { ...character, folder: normalizePath([base, sub].filter(Boolean).join("/")) };
    });
  }
  function assign(ids, sub) {
    const map = { ...state.settings.assignments };
    for (const id of ids) {
      if (sub)
        map[id] = sub;
      else
        delete map[id];
    }
    state.settings.assignments = map;
    saveSettings({ assignments: map });
  }
  function tree() {
    const counts = new Map;
    for (const character of state.cards) {
      const folder = homeFolder(character.folder);
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    const empty = state.settings.emptyFolders.filter((path) => !counts.has(normalizePath(path)) && pathKey(path) !== pathKey(UNSORTED));
    return buildTree(counts, empty);
  }
  async function fileLooseCharacters() {
    if (filing)
      return;
    const loose = state.characters.filter((character) => needsUnsorted(character.folder));
    if (!loose.length)
      return;
    filing = true;
    state.busy = `Filing ${loose.length} unfiled character(s) into ${UNSORTED}…`;
    const line = root.querySelector(".icm-busy");
    if (line)
      line.textContent = state.busy;
    else
      paint();
    try {
      const result = await fileUnsorted(loose, (done) => {
        const node = root.querySelector(".icm-busy");
        const text = `Filing ${done} / ${loose.length} into ${UNSORTED}…`;
        if (node)
          node.textContent = text;
      });
      if (result.moved)
        state.notice = `Filed ${result.moved} character(s) into ${UNSORTED}.`;
      await reload();
    } catch (error) {
      state.error = `Could not file unfiled characters: ${String(error?.message ?? error)}`;
    } finally {
      filing = false;
      state.busy = "";
      paint();
    }
  }
  function visible() {
    const signature = JSON.stringify([
      state.query,
      state.prefs.searchScope,
      state.folder,
      state.includeTags,
      state.excludeTags,
      state.favouritesOnly,
      state.prefs.sort,
      state.prefs.direction,
      state.characters.length,
      state.chats.size,
      [...state.favourites].length
    ]);
    if (signature === visibleCache.key)
      return visibleCache.list;
    const searching = Boolean(state.query.trim());
    const filter = {
      query: state.query,
      scope: state.prefs.searchScope,
      folder: searching ? "" : state.folder === null ? "" : state.folder,
      exactFolder: true,
      includeTags: state.includeTags,
      excludeTags: state.excludeTags,
      favouritesOnly: state.favouritesOnly,
      favourites: state.favourites
    };
    const list = state.cards.filter((character) => matches(character, filter));
    let sorted;
    if (state.prefs.sort === "most_chats") {
      const dir = state.prefs.direction === "desc" ? -1 : 1;
      sorted = [...list].sort((a, b) => {
        const diff = (state.chats.get(a.id)?.count ?? 0) - (state.chats.get(b.id)?.count ?? 0);
        return diff !== 0 ? diff * dir : a.name.localeCompare(b.name);
      });
    } else {
      sorted = sortList(list, { sort: state.prefs.sort, direction: state.prefs.direction });
    }
    visibleCache = { key: signature, list: sorted };
    return sorted;
  }
  function paint() {
    if (disposed)
      return;
    const focused = document.activeElement;
    const focusKey = focused instanceof HTMLElement ? focused.dataset.icmFocus : undefined;
    const caret = focused instanceof HTMLInputElement ? focused.selectionStart : null;
    root.textContent = "";
    if (state.showSettings) {
      paintSettings();
      return;
    }
    paintToolbar();
    paintFolderBar();
    if (state.loading) {
      root.appendChild(el("div", "icm-empty", "Reading your library…"));
      return;
    }
    if (state.error)
      root.appendChild(el("div", "icm-err icm-pad", state.error));
    paintBody();
    paintBatchBar();
    if (focusKey) {
      const node = root.querySelector(`[data-icm-focus="${focusKey}"]`);
      node?.focus();
      if (node instanceof HTMLInputElement && caret !== null)
        node.setSelectionRange(caret, caret);
    }
  }
  function applyCardSize() {
    const grid = root.querySelector(".icm-grid");
    if (!grid)
      return;
    grid.style.gridTemplateColumns = gridTemplate(state.prefs);
    grid.style.setProperty("--icm-card", `${state.prefs.cardSize}px`);
  }
  function renderLimit() {
    const base = 160;
    const scale = Math.round(3200 / Math.max(1, state.prefs.cardSize));
    return Math.min(state.prefs.perPage, Math.max(48, Math.min(base, scale)));
  }
  function paintToolbar() {
    const bar = el("div", "icm-toolbar");
    const searchWrap = el("div", "icm-searchwrap");
    searchWrap.appendChild(icon(ICONS.search, 14));
    const search = el("input", "icm-search");
    search.type = "search";
    search.placeholder = "Search characters…";
    search.value = state.query;
    search.dataset.icmFocus = "search";
    search.addEventListener("input", () => {
      state.query = search.value;
      if (state.query.trim())
        state.folder = null;
      else if (state.folder === null)
        state.folder = "";
      state.page = 0;
      paint();
    });
    searchWrap.appendChild(search);
    if (state.query) {
      const clear = button("", "icm-iconbtn");
      clear.appendChild(icon(ICONS.close, 12));
      clear.title = "Clear search";
      clear.addEventListener("click", () => {
        state.query = "";
        state.folder = "";
        paint();
      });
      searchWrap.appendChild(clear);
    }
    bar.appendChild(searchWrap);
    const add = button("", "icm-iconbtn");
    add.appendChild(icon(ICONS.plus, 15));
    add.title = "New folder — a / nests it";
    add.addEventListener("click", () => void newFolder());
    bar.appendChild(add);
    const refresh = button("", "icm-iconbtn");
    refresh.appendChild(icon(ICONS.refresh, 14));
    refresh.title = "Reload the library";
    refresh.addEventListener("click", () => void reload());
    bar.appendChild(refresh);
    root.appendChild(bar);
    const tools = el("div", "icm-tools");
    const scope = el("select", "icm-select icm-scope");
    for (const [value, label] of [
      ["metadata", "Names, creators & tags"],
      ["name", "Names only"],
      ["all", "Everything"]
    ]) {
      const option = el("option");
      option.value = value;
      option.textContent = label;
      scope.appendChild(option);
    }
    scope.value = state.prefs.searchScope;
    scope.title = "What the search looks at";
    scope.addEventListener("change", () => {
      state.prefs = { ...state.prefs, searchScope: scope.value };
      savePrefs({ searchScope: state.prefs.searchScope });
      paint();
    });
    tools.appendChild(scope);
    const views = [
      ["grid", "Grid", ICONS.grid],
      ["compact", "Small tiles", ICONS.compact],
      ["list", "List", ICONS.list]
    ];
    const viewGroup = el("div", "icm-seg");
    for (const [mode, title, glyph] of views) {
      const node = button("", `icm-segbtn${state.prefs.view === mode ? " on" : ""}`);
      node.appendChild(icon(glyph, 14));
      node.title = title;
      node.addEventListener("click", () => {
        state.prefs = { ...state.prefs, view: mode };
        savePrefs({ view: mode });
        paint();
      });
      viewGroup.appendChild(node);
    }
    tools.appendChild(viewGroup);
    const direction = button("", "icm-iconbtn");
    direction.appendChild(icon(state.prefs.direction === "asc" ? ICONS.up : ICONS.down, 14));
    direction.title = state.prefs.direction === "asc" ? "Ascending" : "Descending";
    direction.addEventListener("click", () => {
      state.prefs = { ...state.prefs, direction: state.prefs.direction === "asc" ? "desc" : "asc" };
      savePrefs({ direction: state.prefs.direction });
      paint();
    });
    tools.appendChild(direction);
    const sort = el("select", "icm-select");
    for (const [value, label] of [
      ["name", "Name"],
      ["recent", "Last updated"],
      ["folder", "Folder"],
      ["most_chats", "Most chats"]
    ]) {
      const option = el("option");
      option.value = value;
      option.textContent = label;
      sort.appendChild(option);
    }
    sort.value = state.prefs.sort;
    sort.title = "Sort by";
    sort.addEventListener("change", () => {
      state.prefs = { ...state.prefs, sort: sort.value };
      savePrefs({ sort: state.prefs.sort });
      paint();
    });
    tools.appendChild(sort);
    if (state.prefs.view !== "list") {
      const size = el("input", "icm-slider");
      size.type = "range";
      size.min = String(CARD_SIZE_MIN);
      size.max = String(CARD_SIZE_MAX);
      size.step = "4";
      size.value = String(state.prefs.cardSize);
      size.title = `Card size (${state.prefs.cardSize}px)`;
      size.dataset.icmFocus = "size";
      size.addEventListener("input", () => {
        state.prefs = { ...state.prefs, cardSize: Number(size.value), columns: 0 };
        applyCardSize();
        size.title = `Card size (${state.prefs.cardSize}px)`;
      });
      size.addEventListener("change", () => savePrefs({ cardSize: state.prefs.cardSize, columns: 0 }));
      tools.appendChild(size);
    }
    const starFilter = button("", `icm-iconbtn${state.favouritesOnly ? " on" : ""}`);
    starFilter.appendChild(icon(ICONS.star, 14));
    starFilter.title = state.favouritesOnly ? "Showing favourites only" : "Show favourites only";
    starFilter.addEventListener("click", () => {
      state.favouritesOnly = !state.favouritesOnly;
      paint();
    });
    tools.appendChild(starFilter);
    const tagBtn = button("", `icm-iconbtn${state.includeTags.length || state.excludeTags.length ? " on" : ""}`);
    tagBtn.appendChild(icon(ICONS.tag, 14));
    tagBtn.title = "Filter by tag";
    tagBtn.addEventListener("click", () => {
      state.tagMenuOpen = !state.tagMenuOpen;
      paint();
    });
    tools.appendChild(tagBtn);
    const batchBtn = button("", `icm-iconbtn${state.batch ? " on" : ""}`);
    batchBtn.appendChild(icon(ICONS.batch, 14));
    batchBtn.title = state.batch ? "Leave batch select" : "Batch select";
    batchBtn.addEventListener("click", () => {
      state.batch = !state.batch;
      if (!state.batch)
        state.selection.clear();
      paint();
    });
    tools.appendChild(batchBtn);
    const gear = button("", "icm-iconbtn");
    gear.appendChild(icon(ICONS.gear, 14));
    gear.title = "Panel settings";
    gear.addEventListener("click", () => {
      state.showSettings = true;
      paint();
    });
    tools.appendChild(gear);
    const freezeBtn = button("", `icm-iconbtn${state.prefs.freezeWhileResizing ? " on" : ""}`);
    freezeBtn.appendChild(icon(ICONS.freeze, 14));
    freezeBtn.title = state.prefs.freezeWhileResizing ? "Smooth resize is ON — the grid holds still while you drag the sidebar" : "Smooth resize is OFF — the grid resizes live";
    freezeBtn.addEventListener("click", toggleFreeze);
    tools.appendChild(freezeBtn);
    root.appendChild(tools);
    if (state.tagMenuOpen)
      paintTagMenu();
    if (state.includeTags.length || state.excludeTags.length) {
      const chips = el("div", "icm-chips icm-pad");
      for (const tag of state.includeTags)
        chips.appendChild(tagChip(tag, "in"));
      for (const tag of state.excludeTags)
        chips.appendChild(tagChip(tag, "out"));
      const clear = button("Clear", "icm-chipbtn");
      clear.addEventListener("click", () => {
        state.includeTags = [];
        state.excludeTags = [];
        paint();
      });
      chips.appendChild(clear);
      root.appendChild(chips);
    }
  }
  function tagChip(tag, kind) {
    const chip = el("button", `icm-chip ${kind === "in" ? "icm-chip-in" : "icm-chip-out"}`);
    chip.append(el("span", undefined, tag), el("span", "icm-chipx", kind === "in" ? "✓" : "⊘"));
    chip.title = kind === "in" ? "Required — click to exclude" : "Excluded — click to clear";
    chip.addEventListener("click", () => {
      const next = cycleTag(tag, state.includeTags, state.excludeTags);
      state.includeTags = next.include;
      state.excludeTags = next.exclude;
      paint();
    });
    return chip;
  }
  function paintTagMenu() {
    const menu = el("div", "icm-tagmenu");
    const tags = tagIndex(state.cards);
    if (!tags.length) {
      menu.appendChild(el("div", "icm-hint", "No tags in your library."));
      root.appendChild(menu);
      return;
    }
    const scroll = el("div", "icm-tagscroll");
    for (const { tag, count } of tags) {
      const isIn = state.includeTags.some((entry) => foldText(entry) === foldText(tag));
      const isOut = state.excludeTags.some((entry) => foldText(entry) === foldText(tag));
      const row = button("", `icm-tagrow${isIn ? " in" : ""}${isOut ? " out" : ""}`);
      row.append(el("span", "icm-tagname", tag), el("span", "icm-count", String(count)));
      row.addEventListener("click", () => {
        const next = cycleTag(tag, state.includeTags, state.excludeTags);
        state.includeTags = next.include;
        state.excludeTags = next.exclude;
        paint();
      });
      scroll.appendChild(row);
    }
    menu.appendChild(scroll);
    root.appendChild(menu);
  }
  function paintFolderBar() {
    const nodes = tree();
    const here = state.folder;
    const crumbs = el("div", "icm-crumbs icm-pad");
    const all = button("All", "icm-crumb");
    if (here === "" && !state.query)
      all.classList.add("icm-cur");
    all.addEventListener("click", () => {
      state.folder = "";
      state.query = "";
      state.page = 0;
      paint();
    });
    crumbs.appendChild(all);
    if (here) {
      for (const node of trailFor(nodes, here)) {
        crumbs.appendChild(icon(ICONS.chevron, 10));
        const link = button(node.name, "icm-crumb");
        if (pathKey(node.path) === pathKey(here))
          link.classList.add("icm-cur");
        link.addEventListener("click", () => {
          state.folder = node.path;
          state.page = 0;
          paint();
        });
        crumbs.appendChild(link);
      }
    }
    if (state.query) {
      crumbs.appendChild(el("span", "icm-crumbnote", `· ${place()}`));
    }
    root.appendChild(crumbs);
  }
  function place() {
    if (state.query)
      return `results for "${state.query}"`;
    const level = state.folder ? trailFor(tree(), state.folder).map((n) => n.name).join(" / ") : "All folders";
    return level;
  }
  function paintBody() {
    const nodes = tree();
    const here = state.folder;
    const trail = here ? trailFor(nodes, here) : [];
    const children = here === null ? [] : trail.length ? trail[trail.length - 1].children : nodes;
    if (!state.query) {
      const list = el("div", "icm-folderlist icm-pad");
      list.style.maxHeight = `${clampFolderArea(state.prefs.folderAreaHeight)}px`;
      for (const node of children)
        list.appendChild(folderRow(node));
      list.appendChild(newFolderRow());
      root.appendChild(list);
      if (!state.query)
        root.appendChild(folderGrip(list));
    }
    const browsingRoot = !state.query && !here && children.length > 0;
    const list = browsingRoot ? [] : visible();
    if (!list.length) {
      if (!browsingRoot) {
        root.appendChild(el("div", "icm-empty", state.query ? "Nothing matches those filters." : "No characters in this folder yet."));
      }
      if (state.notice)
        root.appendChild(el("div", "icm-hint icm-pad", state.notice));
      return;
    }
    const pageSize = Math.min(state.prefs.perPage, renderLimit());
    const windowed = list.length > pageSize;
    const start = windowed ? state.page * pageSize : 0;
    const slice = list.slice(start, start + pageSize);
    root.appendChild(state.prefs.view === "list" ? listView(slice) : gridView(slice));
    if (windowed)
      root.appendChild(pager(list.length, pageSize));
  }
  function folderGrip(list) {
    const grip = el("div", "icm-fgrip");
    grip.title = "Drag to resize the folder area";
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", "horizontal");
    let startY = 0;
    let startH = 0;
    grip.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      try {
        grip.setPointerCapture(event.pointerId);
      } catch {}
      grip.classList.add("icm-fgripdrag");
      startY = event.clientY;
      startH = list.getBoundingClientRect().height;
    });
    grip.addEventListener("pointermove", (event) => {
      if (!grip.classList.contains("icm-fgripdrag"))
        return;
      const next = clampFolderArea(startH + (event.clientY - startY));
      list.style.maxHeight = `${next}px`;
      state.prefs = { ...state.prefs, folderAreaHeight: next };
    });
    const end = () => {
      if (!grip.classList.contains("icm-fgripdrag"))
        return;
      grip.classList.remove("icm-fgripdrag");
      document.removeEventListener("pointerup", end, true);
      document.removeEventListener("pointercancel", end, true);
      savePrefs({ folderAreaHeight: state.prefs.folderAreaHeight });
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("pointerdown", () => {
      document.addEventListener("pointerup", end, true);
      document.addEventListener("pointercancel", end, true);
    });
    return grip;
  }
  function newFolderRow() {
    const here = state.folder ?? "";
    const row = el("div", "icm-frow icm-fnewrow");
    row.style.setProperty("--icm-fs", String(clampScale(state.prefs.folderScale)));
    const open = button("", "icm-fopen");
    open.appendChild(icon(ICONS.plus, 14));
    const label = here ? "New folder inside this one" : "New folder";
    open.append(el("span", "icm-fname icm-fnewlabel", label));
    open.addEventListener("click", () => void newFolder());
    row.appendChild(open);
    return row;
  }
  function folderRow(node) {
    const style = styleOf(state.settings.styles, node.path);
    const row = el("div", "icm-frow");
    row.style.paddingLeft = `${Math.max(0, node.depth - 1) * 10}px`;
    const scale = clampScale(state.prefs.folderScale);
    row.style.setProperty("--icm-fs", String(scale));
    const open = button("", "icm-fopen");
    if (style.iconImage) {
      const mark = el("img", "icm-ficon");
      mark.src = style.iconImage;
      mark.alt = "";
      mark.loading = "lazy";
      mark.addEventListener("error", () => mark.replaceWith(icon(ICONS.folder, 14)));
      open.appendChild(mark);
    } else {
      open.appendChild(icon(ICONS.folder, 14));
    }
    const name = el("span", "icm-fname", node.name);
    if (style.color)
      name.style.color = style.color;
    if (style.icon && !style.iconImage)
      name.prepend(document.createTextNode(`${style.icon} `));
    const face = style.image ? imageFace(style) : null;
    if (face)
      row.appendChild(face);
    open.append(name, el("span", "icm-count", String(node.total)));
    open.addEventListener("click", () => {
      state.folder = node.path;
      state.query = "";
      state.page = 0;
      paint();
    });
    row.appendChild(open);
    const actions = el("div", "icm-facts");
    const add = button("", "icm-mini");
    add.appendChild(icon(ICONS.palette, 13));
    add.title = "Icon and colour";
    add.addEventListener("click", (event) => {
      event.stopPropagation();
      editFolderStyle(node.path);
    });
    const rename = button("", "icm-mini");
    rename.appendChild(icon(ICONS.pencil, 13));
    rename.title = "Rename or move this branch";
    rename.addEventListener("click", (event) => {
      event.stopPropagation();
      renameFolder(node.path);
    });
    const del = button("", "icm-mini icm-danger");
    del.appendChild(icon(ICONS.trash, 13));
    del.title = "Delete this folder";
    del.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteFolder(node.path);
    });
    actions.append(add, rename, del);
    row.appendChild(actions);
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      showFolderMenu(node.path, event.clientX, event.clientY);
    });
    return row;
  }
  function gridView(characters) {
    const grid = el("div", "icm-grid");
    grid.style.gridTemplateColumns = gridTemplate(state.prefs);
    grid.style.setProperty("--icm-card", `${state.prefs.cardSize}px`);
    for (const character of characters)
      grid.appendChild(card(character));
    return grid;
  }
  function listView(characters) {
    const list = el("div", "icm-list");
    for (const character of characters) {
      const row = el("div", "icm-lrow");
      row.dataset.icmId = character.id;
      if (state.selection.has(character.id))
        row.classList.add("icm-sel");
      if (state.prefs.showAvatars) {
        const thumb = el("div", "icm-lthumb");
        if (character.avatar) {
          const img = el("img");
          img.loading = "lazy";
          img.src = character.avatar;
          img.alt = "";
          img.addEventListener("error", () => img.remove());
          thumb.appendChild(img);
        }
        row.appendChild(thumb);
      }
      const body = el("div", "icm-lbody");
      body.appendChild(el("div", "icm-lname", character.name));
      const meta = el("div", "icm-lmeta");
      const info = state.chats.get(character.id);
      if (character.folder)
        meta.appendChild(el("span", "icm-pill", character.folder));
      if (info?.count)
        meta.appendChild(el("span", "icm-lsub", `${info.count} chat${info.count === 1 ? "" : "s"}`));
      else if (state.prefs.showPath)
        meta.appendChild(el("span", "icm-lsub", character.folder || "no folder"));
      body.appendChild(meta);
      row.appendChild(body);
      row.addEventListener("click", (event) => {
        if (state.batch || event.ctrlKey || event.metaKey || event.shiftKey)
          toggleSelect(character.id);
        else
          openChat(character);
      });
      if (state.favourites.has(character.id))
        row.appendChild(favStar(character, true));
      list.appendChild(row);
    }
    return list;
  }
  function card(character) {
    const node = el("div", `icm-card icm-view-${state.prefs.view}`);
    node.dataset.icmId = character.id;
    if (state.selection.has(character.id))
      node.classList.add("icm-sel");
    const info = state.chats.get(character.id);
    const thumb = el("div", "icm-thumb");
    if (state.prefs.showAvatars && character.avatar) {
      const img = el("img");
      img.loading = "lazy";
      img.src = character.avatar;
      img.alt = character.name;
      img.addEventListener("error", () => img.remove());
      thumb.appendChild(img);
    } else {
      thumb.appendChild(el("span", "icm-initial", character.name.slice(0, 1).toUpperCase()));
    }
    thumb.addEventListener("click", (event) => {
      if (state.batch || event.ctrlKey || event.metaKey || event.shiftKey)
        toggleSelect(character.id);
      else
        openChat(character);
    });
    thumb.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      showCardMenu(character, event.clientX, event.clientY);
    });
    node.appendChild(thumb);
    const tools = el("div", "icm-ctools");
    const pick = button("", "icm-mini");
    pick.appendChild(icon(ICONS.move, 13));
    pick.title = "Move to a folder";
    pick.addEventListener("click", (event) => {
      event.stopPropagation();
      moveCharacters([character.id]);
    });
    const select = button("", "icm-mini");
    select.appendChild(icon(ICONS.batch, 13));
    select.title = "Select";
    select.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!state.batch)
        state.batch = true;
      toggleSelect(character.id);
    });
    tools.append(select, pick);
    thumb.appendChild(tools);
    if (state.batch || state.selection.has(character.id))
      node.appendChild(el("span", "icm-tick", state.selection.has(character.id) ? "✓" : ""));
    if (state.favourites.has(character.id))
      node.appendChild(favStar(character, true));
    else if (!state.batch) {
      const star = favStar(character, false);
      star.classList.add("icm-star-soft");
      node.appendChild(star);
    }
    if (state.prefs.showNames)
      node.appendChild(el("div", "icm-cname", character.name));
    if (state.prefs.showTagsOnCard || state.prefs.showPath) {
      const meta = el("div", "icm-cmeta");
      if (state.prefs.showPath && character.folder)
        meta.appendChild(el("span", "icm-pill", character.folder));
      else if (state.prefs.showTagsOnCard)
        for (const tag of character.tags.slice(0, 2))
          meta.appendChild(el("span", "icm-pill", tag));
      if (info?.count && state.prefs.view === "grid")
        meta.appendChild(el("span", "icm-lsub", `${info.count}\uD83D\uDCAC`));
      node.appendChild(meta);
    }
    return node;
  }
  function favStar(character, on) {
    const star = button("", `icm-star${on ? " on" : ""}`);
    star.appendChild(icon(ICONS.star, 13));
    star.title = on ? "Remove from favourites" : "Add to favourites";
    star.addEventListener("click", async (event) => {
      event.stopPropagation();
      const next = !state.favourites.has(character.id);
      if (next)
        state.favourites.add(character.id);
      else
        state.favourites.delete(character.id);
      paint();
      try {
        await setFavourite(character.id, next);
      } catch (error) {
        state.error = `Favourite not saved: ${String(error?.message ?? error)}`;
        paint();
      }
    });
    return star;
  }
  function pager(total, pageSize = state.prefs.perPage) {
    const bar = el("div", "icm-pager");
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const prev = button("‹", "icm-btn");
    prev.disabled = state.page === 0;
    prev.addEventListener("click", () => {
      state.page = Math.max(0, state.page - 1);
      paint();
    });
    const next = button("›", "icm-btn");
    next.disabled = state.page >= pages - 1;
    next.addEventListener("click", () => {
      state.page = Math.min(pages - 1, state.page + 1);
      paint();
    });
    bar.append(prev, el("span", "icm-hint", `${state.page + 1} / ${pages} · ${total} total`), next);
    return bar;
  }
  function paintBatchBar() {
    if (!state.batch)
      return;
    const bar = el("div", "icm-batchbar");
    const count = state.selection.size;
    bar.appendChild(el("span", "icm-batchcount", count ? `${count} selected` : "Tap characters to select"));
    const all = button("Select all", "icm-btn");
    all.addEventListener("click", () => {
      for (const character of visible())
        state.selection.add(character.id);
      applySelectionToDom();
    });
    bar.appendChild(all);
    const none = button("Clear", "icm-btn");
    none.dataset.icmClear = "1";
    none.disabled = !count;
    none.addEventListener("click", () => {
      state.selection.clear();
      applySelectionToDom();
    });
    bar.appendChild(none);
    const move = button("Move…", "icm-btn icm-primary");
    move.dataset.icmMove = "1";
    move.disabled = !count;
    move.addEventListener("click", () => moveCharacters([...state.selection]));
    bar.appendChild(move);
    const done = button("Done", "icm-btn");
    done.addEventListener("click", () => {
      state.batch = false;
      state.selection.clear();
      paint();
    });
    bar.appendChild(done);
    const keyed = button("Make transparent…", "icm-btn");
    keyed.title = "Remove a flat white backdrop from the chosen avatars";
    keyed.disabled = !count;
    keyed.addEventListener("click", () => void keySelectedAvatars([...state.selection]));
    bar.appendChild(keyed);
    root.appendChild(bar);
  }
  async function keySelectedAvatars(ids) {
    const targets = state.cards.filter((card) => ids.includes(card.id) && card.avatar);
    if (!targets.length) {
      state.error = "None of the selected characters has an avatar to edit.";
      paint();
      return;
    }
    let changed = 0;
    const skipped = [];
    for (const card of targets) {
      try {
        const response = await fetch(card.avatar ?? "", { credentials: "include" });
        if (!response.ok)
          throw new Error(`${response.status}`);
        const bitmap = await createImageBitmap(await response.blob());
        const surface = document.createElement("canvas");
        surface.width = bitmap.width;
        surface.height = bitmap.height;
        surface.getContext("2d")?.drawImage(bitmap, 0, 0);
        const keyedUrl = keyOutBackdropFromCanvas(surface);
        if (!keyedUrl) {
          skipped.push(card.name);
          continue;
        }
        const blob = await (await fetch(keyedUrl)).blob();
        await uploadCharacterAvatar(card.id, blob, `avatar-${card.id}.png`);
        changed += 1;
      } catch (err) {
        skipped.push(`${card.name} (${String(err?.message ?? err)})`);
      }
    }
    state.error = changed ? `Made ${changed} avatar${changed === 1 ? "" : "s"} transparent${skipped.length ? `; skipped ${skipped.join(", ")}` : ""}.` : `Nothing to key: no flat white backdrop found${skipped.length ? ` (${skipped.join(", ")})` : ""}.`;
    await reload();
    paint();
  }
  function keyOutBackdropFromCanvas(surface, tolerance = 18) {
    const ctx = surface.getContext("2d", { willReadFrequently: true });
    if (!ctx)
      return null;
    const width = surface.width;
    const height = surface.height;
    const frame = ctx.getImageData(0, 0, width, height);
    const data = frame.data;
    for (let i = 3;i < data.length; i += 4)
      if (data[i] < 250)
        return null;
    const at = (x, y) => (y * width + x) * 4;
    const isWhite = (i) => data[i] >= 255 - tolerance && data[i + 1] >= 255 - tolerance && data[i + 2] >= 255 - tolerance;
    const stack = [];
    for (let x = 0;x < width; x++) {
      for (const y of [0, height - 1])
        if (isWhite(at(x, y)))
          stack.push(x, y);
    }
    for (let y = 0;y < height; y++) {
      for (const x of [0, width - 1])
        if (isWhite(at(x, y)))
          stack.push(x, y);
    }
    if (!stack.length)
      return null;
    const seen = new Uint8Array(width * height);
    let cleared = 0;
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      if (x < 0 || y < 0 || x >= width || y >= height)
        continue;
      const flat = y * width + x;
      if (seen[flat])
        continue;
      seen[flat] = 1;
      const i = at(x, y);
      if (!isWhite(i))
        continue;
      data[i + 3] = 0;
      cleared += 1;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    if (cleared < width * height * 0.05)
      return null;
    ctx.putImageData(frame, 0, 0);
    return surface.toDataURL("image/png");
  }
  const SCROLLERS = ".icm-grid, .icm-list, .icm-folderlist, .icm-settings";
  function paintKeepingScroll() {
    const before = new Map;
    for (const node of root.querySelectorAll(SCROLLERS))
      before.set(node, node.scrollTop);
    paint();
    const restore = () => {
      for (const node of root.querySelectorAll(SCROLLERS)) {
        const was = before.get(node);
        if (was)
          node.scrollTop = was;
      }
    };
    requestAnimationFrame(() => {
      restore();
      requestAnimationFrame(restore);
    });
  }
  function applySelectionToDom() {
    for (const node of root.querySelectorAll(".icm-card, .icm-lrow")) {
      const id = node.dataset.icmId;
      if (!id)
        continue;
      const on = state.selection.has(id);
      node.classList.toggle("icm-sel", on);
      const tick = node.querySelector(".icm-tick");
      if (tick)
        tick.textContent = on ? "V" : "";
    }
    const count = state.selection.size;
    const label = root.querySelector(".icm-batchcount");
    if (label)
      label.textContent = count ? `${count} selected` : "Tap characters to select";
    const clear = root.querySelector("[data-icm-clear]");
    if (clear)
      clear.disabled = !count;
    const move = root.querySelector("[data-icm-move]");
    if (move)
      move.disabled = !count;
  }
  function toggleSelect(id) {
    if (state.selection.has(id))
      state.selection.delete(id);
    else
      state.selection.add(id);
    applySelectionToDom();
  }
  function askText(options) {
    return new Promise((resolve) => {
      const back = el("div", "icm-modalback");
      const box = el("div", "icm-modal icm-modal-sm");
      box.appendChild(el("div", "icm-mtitle", options.title));
      if (options.hint)
        box.appendChild(el("div", "icm-hint", options.hint));
      const input = el("input", "icm-search");
      input.value = options.value ?? "";
      input.placeholder = options.placeholder ?? "";
      box.appendChild(input);
      let tick = null;
      if (options.checkbox) {
        const label = el("label", "icm-mcheck");
        tick = el("input");
        tick.type = "checkbox";
        tick.checked = options.checkboxOn ?? true;
        label.append(tick, el("span", undefined, options.checkbox));
        box.appendChild(label);
      }
      if (options.suggestions?.length) {
        const row = el("div", "icm-suggest");
        for (const suggestion of options.suggestions.slice(0, 12)) {
          const leaf = suggestion.split("/").filter(Boolean).pop() ?? suggestion;
          const chip = button(leaf, "icm-chip");
          chip.title = suggestion;
          chip.addEventListener("click", () => {
            input.value = suggestion;
            input.focus();
          });
          row.appendChild(chip);
        }
        box.appendChild(row);
      }
      const foot = el("div", "icm-mfoot");
      const ok = button(options.confirm ?? "Create", "icm-btn icm-primary");
      const done = (value) => {
        back.remove();
        resolve(value === null ? null : { value, checked: tick ? tick.checked : false });
      };
      ok.addEventListener("click", () => done(input.value));
      foot.appendChild(ok);
      const cancel = button("Cancel", "icm-btn");
      cancel.addEventListener("click", () => done(null));
      foot.appendChild(cancel);
      box.appendChild(foot);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          done(input.value);
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          done(null);
        }
      });
      back.appendChild(box);
      back.addEventListener("click", (event) => {
        if (event.target === back)
          done(null);
      });
      document.body.appendChild(back);
      input.focus();
      input.select();
    });
  }
  function askConfirm(message, confirmLabel = "Delete", danger = true) {
    return new Promise((resolve) => {
      const back = el("div", "icm-modalback");
      const box = el("div", "icm-modal icm-modal-sm");
      const text = el("div", "icm-mtext", message);
      box.appendChild(text);
      const foot = el("div", "icm-mfoot");
      const ok = button(confirmLabel, `icm-btn ${danger ? "icm-danger-solid" : "icm-primary"}`);
      const done = (value) => {
        back.remove();
        resolve(value);
      };
      ok.addEventListener("click", () => done(true));
      foot.appendChild(ok);
      const cancel = button("Cancel", "icm-btn");
      cancel.addEventListener("click", () => done(false));
      foot.appendChild(cancel);
      box.appendChild(foot);
      back.appendChild(box);
      back.addEventListener("click", (event) => {
        if (event.target === back)
          done(false);
      });
      const onKey = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          document.removeEventListener("keydown", onKey, true);
          done(false);
        }
      };
      document.addEventListener("keydown", onKey, true);
      document.body.appendChild(back);
      ok.focus();
    });
  }
  function closeMenus() {
    for (const node of document.querySelectorAll(".icm-menu"))
      node.remove();
  }
  function menu(items, x, y) {
    closeMenus();
    const box = el("div", "icm-menu");
    for (const item of items) {
      const row = button("", `icm-menuitem${item.danger ? " icm-danger" : ""}`);
      if (item.icon)
        row.appendChild(icon(item.icon, 13));
      row.appendChild(el("span", undefined, item.label));
      row.addEventListener("click", () => {
        box.remove();
        item.run();
      });
      box.appendChild(row);
    }
    document.body.appendChild(box);
    const rect = box.getBoundingClientRect();
    box.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`;
    box.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`;
    const dismiss = (event) => {
      if (!box.contains(event.target)) {
        box.remove();
        document.removeEventListener("mousedown", dismiss, true);
      }
    };
    setTimeout(() => document.addEventListener("mousedown", dismiss, true), 0);
  }
  function showCardMenu(character, x, y) {
    menu([
      { label: "Open chat", icon: ICONS.chat, run: () => void openChat(character) },
      { label: "Move to folder…", icon: ICONS.move, run: () => moveCharacters([character.id]) },
      {
        label: state.favourites.has(character.id) ? "Remove from favourites" : "Add to favourites",
        icon: ICONS.star,
        run: () => {
          const next = !state.favourites.has(character.id);
          if (next)
            state.favourites.add(character.id);
          else
            state.favourites.delete(character.id);
          paint();
          setFavourite(character.id, next);
        }
      },
      {
        label: state.selection.has(character.id) ? "Deselect" : "Select",
        icon: ICONS.batch,
        run: () => {
          if (!state.batch)
            state.batch = true;
          toggleSelect(character.id);
        }
      }
    ], x, y);
  }
  function showFolderMenu(path, x, y) {
    menu([
      { label: "Open", icon: ICONS.folder, run: () => {
        state.folder = path;
        paint();
      } },
      {
        label: "Select characters in here",
        icon: ICONS.batch,
        run: () => {
          state.batch = true;
          state.folder = path;
          for (const character of state.cards) {
            if (pathKey(character.folder) === pathKey(path) || isInside(character.folder, path)) {
              state.selection.add(character.id);
            }
          }
          paint();
        }
      },
      { label: "Icon and colour…", icon: ICONS.palette, run: () => void editFolderStyle(path) },
      { label: "Rename or move…", icon: ICONS.pencil, run: () => void renameFolder(path) },
      { label: "Delete folder", icon: ICONS.trash, danger: true, run: () => void deleteFolder(path) }
    ], x, y);
  }
  function paintSettings() {
    const head = el("div", "icm-settingshead");
    const back = button("", "icm-iconbtn");
    back.appendChild(icon(ICONS.chevron, 14));
    back.style.transform = "rotate(180deg)";
    back.title = "Back";
    back.addEventListener("click", () => {
      state.showSettings = false;
      paint();
    });
    head.append(back, el("b", undefined, "Panel settings"));
    root.appendChild(head);
    const body = el("div", "icm-settings");
    const group = (title, ...rows) => {
      const box = el("div", "icm-setgroup");
      box.appendChild(el("div", "icm-setlabel", title));
      for (const row of rows)
        box.appendChild(row);
      body.appendChild(box);
    };
    const toggle = (label, hint, checked, commit) => {
      const row = el("label", "icm-setrow");
      const text = el("div", "icm-settext");
      text.append(el("span", undefined, label), el("span", "icm-hint", hint));
      row.appendChild(text);
      const box = el("input");
      box.type = "checkbox";
      box.checked = checked;
      box.addEventListener("change", () => commit(box.checked));
      row.appendChild(box);
      return row;
    };
    const choice = (label, hint, value, options, commit) => {
      const row = el("label", "icm-setrow");
      const text = el("div", "icm-settext");
      text.append(el("span", undefined, label), el("span", "icm-hint", hint));
      row.appendChild(text);
      const select = el("select", "icm-select");
      for (const [optionValue, optionLabel] of options) {
        const option = el("option");
        option.value = optionValue;
        option.textContent = optionLabel;
        select.appendChild(option);
      }
      select.value = value;
      select.addEventListener("change", () => commit(select.value));
      row.appendChild(select);
      return row;
    };
    group("Layout", choice("View", "Grid, small tiles or a list", state.prefs.view, [
      ["grid", "Grid"],
      ["compact", "Small tiles"],
      ["list", "List"]
    ], (value) => {
      state.prefs = { ...state.prefs, view: value };
      savePrefs({ view: value });
      paint();
    }), choice("Columns", "Fixed count, or Auto to fill the width", String(state.prefs.columns), [
      ["0", "Auto (fill)"],
      ["2", "2"],
      ["3", "3"],
      ["4", "4"],
      ["5", "5"],
      ["6", "6"]
    ], (value) => {
      state.prefs = { ...state.prefs, columns: Number(value) };
      savePrefs({ columns: state.prefs.columns });
      paint();
    }), choice("Per page", "Characters per page", String(state.prefs.perPage), [
      ["50", "50"],
      ["100", "100"],
      ["200", "200"],
      ["500", "500"]
    ], (value) => {
      state.prefs = { ...state.prefs, perPage: Number(value) };
      savePrefs({ perPage: state.prefs.perPage });
      paint();
    }), (() => {
      const row = el("div", "icm-setrow");
      const text = el("div", "icm-settext");
      text.append(el("span", undefined, "Card size"), el("span", "icm-hint", `${state.prefs.cardSize}px — also on the toolbar`));
      row.appendChild(text);
      const slider = el("input", "icm-slider");
      slider.type = "range";
      slider.min = String(CARD_SIZE_MIN);
      slider.max = String(CARD_SIZE_MAX);
      slider.step = "4";
      slider.value = String(state.prefs.cardSize);
      slider.addEventListener("input", () => {
        state.prefs = { ...state.prefs, cardSize: Number(slider.value) };
        savePrefs({ cardSize: state.prefs.cardSize });
      });
      row.appendChild(slider);
      return row;
    })(), (() => {
      const row = el("div", "icm-setrow");
      const text = el("div", "icm-settext");
      const label = el("span", undefined, "Folder height");
      const hint = el("span", "icm-hint", `${Math.round(clampScale(state.prefs.folderScale) * 100)}%`);
      text.append(label, hint);
      row.appendChild(text);
      const slider = el("input", "icm-slider");
      slider.type = "range";
      slider.min = String(Math.round(FOLDER_SCALE_MIN * 100));
      slider.max = String(Math.round(FOLDER_SCALE_MAX * 100));
      slider.step = "5";
      slider.value = String(Math.round(clampScale(state.prefs.folderScale) * 100));
      slider.addEventListener("input", () => {
        const next = clampScale(Number(slider.value) / 100);
        hint.textContent = `${Math.round(next * 100)}%`;
        state.prefs = { ...state.prefs, folderScale: next };
        for (const node of root.querySelectorAll(".icm-frow")) {
          node.style.setProperty("--icm-fs", String(next));
        }
      });
      slider.addEventListener("change", () => savePrefs({ folderScale: state.prefs.folderScale }));
      row.appendChild(slider);
      return row;
    })(), (() => {
      const row = el("div", "icm-setrow");
      const text = el("div", "icm-settext");
      const hint = el("span", "icm-hint", `${clampFolderArea(state.prefs.folderAreaHeight)}px — or drag the edge`);
      text.append(el("span", undefined, "Folder area height"), hint);
      row.appendChild(text);
      const slider = el("input", "icm-slider");
      slider.type = "range";
      slider.min = String(FOLDER_AREA_MIN);
      slider.max = String(FOLDER_AREA_MAX);
      slider.step = "10";
      slider.value = String(clampFolderArea(state.prefs.folderAreaHeight));
      slider.addEventListener("input", () => {
        const next = clampFolderArea(Number(slider.value));
        hint.textContent = `${next}px — or drag the edge`;
        state.prefs = { ...state.prefs, folderAreaHeight: next };
        const list = root.querySelector(".icm-folderlist");
        if (list)
          list.style.maxHeight = `${next}px`;
      });
      slider.addEventListener("change", () => savePrefs({ folderAreaHeight: state.prefs.folderAreaHeight }));
      row.appendChild(slider);
      return row;
    })());
    group("What a card shows", toggle("Names", "The character name under the image", state.prefs.showNames, (value) => {
      state.prefs = { ...state.prefs, showNames: value };
      savePrefs({ showNames: value });
      paint();
    }), toggle("Tags", "The first two tags, as chips", state.prefs.showTagsOnCard, (value) => {
      state.prefs = { ...state.prefs, showTagsOnCard: value };
      savePrefs({ showTagsOnCard: value });
      paint();
    }), toggle("Folder path", "The folder instead of the tags", state.prefs.showPath, (value) => {
      state.prefs = { ...state.prefs, showPath: value };
      savePrefs({ showPath: value });
      paint();
    }), toggle("Avatars", "Off shows the initial letter instead", state.prefs.showAvatars, (value) => {
      state.prefs = { ...state.prefs, showAvatars: value };
      savePrefs({ showAvatars: value });
      paint();
    }));
    group("Behaviour", toggle("Freeze while resizing the sidebar", "Applies the new width when you release the drag instead of live — smoother with a large library", state.prefs.freezeWhileResizing, (value) => {
      state.prefs = { ...state.prefs, freezeWhileResizing: value };
      savePrefs({ freezeWhileResizing: value });
      paint();
    }), choice("Default sort", "The order the panel opens in", state.prefs.sort, [
      ["name", "Name"],
      ["recent", "Last updated"],
      ["folder", "Folder"],
      ["most_chats", "Most chats"]
    ], (value) => {
      state.prefs = { ...state.prefs, sort: value };
      savePrefs({ sort: value });
      paint();
    }), choice("Direction", "Ascending or descending", state.prefs.direction, [
      ["asc", "Ascending"],
      ["desc", "Descending"]
    ], (value) => {
      state.prefs = { ...state.prefs, direction: value === "desc" ? "desc" : "asc" };
      savePrefs({ direction: state.prefs.direction });
      paint();
    }));
    const about = el("div", "icm-setgroup");
    about.appendChild(el("div", "icm-setlabel", "About"));
    about.appendChild(el("div", "icm-hint", 'Nested folders are folder names containing "/". Nothing in the host is modified: remove this extension and Lumiverse is unchanged.'));
    const reset = button("Reset panel settings", "icm-btn icm-danger");
    reset.addEventListener("click", async () => {
      if (!await askConfirm("Reset the panel layout to its defaults?", "Reset"))
        return;
      state.prefs = { ...DEFAULT_PREFS };
      savePrefs(state.prefs);
      paint();
    });
    about.appendChild(reset);
    body.appendChild(about);
    root.appendChild(body);
  }
  function openFolder(path) {
    state.folder = path;
    state.query = "";
    state.page = 0;
    paint();
  }
  async function openChat(character) {
    state.busy = `Opening ${character.name}…`;
    paint();
    const result = await openCharacterChat(character.id);
    state.busy = "";
    if (!result.ok) {
      state.error = `Could not open ${character.name}: ${result.reason}. Opening it from the native browser still works.`;
      paint();
    }
  }
  function folderSuggestions(here) {
    const out = [];
    const base = here ? `${here}/` : "";
    const seen = new Set;
    const childFolders = new Set;
    for (const path of state.folders) {
      if (!here)
        continue;
      if (!isInside(here, path))
        continue;
      const rest = path.slice(here.length + 1);
      if (rest && !rest.includes("/"))
        childFolders.add(rest.toLowerCase());
    }
    const push = (name) => {
      const clean = String(name ?? "").trim().replace(/[\\/]+/g, "-");
      if (!clean)
        return;
      if (!NAME_LIKE.test(clean))
        return;
      if (childFolders.has(clean.toLowerCase()))
        return;
      if (seen.has(clean.toLowerCase()))
        return;
      seen.add(clean.toLowerCase());
      out.push(`${base}${clean}`);
    };
    const pool = visible();
    for (const character of pool) {
      const folder = String(character.folder ?? "");
      if (here && pathKey(folder) !== pathKey(here))
        continue;
      if (!here && folder)
        continue;
      for (const tag of character.tags.slice(0, 3))
        push(tag);
      if (out.length >= 10)
        break;
    }
    if (out.length < 10) {
      for (const character of pool) {
        if (out.length >= 10)
          break;
        const folder = String(character.folder ?? "");
        if (here && pathKey(folder) !== pathKey(here))
          continue;
        if (!here && folder)
          continue;
        push(character.creator);
      }
    }
    return out.filter((path) => !!normalizePath(path));
  }
  async function newFolder() {
    const here = state.folder ?? "";
    const answer = await askText({
      title: here ? `New folder inside “${here}”` : "New folder",
      hint: "Pick a suggested name, or type your own — a / nests it (Stella/Chibi).",
      value: here ? `${here}/` : "",
      placeholder: "Folder name",
      confirm: "Create",
      suggestions: folderSuggestions(here),
      checkbox: "Also move the matching cards into it",
      checkboxOn: true
    });
    if (answer === null)
      return;
    const path = normalizePath(String(answer.value).trim());
    if (!path)
      return;
    try {
      const known = state.folders.some((entry) => pathKey(entry) === pathKey(path)) || state.settings.emptyFolders.some((entry) => pathKey(entry) === pathKey(path)) || state.characters.some((character) => pathKey(character.folder) === pathKey(path));
      if (known) {
        state.notice = `“${path}” already exists — opened it.`;
        openFolder(path);
        return;
      }
      const reserved = pathKey(path) === pathKey(UNSORTED);
      if (!reserved && !state.settings.emptyFolders.some((entry) => pathKey(entry) === pathKey(path))) {
        state.settings.emptyFolders = [...state.settings.emptyFolders, path];
        saveSettings({ emptyFolders: state.settings.emptyFolders });
      }
      const moved = answer.checked ? await fileMatching(here, path) : 0;
      state.notice = moved ? `Created ${path} and moved ${moved} card(s) in.` : `Created ${path}`;
      openFolder(path);
    } catch (error) {
      state.error = `Could not create the folder: ${String(error?.message ?? error)}`;
      paint();
    }
  }
  async function fileMatching(parent, target) {
    const leaf = (target.split("/").filter(Boolean).pop() ?? "").toLowerCase();
    if (!leaf)
      return 0;
    if (!parent)
      return 0;
    const parentIsReal = state.folders.some((entry) => pathKey(entry) === pathKey(parent)) || state.cards.some((character) => pathKey(character.folder) === pathKey(parent));
    if (!parentIsReal)
      return 0;
    const isBrowsing = !state.query.trim() && state.folder !== null && pathKey(state.folder) === pathKey(parent);
    const pool = isBrowsing ? state.cards.filter((character) => pathKey(character.folder) === pathKey(parent)) : [];
    const picked = pool.filter((character) => character.name.trim().toLowerCase() === leaf || String(character.creator ?? "").trim().toLowerCase() === leaf || character.tags.some((tag) => tag.trim().toLowerCase() === leaf));
    if (!picked.length)
      return 0;
    await runMove(picked.map((character) => ({ id: character.id, to: target })), "");
    return picked.length;
  }
  async function editFolderStyle(path) {
    const current = styleOf(state.settings.styles, path);
    const pick = await pickIconAndColour(path, current);
    if (!pick)
      return;
    state.settings.styles = setStyle(state.settings.styles, path, pick);
    saveSettings({ styles: state.settings.styles });
    paintKeepingScroll();
  }
  function imageFace(style) {
    const face = el("div", "icm-fface");
    const img = el("img");
    img.src = style.image ?? "";
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => face.remove());
    const x = Math.round((style.focusX ?? 0.5) * 100);
    const y = Math.round((style.focusY ?? 0.5) * 100);
    img.style.objectPosition = `${x}% ${y}%`;
    img.style.transformOrigin = `${x}% ${y}%`;
    img.style.transform = `scale(${Math.max(1, style.zoom ?? 1)})`;
    face.style.opacity = String(Math.min(1, Math.max(0.05, style.opacity ?? DEFAULT_FACE_OPACITY)));
    face.appendChild(img);
    return face;
  }
  function pickIconAndColour(path, current) {
    const leaf = path.split("/").filter(Boolean).pop() ?? path;
    return new Promise((resolve) => {
      const back = el("div", "icm-modalback");
      const box = el("div", "icm-modal");
      box.appendChild(el("div", "icm-mtitle", `Folder look · ${leaf}`));
      let chosenIcon = current.icon ?? "";
      let chosenColour = current.color ?? "";
      let chosenImage = current.image ?? "";
      let chosenOpacity = current.opacity ?? DEFAULT_FACE_OPACITY;
      let chosenIconImage = current.iconImage ?? "";
      let focusX = current.focusX ?? 0.5;
      let focusY = current.focusY ?? 0.5;
      let zoom = current.zoom ?? FACE_ZOOM_MIN;
      const frame = el("div", "icm-crop");
      const cropImg = el("img", "icm-cropimg");
      cropImg.alt = "";
      cropImg.draggable = false;
      const crossX = el("div", "icm-cropline icm-cropline-x");
      const crossY = el("div", "icm-cropline icm-cropline-y");
      const hint = el("div", "icm-crophint", "Drag to move the focus");
      frame.append(cropImg, crossX, crossY, hint);
      box.appendChild(frame);
      const preview = el("div", "icm-fpreview");
      const face = el("div", "icm-fface");
      const faceImg = el("img");
      faceImg.alt = "";
      face.appendChild(faceImg);
      const inner = el("div", "icm-fpreviewrow");
      const glyph = el("span", "icm-fpreviewicon", chosenIcon || "\uD83D\uDCC1");
      const iconMark = el("img", "icm-ficon");
      iconMark.alt = "";
      inner.append(iconMark, glyph, el("span", "icm-fpreviewname", leaf), el("span", "icm-count", "12"));
      preview.append(face, inner);
      box.appendChild(preview);
      const paintCrop = () => {
        const has = Boolean(chosenImage);
        frame.style.display = has ? "" : "none";
        if (!has)
          return;
        const x = Math.round(focusX * 100);
        const y = Math.round(focusY * 100);
        cropImg.src = chosenImage;
        cropImg.style.objectPosition = `${x}% ${y}%`;
        cropImg.style.transformOrigin = `${x}% ${y}%`;
        cropImg.style.transform = `scale(${zoom})`;
        crossX.style.top = `${y}%`;
        crossY.style.left = `${x}%`;
      };
      const paintPreview = () => {
        if (chosenImage) {
          faceImg.src = chosenImage;
          face.style.display = "";
          face.style.opacity = String(chosenOpacity);
          const x = Math.round(focusX * 100);
          const y = Math.round(focusY * 100);
          faceImg.style.objectPosition = `${x}% ${y}%`;
          faceImg.style.transformOrigin = `${x}% ${y}%`;
          faceImg.style.transform = `scale(${zoom})`;
        } else {
          face.style.display = "none";
          faceImg.removeAttribute("src");
        }
        if (chosenIconImage) {
          iconMark.src = chosenIconImage;
          iconMark.style.display = "";
          glyph.style.display = "none";
        } else {
          iconMark.style.display = "none";
          glyph.style.display = "";
          glyph.textContent = chosenIcon || "\uD83D\uDCC1";
        }
      };
      paintCrop();
      paintPreview();
      preview.style.color = chosenColour;
      const moveFocus = (clientX, clientY) => {
        const rect = frame.getBoundingClientRect();
        if (!rect.width || !rect.height)
          return;
        focusX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        focusY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
        paintCrop();
        paintPreview();
      };
      frame.addEventListener("pointerdown", (event) => {
        if (!chosenImage)
          return;
        event.preventDefault();
        frame.setPointerCapture(event.pointerId);
        frame.classList.add("icm-cropdrag");
        moveFocus(event.clientX, event.clientY);
      });
      frame.addEventListener("pointermove", (event) => {
        if (!frame.classList.contains("icm-cropdrag"))
          return;
        moveFocus(event.clientX, event.clientY);
      });
      const stopDrag = () => frame.classList.remove("icm-cropdrag");
      frame.addEventListener("pointerup", stopDrag);
      frame.addEventListener("pointercancel", stopDrag);
      box.appendChild(el("div", "icm-mlabel", "Folder banner"));
      const logoRow = el("div", "icm-logorow");
      const pick = button("Upload an image", "icm-btn");
      const file = el("input");
      file.type = "file";
      file.accept = "image/*";
      file.style.display = "none";
      pick.addEventListener("click", () => file.click());
      file.addEventListener("change", () => {
        const chosen = file.files?.[0];
        if (!chosen)
          return;
        pick.textContent = "Reading…";
        shrinkImage(chosen, 900).then((dataUrl) => {
          chosenImage = dataUrl;
          drop.disabled = false;
          strength.disabled = false;
          zoomInput.disabled = false;
          paintCrop();
          paintPreview();
          pick.textContent = "Change image";
        }).catch(() => {
          pick.textContent = "Upload an image";
        });
      });
      const drop = button("Remove image", "icm-btn");
      drop.disabled = !chosenImage;
      drop.addEventListener("click", () => {
        chosenImage = "";
        file.value = "";
        drop.disabled = true;
        strength.disabled = true;
        zoomInput.disabled = true;
        pick.textContent = "Upload an image";
        paintCrop();
        paintPreview();
      });
      logoRow.append(pick, drop, file);
      box.appendChild(logoRow);
      const strengthLabel = el("span", "icm-hint", `Logo strength · ${Math.round(chosenOpacity * 100)}%`);
      const strength = el("input");
      strength.type = "range";
      strength.min = String(Math.round(FACE_OPACITY_MIN * 100));
      strength.max = String(Math.round(FACE_OPACITY_MAX * 100));
      strength.step = "1";
      strength.value = String(Math.round(chosenOpacity * 100));
      strength.disabled = !chosenImage;
      strength.addEventListener("input", () => {
        chosenOpacity = Number(strength.value) / 100;
        strengthLabel.textContent = `Logo strength · ${strength.value}%`;
        face.style.opacity = String(chosenOpacity);
      });
      const strengthRow = el("div", "icm-sliderrow");
      strengthRow.append(strengthLabel);
      box.appendChild(strengthRow);
      box.appendChild(strength);
      const zoomLabel = el("span", "icm-hint", `Zoom · ${zoom.toFixed(1)}×`);
      const zoomInput = el("input");
      zoomInput.type = "range";
      zoomInput.min = String(FACE_ZOOM_MIN);
      zoomInput.max = String(FACE_ZOOM_MAX);
      zoomInput.step = "0.1";
      zoomInput.value = String(zoom);
      zoomInput.disabled = !chosenImage;
      zoomInput.addEventListener("input", () => {
        zoom = Number(zoomInput.value);
        zoomLabel.textContent = `Zoom · ${zoom.toFixed(1)}×`;
        paintCrop();
        paintPreview();
      });
      const zoomRow = el("div", "icm-sliderrow");
      zoomRow.append(zoomLabel);
      box.appendChild(zoomRow);
      box.appendChild(zoomInput);
      box.appendChild(el("div", "icm-mlabel", "Icon image"));
      const iconRow = el("div", "icm-logorow");
      const pickIcon = button("Upload an icon", "icm-btn");
      const cropIcon = button("Lasso…", "icm-btn");
      cropIcon.disabled = true;
      const decheckIcon = button("Strip checkerboard", "icm-btn");
      decheckIcon.disabled = true;
      decheckIcon.title = "Turn a painted white/grey checkerboard into real transparency";
      const iconFile = el("input");
      iconFile.type = "file";
      iconFile.accept = "image/*";
      iconFile.style.display = "none";
      pickIcon.addEventListener("click", () => iconFile.click());
      let iconSource = null;
      let iconFileName = "icon.png";
      iconFile.addEventListener("change", () => {
        const chosen = iconFile.files?.[0];
        if (!chosen)
          return;
        pickIcon.textContent = "Reading…";
        iconFileName = chosen.name || "icon.png";
        const reader = new FileReader;
        reader.onerror = () => {
          pickIcon.textContent = "Upload an icon";
        };
        reader.onload = () => {
          const probe = new Image;
          probe.onerror = () => {
            pickIcon.textContent = "Upload an icon";
          };
          probe.onload = () => {
            iconSource = probe;
            cropIcon.disabled = false;
            decheckIcon.disabled = false;
            shrinkImage(chosen, 128, true).then((dataUrl) => {
              chosenIconImage = dataUrl;
              chosenIcon = "";
              for (const sibling of grid.children)
                sibling.classList.remove("on");
              manual.value = "";
              dropIcon.disabled = false;
              paintPreview();
              pickIcon.textContent = "Change icon";
            }).catch(() => {
              pickIcon.textContent = "Upload an icon";
            });
          };
          probe.src = String(reader.result ?? "");
        };
        reader.readAsDataURL(chosen);
      });
      cropIcon.addEventListener("click", () => {
        if (!iconSource)
          return;
        askCrop(iconSource).then((shape) => {
          if (shape === "cancel" || shape === null)
            return;
          const cut = cropToLassoDataUrl(iconSource, shape);
          if (!cut)
            return;
          chosenIconImage = cut;
          chosenIcon = "";
          dropIcon.disabled = false;
          paintPreview();
          pickIcon.textContent = "Change icon";
          cropIcon.textContent = "Reshape…";
        });
      });
      decheckIcon.addEventListener("click", () => {
        if (!iconSource)
          return;
        const fixed = stripPaintedCheckerboard(iconSource);
        if (!fixed) {
          decheckIcon.textContent = "No checkerboard found";
          window.setTimeout(() => {
            decheckIcon.textContent = "Strip checkerboard";
          }, 2200);
          return;
        }
        chosenIconImage = fixed;
        chosenIcon = "";
        dropIcon.disabled = false;
        paintPreview();
        decheckIcon.textContent = "Checkerboard stripped";
        window.setTimeout(() => {
          decheckIcon.textContent = "Strip checkerboard";
        }, 2200);
      });
      const dropIcon = button("Remove icon", "icm-btn");
      dropIcon.disabled = !chosenIconImage;
      dropIcon.addEventListener("click", () => {
        chosenIconImage = "";
        iconFile.value = "";
        dropIcon.disabled = true;
        pickIcon.textContent = "Upload an icon";
        paintPreview();
      });
      iconRow.append(pickIcon, cropIcon, decheckIcon, dropIcon, iconFile);
      box.appendChild(iconRow);
      box.appendChild(el("div", "icm-mlabel", "Or pick an icon"));
      const grid = el("div", "icm-glyphgrid");
      const choices = ["\uD83D\uDCC1", "\uD83D\uDCC2", "\uD83C\uDFAC", "\uD83C\uDFAE", "\uD83D\uDCFA", "\uD83C\uDFA8", "\uD83D\uDCDA", "\uD83D\uDC64", "\uD83D\uDCAC", "⭐", "❤️", "\uD83D\uDD25", "\uD83C\uDF19", "\uD83E\uDDDA", "\uD83D\uDDE1️", "\uD83C\uDFF0", "\uD83C\uDF38", "\uD83C\uDFA7", "\uD83E\uDDEA", "\uD83C\uDF0D", "\uD83D\uDC80", "✨"];
      for (const glyphText of choices) {
        const node = button(glyphText, `icm-glyph${chosenIcon === glyphText ? " on" : ""}`);
        node.addEventListener("click", () => {
          chosenIcon = chosenIcon === glyphText ? "" : glyphText;
          chosenIconImage = "";
          dropIcon.disabled = true;
          pickIcon.textContent = "Upload an icon";
          glyph.textContent = chosenIcon || "\uD83D\uDCC1";
          for (const sibling of grid.children)
            sibling.classList.remove("on");
          if (chosenIcon)
            node.classList.add("on");
          paintPreview();
        });
        grid.appendChild(node);
      }
      box.appendChild(grid);
      box.appendChild(el("div", "icm-mlabel", "Colour"));
      const colourRow = el("div", "icm-colorrow");
      const colours = ["", "#e5484d", "#f76b15", "#ffb224", "#46a758", "#12a594", "#0091ff", "#8e4ec6", "#e93d82", "#8d8d8d"];
      for (const colour of colours) {
        const swatch = button("", "icm-swatch");
        swatch.style.background = colour || "transparent";
        swatch.title = colour || "No colour";
        if (colour === chosenColour)
          swatch.classList.add("on");
        swatch.addEventListener("click", () => {
          chosenColour = colour;
          for (const sibling of colourRow.children)
            sibling.classList.remove("on");
          swatch.classList.add("on");
          preview.style.color = colour;
        });
        colourRow.appendChild(swatch);
      }
      box.appendChild(colourRow);
      const manual = el("input", "icm-search");
      manual.placeholder = "Or type an emoji";
      manual.dataset.icmFocus = "style-icon";
      manual.value = chosenIcon;
      manual.addEventListener("input", () => {
        chosenIcon = manual.value.trim().slice(0, 8);
        chosenIconImage = "";
        dropIcon.disabled = true;
        paintPreview();
      });
      box.appendChild(manual);
      const foot = el("div", "icm-mfoot");
      const save = button("Save", "icm-btn icm-primary");
      save.addEventListener("click", () => {
        back.remove();
        resolve({
          icon: chosenIcon,
          color: chosenColour,
          ...chosenImage ? { image: chosenImage, opacity: chosenOpacity, focusX, focusY, zoom } : {},
          ...chosenIconImage ? { iconImage: chosenIconImage } : {}
        });
      });
      foot.appendChild(save);
      const clear = button("Clear", "icm-btn");
      clear.addEventListener("click", () => {
        back.remove();
        resolve({ icon: "", color: "" });
      });
      foot.appendChild(clear);
      const cancel = button("Cancel", "icm-btn");
      cancel.addEventListener("click", () => {
        back.remove();
        resolve(null);
      });
      foot.appendChild(cancel);
      box.appendChild(foot);
      back.appendChild(box);
      back.addEventListener("click", (event) => {
        if (event.target === back) {
          back.remove();
          resolve(null);
        }
      });
      document.body.appendChild(back);
      manual.focus();
    });
  }
  function stripPaintedCheckerboard(img) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height)
      return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx)
      return null;
    ctx.drawImage(img, 0, 0);
    const frame = ctx.getImageData(0, 0, width, height);
    const data = frame.data;
    for (let i = 3;i < data.length; i += 4) {
      if (data[i] < 250)
        return null;
    }
    const counts = new Map;
    const sample = Math.min(96, width, height);
    for (let y = 0;y < sample; y++) {
      for (let x = 0;x < sample; x++) {
        const i = (y * width + x) * 4;
        const key = data[i] << 16 | data[i + 1] << 8 | data[i + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (ranked.length < 2)
      return null;
    const [aKey, aCount] = ranked[0];
    const [bKey, bCount] = ranked[1];
    const area = sample * sample;
    if (aCount + bCount < area * 0.75)
      return null;
    if (bCount < area * 0.15)
      return null;
    const channels = (key) => [
      key >> 16 & 255,
      key >> 8 & 255,
      key & 255
    ];
    const [ar, ag, ab] = channels(aKey);
    const [br, bg, bb] = channels(bKey);
    const neutral = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) <= 6 && Math.min(r, g, b) >= 195;
    if (!neutral(ar, ag, ab) || !neutral(br, bg, bb))
      return null;
    const delta = Math.abs(ar - br);
    if (delta < 4 || delta > 40)
      return null;
    const near = (value, target) => Math.abs(value - target) <= 4;
    let converted = 0;
    for (let i = 0;i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const matchesA = near(r, ar) && near(g, ag) && near(b, ab);
      const matchesB = near(r, br) && near(g, bg) && near(b, bb);
      if (matchesA || matchesB) {
        data[i + 3] = 0;
        converted += 1;
      }
    }
    if (converted < width * height * 0.05)
      return null;
    ctx.putImageData(frame, 0, 0);
    return canvas.toDataURL("image/png");
  }
  function cropToLassoDataUrl(img, points, maxEdge = 512) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH || points.length < 3)
      return "";
    let path = points.slice();
    for (let pass = 0;pass < 2; pass++) {
      const next = [];
      for (let i = 0;i < path.length; i++) {
        const a = path[i];
        const b = path[(i + 1) % path.length];
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      path = next;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of path) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const boxW = Math.max(1, (maxX - minX) * srcW);
    const boxH = Math.max(1, (maxY - minY) * srcH);
    const scale = Math.min(1, maxEdge / Math.max(boxW, boxH));
    const outW = Math.max(1, Math.round(boxW * scale));
    const outH = Math.max(1, Math.round(boxH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx)
      return "";
    ctx.clearRect(0, 0, outW, outH);
    ctx.imageSmoothingQuality = "high";
    ctx.beginPath();
    for (let i = 0;i < path.length; i++) {
      const px = (path[i].x - minX) * srcW * scale;
      const py = (path[i].y - minY) * srcH * scale;
      if (i === 0)
        ctx.moveTo(px, py);
      else
        ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(img, minX * srcW, minY * srcH, boxW, boxH, 0, 0, outW, outH);
    ctx.restore();
    return canvas.toDataURL("image/png");
  }
  function askCrop(img) {
    return new Promise((resolve) => {
      const back = el("div", "icm-modalback");
      const box = el("div", "icm-modal icm-modal-crop");
      box.appendChild(el("div", "icm-mtitle", "Lasso the icon"));
      box.appendChild(el("div", "icm-hint", "Draw a closed shape around what to keep. Everything outside it becomes transparent."));
      const stage = el("div", "icm-cropstage");
      const picture = el("img", "icm-cropstageimg");
      picture.src = img.src;
      picture.alt = "";
      picture.draggable = false;
      const ink = el("canvas", "icm-lassocanvas");
      stage.append(picture, ink);
      box.appendChild(stage);
      const readout = el("div", "icm-hint", "Nothing drawn yet - the whole image will be used.");
      box.appendChild(readout);
      const tools = el("div", "icm-lassotools");
      const undo = button("Undo point", "icm-btn");
      const clear = button("Clear", "icm-btn");
      tools.append(undo, clear);
      box.appendChild(tools);
      let points = [];
      let drawing = false;
      let lastDrawnAt = 0;
      const sizeInk = () => {
        const rect = stage.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ink.width = Math.max(1, Math.round(rect.width * dpr));
        ink.height = Math.max(1, Math.round(rect.height * dpr));
        ink.style.width = "100%";
        ink.style.height = "100%";
        ink.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw();
      };
      const pictureBox = () => {
        const rect = stage.getBoundingClientRect();
        const srcW = img.naturalWidth || img.width || 1;
        const srcH = img.naturalHeight || img.height || 1;
        const scale = Math.min(rect.width / srcW, rect.height / srcH);
        const width = srcW * scale;
        const height = srcH * scale;
        return {
          left: rect.left + (rect.width - width) / 2,
          top: rect.top + (rect.height - height) / 2,
          width,
          height
        };
      };
      const toLocal = (event) => {
        const box = pictureBox();
        return {
          x: Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))),
          y: Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height)))
        };
      };
      const draw = () => {
        const ctx = ink.getContext("2d");
        if (!ctx)
          return;
        const rect = stage.getBoundingClientRect();
        const box = pictureBox();
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (points.length < 2)
          return;
        const offsetX = box.left - rect.left;
        const offsetY = box.top - rect.top;
        ctx.beginPath();
        for (let i = 0;i < points.length; i++) {
          const x = offsetX + points[i].x * box.width;
          const y = offsetY + points[i].y * box.height;
          if (i === 0)
            ctx.moveTo(x, y);
          else
            ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
        ctx.fill();
      };
      const updateReadout = () => {
        if (points.length < 3) {
          readout.textContent = "Nothing drawn yet - the whole image will be used.";
          return;
        }
        let area = 0;
        for (let i = 0;i < points.length; i++) {
          const a = points[i];
          const b = points[(i + 1) % points.length];
          area += a.x * b.y - b.x * a.y;
        }
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const kept = Math.abs(area / 2) * srcW * srcH;
        const pct = (100 * kept / (srcW * srcH)).toFixed(1);
        readout.textContent = `Keeping ${Math.round(kept).toLocaleString()} px of ${srcW} × ${srcH} (${pct}%), ${points.length} points.`;
      };
      stage.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        drawing = true;
        points = [toLocal(event)];
        lastDrawnAt = 0;
        try {
          stage.setPointerCapture(event.pointerId);
        } catch {}
        draw();
        updateReadout();
      });
      stage.addEventListener("pointermove", (event) => {
        if (!drawing)
          return;
        const now = toLocal(event);
        const previous = points[points.length - 1];
        const dx = now.x - previous.x;
        const dy = now.y - previous.y;
        if (Math.hypot(dx, dy) < 0.002)
          return;
        points.push(now);
        const stamp = performance.now();
        if (stamp - lastDrawnAt > 16) {
          lastDrawnAt = stamp;
          draw();
        }
        updateReadout();
      });
      const finish = () => {
        if (!drawing)
          return;
        drawing = false;
        draw();
        updateReadout();
      };
      stage.addEventListener("pointerup", finish);
      stage.addEventListener("pointercancel", finish);
      undo.addEventListener("click", () => {
        if (!points.length)
          return;
        points.pop();
        draw();
        updateReadout();
      });
      clear.addEventListener("click", () => {
        points = [];
        draw();
        updateReadout();
      });
      window.addEventListener("resize", sizeInk, { once: true });
      requestAnimationFrame(() => sizeInk());
      const foot = el("div", "icm-modalrow");
      const apply = button("Cut out this shape", "icm-btn icm-primary");
      apply.addEventListener("click", () => {
        if (points.length < 3) {
          readout.textContent = "Draw a closed shape first - at least three points.";
          return;
        }
        back.remove();
        resolve(points);
      });
      const whole = button("Use the whole image", "icm-btn");
      whole.addEventListener("click", () => {
        back.remove();
        resolve(null);
      });
      const cancel = button("Cancel", "icm-btn");
      cancel.addEventListener("click", () => {
        back.remove();
        resolve("cancel");
      });
      foot.append(apply, whole, cancel);
      box.appendChild(foot);
      back.appendChild(box);
      document.body.appendChild(back);
    });
  }
  function keyOutBackdrop(img, tolerance = 18) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height)
      return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx)
      return null;
    ctx.drawImage(img, 0, 0);
    const frame = ctx.getImageData(0, 0, width, height);
    const data = frame.data;
    for (let i = 3;i < data.length; i += 4)
      if (data[i] < 250)
        return null;
    const at = (x, y) => (y * width + x) * 4;
    const isWhite = (i) => data[i] >= 255 - tolerance && data[i + 1] >= 255 - tolerance && data[i + 2] >= 255 - tolerance;
    const stack = [];
    for (let x = 0;x < width; x++) {
      for (const y of [0, height - 1]) {
        const i = at(x, y);
        if (isWhite(i))
          stack.push(x, y);
      }
    }
    for (let y = 0;y < height; y++) {
      for (const x of [0, width - 1]) {
        const i = at(x, y);
        if (isWhite(i))
          stack.push(x, y);
      }
    }
    if (!stack.length)
      return null;
    const seen = new Uint8Array(width * height);
    let cleared = 0;
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      if (x < 0 || y < 0 || x >= width || y >= height)
        continue;
      const flat = y * width + x;
      if (seen[flat])
        continue;
      seen[flat] = 1;
      const i = at(x, y);
      if (!isWhite(i))
        continue;
      data[i + 3] = 0;
      cleared += 1;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    if (cleared < width * height * 0.05)
      return null;
    ctx.putImageData(frame, 0, 0);
    return canvas.toDataURL("image/png");
  }
  function shrinkImage(file, max = 900, keepAlpha = false, stripCheckerboard = true) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader;
      reader.onerror = () => reject(new Error("unreadable image"));
      reader.onload = () => {
        const source = String(reader.result ?? "");
        const img = new Image;
        img.onerror = () => reject(new Error("not an image"));
        img.onload = () => {
          const dechecked = stripCheckerboard ? stripPaintedCheckerboard(img) : null;
          if (dechecked) {
            const again = new Image;
            again.onload = () => {
              const scaleOut = Math.min(1, max / Math.max(again.width || 1, again.height || 1));
              const w = Math.max(1, Math.round((again.width || max) * scaleOut));
              const h = Math.max(1, Math.round((again.height || max) * scaleOut));
              const c2 = document.createElement("canvas");
              c2.width = w;
              c2.height = h;
              const x2 = c2.getContext("2d");
              if (!x2) {
                resolve(dechecked);
                return;
              }
              x2.clearRect(0, 0, w, h);
              x2.drawImage(again, 0, 0, w, h);
              resolve(c2.toDataURL("image/png"));
            };
            again.onerror = () => resolve(dechecked);
            again.src = dechecked;
            return;
          }
          const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round((img.width || max) * scale));
          const height = Math.max(1, Math.round((img.height || max) * scale));
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(source);
            return;
          }
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          if (keepAlpha) {
            resolve(canvas.toDataURL("image/png"));
            return;
          }
          const webp = canvas.toDataURL("image/webp", 0.85);
          resolve(webp.startsWith("data:image/webp") ? webp : source);
        };
        img.src = source;
      };
      reader.readAsDataURL(file);
    });
  }
  async function renameFolder(path) {
    const raw = await askText({
      title: `Rename or move “${path}”`,
      hint: "Its whole branch follows. Change the parent part to move it elsewhere.",
      value: path,
      placeholder: "New path",
      confirm: "Rename"
    });
    if (raw === null)
      return;
    const target = normalizePath(String(raw).trim());
    if (!target || pathKey(target) === pathKey(path))
      return;
    if (isInside(target, path)) {
      state.error = "A folder cannot be moved inside itself.";
      paint();
      return;
    }
    const plan = planRename(state.cards.map((character) => ({ id: character.id, folder: character.folder })), path, target);
    if (plan.length) {
      await runMove(plan.map((entry) => ({ id: entry.id, to: entry.to })), `Renamed to ${target}`);
    }
    const emptyFolders = state.settings.emptyFolders.map((entry) => pathKey(entry) === pathKey(path) || isInside(entry, path) ? normalizePath([target, ...segmentsOf(entry).slice(segmentsOf(path).length)].join("/")) : entry);
    state.settings.emptyFolders = emptyFolders;
    state.settings.styles = moveStyles(state.settings.styles, path, target);
    saveSettings({ emptyFolders, styles: state.settings.styles });
    state.folder = target;
    await reload();
  }
  async function deleteFolder(path) {
    const members = state.cards.filter((character) => pathKey(character.folder) === pathKey(path) || isInside(character.folder, path));
    const message = members.length ? `Delete “${path}”?

${members.length} character(s) move to “${parentOf(path) || "no folder"}”. No character is deleted.` : `Delete the empty folder “${path}”?`;
    if (!await askConfirm(message, "Delete folder"))
      return;
    if (members.length) {
      await runMove(members.map((character) => ({ id: character.id, to: parentOf(character.folder) })), "");
    }
    state.settings.emptyFolders = state.settings.emptyFolders.filter((entry) => pathKey(entry) !== pathKey(path) && !isInside(entry, path));
    const styles = { ...state.settings.styles };
    delete styles[pathKey(path)];
    state.settings.styles = styles;
    saveSettings({ emptyFolders: state.settings.emptyFolders, styles });
    state.notice = `Deleted ${path}`;
    state.folder = parentOf(path);
    await reload();
  }
  function moveCharacters(ids) {
    if (!ids.length)
      return;
    chooseFolder(ids.length, (target) => {
      runMove(ids.map((id) => ({ id, to: target })), `Moved ${ids.length} to ${target || "no folder"}`);
    });
  }
  async function runMove(moves, done) {
    const known = new Set;
    for (const entry of state.folders)
      if (!entry.includes("/"))
        known.add(pathKey(entry));
    for (const character of state.characters) {
      const folder = normalizePath(String(character.folder ?? ""));
      if (folder && !folder.includes("/"))
        known.add(pathKey(folder));
    }
    const split = (to) => {
      const path = normalizePath(to);
      if (!path)
        return { host: "", sub: "" };
      const segments = segmentsOf(path);
      for (let cut = segments.length;cut > 0; cut--) {
        const head = segments.slice(0, cut).join("/");
        if (known.has(pathKey(head)) || cut === 1) {
          return { host: head, sub: segments.slice(cut).join("/") };
        }
      }
      return { host: path, sub: "" };
    };
    const byHost = new Map;
    for (const move of moves) {
      const { host } = split(move.to);
      const list = byHost.get(host) ?? [];
      list.push(move.id);
      byHost.set(host, list);
    }
    let moved = 0;
    const failures = [];
    for (const [host, ids] of byHost) {
      const needsWrite = ids.filter((id) => {
        const current = state.characters.find((character) => character.id === id);
        return pathKey(String(current?.folder ?? "")) !== pathKey(host);
      });
      if (!needsWrite.length) {
        moved += ids.length;
      } else {
        const result = await setManyFolders(needsWrite, host, (n, total) => {
          if (total > 1) {
            state.busy = `Moving ${moved + n} / ${moves.length}…`;
            const line = root.querySelector(".icm-busy");
            if (line)
              line.textContent = state.busy;
            else
              paint();
          }
        });
        moved += result.moved + (ids.length - needsWrite.length);
        if (result.failed.length)
          failures.push(result.failed[0].reason);
      }
    }
    for (const move of moves) {
      const { host, sub } = split(move.to);
      assign([move.id], host ? sub : "");
    }
    state.busy = "";
    state.selection.clear();
    await reload();
    if (failures.length) {
      state.error = `${moved} moved, ${failures.length} refused (${failures[0]}).`;
      paint();
    } else if (done) {
      state.notice = done;
      paint();
    }
  }
  function chooseFolder(count, onPick) {
    const back = el("div", "icm-modalback");
    const box = el("div", "icm-modal");
    box.appendChild(el("div", "icm-mtitle", `Move ${count} character${count === 1 ? "" : "s"} to…`));
    const input = el("input", "icm-search");
    input.placeholder = "Search a folder, or type a path";
    box.appendChild(input);
    const list = el("div", "icm-mlist");
    const nodes = flatten(tree());
    let query = "";
    const render = () => {
      list.textContent = "";
      const pick = (value) => {
        back.remove();
        onPick(value);
      };
      const none = button("", "icm-mitem");
      none.textContent = "(no folder)";
      none.addEventListener("click", () => pick(""));
      list.appendChild(none);
      const needle = foldText(query);
      const shown = nodes.filter((node) => !needle || foldText(node.path).includes(needle));
      for (const node of shown) {
        const item = button("", "icm-mitem");
        item.textContent = node.name;
        item.title = node.path;
        item.style.paddingLeft = `${10 + (node.depth - 1) * 14}px`;
        item.addEventListener("click", () => pick(node.path));
        list.appendChild(item);
      }
      if (needle && !shown.some((node) => foldText(node.path) === needle)) {
        const create = button("", "icm-mitem icm-mitem-new");
        create.textContent = `Move to new folder “${normalizePath(query)}”`;
        create.addEventListener("click", async () => {
          const path = normalizePath(query);
          try {
            await createFolder(path);
          } catch {}
          back.remove();
          onPick(path);
        });
        list.appendChild(create);
      }
    };
    input.addEventListener("input", () => {
      query = input.value;
      render();
    });
    render();
    box.appendChild(list);
    const foot = el("div", "icm-mfoot");
    const confirm = button("Move here", "icm-btn icm-primary");
    confirm.addEventListener("click", () => {
      const value = normalizePath(input.value);
      back.remove();
      onPick(value);
    });
    foot.appendChild(confirm);
    const cancel = button("Cancel", "icm-btn");
    cancel.addEventListener("click", () => back.remove());
    foot.appendChild(cancel);
    box.appendChild(foot);
    back.appendChild(box);
    back.addEventListener("click", (event) => {
      if (event.target === back)
        back.remove();
    });
    document.body.appendChild(back);
    input.focus();
  }
  let offScreen = false;
  const offScreenObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const visible = entry.isIntersecting && entry.intersectionRect.width > 0;
      if (visible === !offScreen)
        continue;
      offScreen = !visible;
      if (offScreen) {
        for (const node of root.querySelectorAll(".icm-grid, .icm-list, .icm-folderlist, .icm-pager, .icm-batchbar"))
          node.remove();
      } else {
        paint();
      }
    }
  }, { threshold: 0 });
  const onPointerDown = (event) => {
    if (!state.prefs.freezeWhileResizing || frozen)
      return;
    const target = event.target;
    const element = target instanceof HTMLElement ? target : null;
    const cursor = (() => {
      const at = document.elementFromPoint(event.clientX, event.clientY);
      return at ? getComputedStyle(at).cursor : "";
    })();
    const nearEdge = (() => {
      const box = root.getBoundingClientRect();
      if (box.width < 10)
        return false;
      return Math.abs(event.clientX - box.right) < 18 || Math.abs(event.clientX - box.left) < 18;
    })();
    const isGrip = Boolean(element?.closest('[class*="resize" i], [class*="grip" i], [data-resize-handle]'));
    if (!isGrip && !nearEdge && !/resize|col-resize|ew-resize/.test(cursor))
      return;
    const grid = root.querySelector(".icm-grid");
    if (!grid)
      return;
    frozen = true;
    frozenWidth = `${Math.round(grid.getBoundingClientRect().width)}px`;
    grid.style.width = frozenWidth;
    grid.style.maxWidth = frozenWidth;
    root.classList.add("icm-freezing");
  };
  const onPointerUp = () => {
    if (!frozen)
      return;
    frozen = false;
    frozenWidth = "";
    root.classList.remove("icm-freezing");
    for (const grid of root.querySelectorAll(".icm-grid")) {
      grid.style.width = "";
      grid.style.maxWidth = "";
    }
  };
  function toggleFreeze() {
    state.prefs = { ...state.prefs, freezeWhileResizing: !state.prefs.freezeWhileResizing };
    savePrefs({ freezeWhileResizing: state.prefs.freezeWhileResizing });
    paint();
  }
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerup", onPointerUp, true);
  document.addEventListener("pointercancel", onPointerUp, true);
  offScreenObserver.observe(root);
  const onKey = (event) => {
    if (!root.isConnected)
      return;
    if (event.key === "Escape") {
      if (state.showSettings) {
        state.showSettings = false;
        paint();
      } else if (state.batch) {
        state.batch = false;
        state.selection.clear();
        paint();
      }
    }
  };
  document.addEventListener("keydown", onKey);
  paint();
  return {
    root,
    paint,
    reload,
    adopt: (next, nextPrefs) => {
      state.settings = next;
      state.prefs = nextPrefs;
      state.cards = materialise(state.characters);
      state.page = 0;
      paint();
    },
    destroy: () => {
      disposed = true;
      for (const timer of timers)
        clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerUp, true);
      try {
        offScreenObserver.disconnect();
      } catch {}
      closeMenus();
      for (const node of document.querySelectorAll(".icm-modalback"))
        node.remove();
    }
  };
}

// src/styles.ts
var PANEL_CSS = `
.icm {
  display: flex; flex-direction: column;
  flex: 1 1 auto; width: 100%; max-width: none; min-width: 0;
  height: 100%; min-height: 0; overflow: hidden;
  color: var(--lumiverse-text); font-size: 13px;
  --icm-card: 108px;
}
.icm-pad { padding: 4px 10px; }
.icm-hint { color: var(--lumiverse-text-muted,#999); font-size: 11px; }
.icm-err { color: var(--lumiverse-danger,#e5484d); font-size: 11px; }
.icm-pill { display: inline-block; padding: 0 5px; font-size: 10px; line-height: 16px; border-radius: 999px; border: 1px solid var(--lumiverse-border); color: var(--lumiverse-text-muted,#999); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.icm-count { flex: 0 0 auto; font-size: 11px; color: var(--lumiverse-text-muted,#999); }

/* ---- toolbar ---- */
.icm-toolbar { display: flex; align-items: center; gap: 6px; padding: 8px 10px 6px; flex: 0 0 auto; }
.icm-searchwrap { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 0 8px; height: 32px; background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); color: var(--lumiverse-text-muted,#999); }
.icm-searchwrap:focus-within { border-color: var(--lumiverse-primary); }
.icm-search { flex: 1; min-width: 0; height: 100%; padding: 0; font: inherit; font-size: 13px; color: var(--lumiverse-text); background: none; border: 0; outline: none; }
.icm-search::-webkit-search-cancel-button { display: none; }
.icm-iconbtn { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 30px; height: 30px; padding: 0; cursor: pointer; color: var(--lumiverse-text-muted,#999); background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); }
.icm-iconbtn:hover { color: var(--lumiverse-text); border-color: var(--lumiverse-primary); }
.icm-iconbtn.on { color: var(--lumiverse-primary); border-color: var(--lumiverse-primary); }
.icm-tools { display: flex; align-items: center; gap: 6px; padding: 0 10px 8px; flex: 0 0 auto; flex-wrap: wrap; }
.icm-select { min-width: 0; height: 28px; padding: 0 6px; font: inherit; font-size: 12px; color: var(--lumiverse-text); background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); cursor: pointer; }
.icm-scope { flex: 1 1 130px; max-width: 200px; }
.icm-seg { display: inline-flex; flex: 0 0 auto; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); overflow: hidden; }
.icm-segbtn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 26px; padding: 0; cursor: pointer; color: var(--lumiverse-text-muted,#999); background: var(--lumiverse-fill); border: 0; }
.icm-segbtn + .icm-segbtn { border-left: 1px solid var(--lumiverse-border); }
.icm-segbtn.on { color: var(--lumiverse-primary); background: var(--lumiverse-bg-elevated, #26262a); }
.icm-slider { flex: 1 1 90px; min-width: 70px; max-width: 180px; height: 26px; accent-color: var(--lumiverse-primary); cursor: pointer; }
.icm-btn { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; font: inherit; font-size: 12px; cursor: pointer; color: var(--lumiverse-text); background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); white-space: nowrap; }
.icm-btn:hover:not([disabled]) { border-color: var(--lumiverse-primary); }
.icm-btn[disabled] { opacity: .45; cursor: default; }
.icm-primary { background: var(--lumiverse-primary); color: #000; border-color: var(--lumiverse-primary); font-weight: 600; }
.icm-mini { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; cursor: pointer; color: var(--lumiverse-text-muted,#999); background: rgba(0,0,0,.55); border: 0; border-radius: 5px; }
.icm-mini:hover { color: #fff; background: rgba(0,0,0,.8); }
.icm-danger:hover { color: var(--lumiverse-danger,#e5484d); }

/* ---- chips ---- */
.icm-chips { display: flex; gap: 5px; flex-wrap: wrap; align-items: center; flex: 0 0 auto; padding-bottom: 6px; }
.icm-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; font: inherit; font-size: 11px; cursor: pointer; border-radius: 999px; border: 1px solid var(--lumiverse-border); background: var(--lumiverse-fill); color: var(--lumiverse-text); }
.icm-chip-in { border-color: var(--lumiverse-primary); color: var(--lumiverse-primary); }
.icm-chip-out { opacity: .55; text-decoration: line-through; }
.icm-chipx { font-size: 10px; opacity: .8; }
.icm-chipbtn { padding: 2px 8px; font: inherit; font-size: 11px; cursor: pointer; color: var(--lumiverse-text-muted,#999); background: none; border: 0; }

/* ---- tag menu ---- */
.icm-tagmenu { flex: 0 0 auto; margin: 0 10px 8px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); background: var(--lumiverse-bg-elevated,#1c1c1f); overflow: hidden; }
.icm-tagscroll { max-height: 210px; overflow-y: auto; padding: 4px; }
.icm-tagrow { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 7px; font: inherit; font-size: 12px; text-align: left; cursor: pointer; color: inherit; background: none; border: 0; border-radius: 5px; }
.icm-tagrow:hover { background: var(--lumiverse-fill); }
.icm-tagrow.in { color: var(--lumiverse-primary); background: var(--lumiverse-fill); }
.icm-tagrow.out { opacity: .5; text-decoration: line-through; }
.icm-tagname { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---- folders ---- */
.icm-crumbs { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; flex: 0 0 auto; padding-bottom: 4px; color: var(--lumiverse-text-muted,#999); }
.icm-crumb { padding: 2px 4px; font: inherit; font-size: 12px; cursor: pointer; color: var(--lumiverse-text-muted,#999); background: none; border: 0; border-radius: 4px; white-space: nowrap; max-width: 180px; overflow: hidden; text-overflow: ellipsis; }
.icm-crumb:hover { color: var(--lumiverse-text); background: var(--lumiverse-fill); }
.icm-crumbs .icm-cur { color: var(--lumiverse-primary); font-weight: 600; }
.icm-crumbnote { font-size: 11px; color: var(--lumiverse-text-muted,#999); }
/* Height comes from the setting (a px budget on max-height), so the zone can be
   made as tall as the user wants instead of being stuck at a third of the panel. */
.icm-folderlist { display: flex; flex-direction: column; gap: 1px; flex: 0 1 auto; max-height: 260px; overflow-y: auto; }
.icm-fgrip { flex: 0 0 auto; height: 9px; margin: 1px 10px 0; cursor: ns-resize; border-radius: 999px; position: relative; }
.icm-fgrip::after { content: ''; position: absolute; left: 50%; top: 4px; width: 44px; height: 2px; transform: translateX(-50%); border-radius: 2px; background: var(--lumiverse-border); opacity: .65; }
.icm-fgrip:hover::after, .icm-fgrip.icm-fgripdrag::after { background: var(--lumiverse-primary); opacity: 1; }
.icm-fgrip.icm-fgripdrag { cursor: ns-resize; }
.icm-frow { --icm-fs: 1; --icm-fh: calc(34px * var(--icm-fs)); position: relative; display: flex; align-items: center; gap: 2px; border-radius: var(--lumiverse-radius); min-height: var(--icm-fh); }
.icm-frow:hover { background: var(--lumiverse-fill); }
/* A folder's uploaded banner, drawn behind its own row. Pointer-events off so the
   row stays one clickable target; the wrapper's opacity is the strength slider. */
.icm-fface { position: absolute; inset: 0; border-radius: var(--lumiverse-radius); overflow: hidden; pointer-events: none; }
.icm-fface img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center; will-change: transform; }
.icm-frow > .icm-fopen, .icm-frow > .icm-facts { position: relative; }
.icm-fopen { flex: 1; min-width: 0; display: flex; align-items: center; gap: calc(8px * var(--icm-fs)); padding: calc(7px * var(--icm-fs)) 8px; font: inherit; font-size: calc(13px * var(--icm-fs)); text-align: left; cursor: pointer; color: inherit; background: none; border: 0; }
.icm-fopen svg { color: var(--lumiverse-text-muted,#999); flex: 0 0 auto; width: calc(14px * var(--icm-fs)); height: calc(14px * var(--icm-fs)); }
.icm-ficon { width: calc(20px * var(--icm-fs)); height: calc(20px * var(--icm-fs)); flex: 0 0 auto; border-radius: 4px; object-fit: cover; }
.icm-count { font-size: calc(11px * var(--icm-fs)); }
.icm-fname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.icm-facts { display: flex; gap: 1px; padding-right: 4px; opacity: 0; }
.icm-frow:hover .icm-facts { opacity: 1; }
.icm-facts .icm-mini { background: none; }
.icm-facts .icm-mini:hover { background: var(--lumiverse-fill); }
.icm-fnewrow { opacity: .75; }
.icm-fnewrow:hover { opacity: 1; }
.icm-fnewrow .icm-fopen svg { color: var(--lumiverse-primary); }
.icm-fnewlabel { font-weight: 500; color: var(--lumiverse-primary); }

/* ---- the grid ---- */
.icm-grid { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: grid; gap: 10px; padding: 4px 10px 14px; align-content: start; }
.icm-card { position: relative; display: flex; flex-direction: column; gap: 4px; min-width: 0;
  /* Off-screen cards are not painted or laid out until scrolled to. With a large
     library this is what keeps a sidebar drag smooth; the intrinsic size keeps
     the scrollbar honest so nothing jumps when they come into view. */
  content-visibility: auto; contain-intrinsic-size: auto 220px; }
.icm-card.icm-view-compact .icm-cmeta { display: none; }
.icm-card.icm-view-compact .icm-cname { font-size: 10px; }
.icm-card.icm-view-compact .icm-thumb { border-radius: var(--lumiverse-radius); }
.icm-thumb { position: relative; aspect-ratio: 2 / 3; min-height: 96px; border-radius: calc(var(--lumiverse-radius) + 2px); overflow: hidden; cursor: pointer; background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); display: flex; align-items: center; justify-content: center; }
.icm-thumb > img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; max-width: none; max-height: none; object-fit: cover; }
.icm-card:hover .icm-thumb { border-color: var(--lumiverse-primary); transition: background-color .12s, border-color .12s; }
.icm-card.icm-sel .icm-thumb { outline: 2px solid var(--lumiverse-primary); outline-offset: 1px; }
.icm-initial { font-size: 24px; color: var(--lumiverse-text-dim,#888); }
.icm-cname { font-size: 11px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; }
.icm-cmeta { display: flex; gap: 3px; flex-wrap: wrap; justify-content: center; }
.icm-lsub { font-size: 10px; color: var(--lumiverse-text-muted,#999); }
.icm-ctools { position: absolute; left: 3px; bottom: 3px; display: flex; gap: 3px; opacity: 0; }
.icm-card:hover .icm-ctools { opacity: 1; }
.icm-tick { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; line-height: 20px; text-align: center; font-size: 12px; border-radius: 50%; background: var(--lumiverse-primary); color: #000; font-weight: 700; pointer-events: none; }
.icm-card .icm-star { position: absolute; top: 3px; right: 3px; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; cursor: pointer; color: #fff; background: rgba(0,0,0,.5); border: 0; border-radius: 50%; opacity: 0; }
.icm-card:hover .icm-star, .icm-card .icm-star.on { opacity: 1; }
.icm-card .icm-star.on { color: #ffd54a; }

/* ---- list view ---- */
.icm-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding: 2px 8px 12px; }
.icm-lrow { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: var(--lumiverse-radius); cursor: pointer; border: 1px solid transparent; }
.icm-lrow:hover { background: var(--lumiverse-fill); }
.icm-lrow.icm-sel { border-color: var(--lumiverse-primary); background: var(--lumiverse-fill); }
.icm-lthumb { flex: 0 0 auto; width: 34px; height: 46px; border-radius: 5px; overflow: hidden; position: relative; background: var(--lumiverse-fill); border: 1px solid var(--lumiverse-border); }
.icm-lthumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }.icm-lbody { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.icm-lname { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.icm-lmeta { display: flex; gap: 5px; align-items: center; }
.icm-lrow .icm-star { position: static; opacity: 0; width: 24px; height: 24px; background: none; color: var(--lumiverse-text-muted,#999); }
.icm-lrow:hover .icm-star, .icm-lrow .icm-star.on { opacity: 1; }
.icm-lrow .icm-star.on { color: #ffd54a; }

/* ---- batch ---- */
.icm-batchbar { display: flex; align-items: center; gap: 6px; padding: 8px 10px; flex: 0 0 auto; background: var(--lumiverse-bg-elevated,#1c1c1f); border-top: 1px solid var(--lumiverse-border); flex-wrap: wrap; }
.icm-batchcount { flex: 1; font-size: 12px; }
.icm-pager { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 8px; flex: 0 0 auto; }
.icm-empty { flex: 1; display: flex; align-items: center; justify-content: center; padding: 28px; color: var(--lumiverse-text-muted,#999); font-size: 12px; text-align: center; }

/* ---- context menu ---- */
.icm-menu { position: fixed; z-index: 2147483001; min-width: 190px; padding: 4px; background: var(--lumiverse-bg-elevated,#1c1c1f); border: 1px solid var(--lumiverse-border); border-radius: calc(var(--lumiverse-radius) + 1px); box-shadow: 0 12px 32px rgba(0,0,0,.5); display: flex; flex-direction: column; }
.icm-menuitem { display: flex; align-items: center; gap: 8px; padding: 6px 9px; font: inherit; font-size: 12px; text-align: left; cursor: pointer; color: inherit; background: none; border: 0; border-radius: 5px; }
.icm-menuitem:hover { background: var(--lumiverse-fill); }

/* ---- modal ---- */
.icm-modalback { position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; padding: 20px; }
.icm-modal { width: min(430px, 100%); max-height: 82vh; overflow-y: auto; display: flex; flex-direction: column; gap: 9px; padding: 13px; box-sizing: border-box; background: var(--lumiverse-bg-elevated,#1c1c1f); border: 1px solid var(--lumiverse-border); border-radius: calc(var(--lumiverse-radius) + 2px); box-shadow: 0 16px 48px rgba(0,0,0,.55); }
.icm-mtitle { font-weight: 600; font-size: 13px; }
.icm-mlist { display: flex; flex-direction: column; overflow-y: auto; min-height: 120px; max-height: 44vh; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); }
.icm-mitem { padding: 6px 10px; font: inherit; font-size: 12px; text-align: left; cursor: pointer; color: inherit; background: none; border: 0; border-bottom: 1px solid var(--lumiverse-border); }
.icm-mitem:last-child { border-bottom: 0; }
.icm-mitem:hover { background: var(--lumiverse-fill); }
.icm-mitem-new { color: var(--lumiverse-primary); }
.icm-mfoot { display: flex; gap: 6px; justify-content: flex-end; }
.icm-mtext { font-size: 12.5px; line-height: 1.5; white-space: pre-line; }
.icm-suggest { display: flex; gap: 4px; flex-wrap: wrap; max-height: 92px; overflow-y: auto; }
.icm-suggest .icm-chip { cursor: pointer; }
.icm-mcheck { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
.icm-mcheck input { accent-color: var(--lumiverse-primary); cursor: pointer; }
.icm-danger-solid { background: #b3383a; border-color: #b3383a; color: #fff; }
.icm-danger-solid:hover { background: #c94446; border-color: #c94446; }

/* ---- folder icon picker ---- */
.icm-fpreview { position: relative; display: flex; align-items: center; gap: 8px; padding: 6px 8px; min-height: 42px; border: 1px dashed var(--lumiverse-border); border-radius: var(--lumiverse-radius); overflow: hidden; }
.icm-fpreviewrow { position: relative; display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
/* The reframe box: the banner at a readable size, with a crosshair for the
   focus point. Drag to move it, the zoom slider to tighten the crop. */
.icm-crop { position: relative; height: 132px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); overflow: hidden; cursor: grab; touch-action: none; background: var(--lumiverse-fill); }
.icm-crop.icm-cropdrag { cursor: grabbing; }
.icm-cropimg { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center; user-select: none; pointer-events: none; }
.icm-cropline { position: absolute; pointer-events: none; background: var(--lumiverse-primary); opacity: .85; box-shadow: 0 0 0 1px rgba(0,0,0,.5); }
.icm-cropline-x { left: 0; right: 0; height: 1px; }
.icm-cropline-y { top: 0; bottom: 0; width: 1px; }
.icm-crophint { position: absolute; left: 6px; bottom: 5px; padding: 1px 6px; font-size: 10px; border-radius: 999px; background: rgba(0,0,0,.55); color: #fff; pointer-events: none; }
.icm-mlabel { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--lumiverse-text-muted,#999); }
.icm-modal-crop { width: min(560px, 92vw); }
.icm-cropstage { position: relative; height: 380px; border: 1px solid var(--lumiverse-border); border-radius: var(--lumiverse-radius); overflow: hidden; background: repeating-conic-gradient(rgba(255,255,255,.08) 0% 25%, transparent 0% 50%) 0 0 / 18px 18px; cursor: crosshair; touch-action: none; user-select: none; }
.icm-cropstageimg { display: block; width: 100%; height: 100%; object-fit: contain; pointer-events: none; position: absolute; inset: 0; }
.icm-lassocanvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; cursor: crosshair; }
.icm-lassotools { display: flex; gap: 6px; }
.icm-logorow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.icm-sliderrow { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.icm-modal input[type="range"] { width: 100%; accent-color: var(--lumiverse-primary); }
.icm-fpreviewicon { font-size: 20px; }
.icm-fpreviewname { font-weight: 600; }
.icm-glyphgrid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; }
.icm-glyph { display: flex; align-items: center; justify-content: center; aspect-ratio: 1; padding: 0; font-size: 17px; cursor: pointer; background: var(--lumiverse-fill); border: 1px solid transparent; border-radius: 6px; }
.icm-glyph:hover { border-color: var(--lumiverse-border); }
.icm-glyph.on { border-color: var(--lumiverse-primary); background: var(--lumiverse-bg-elevated,#26262a); }
.icm-colorrow { display: flex; gap: 6px; flex-wrap: wrap; }
.icm-swatch { width: 20px; height: 20px; padding: 0; cursor: pointer; border: 1px solid var(--lumiverse-border); border-radius: 50%; }
.icm-swatch.on { outline: 2px solid var(--lumiverse-primary); outline-offset: 1px; }

/* ---- settings page ---- */
.icm-settingshead { display: flex; align-items: center; gap: 8px; padding: 10px 10px 6px; flex: 0 0 auto; }
.icm-settings { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 10px 16px; display: flex; flex-direction: column; gap: 14px; }
.icm-setgroup { display: flex; flex-direction: column; gap: 2px; }
.icm-setlabel { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--lumiverse-text-muted,#999); padding: 2px 0 4px; }
.icm-setrow { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--lumiverse-border); cursor: pointer; }
.icm-setrow:last-child { border-bottom: 0; }
.icm-settext { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.icm-setrow input[type=checkbox] { flex: 0 0 auto; width: 16px; height: 16px; accent-color: var(--lumiverse-primary); cursor: pointer; }
.icm-setrow .icm-select { flex: 0 0 auto; width: 130px; }
.icm-setrow .icm-slider { flex: 0 0 120px; }
.icm-busy { padding: 0 10px; }
/* While the sidebar is dragged the grid holds its measured width and the cards
   stop being laid out; widths come back on release. contain:strict isolates the
   grid so the panel edge can move without touching cards. */
.icm.icm-freezing .icm-grid { contain: strict; }
.icm.icm-freezing .icm-card { content-visibility: hidden; }
`;

// src/frontend.ts
var panelSettings = { ...DEFAULT_PANEL_SETTINGS };
var prefs = { ...DEFAULT_PREFS };
var disposed = false;
var panelSettingsEdited = false;
var prefsEdited = false;
var panel = null;
var repaint = null;
var PREFS_CACHE = "ikarus_char_manager:prefs";
function setup(ctx) {
  bindContext(ctx);
  disposed = false;
  const removeStyle = ctx.dom.addStyle(PANEL_CSS);
  try {
    const cached = localStorage.getItem(PREFS_CACHE);
    if (cached)
      prefs = sanitizePrefs(JSON.parse(cached));
  } catch {}
  const factory = (saveSettings, savePrefs) => {
    const host = mountPanel((patch) => {
      panelSettingsEdited = true;
      panelSettings = sanitizePanelSettings({ ...panelSettings, ...patch });
      saveSettings(panelSettings);
    }, (patch) => {
      prefsEdited = true;
      prefs = sanitizePrefs({ ...prefs, ...patch });
      savePrefs(prefs);
      try {
        localStorage.setItem(PREFS_CACHE, JSON.stringify(prefs));
      } catch {}
    }, { settings: panelSettings, prefs });
    panel = host;
    repaint = host.paint;
    return host;
  };
  const offBackend = ctx.onBackendMessage?.((raw) => {
    if (disposed)
      return;
    const message = raw;
    if (message?.type !== "state")
      return;
    let changed = false;
    if (!prefsEdited && message.prefs && typeof message.prefs === "object" && Object.keys(message.prefs).length) {
      prefs = sanitizePrefs(message.prefs);
      changed = true;
    }
    if (!panelSettingsEdited && message.settings && typeof message.settings === "object" && Object.keys(message.settings).length) {
      panelSettings = sanitizePanelSettings(message.settings);
      changed = true;
    }
    if (!changed)
      return;
    panel?.adopt(panelSettings, prefs);
  });
  try {
    ctx.sendToBackend({ type: "hello" });
  } catch {}
  try {
    registerPanelPage(factory);
  } catch (error) {
    console.error(`[ikarus_char_manager] could not register the tab: ${String(error?.message ?? error)}`);
  }
  console.info("[ikarus_char_manager] Characters tab ready.");
  return () => {
    disposed = true;
    try {
      offBackend?.();
    } catch {}
    panel = null;
    repaint = null;
    try {
      removeStyle();
    } catch {}
  };
}
export {
  setup
};
