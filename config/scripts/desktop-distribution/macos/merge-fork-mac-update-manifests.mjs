#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SHA512_BASE64_RE = /^[A-Za-z0-9+/]{86}==$/
const SAFE_ASSET_NAME_RE = /^[\w][\w.-]*$/

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function formatYamlScalar(value) {
  if (typeof value === 'number') {
    return String(value)
  }
  const str = String(value)
  if (/[:#{}[\],&*?|<>=!%@`'"\n]/.test(str) || str.trim() !== str || str === '') {
    return `'${str.replaceAll("'", "''")}'`
  }
  return str
}

export function parseMacUpdateManifest(text) {
  const trimmed = text.trim()
  if (!trimmed) {
    throw new Error('Empty macOS update manifest')
  }
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed)
  }
  const result = { files: [] }
  let inFiles = false
  let currentFile = null

  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) {
      continue
    }
    const indent = rawLine.length - rawLine.trimStart().length
    const line = rawLine.trim()

    if (indent === 0) {
      inFiles = false
      currentFile = null
      if (line === 'files:') {
        inFiles = true
        continue
      }
      const sep = line.indexOf(':')
      if (sep === -1) {
        continue
      }
      const key = line.slice(0, sep).trim()
      const value = unquoteYamlScalar(line.slice(sep + 1))
      if (key === 'daemonProtocolVersion') {
        const parsed = Number.parseInt(value, 10)
        result[key] = Number.isSafeInteger(parsed) ? parsed : value
      } else {
        result[key] = value
      }
      continue
    }

    if (!inFiles) {
      continue
    }

    if (line.startsWith('- ')) {
      currentFile = {}
      result.files.push(currentFile)
      const rest = line.slice(2).trim()
      const sep = rest.indexOf(':')
      if (sep !== -1) {
        const key = rest.slice(0, sep).trim()
        const value = unquoteYamlScalar(rest.slice(sep + 1))
        currentFile[key] = key === 'size' ? Number.parseInt(value, 10) : value
      }
      continue
    }

    if (currentFile) {
      const sep = line.indexOf(':')
      if (sep !== -1) {
        const key = line.slice(0, sep).trim()
        const value = unquoteYamlScalar(line.slice(sep + 1))
        currentFile[key] = key === 'size' ? Number.parseInt(value, 10) : value
      }
    }
  }
  return result
}

export function serializeMacUpdateManifest(manifest) {
  const lines = [`version: ${formatYamlScalar(manifest.version)}`, 'files:']
  for (const file of manifest.files) {
    lines.push(`  - url: ${formatYamlScalar(file.url)}`)
    lines.push(`    sha512: ${formatYamlScalar(file.sha512)}`)
    lines.push(`    size: ${file.size}`)
  }
  lines.push(`path: ${formatYamlScalar(manifest.path)}`)
  lines.push(`sha512: ${formatYamlScalar(manifest.sha512)}`)
  if (manifest.releaseDate) {
    lines.push(`releaseDate: '${String(manifest.releaseDate).replaceAll("'", "''")}'`)
  }
  if (manifest.minimumSystemVersion) {
    lines.push(`minimumSystemVersion: ${formatYamlScalar(manifest.minimumSystemVersion)}`)
  }
  if (manifest.daemonProtocolVersion !== undefined) {
    lines.push(`daemonProtocolVersion: ${manifest.daemonProtocolVersion}`)
  }
  return `${lines.join('\n')}\n`
}

export function expectedArchManifestAssetNames(arch, version) {
  if (!['arm64', 'x64'].includes(arch) || !/^[0-9][0-9A-Za-z.+-]*$/.test(version)) {
    throw new Error(`Invalid macOS architecture or version: ${arch} / ${version}`)
  }
  return [`Orca-${version}${arch === 'arm64' ? '-arm64' : ''}-mac.zip`, `orca-macos-${arch}.dmg`]
}

export function validateArchManifest(manifest, arch, version) {
  const expectedNames = expectedArchManifestAssetNames(arch, version)
  if (
    manifest?.version !== version ||
    !Array.isArray(manifest.files) ||
    manifest.files.length !== expectedNames.length
  ) {
    throw new Error(`Incomplete or mismatched ${arch} latest-mac.yml for version ${version}`)
  }
  const orderedFiles = []
  for (const name of expectedNames) {
    if (!SAFE_ASSET_NAME_RE.test(name)) {
      throw new Error(`Unsafe updater asset filename: ${name}`)
    }
    const matches = manifest.files.filter((file) => file?.url === name)
    if (
      matches.length !== 1 ||
      !Number.isSafeInteger(matches[0].size) ||
      matches[0].size <= 0 ||
      !SHA512_BASE64_RE.test(String(matches[0].sha512 ?? ''))
    ) {
      throw new Error(`Invalid ${arch} manifest entry for ${name}`)
    }
    orderedFiles.push({
      url: matches[0].url,
      sha512: matches[0].sha512,
      size: matches[0].size
    })
  }
  return orderedFiles
}

async function computeSha512Base64(filePath) {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest('base64')
}

export async function verifyArchAssetsOnDisk(manifest, arch, version, dir) {
  const orderedFiles = validateArchManifest(manifest, arch, version)
  for (const entry of orderedFiles) {
    const assetPath = join(dir, entry.url)
    if (!existsSync(assetPath)) {
      throw new Error(`Missing ${arch} release asset: ${assetPath}`)
    }
    const actualSize = statSync(assetPath).size
    if (actualSize !== entry.size) {
      throw new Error(`Size mismatch for ${entry.url}: manifest=${entry.size}, disk=${actualSize}`)
    }
    const actualSha512 = await computeSha512Base64(assetPath)
    if (actualSha512 !== entry.sha512) {
      throw new Error(`SHA-512 mismatch for ${entry.url}`)
    }
    const blockmapPath = join(dir, `${entry.url}.blockmap`)
    if (!existsSync(blockmapPath) || statSync(blockmapPath).size <= 0) {
      throw new Error(`Missing or empty blockmap for ${entry.url}: ${blockmapPath}`)
    }
  }
  return orderedFiles
}

export function mergeDualArchMacManifests(arm64Manifest, intelManifest, version) {
  const arm64Files = validateArchManifest(arm64Manifest, 'arm64', version)
  const intelFiles = validateArchManifest(intelManifest, 'x64', version)
  if (
    arm64Manifest.minimumSystemVersion &&
    intelManifest.minimumSystemVersion &&
    arm64Manifest.minimumSystemVersion !== intelManifest.minimumSystemVersion
  ) {
    throw new Error(
      `minimumSystemVersion mismatch between arm64 (${arm64Manifest.minimumSystemVersion}) and x64 (${intelManifest.minimumSystemVersion})`
    )
  }
  if (
    arm64Manifest.daemonProtocolVersion !== undefined &&
    intelManifest.daemonProtocolVersion !== undefined &&
    arm64Manifest.daemonProtocolVersion !== intelManifest.daemonProtocolVersion
  ) {
    throw new Error(
      `daemonProtocolVersion mismatch between arm64 (${arm64Manifest.daemonProtocolVersion}) and x64 (${intelManifest.daemonProtocolVersion})`
    )
  }
  const canonicalZip = arm64Files.find((file) => file.url.endsWith('.zip'))
  return {
    version,
    files: [...arm64Files, ...intelFiles],
    path: canonicalZip.url,
    sha512: canonicalZip.sha512,
    ...(arm64Manifest.releaseDate || intelManifest.releaseDate
      ? { releaseDate: arm64Manifest.releaseDate ?? intelManifest.releaseDate }
      : {}),
    ...(arm64Manifest.minimumSystemVersion || intelManifest.minimumSystemVersion
      ? {
          minimumSystemVersion:
            arm64Manifest.minimumSystemVersion ?? intelManifest.minimumSystemVersion
        }
      : {}),
    ...(arm64Manifest.daemonProtocolVersion !== undefined ||
    intelManifest.daemonProtocolVersion !== undefined
      ? {
          daemonProtocolVersion:
            arm64Manifest.daemonProtocolVersion ?? intelManifest.daemonProtocolVersion
        }
      : {})
  }
}

export async function mergeForkMacUpdateManifestsFromDirs({
  version,
  arm64Dir,
  intelDir,
  outputPath
}) {
  const arm64Manifest = parseMacUpdateManifest(
    readFileSync(join(arm64Dir, 'latest-mac.yml'), 'utf8')
  )
  const intelManifest = parseMacUpdateManifest(
    readFileSync(join(intelDir, 'latest-mac.yml'), 'utf8')
  )
  await verifyArchAssetsOnDisk(arm64Manifest, 'arm64', version, arm64Dir)
  await verifyArchAssetsOnDisk(intelManifest, 'x64', version, intelDir)
  const merged = mergeDualArchMacManifests(arm64Manifest, intelManifest, version)
  const serialized = serializeMacUpdateManifest(merged)
  if (outputPath) {
    writeFileSync(outputPath, serialized, 'utf8')
  }
  return { merged, serialized }
}

function parseCliArgs(argv) {
  const parsed = {}
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]
    const value = argv[i + 1]
    if (!value) {
      throw new Error(`Missing value for ${flag}`)
    }
    if (flag === '--version') {
      parsed.version = value
    } else if (flag === '--arm64-dir') {
      parsed.arm64Dir = value
    } else if (flag === '--intel-dir') {
      parsed.intelDir = value
    } else if (flag === '--output') {
      parsed.outputPath = value
    } else {
      throw new Error(`Unknown flag: ${flag}`)
    }
  }
  if (!parsed.version || !parsed.arm64Dir || !parsed.intelDir || !parsed.outputPath) {
    throw new Error(
      'Usage: merge-fork-mac-update-manifests.mjs --version <ver> --arm64-dir <dir> --intel-dir <dir> --output <file>'
    )
  }
  return parsed
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  mergeForkMacUpdateManifestsFromDirs(parseCliArgs(process.argv.slice(2)))
    .then(({ merged }) => {
      console.log(
        `Merged dual-arch latest-mac.yml for v${merged.version}: ${merged.files.map((file) => file.url).join(', ')}`
      )
    })
    .catch((error) => {
      console.error(error)
      process.exitCode = 1
    })
}
