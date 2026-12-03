import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const repoRoot = resolve(import.meta.dirname, '../../../..')
const { resolveForkMacSigningOptions } = require('./fork-mac-signing-config.cjs')
const signMacAppPath = join(repoRoot, 'config/scripts/desktop-distribution/macos/sign-mac-app.mjs')

function loadBuilderConfigInSubprocess(configRelativePath, env) {
  const script = `
    const cfg = require(process.argv[1]);
    console.log(JSON.stringify({
      publish: cfg.publish,
      macIdentity: cfg.mac?.identity ?? null,
      macSign: cfg.mac?.sign ?? null,
      macTarget: cfg.mac?.target ?? null
    }));
  `
  const stdout = execFileSync(
    process.execPath,
    ['-e', script, join(repoRoot, configRelativePath)],
    {
      env: { ...process.env, ...env },
      encoding: 'utf8'
    }
  )
  return JSON.parse(stdout)
}

describe('fork macOS signing configuration', () => {
  it('uses sign-mac-app.mjs when CSC_NAME is set and falls back to ad-hoc otherwise', () => {
    expect(resolveForkMacSigningOptions({ CSC_NAME: 'ABCDEF0123456789' }, repoRoot)).toEqual({
      sign: signMacAppPath
    })
    expect(resolveForkMacSigningOptions({ CSC_NAME: '   ' }, repoRoot)).toEqual({
      identity: '-'
    })
    expect(resolveForkMacSigningOptions({}, repoRoot)).toEqual({
      identity: '-'
    })
  })

  it('wires Intel fork-platform-artifact-builder.cjs to sign-mac-app.mjs and fork updater feed when CSC_NAME is configured', () => {
    const signed = loadBuilderConfigInSubprocess('config/fork-platform-artifact-builder.cjs', {
      CSC_NAME: 'DEADBEEF0123456789ABCDEF0123456789ABCDEF',
      ORCA_WEEKLY_RELEASE: '1'
    })
    expect(signed.publish).toMatchObject({ provider: 'github', owner: 'onegaop', repo: 'orca' })
    expect(signed.macSign).toBe(signMacAppPath)
    expect(signed.macIdentity).toBeNull()
    expect(signed.macTarget).toEqual([
      { target: 'dmg', arch: ['x64'] },
      { target: 'zip', arch: ['x64'] }
    ])

    const unsigned = loadBuilderConfigInSubprocess('config/fork-platform-artifact-builder.cjs', {
      CSC_NAME: '',
      ORCA_WEEKLY_RELEASE: '1'
    })
    expect(unsigned.publish).toMatchObject({ provider: 'github', owner: 'onegaop', repo: 'orca' })
    expect(unsigned.macSign).toBeNull()
    expect(unsigned.macIdentity).toBe('-')
  })

  it('keeps certificate import script failing cleanly when only one secret is provided and falling back when both are absent', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'orca-cert-import-test-'))
    const githubOutput = join(tempDir, 'output')
    const githubEnv = join(tempDir, 'env')
    const scriptPath = join(
      repoRoot,
      'config/scripts/desktop-distribution/macos/import-fork-mac-signing-cert.sh'
    )
    try {
      writeFileSync(githubOutput, '')
      writeFileSync(githubEnv, '')
      execFileSync('bash', [scriptPath], {
        env: {
          PATH: process.env.PATH,
          RUNNER_TEMP: tempDir,
          GITHUB_OUTPUT: githubOutput,
          GITHUB_ENV: githubEnv,
          CERT_B64: '',
          CERT_PASS: '',
          CERT_IDENTITY: ''
        },
        encoding: 'utf8'
      })
      expect(readFileSync(githubOutput, 'utf8')).toContain('signed=false')
      expect(readFileSync(githubEnv, 'utf8')).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false')

      expect(() =>
        execFileSync('bash', [scriptPath], {
          env: {
            PATH: process.env.PATH,
            RUNNER_TEMP: tempDir,
            GITHUB_OUTPUT: githubOutput,
            GITHUB_ENV: githubEnv,
            CERT_B64: 'only-cert-without-password',
            CERT_PASS: '',
            CERT_IDENTITY: ''
          },
          encoding: 'utf8'
        })
      ).toThrow()
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('validates shell syntax of the shared macOS signing and verification scripts', () => {
    for (const rel of [
      'config/scripts/desktop-distribution/macos/import-fork-mac-signing-cert.sh',
      'config/scripts/desktop-distribution/macos/verify-fork-mac-app-signature.sh',
      'config/scripts/desktop-distribution/macos/verify-fork-updater-zip.sh'
    ]) {
      execFileSync('bash', ['-n', join(repoRoot, rel)], { encoding: 'utf8' })
    }
  })
})
