// Shared paths for the legacy-audit tools. Everything they write goes outside the repo.
// LEGACY_AUDIT_OUT overrides the output directory (default /tmp/legacy-audit/).
const path = require('path')
const fs = require('fs')
const repo = path.resolve(__dirname, '../../..') + '/'
const OUT = (process.env.LEGACY_AUDIT_OUT || '/tmp/legacy-audit').replace(/\/?$/, '/')
fs.mkdirSync(OUT, { recursive: true })
module.exports = { repo, OUT }

// Fresh copy of the working tree (tracked files as they are on disk now, plus new unignored files).
// Dry runs edit this copy and never the repo.
const { execSync } = require('child_process')
module.exports.snapshot = dst => {
  execSync(`rm -rf ${dst} && mkdir -p ${dst}`)
  const list = execSync('git ls-files -z --cached --others --exclude-standard', { cwd: repo, maxBuffer: 1 << 28 })
    .toString().split('\0').filter(f => f && fs.existsSync(repo + f))
  fs.writeFileSync(OUT + 'snapshot.list', list.join('\0'))
  execSync(`tar --null -T ${OUT}snapshot.list -cf - | tar -x -C ${dst}`, { cwd: repo, maxBuffer: 1 << 28 })
}
