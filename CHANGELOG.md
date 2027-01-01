# Changelog

All notable changes to this project are documented in this file.

## 0.15.2 — January 1, 2027

- In the banner, only the button opens the model: neither its photo nor its name does.
- A photo opens in large inside Atelier, with the next ones a key away, instead of a bare file in a new tab.

## 0.15.1 — January 1, 2027

- **Atelier picks the right picture.** It measures the pictures of each model and takes an upright one that shows it, before the adverts as wide as a page and the assembly guides. A photo added by hand always comes first.
- The banner only shows upright and large photos, each card in the shape of its photo: no band, nothing cut.
- The bar at the top takes the colour of the banner again when coming back to the home page.

## 0.15.0 — January 1, 2027

- **The banner is a carousel**: a few models by their photo, each in a card on its own colour. Buttons, arrow keys, a swipe or a click on the next card turn them; “Show others” draws another handful.
- Browsers drop the icon of the old logo.

## 0.14.1 — January 1, 2027

- **A logo of its own**: an A printed layer by layer, the last one still hot. In the bar, on the sign-in page, in the tab of the browser, on the phone and in Unraid.

## 0.14.0 — January 1, 2027

- **The photo comes first.** The banner of the home page shows the photo of the model of the day, in large, instead of its 3D parts; the page of a model opens on its photo, with the 3D view one button away.
- **Export fixed.** One part is saved under its own format (it was named .zip); two parts of the same name in different folders are both in the archive, which is now written as it is sent, whatever its size.
- The image is built with the exact versions of the libraries the tests ran with.
- A model that is no longer there says so, instead of loading for ever. An address that does not exist has a page of its own, instead of a security message.

## 0.13.2 — December 31, 2026

- **No more picture of a neighbour.** The picture search took a “Viking King” for the model named “King”. The title or the address of the page must now hold the name of the model and no other word, and name the studio. What the search had found is looked for again by this rule.
- Two more ways to reach the page of a studio: names with an apostrophe, and models told apart by a number.

## 0.13.1 — December 31, 2026

- **Photos arrive much faster, and in full size.** Reading large 3D files kept the robot busy long enough for the pages and photos it had asked for to be given up. That reading now has a program of its own; identification and arrivals no longer wait for it either.
- A studio's site that does not answer is asked again later, instead of being replaced by a small picture from a search. The small pictures taken by 0.13.0 are looked for again, once.

## 0.13.0 — December 31, 2026

- The robot looks for the photo of the models that only lack one: on the page of the studio when it has one per model (STLFLIX), else in the picture search, where the studio and every word of the name must be read. It runs with the automatic identification.
- The page of a model says where its photo was found, and "Not this model" takes it back for good.
- The generic picture that sites show for every link is no longer taken for a photo.
- Files added by the robot or the page of a model belong to the owner of the library.

## 0.12.0 — December 31, 2026

- Three states for the models: complete (3D parts, universe, creator, photo), no photo, to finish. They are counted at the top of the library and sort themselves: a model changes state as soon as it gets what it lacked.
- The home page shows only complete models.
- The page of a model says what is missing, and a photo can be added there. It is saved in the folder of the model.

## 0.11.0 — December 31, 2026

New design.

- Every model is a poster in its own colour. The drawings made by the robot take that colour on screen; none is redone.
- The library opens on a model of the day in 3D, a shelf per category and the names of the universes in full letters.
- Three places instead of nine: Library, Printing, Arrivals. On a phone they sit under the thumb.
- A model fills its page. Pick the colour of the resin: its own, grey, ivory, or one per part.
- On a large screen the 3D view swaps its light copy for the real STL files, up to 80 MB and 12 parts.
- "License" is now called "universe" on screen. The folders and the API keep their names.

## 0.10.0 — December 31, 2026

- A model can be renamed and moved to another category or collection, alone or many at once. Its folder follows.
- Clean up, "With supports": models that hold the same parts bare and with supports. One button takes the second ones out; a part without a bare version always stays.
- Clean up, "Archives": models that are only a .zip, .rar or .7z are opened in place.
- Clean up, "Set aside": what was taken out of the library, its size, the room left on the disk, and a button to delete it for good.
- The menu shows what the robot is doing and how far it is.
- A batch of corrections stopped by a restart goes on where it was.
- A model moved to another category stays there, even when its old sheet names the former one.

## 0.9.11 — December 31, 2026

- "Probably incomplete" only shows when a part is really missing from a numbered series. "easter_egg" or a figure with one separate arm no longer count.
- Lamps, vases, holders and boxes dropped into Atelier go to Home, not to Figures. Bulk corrections can change the category of a model.
- A sentence describing a model is no longer used as its name.

## 0.9.10 — December 30, 2026

- Bulk corrections: `aside` takes files out of their models, supported versions for one, to a folder beside the library. A model always keeps something to print, and nothing is deleted.
- Bulk corrections: a big pack shared out between many models is read again once, at the end, not after each of them.

## 0.9.9 — December 29, 2026

- Atelier keeps answering while bulk corrections run, and models with thousands of files are merged much faster.

## 0.9.8 — December 29, 2026

- Bulk corrections: a figure put together by `assemble` can join a collection, so a yearly bundle can be cut into its figures, month by month.

## 0.9.7 — December 29, 2026

- Bulk corrections: `adopt` also takes parts that sit in another model by mistake. A part the right model already has goes to `_doublons`, and a model left with nothing to print is put away.

## 0.9.6 — December 29, 2026

- Bulk corrections: a part shared by two versions of a figure (filament and resin) stays in both. `assemble` used to keep one and send the other to `_doublons`; `adopt` brings such parts back.

## 0.9.5 — December 29, 2026

- Bulk corrections: `adopt` moves photos or parts found elsewhere into a model, and `list` gives the files of every model without walking the disks over the network.

## 0.9.4 — December 28, 2026

0.9.3 was published by mistake before its changes were in: it is 0.9.2 under another number.

- Bulk corrections: `assemble` puts back together figures scattered over several folders, as an archive in several parts leaves them, and `scan` reads the folders again. A file already there, byte for byte, goes to `_doublons`.
- A dependency with a known vulnerability (node-forge) is updated.

## 0.9.2 — December 28, 2026

- Names lose more of what the folder above already says: “Ellen Joe (ZZZ)”, “Shion (Tensei Slime)”, “Lady Liadrin - World of Warcraft”, and the shop or file remarks at the end.
- “Avatar” (Cameron) and “Avatar (Airbender)” are two licenses again.
- Bulk corrections: `unpack` turns a pack into one model per figure, and `tidy` sweeps the library. Files and pictures that belong to no model go to `_restes` beside the library, empty folders go. No file is deleted, and 3D files without a model are only reported.

## 0.9.1 — December 27, 2026

- The robot asks for more proof. One part in common with a bundle no longer names a creator, nor does one signed figure in a folder of several; shops (CGTrader, Cults3D…) are no creators. What 0.9.0 had filed on such grounds goes back to the waiting folder at the first start.
- Figures taken out of a bundle lose the creator's name from their own (“Chibi Flash - Gambody”).
- A folder signed by its creator is also taken out of a bundle nobody signed.
- Bulk corrections can send a model back to identification: `{ "op": "hold", "path": "…" }`.

## 0.9.0 — December 27, 2026

**Identification**

- **Photos are compared.** The robot also searches pictures through SearXNG; when one of them is a photo of the model, resized or cropped, the page behind it gives the name and the creator. Two pages claiming the same photo are left to you.
- **It reads inside the folders:** “helmet_by_do3d.stl”, a “Files Sanix” folder, the way Gambody numbers its parts, or a part that is, byte for byte, in a model whose creator is known.
- A folder that holds figures by several creators is taken apart, each figure is filed on its own.
- **An unknown creator no longer blocks anything.** A name is enough to file a model; it used to be impossible.
- Models the robot had given up on are looked at again.

**Interface**

- **Library:** one wall of licenses, creators or models, one row of controls, one search field. The panels, the list of links and the rows of small buttons are gone.
- **To identify:** the models first. Tick several, or a whole pack, and file them at once; open one to see the pages found beside it. The keys and modes of the robot moved to Settings.
- Same page head, same tiles, same menus everywhere. Settings read in two columns. “12 models” instead of “12 model(s)”.

## 0.8.3 — December 25, 2026

- **“To print” opens again.** The page crashed on every visit since a rename, and stayed empty. A new check stops this kind of error before publishing.
- **Shorter menu:** five entries instead of nine. Materials, printers and history share one page with tabs; so do “To identify”, “To clean up” and “Organize”.
- The library opens even when no printer has been added.
- If the robot stops, it starts again by itself. It used to stay off until the container was restarted.

## 0.8.2 — December 25, 2026

- Bulk corrections can gather the halves of one model: `{ "op": "gather", "path": "…", "from": "…" }`. What the first folder lacks joins it, compared byte for byte; what it already has goes to `_doublons`.
- A numbered sorting folder (“02 - DC”) is no longer taken for a creator. Identifications made that way are undone at the first start.

## 0.8.1 — December 24, 2026

- A model that is also inside a bigger bundle is no longer set aside as a copy, even when the bundle bears the name of its character or comes from the same collection.
- Bulk corrections can bring back the copies they set aside: `{ "op": "restore", "path": "<name of the corrections file>" }`.

## 0.8.0 — December 24, 2026

- **Corrections in bulk.** A JSON file dropped in `.corrections`, in the library or next to it, can rename and refile models, split a pack into models, gather the parts of one model, and find exact copies. The result of each item is written next to it.
- **Exact copies** are compared byte for byte (samples for big files) and set aside in `_doublons`, next to the library. Nothing is deleted. A figure that is also part of a bundle is not a copy.
- The robot no longer takes a sorting folder (“Uncategorized”, “Unknown”…) for a creator. Identifications made that way are undone at the first start.
- Folders that only hold pictures (“Renders”) are no longer listed as models.
- Cleaner names: “from <creator>”, repeated licenses, shop suffixes, multipart mentions. More spellings of licenses are recognised.

## 0.7.2 — December 24, 2026

- A collection that only repeats its creator or its license (“Collection 3DMomoji”) no longer gets a folder. The organizer checks every model again when its rules change.

## 0.7.1 — December 24, 2026

- A restart no longer reads the whole library again (twenty minutes with 190,000 files): added files, thumbnails and the organizer start at once, and the full pass keeps its daily rhythm.
- Files added while a full pass is running no longer wait for its end.

## 0.7.0 — December 24, 2026

- **Much faster pages.** Every picture used to be the original photo, read from the hard disk each time. Atelier now makes small copies (kept in appdata) and the browser keeps them. The robot runs at low priority, and stops reading meshes in the background while someone is browsing.
- **Add files** (new button, or drop them on any page): files, folders or archives (zip, 7z, rar, tar), as downloaded. Atelier opens them, finds the name, license and creator when they are written somewhere, files the model and shows it within seconds. Files already in the library are recognised, byte for byte, and not added twice.
- **The arrival folder** goes through the same path. It waits until a copy is finished; processed archives are kept in `_integrated`.
- **Organizer** (new page, off by default): renames and files every model by license, creator and collection. Readable folders, `lowercase_with_underscores` files, `model.json` kept in step. Never overwrites; every change is recorded first and can be undone; survives a power cut. Turn it on in the page or with `ATELIER_ORGANIZE=auto`.
- The identification robot can also be set from the environment: `ATELIER_IDENTIFY=propose` or `auto`.
- Folders and files created by Atelier belong to the owner of the library, not to root.
- Removed: the “To tidy” queue and its API (`/api/queue/tidy`), replaced by `/api/drops`.

## 0.6.1 — December 24, 2026

- New colours and shapes on the same layout: white panels on light grey, a floating navigation, rounder corners, a touch of blue, models lit on a neutral backdrop. The dark theme follows. New typeface (Onest).

## 0.6.0 — December 24, 2026

A new interface, built around the model maker's cutting mat.

- **Navigation on the side**, with categories, counts and a badge for what waits. On a phone it opens from the top bar.
- **Search from anywhere** (⌘K, Ctrl+K or `/`): models, licenses, creators and pages.
- **Library page**: the print queue, the models kept aside, low spools and recent arrivals come first.
- **Preview beside the grid**: pictures, height, parts and which printers fit, with ← → to go through the models. Large pictures, small pictures or table.
- Inside a license, its creators are one click away; inside a creator, its licenses.
- **Model page**: larger 3D view on the mat, picture strip, parts, print and history in tabs, and other models of the same license.
- **Materials** show the colour and what is left of each spool; **printers** show their build volume, all at the same scale.
- Searches list matching names first.
- Fixed: the printers page stayed blank as soon as a printer existed.

## 0.5.0 — December 23, 2026

The library is no longer one long list.

- **Library page by folders**: categories as tabs, then licenses with a picture, sorted by family (comics, video games, anime, films and series, tabletop, myths, original creations). Original creations are sorted by creator. Also: by creator, or every model as before.
- Inside a creator or a license, its collections are one click away.
- **Readable names**: “3DMomoji - Naruto-Kushina SFW&NSFW” is shown as “Kushina”, “Ebon Hawk - Gambody” as “Ebon Hawk”. Folders and files are not renamed, and the folder name stays searchable.
- Several spellings of one license (“OPM” / “One Punch Man”) are grouped. A license typed by hand is left alone.
- A `model.json` that says “Unknown Creator” no longer hides the creator given by the folder.
- API: `GET /api/browse`, and `category`, `collection`, `universe` filters on `/api/models`.

## 0.4.1 — December 23, 2026

Tuned on real searches.

- **Identification robot**: the artist is read in the summary of Cults3D and MakerWorld results; lists, profiles and other people's prints are no longer taken for model pages; titles lose the shop's decoration; a page renamed since is still recognized by its address.
- A creator signing without a dash (“Do3D Crane Gauntlet”, “Cleopatra CA3D”) is recognized.
- The version returned by `/api/health` and the API description is the real one (0.4.0 answered “0.3.0”).
- **Unraid template**: a single “3D folder” path (the folder that contains `parts`) replaces the separate library, arrival and sliced-files paths. With separate paths, the container could not see `a-identifier`, and filing a model copied it instead of moving it. Already installed: replace the “Library (parts)” path by one path, container side `/data/library`, host side the folder that contains `parts`.

## 0.4.0 — December 23, 2026

- **Identification robot**: looks models up on the internet, fills in name, creator, picture, description, tags and source link, then files the folder at its place. Off until you pick a mode on the new **To identify** page: “suggests” (nothing moves without a click) or “files alone when certain”.
- Sources: the official APIs of Cults3D, MyMiniFactory and Thingiverse with your own free keys, and your own SearXNG for the rest of the web. Each has a daily ceiling and rests when it refuses.
- Certain means proven: the folder itself names the creator found, or a long precise title about the right franchise with no rival. Everything else is a question, with your model drawn next to the pages found.
- Every filing is recorded and can be undone, names and picture included. Nothing is overwritten, even when two names differ only by their case.
- Models placed in an `a-identifier` folder next to the library wait there, out of the library, until they are identified (`ATELIER_IDENTIFY_PATH` to choose another folder).
- What was typed by hand always wins over what the robot finds. `model.json` sheets are still never modified.

## 0.3.0 — December 23, 2026

- **Assembled view**: every part of a model in one 3D view, STL, OBJ and 3MF. Parts exported in place are shown assembled, the others side by side; spread them apart, locate, hide or isolate one. Pre-supported copies and duplicate versions are left out by default.
- **Choose** page: large pictures in random order, a shortlist shared by the household, then a comparison of height, parts, material, cost, stock and printers.
- **Pictures drawn by the robot** for models without a photo.
- **New interface**: five menu entries instead of eight, filters on the side, light and dark themes, phone layout, model page built around the 3D view.
- Light previews are made in the background and stored in `appdata/previews` (about 0.5 MB per model). The library is only read. `ATELIER_PREVIEWS=off` turns them off. The model just opened, then the shortlist and the print queue, go first.
- Binary STL files of any size are measured.
- Fix: filament stock never appeared when printing on an FDM printer.

## 0.2.0 — December 23, 2026

### Library
- **Five-level libraries** (`Category / License / Creator / Collection / Model`) are recognized next to the classic four levels; `ATELIER_LAYOUT` describes any other order. New arrivals are filed with the same levels as the rest of the library.
- **`model.json` sheets** are read (license, creator, collection, type, characters, tags, NSFW flag, description, source). They are never modified.
- **Whole library reachable**: total count, “show more”, sorting, tags, “without license / tag” filters, filters kept in the address. NSFW models are hidden until asked for.
- **Bulk edit**: license, creator, type and tags on a selection or on every result.
- **To clean up** page: suggested creators, doubtful licenses, probable duplicates (same 3D file sizes). No file is moved or deleted.
- Dimensions and volumes are computed in the background, so the first inventory no longer waits for every mesh to be read.

### Fixes
- Files in sub-folders lost their folder: they could not be opened or exported, and variants were empty.
- Thumbnails pointed to the wrong folder.
- Manual corrections were overwritten in the database at the next scan.
- Removed models stayed in the library; they are now hidden and come back with their history. An unmounted share hides nothing.
- An orphan `.meta3d.json` made the scan fail.
- Print queue and history entries lost their variant at every scan.
- Quotes and other special characters in the search returned an error.
- 3D engine: binary STL files whose header starts with “solid” were unreadable; text STL files had no volume; 3MF volumes were wrong and ignored scale, position and sub-objects; OBJ files with negative indices were unreadable. Every mesh is measured again in the background.
- Counters such as “(235-250)” or “(2)” are no longer taken for licenses.

## Unreleased (included in 0.2.0)

### Print queue and successful prints
- **To print** page: a shared queue of models to print, with three statuses (to print, printing, done), a note and who added it. Add a model (or one variant) from its page; any signed-in account can use it.
- Model pages show the photos of their successful prints.
- Fix: in the print history, the model link opened the model whose id was the print's id.

### Container resilience (Unraid)
- Dockerfile now defaults `ATELIER_LIBRARY_PATH`, `ATELIER_ARRIVEE_PATH` and `ATELIER_APPDATA` to the standard mount points: mounting the volumes is enough, no extra environment variable required.
- `start.sh`: the API/UI is the primary process — a robot exit (misconfiguration or crash) no longer stops the whole container.
- Robot: the initial inventory retries every 5 minutes instead of crashing when the library share mounts late; arrival-folder watching starts immediately.

### Universal English project
- Whole codebase, docs and Unraid template translated to English; API error messages and robot logs/notes now in English. English is the default UI language (French still auto-detected from the browser and available via the switcher).
- Canonical enum values stored by the robot stay as-is (translated at display time); GHCR image reference lowercased in the Unraid template (`ghcr.io/lightmaster00/atelier`).

### 3MF and OBJ geometry
- Server-side geometry reading for **OBJ** meshes (fan-triangulated faces, `v`, `v/v/t`, `v//t` formats) and **3MF** (`3D/3dmodel.model`, millimeter/inch/meter units…): dimensions, signed volume and “does it fit” now available for these formats, like STL.
- Client 3D viewer extended to OBJ files (three.js `OBJLoader`); “View 3D” button shown for STL and OBJ.
- 5 new tests (OBJ/3MF parsers + `parseMesh` dispatcher): 36 total.

### FR/EN internationalization
- Fully translatable UI: `app/i18n/fr.ts` and `app/i18n/en.ts` dictionaries, home-grown `useI18n` composable (no external dependency).
- FR/EN switcher in the top bar; preference persisted (localStorage); browser language detected on first launch.
- Robot-provided enumerations translated at display: completeness, model type, print result, tidying confidence, technology (“does it fit” included).

## 0.1.0 — December 8, 2026

First complete version (V1a + V1b as the foundation).

### Metadata robot
- Model folder inventory (configurable depth, default 4), full rescan every night.
- License / character: `Info.nfo`, parenthesized names, self-built dictionary, optional Ollama AI suggestion (“To verify” queue below the threshold).
- Type (tabletop mini, bust, chibi, diorama, décor, functional part, figure…), recognized variants (Supported, SFW/NSFW, scales 1/4–1/24…).
- Completeness: `Info.nfo` reference, numbered-series gaps, left/right pairs, archives to extract.
- Per-model `.meta3d.json` = source of truth; manual corrections locked; orphan reconciliation (cleanup only on explicit request).
- Watched arrival folder: zip extraction, automatic filing at high confidence, “To tidy” queue otherwise; duplicates detected via SHA-256 fingerprints of incoming files only.

### Library and UI
- Per-model page: gallery, variant tabs, parts with dimensions and volume, STL 3D viewer (three.js), manual status (“verified complete”, “printed successfully”).
- Multilingual FR/EN/JA search (FTS5 trigram + LIKE fallback under 3 characters), filters by license, creator, type, completeness.
- Print panel: “does it fit” per printer (6 orientations), max scale, resin estimation (volume × support margin, time ≈ order of magnitude) and FDM (weight by density), cost and stock check.
- One-click slicer export (original file or grouped .zip, name carrying the model id); G-code/.ctb back via watched folder or drag-and-drop, automatic attachment.

### Materials and printers
- Manufacturers, products, spools/bottles; deduction when recording a print; “needs drying” alert; per-spool QR codes.
- Spoolman import: API (duplicate-free re-import) or dropped CSV/JSON file.
- Printers and presets; model catalog with pre-filling.

### History
- Complete entries (parts, printer, material, estimate, cost, result, cause, notes, photo).

### Technical
- Single Docker container: Nuxt UI + Nitro API + robot; SQLite FTS5 trigram; generated OpenAPI 3.1 (`/_openapi.json`, 43 routes).
- Admin/member accounts, cookie sessions, per-device tokens; unencrypted remote connections refused.
- Guided setup on first launch (Setup page).
- Test suite: unit tests on STL geometry, robot rules and Spoolman parsers (`npm test`).