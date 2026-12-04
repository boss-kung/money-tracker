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
| `crawl.js` | Opens the 99 screens in `screens.js` on the demo and presses one button per `App.*` onclick function. Reports page errors; `--coverage` writes CSS coverage; `--shots DIR` saves screenshots; `--text 130` emulates 130% text; `--state NAME` opens the screens in an app state from `states.js`; `--no-actions` opens screens only; `--probe FILE` runs a page expression after every screen and action. |
| `probe_important.js` | Page expression for `crawl.js --probe`: turns each `!important` in `ui_v2.css` into a normal declaration in turn and reports whether any matched element computes a different value (`needed`) or not (`same`). Results land in `probe_<tag>.json`. |
| `states.js` | App states for `--state`: `empty` (wallets only), `fresh` (first launch, no wallets), `rich` (loans, a second credit card, BNPL, overdue bill, over budget, goal reached, crypto trades), `hidden` (amounts hidden), `offline`, `scrolled` (every scroller at the bottom: collapsed header B), `reduced` (reduced motion), `landscape`. |
| `gate.sh` | The pixel-diff gate: 4 layouts with actions plus every state (screens only), diffed against baselines. `gate.sh --baseline [REF]` writes them; `gate.sh TAG [REF]` checks the working tree or a git ref. |
| `shot_diff.js A B` | Pixel-compares two `--shots` directories and writes side-by-side images for the screens that differ. |
| `lib/` | The pieces the scripts above call. `lib/paths.js` holds the repo and output paths. |

## Pixel-diff gate

```bash
scripts/legacy-audit/gate.sh --baseline origin/main   # once, on the commit you compare against (about 20 min)
scripts/legacy-audit/gate.sh mychange                 # the working tree; or gate.sh mychange HEAD
```

14 runs: light, dark, 130% text and iPad with actions; the 8 states in light; `empty` and `rich` in dark.
Clean means `"differing": 0` in every `$LEGACY_AUDIT_OUT/mychange_*.diff` and `"pageErrors": 0` in every `.log`.
Two runs of the same commit give 0 differing shots (checked when the states were added).

## Per-PR gate (Phase 3)

1. `inventory.js` before and after: the legacy range count for the area goes to 0 and the dead-line total drops by about what the plan table says.
2. `dry_run.js --mode trip`: no TRIP rows for the area.
3. `crawl.js --shots` before the change and after it, in light, dark and `--text 130`, then `shot_diff.js`: 0 differing screens (or each difference explained in the PR).
4. `node --test tests/*.test.js`, and lower the budget in `tests/legacy_ratchet.test.js`.

The old look can no longer be opened (`?uiv2=0` was removed in Phase 2), so liveness' CSS split relies on the coverage files already collected; see the plan §2.4.
