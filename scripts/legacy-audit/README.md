# legacy-audit

Dev-only tools for the legacy clean-up in [docs/LEGACY_CLEANUP_PLAN.md](../../docs/LEGACY_CLEANUP_PLAN.md).
Nothing here ships: these files are not in `release_manifest.js` `coreAssets` and the app never loads them.
The tools only read the repo and write to `LEGACY_AUDIT_OUT` (default `/tmp/legacy-audit/`).

## Setup

The repo has no npm dependencies, so install the parsers outside it:

```bash
npm i --prefix /tmp/legacy-audit-deps acorn@8 acorn-walk@8 postcss@8 postcss-selector-parser@6
export NODE_PATH=/tmp/legacy-audit-deps/node_modules:$(npm root -g)   # npm root -g has playwright
python3 -m http.server 8765 &                                           # for crawl.js
```

## Tools

| Script | What it does |
| --- | --- |
| `inventory.js` | Finds every Calm/legacy branch point, the legacy ranges, and the functions that lose their last caller. Prints dead lines per file. |
| `dry_run.js --mode trip\|remove\|remove-all` | Copies the working tree, puts a throw in each legacy range (`trip`) or deletes it (`remove`, `remove-all`), runs the test suite and lists failing tests. `trip` failures marked TRIP still run legacy code at runtime. |
| `liveness.js` | Which CSS classes and JS selectors stay alive after removal; splits the CSS using `crawl.js --coverage` output. |
| `crawl.js` | Opens the 98 screens in `screens.js` on the demo and presses one button per `App.*` onclick function. Reports page errors; `--coverage` writes CSS coverage; `--shots DIR` saves screenshots; `--text 130` emulates 130% text. |
| `shot_diff.js A B` | Pixel-compares two `--shots` directories and writes side-by-side images for the screens that differ. |
| `lib/` | The pieces the scripts above call. `lib/paths.js` holds the repo and output paths. |

## Per-PR gate (Phase 3)

1. `inventory.js` before and after: the legacy range count for the area goes to 0 and the dead-line total drops by about what the plan table says.
2. `dry_run.js --mode trip`: no TRIP rows for the area.
3. `crawl.js --shots` before the change and after it, in light, dark and `--text 130`, then `shot_diff.js`: 0 differing screens (or each difference explained in the PR).
4. `node --test tests/*.test.js`, and lower the budget in `tests/legacy_ratchet.test.js`.

The old look can no longer be opened (`?uiv2=0` was removed in Phase 2), so liveness' CSS split relies on the coverage files already collected; see the plan §2.4.
