const base = require('./electron-builder.config.cjs')

// The Intel package has no updater metadata; the release workflow stages its DMG.
module.exports = {
  ...base,
  publish: null,
  mac: {
    ...base.mac,
    identity: '-',
    target: [{ target: 'dmg', arch: ['x64'] }]
  }
}
