const { join } = require('node:path')

function resolveForkMacSigningOptions(env = process.env, root) {
  const signingIdentity = env.CSC_NAME?.trim()
  if (signingIdentity) {
    return {
      sign: join(root, 'config/scripts/desktop-distribution/macos/sign-mac-app.mjs')
    }
  }
  return { identity: '-' }
}

module.exports = { resolveForkMacSigningOptions }
