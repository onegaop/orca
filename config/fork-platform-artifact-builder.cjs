const { resolve } = require('node:path')
const base = require('./electron-builder.config.cjs')
const {
  resolveForkMacSigningOptions
} = require('./scripts/desktop-distribution/macos/fork-mac-signing-config.cjs')

const root = resolve(__dirname, '..')

// Builds the Intel DMG, updater ZIP, blockmaps, app-update.yml, and x64 latest-mac.yml;
// fork-mac-release.yml merges arm64 and x64 manifests before publishing.
module.exports = {
  ...base,
  files: [
    ...base.files,
    '!{dist,test-results,.cache,.tmp,.anti-slop-plugin}{,/**/*}',
    '!.mcp.json'
  ],
  mac: {
    ...base.mac,
    target: ['dmg', 'zip'].map((target) => ({ target, arch: ['x64'] })),
    ...resolveForkMacSigningOptions(process.env, root)
  }
}
