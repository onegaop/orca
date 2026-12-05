import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = process.cwd()
const base = process.env.ORCA_CODE_QUALITY_BASE
const candidate = process.env.CANDIDATE
const group = Number(process.env.SHARD)
const count = 8
const out = path.join(process.env.RUNNER_TEMP, 'evidence')
fs.mkdirSync(out, { recursive: true })
const git = (...args) => {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(result.stderr)
  }
  return result.stdout.trim()
}
if (git('rev-parse', 'HEAD') !== candidate || git('merge-base', candidate, base) !== base) {
  throw new Error('Unexpected checkout or base')
}
const baseDir = path.join(root, 'config/scripts/preflight/changed-checks')
const source = fs.readFileSync(path.join(baseDir, 'check-changed.mjs'), 'utf8')
const moduleSource = `${source.replace(
  /(from ['"])(\.\.?\/[^'"]+)(['"])/g,
  (_match, begin, target, end) => begin + pathToFileURL(path.resolve(baseDir, target)) + end
)}\nexport { buildTasks, collectChangedFiles, planChangedChecks, gitShow }`
const gate = await import(
  `data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`
)
const files = gate.collectChangedFiles(root, base)
const plan = gate.planChangedChecks(files, {
  scriptsDir: path.join(root, 'config/scripts'),
  listDirectory: (directory) => (fs.existsSync(directory) ? fs.readdirSync(directory) : []),
  readVersions: (file) => [
    fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile()
      ? fs.readFileSync(path.join(root, file), 'utf8')
      : null,
    gate.gitShow(root, `${base}:${file}`)
  ]
})
const all = gate.buildTasks(root, plan, {
  files,
  mergeBase: base,
  maxWorkers: '2',
  bun: () => path.join(root, 'node_modules/bun/bin/bun.exe'),
  transitive: false
})
const selected = all.filter((check, index) => index !== 1 && index % count === group)
const results = []
for (const check of selected) {
  console.log('START', check.name)
  let status = 0
  for (const step of check.steps) {
    const processResult = spawnSync('timeout', ['900', step.program, ...step.args], {
      stdio: 'inherit'
    })
    status = processResult.status ?? 125
    if (status !== 0) {
      break
    }
  }
  console.log('DONE', check.name, status)
  results.push({ name: check.name, status })
  fs.writeFileSync(
    path.join(out, 'static.json'),
    `${JSON.stringify({ candidate, base, group, results }, null, 2)}\n`
  )
}
process.exitCode = Number(results.some((result) => result.status !== 0))
