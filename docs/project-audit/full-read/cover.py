#!/usr/bin/env python3
"""Line coverage of the full read. mark: cover.py FILE A B [FILE A B ...] · report: cover.py [--left]"""
import json, subprocess, sys, pathlib, re
here = pathlib.Path(__file__).parent; root = here.parents[2]; db = here / 'coverage.json'
data = json.loads(db.read_text()) if db.exists() else {}
SKIP = [(r'\.(png|jpe?g|ico|webp|woff2?|ttf|otf|shortcut|pdf|zip|gz|plist)$', 'binary'), (r'^vendor/', 'third party'),
        (r'^(outputs|reports|work|\.codex-ui-audit)/', 'old outputs'), (r'^docs/project-audit/', 'this audit')]
def count(f):
    try: return len((root / f).read_text(encoding='utf-8').splitlines())
    except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError): return None
args = sys.argv[1:]
if args and args[0] != '--left':
    for f, a, b in zip(args[::3], args[1::3], args[2::3]):
        n = count(f); assert n is not None, f
        spans = sorted(data.get(f, []) + [[int(a), min(int(b), n)]]); out = []
        for s in spans:
            if out and s[0] <= out[-1][1] + 1: out[-1][1] = max(out[-1][1], s[1])
            else: out.append(s)
        data[f] = out
    db.write_text(json.dumps(data, sort_keys=True))
groups, left = {}, []
for f in subprocess.check_output(['git', 'ls-files'], cwd=root, text=True).split('\n'):
    if not f or any(re.search(p, f) for p, _ in SKIP): continue
    n = count(f)
    if n is None: continue
    r = sum(b - a + 1 for a, b in data.get(f, [])); g = f.split('/')[0] if '/' in f else 'root'
    t = groups.setdefault(g, [0, 0]); t[0] += r; t[1] += n
    if r < n: left.append((f, r, n))
for g, (r, n) in sorted(groups.items()): print(f'{g:12} {r:6}/{n:6} {100*r/max(n,1):5.1f}%')
r, n = map(sum, zip(*groups.values())); print(f'{"ALL":12} {r:6}/{n:6} {100*r/n:5.1f}%')
if '--left' in args:
    for f, r, n in left: print(f, f'{r}/{n}', data.get(f, ''))
