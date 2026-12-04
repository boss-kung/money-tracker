#!/bin/bash
# Pixel-diff gate for CSS/markup clean-ups.
#   usage: scripts/legacy-audit/gate.sh TAG [REF]    crawl the working tree (or git REF) and diff against the baselines
#          scripts/legacy-audit/gate.sh --baseline [REF]   write the baselines (e.g. REF=origin/main)
# It copies the app (the working tree, or REF via git archive) and these crawl tools first, so you can keep
# editing either while it runs. Results land in
# $LEGACY_AUDIT_OUT (default /tmp/legacy-audit/): TAG_<run>.log (crawl summary), TAG_<run>.diff
# (shot_diff output) and TAG.done when everything finished. A clean gate has "differing": 0 in every
# .diff and "pageErrors": 0 in every .log.
# Runs: the four layouts with actions (light, dark, 130% text, iPad) and every state in states.js
# with screens only (light; empty and rich also in dark).
# Needs Playwright (npm root -g) and NODE_PATH set as in README.md.
set -u
O=${LEGACY_AUDIT_OUT:-/tmp/legacy-audit/}; O=${O%/}; R=$(cd "$(dirname "$0")/../.." && pwd)
export LEGACY_AUDIT_OUT=$O/
if [ "${1:-}" = "--baseline" ]; then T=base; else T=${1:?usage: gate.sh TAG [REF] | --baseline [REF]}; fi
REF=${2:-}
rm -rf "$O"/${T}_*; rm -f "$O/$T.done"
S=$O/snap_$T; rm -rf "$S"; mkdir -p "$S"
if [ -n "$REF" ]; then git -C "$R" archive "$REF" | tar -xf - -C "$S"
else (cd "$R" && tar --exclude=.git --exclude=node_modules --exclude=tests -cf - .) | tar -xf - -C "$S"; fi
TL=$O/tools_$T; rm -rf "$TL"; cp -r "$R/scripts/legacy-audit" "$TL"
PORT=$((8800 + $(echo -n "$T" | cksum | cut -d' ' -f1) % 150))
python3 -m http.server $PORT --directory "$S" >/dev/null 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null; rm -rf "$S" "$TL"' EXIT
sleep 1
cd "$R"
run() { local n=$1; shift
  node "$TL/crawl.js" "$@" --base http://localhost:$PORT --shots "$O/${T}_$n" --tag "${T}_$n" > "$O/${T}_$n.log" 2>&1
  [ "$T" = base ] || node "$TL/shot_diff.js" "$O/base_$n" "$O/${T}_$n" > "$O/${T}_$n.diff" 2>&1
}
STATES="empty fresh rich hidden offline scrolled reduced landscape"
( run light --theme light; run dark --theme dark
  for s in $STATES; do run "st_$s" --theme light --state $s --no-actions; done ) &
P1=$!
( run 130 --theme light --text 130; run ipad --theme light --width 820 --height 1180
  for s in empty rich; do run "st_${s}_dark" --theme dark --state $s --no-actions; done ) &
P2=$!
wait $P1 $P2
echo done > "$O/$T.done"
