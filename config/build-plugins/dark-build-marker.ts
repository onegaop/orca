import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

const darkBuildSwitches: {
  darkBuildMarkers: () => { fileName: string; text: string }[]
} = createRequire(import.meta.url)('../dark-build-switches.cjs')

/** Marks a dark switched-on build so packaging refuses it. */
export function createDarkBuildMarkerPlugin(releaseChannel?: 'fork' | 'upstream'): Plugin {
  return {
    name: 'orca-dark-build-marker',
    generateBundle() {
      if (releaseChannel) {
        this.emitFile({
          type: 'asset',
          fileName: 'release-channel.marker',
          source: `${releaseChannel}\n`
        })
      }
      for (const marker of darkBuildSwitches.darkBuildMarkers()) {
        this.emitFile({ type: 'asset', fileName: marker.fileName, source: marker.text })
      }
    }
  }
}
