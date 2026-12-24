# Contributing to Atelier

Thanks for your interest! Atelier is a self-hosted web app to manage a 3D model library. Full design document: [Library 3d.md](./Library%203d.md).

## License

The server is published under **AGPL-3.0** (see [LICENSE](./LICENSE)). Any external contribution implies agreeing to transfer reproduction rights on the community version (simple CLA: write “ICGA” in your commit message as contributor note).

## Firm project rules

These rules are not negotiable — a PR violating them will be refused:

- The app **never deletes nor overwrites** a library file. The organizer writes each change in `organize_moves` before acting, so that it can be finished, cancelled or undone. Loose files and folders of the arrival folder are copied, checked, then removed from there; archives are kept in `_integrated`.
- **No hashing** of existing library files; only incoming files (arrival folder, imports) are hashed, to detect duplicates.
- Any manual correction is **locked** and never overwritten by the robot.
- **No slicer code** (OrcaSlicer or any other) is reused in the app. An embedded slicer is not planned.
- No user-specific data in the code: paths, printers, library structure are settings or data files.

## Development environment

Node 22+ recommended (the container uses node:22).

```bash
npm install
cp .env.example .env   # adjust paths to a fake library
npm run dev            # UI on http://localhost:3000
npm run robot -- --once  # one full inventory pass
```

The robot writes a hidden `.meta3d.json` in each model folder and feeds the SQLite index (rebuildable). To test without risking your real library, mount a test folder.

## Structure

- `app/` — Nuxt UI (Vue 3), one page per screen; `app/i18n/` holds the EN/FR dictionaries
- `server/api/` — REST API (the whole UI goes through it)
- `shared/` — SQLite database (FTS5 trigram) and mesh geometry (STL/OBJ/3MF), shared between API and robot
- `robot/` — inventory, self-built license dictionary, arrival folder

## Conventions

- TypeScript everywhere; comments in English like the rest of the project.
- One API route = one file in `server/api/` (Nitro convention).
- Schema changes go through `shared/db.ts` (`CREATE TABLE IF NOT EXISTS` + error-tolerant `ALTER`).
- Test your change on a fake library before submitting; describe the test in the PR.

## License dictionary

The dictionary is a data file generated and enriched by the robot (`appdata/license-dictionary.json`). License and alias additions are welcome as PRs, with an example of a real folder name.