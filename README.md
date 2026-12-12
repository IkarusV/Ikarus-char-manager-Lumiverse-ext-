# Ikarus Char Manager

A **Lumiverse extension** that turns your character library into a real one. Nested folders, a breadcrumb, per-folder icons and colours, one-click organisation by tag in its own sidebar tab, with the host's own browser left untouched.

Lumiverse gives every character exactly **one flat folder** string. This panel reads a `/` in that name as hierarchy, so the library you already have nests the moment you install it.

<img src="docs/home-folders.png" width="900" alt="The Characters tab: folders only, no wall of cards">

## Features

- **Nested folders, no migration** — a folder name *is* its path. `Cartoon/winxClub` nests under `Cartoon`; type `Anime/shonen/Naruto` and all three levels appear even if only the last one exists.
- **Folders only on the landing page** — no wall of cards. Open a folder to see its characters, like a file manager. Anything unfiled lives in **Unsorted**.
- **One click per character** — inside a folder, press **New folder**, pick a suggested chip (its name comes from the tags of the cards around you) and Create. The folder is made *and* every matching card is filed into it in the same step. ☑ *Also move the matching cards into it*, on by default.
- **Breadcrumb** — `All / Cartoon / winxClub`, click any level to jump.
- **Per-folder style** — 🎨 icon and colour, ✎ rename or move the whole branch, 🗑 delete. Renaming a branch keeps every character's own subpath, and icons travel with it.
- **Custom folder art** — upload a banner image and it is drawn behind that folder's row. Drag inside the preview to choose what the row shows, then zoom to tighten the crop, exactly like setting a profile picture. A separate icon image (or any of the built-in emoji) sits beside the name, so the banner is the backdrop and the icon is the badge. Icons can be **lassoed by hand** to any shape and keep real transparency, and a painted checkerboard is stripped out automatically.
- **Global folder size** — one slider scales every folder row from 90% to 300%. Not just the box: the name, the count and the icon grow with it, so a tall folder is a banner with readable text rather than a big empty strip.
- **A folder area you can size** — the folder zone used to stop at a third of the panel, which fits barely three banners once you scale them up. Give it as much height as you like: drag the handle under the folders, or set it in Settings, up to 900px. It stays scrollable, so a short list does not leave a gap.
- **Folder counts** — the number of characters at or below each folder, right on the row.
- **Search the whole library** by name, folder, tags and creator, regardless of where you are standing.
- **Tag filters** — include and exclude chips, plus favourites-only and a favourites star on every card.
- **Batch moves** — tick cards (or Ctrl/Shift-click), then **Move…** to any folder or typed path. Selecting never scrolls you back to the top, so a long list can be picked through in one pass. Refusals are reported instead of silently dropped.
- **Visible tags under each card**, with the folder path as a per-card option.
- **Three views** — grid, small tiles, list with column count, card size and per-page controls.
- **Deleting a folder never deletes a character** its cards move up one level, exactly like the host's own folder delete.

<img src="docs/nested-folders.png" width="900" alt="Nested folders, and the tags visible under each card">

<img src="docs/folder-look.png" width="440" alt="The folder look dialog: banner with drag-to-focus, logo strength, zoom, icon image and colour">

## Installation

### Via Lumiverse
1. Open Lumiverse → **Settings → Extensions**
2. Choose **Install from URL**
3. Paste: `https://github.com/IkarusV/Ikarus-char-manager-Lumiverse-ext-`
4. Enable it, then reload the page

### Manual
```bash
git clone https://github.com/IkarusV/Ikarus-char-manager-Lumiverse-ext-.git
```
Drop the folder into your Lumiverse `data/extensions/` directory as `ikarus_char_manager/`, then enable it in **Settings → Extensions**. The pre-built `dist/` is included, so nothing needs compiling.

## Usage

Open the **Characters** tab in the sidebar.

| | |
|---|---|
| **+** | new folder — a `/` nests it |
| **⟳** | re-read the library |
| **Search** | name, folder, tag and creator |
| **★** | favourites only |
| **Views** | grid · small tiles · list |

Right-click any folder row or character card for its full menu.

### Creating folders where you are
Inside a folder, a **New folder inside this one** row sits at the bottom of the list. The suggested chips come from the tags of the cards in front of you so in a folder of Winx cards you get *Stella, Bloom, Musa, Aisha, Flora*. Pick one, press Create, and those cards move in with it. That is the fastest way to go from one big folder to one folder per character.

<img src="docs/new-folder.png" width="600" alt="New folder: tag suggestions, and the move-matching-cards checkbox">

### Toolbar

Favourites, favourites-only, tag filters, batch select, panel settings and the resize freeze toggle.

<img src="docs/toolbar.png" width="900" alt="Toolbar: search, new folder, reload, views, sort, favourites, tag filter, batch select, settings">

### Batch select

Tick the cards and move them all at once to a folder from the list or any path you type.

<img src="docs/batch-select.png" width="900" alt="Batch selection with a move bar">

### Folder look

Right-click a folder, or use the palette button on its row, to open **Folder look**. Upload a banner image, drag inside it to set what the row shows, then use **Logo strength** and **Zoom** to taste. The preview row underneath is the real thing, at the real proportions. **Icon image** is separate: that is the badge beside the name, not the backdrop.

<img src="docs/folder-look.png" width="440" alt="The folder look dialog: banner with drag-to-focus, logo strength, zoom, icon image and colour">

#### Cutting an icon out by hand

An icon is usually a logo or a character on a flat backdrop, and a rectangular crop cannot cut that out — its corners keep whatever was behind the subject. **Lasso…** fixes that. Draw any closed shape around the part you want, and everything outside it becomes transparent.

- Draw freehand with the mouse or a pen. The line follows the pointer exactly, and shows the closing edge as you go, because the cut is always the closed shape.
- **Undo point** steps back one sample; **Clear** starts again. The readout tells you what you are keeping as you draw — `Keeping 13,660 px of 200 × 200 (34.1%), 61 points`.
- The stroke is smoothed before the cut, so a shaky hand still produces a clean edge.
- The result is trimmed tight to your shape, not to the whole image, so a face drawn in one corner of a 4000px sheet becomes a sensible-sized icon.
- Output is PNG with a real alpha channel, so it sits on the sidebar with no white box behind it.

#### Transparent images that are not transparent

A lot of "transparent PNG" downloads are a screenshot of a transparency preview: the file has an alpha channel, but every pixel is opaque and the checkerboard is *painted into the pixels* as alternating white and light grey. Uploaded as-is, that reads as a white box — because it is one.

**Strip checkerboard** finds that pattern and knocks it out to real transparency. It is deliberately conservative: both greys must be present, near-neutral, bright, and cover most of a corner. A photo with a white wall, a flat white background, or an image that already has alpha is left completely alone. Folders also run this automatically on upload, and never on character avatars — a grey studio backdrop must not be mistaken for a preview pattern.

#### Character avatars

Select a few characters and press **Make transparent…** to key a flat white backdrop out of their avatars. This is a flood fill from the edges only, so white that is *enclosed* by the artwork — a shirt, a highlight — is kept. Each result is checked and written back through the host's own avatar route, and anything skipped is reported rather than silently dropped.

> Character avatars themselves are stored and cropped by Lumiverse, not by this panel. The lasso applies to folder icons.

### Settings

Everything the panel shows is yours to turn off: names, tags, folder path, avatars, view, columns, card size, per page, default sort and direction. **Folder height** scales every folder row and everything inside it, from 90% to 300%, and **Folder area height** caps how tall the folder zone can get (drag the handle under the folders instead, if you prefer).

<img src="docs/settings.png" width="800" alt="Panel settings">

## How it works

Everything goes through Lumiverse's own session API (`/api/v1/…`, cookie auth, same origin) the same calls the character editor makes:

- `GET /characters?limit&offset` — the library
- `PUT /characters/:id { folder }` — file a character, then read it back to verify
- `GET` / `PUT /settings/characterFolders` — the folder list, so folders you create here also appear in the native browser

Folder order is alphabetical and numeric-aware (`Season 2` before `Season 10`), and path matching ignores case, as host folders do. The panel is themed entirely through the host's CSS variables, so custom themes carry over.

Images you upload are downscaled before they are stored, banners to a 900px long edge and icons to 128px, so a folder can have real art without making saves heavy. Banners are stored as WebP for size; icons are stored as PNG, because WebP quantises alpha and leaves a grey fringe around a cut-out on a dark sidebar.

## License

MIT
