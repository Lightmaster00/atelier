<img src="public/logo.svg" width="96" alt="">

# Atelier

Self-hosted web app (**Atelier**) to manage a 3D model library: per-model pages, automatic metadata (license, character, creator, completeness), multilingual search, printers and materials. Full design document in [Library 3d.md](./Library%203d.md).

> **Status: 0.3 — V1a + V1b complete, reliable on large libraries (tested with 5,000 models / 188,000 files).** Robot (inventory, types, variants, completeness, arrival folder, optional Ollama AI suggestion), authenticated REST API (~30 endpoints), 10-page UI with STL/OBJ 3D viewer and spool QR codes, admin/member accounts + per-device tokens, bilingual FR/EN interface (English default, switcher in the top bar). Remaining: optional OrcaSlicer CLI, V2 (fleet, maintenance, costs).
>
> The name `atelier` is already taken on npm and as a GitHub org; the project is published under [github.com/Lightmaster00/atelier](https://github.com/Lightmaster00/atelier), with the Docker image on GHCR (`ghcr.io/lightmaster00/atelier`).

## Structure

```
app/pages/            Nuxt UI: index (library), models/[id] (model page),
                      materials, printers, history, files (queues), settings
app/i18n/             EN and FR dictionaries + useI18n composable
server/api/           REST API: models, facets, scan, drops, organize, printers,
                      presets, materials, prints, estimate, export, file,
                      decoupes/upload, settings, spoolman/import
shared/
  db.ts               SQLite (better-sqlite3) + FTS5 trigram — API and robot
  assembly.ts         Assembled or side by side, parts shown by default
  summary.ts          Size, material, cost and printers for one model
  library.ts          Search, filters, sorting, tags, 0.2 migrations
  identify.ts         Matching rules: what is certain, what is a question
  cleanup.ts          “To clean up”: creators, licenses, probable duplicates
  geometry.ts         STL/OBJ/3MF → bounding box, volume, “does it fit”, max scale
robot/
  index.ts            Scan at startup then nightly + arrival-folder watching
  inventory.ts        Inventory: files, variants, type, completeness, geometry
  previews.ts         Dimensions, light 3D previews, pictures (background)
  render.ts           Small software renderer (no graphics card needed)
  layout.ts           Meaning of each folder level (4 or 5 levels, or ATELIER_LAYOUT)
  sheet.ts            Reads existing model.json sheets (never modified)
  licenses.ts         Self-built license dictionary (Info.nfo, parentheses)
  types.ts            Classification (tabletop mini, bust, chibi, décor…)
  variants.ts         Recognized variants (Supported, SFW, scales 1/4–1/24…)
  completeness.ts     Complete / Incomplete x/y / numbered gaps / L-R pairs
  sources.ts          Cults3D, MyMiniFactory, Thingiverse, SearXNG, link previews
  identify.ts         Identification robot: search, filing, undo
  drops.ts            Added files: extraction, naming, filing, duplicates; arrival folder
  organize.ts         Organizer: folder and file names, journal, undo
  thumbs.ts           Small copies of the photos
  meta.ts             .meta3d.json — source of truth, manual locks
Dockerfile            One container: Nitro + robot
docker-compose.yml    Unraid setup (parts, arrival, appdata)
```

## Getting started (Docker only)

The application runs in **a single Docker container** hosting the UI, the API and the robot. No Node or npm needed to use it.

```bash
docker compose up --build -d     # then http://localhost:3000
```

Before: adjust the paths in `docker-compose.yml` (library, arrival folder, appdata) — Unraid defaults:

- `/mnt/user/medias/library/print` → library + arrival folder
- `/mnt/user/appdata/atelier` → SQLite database, license dictionary, cache

The robot writes a hidden `.meta3d.json` in each model folder and feeds the SQLite index (rebuildable). It writes nothing else inside the library, unless the identification robot is switched on.

### Identification robot

*To clean up → To identify* looks models up on the internet, then renames and files them (`Category / License / Creator / Collection / Model`).

1. Add at least one source on that page. Keys can also come from the environment.

   | Source | What it needs | Environment |
   | --- | --- | --- |
   | Cults3D | nickname + API key | `ATELIER_CULTS_USER`, `ATELIER_CULTS_KEY` |
   | MyMiniFactory | API key | `ATELIER_MMF_KEY` |
   | Thingiverse | app token | `ATELIER_THINGIVERSE_TOKEN` |
   | SearXNG (self-hosted) | its address, with `json` in `search.formats` of `settings.yml` | `ATELIER_SEARXNG_URL` |

2. Pick a mode. Start with “suggests” to see what it finds.

The names of your models are sent to the sources you configured, and to no one else. The robot adds one picture (`cover_web.*`) to models that have none. Models put in `a-identifier`, next to the library folder, are treated first: mount the folder that contains both (`/data/library`), not `parts` alone.

### Corrections in bulk

Put a file such as `.corrections/january.json` in the library folder, or next to it. The robot applies it within seconds and writes `january.result.json`:

```json
{ "items": [
  { "op": "set", "path": "figures/Original/Studio/Uncategorized/Pikachu", "license": "Pokémon" },
  { "op": "split", "path": "figures/Original/Studio/Uncategorized/Pack" },
  { "op": "merge", "paths": ["figures/A/B/C/STL", "figures/A/B/C/Presupported"], "name": "Real name" },
  { "op": "duplicates" }
] }
```

Exact copies go to `_doublons`, next to the library folder. Nothing is deleted.

On first launch, the sign-in page offers to **create the administrator account** (guided setup). Members browse, print and record; the administrator manages printers, settings, materials and tidying. Per-device access tokens (`Settings` → API) let third-party tools and the future mobile app connect.

> The npm scripts (`npm run dev`, `npm run robot`, `npm test`) exist for contributors modifying the code, not for daily use. The test suite covers mesh geometry (STL/OBJ/3MF), robot rules (types, variants, completeness) and Spoolman parsers.

## Publishing (open source)

- License: **AGPL-3.0** ([LICENSE](./LICENSE)), contributions under a simple CLA — see [CONTRIBUTING.md](./CONTRIBUTING.md).
- Unraid template: [atelier.xml](./atelier.xml), pointing at `ghcr.io/lightmaster00/atelier:latest` (installable directly from the file URL).
- Docker image published on GHCR on every `v*` tag (workflow `.github/workflows/docker-publish.yml`); `docker-compose.yml` provided as an alternative.

## Network security

The API refuses any unencrypted remote connection: the local network (localhost, private IPs, Tailscale/WireGuard VPNs) may use HTTP; beyond that, HTTPS is required. To expose the service outside the local network, use an HTTPS reverse proxy (Nginx Proxy Manager, Traefik, Caddy) or a VPN — never direct plaintext Internet exposure.

## Firm principles (reminder)

- The app never deletes a library file (only what was set aside beside the library, folder by folder, when an administrator asks for it); no hashing inside `parts`.
- Any manual correction is locked and never overwritten by the robot.
- No slicer code reused; export via one-click download.