const { resolve } = require('node:path')
const base = require('./electron-builder.config.cjs')
const {
  resolveForkMacSigningOptions
} = require('./scripts/desktop-distribution/macos/fork-mac-signing-config.cjs')

const root = resolve(__dirname, '..')

// The Intel package has no updater metadata; the release workflow stages its DMG.
module.exports = {
  ...base,
  publish: null,
  mac: {
    ...base.mac,
    target: [{ target: 'dmg', arch: ['x64'] }],
    ...resolveForkMacSigningOptions(process.env, root)
  }
}
