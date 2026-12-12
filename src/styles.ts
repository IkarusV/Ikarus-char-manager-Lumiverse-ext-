/**
 * Panel styles.
 *
 * Everything is themed from the host's CSS variables so the panel follows the
 * user's theme (including custom ones). Class names are prefixed `icm-`.
 *
 * `--icm-card` is set on the panel root from the size slider; the grid uses it as
 * its minimum column width, so the slider actually resizes cards instead of just
 * changing a number.
 */
export const PANEL_CSS = `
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
`
