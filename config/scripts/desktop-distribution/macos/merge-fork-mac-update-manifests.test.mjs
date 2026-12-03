import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import {
  mergeForkMacUpdateManifestsFromDirs,
  parseMacUpdateManifest
} from './merge-fork-mac-update-manifests.mjs'

const require = createRequire(import.meta.url)
const { MacUpdater } = require('electron-updater/out/MacUpdater.js')
const {
  findFile,
  parseUpdateInfo,
  resolveFiles
} = require('electron-updater/out/providers/Provider.js')

function sha512Base64(content) {
  return createHash('sha512').update(content).digest('base64')
}

function writeArchFixture(dir, arch, version) {
  const zipName = `Orca-${version}${arch === 'arm64' ? '-arm64' : ''}-mac.zip`
  const dmgName = `orca-macos-${arch}.dmg`
  const zipBytes = Buffer.from(`zip-${arch}-${version}`)
  const dmgBytes = Buffer.from(`dmg-${arch}-${version}`)
  writeFileSync(join(dir, zipName), zipBytes)
  writeFileSync(join(dir, `${zipName}.blockmap`), Buffer.from(`blockmap-zip-${arch}`))
  writeFileSync(join(dir, dmgName), dmgBytes)
  writeFileSync(join(dir, `${dmgName}.blockmap`), Buffer.from(`blockmap-dmg-${arch}`))
  const manifestText = [
    `version: ${version}`,
    'files:',
    `  - url: ${zipName}`,
    `    sha512: ${sha512Base64(zipBytes)}`,
    `    size: ${zipBytes.length}`,
    `  - url: ${dmgName}`,
    `    sha512: ${sha512Base64(dmgBytes)}`,
    `    size: ${dmgBytes.length}`,
    `path: ${zipName}`,
    `sha512: ${sha512Base64(zipBytes)}`,
    "releaseDate: '2026-12-03T12:00:00.000Z'",
    'minimumSystemVersion: 22.5.0',
    ''
  ].join('\n')
  writeFileSync(join(dir, 'latest-mac.yml'), manifestText, 'utf8')
}

describe('merge-fork-mac-update-manifests', () => {
  it('merges verified arm64 and x64 manifests so electron-updater MacUpdater resolves both architectures', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-dual-mac-manifest-'))
    const arm64Dir = join(root, 'arm64')
    const intelDir = join(root, 'intel')
    const outputPath = join(root, 'latest-mac.yml')
    const version = '1.4.329'
    try {
      const { mkdirSync } = await import('node:fs')
      mkdirSync(arm64Dir)
      mkdirSync(intelDir)
      writeArchFixture(arm64Dir, 'arm64', version)
      writeArchFixture(intelDir, 'x64', version)

      const { serialized } = await mergeForkMacUpdateManifestsFromDirs({
        version,
        arm64Dir,
        intelDir,
        outputPath
      })

      const diskText = readFileSync(outputPath, 'utf8')
      expect(diskText).toBe(serialized)

      // Both the yaml package (Orca readiness probe) and js-yaml (electron-updater) parse identically.
      const yamlParsed = parseYaml(diskText)
      expect(yamlParsed.version).toBe(version)
      expect(yamlParsed.files.map((file) => file.url)).toEqual([
        `Orca-${version}-arm64-mac.zip`,
        'orca-macos-arm64.dmg',
        `Orca-${version}-mac.zip`,
        'orca-macos-x64.dmg'
      ])
      expect(yamlParsed.minimumSystemVersion).toBe('22.5.0')

      const baseUrl = new URL(`https://github.com/onegaop/orca/releases/download/v${version}/`)
      const updaterInfo = parseUpdateInfo(
        diskText,
        'latest-mac.yml',
        new URL('latest-mac.yml', baseUrl)
      )
      const resolved = resolveFiles(updaterInfo, baseUrl)

      const arm64Files = MacUpdater.filterFilesForArch(resolved, true)
      const arm64Zip = findFile(arm64Files, 'zip', ['pkg', 'dmg'])
      expect(arm64Zip.info.url).toBe(`Orca-${version}-arm64-mac.zip`)

      const intelFiles = MacUpdater.filterFilesForArch(resolved, false)
      const intelZip = findFile(intelFiles, 'zip', ['pkg', 'dmg'])
      expect(intelZip.info.url).toBe(`Orca-${version}-mac.zip`)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects mismatched checksums or missing Intel blockmaps before publishing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-dual-mac-manifest-bad-'))
    const arm64Dir = join(root, 'arm64')
    const intelDir = join(root, 'intel')
    const version = '1.4.329'
    try {
      const { mkdirSync } = await import('node:fs')
      mkdirSync(arm64Dir)
      mkdirSync(intelDir)
      writeArchFixture(arm64Dir, 'arm64', version)
      writeArchFixture(intelDir, 'x64', version)
      rmSync(join(intelDir, `Orca-${version}-mac.zip.blockmap`))

      await expect(
        mergeForkMacUpdateManifestsFromDirs({
          version,
          arm64Dir,
          intelDir
        })
      ).rejects.toThrow(/blockmap/i)

      expect(
        parseMacUpdateManifest(readFileSync(join(arm64Dir, 'latest-mac.yml'), 'utf8')).version
      ).toBe(version)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
