const base = require('./electron-builder.config.cjs')

// These are standalone CI artifacts, not releases or updater channels.
module.exports = {
  ...base,
  publish: null,
  mac: {
    ...base.mac,
    identity: '-',
    target: [{ target: 'dmg', arch: ['x64'] }]
  },
  win: {
    ...base.win,
    target: [{ target: 'nsis', arch: ['x64'] }]
  }
}
