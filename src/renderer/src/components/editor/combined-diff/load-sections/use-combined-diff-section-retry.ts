import { useCallback, useLayoutEffect, useRef } from 'react'
import type React from 'react'
import type { DiffSection } from '../../diff/sections/diff-section-types'
import { removeDiffSectionMeasuredHeight } from '../../diff/sections/diff-section-height-cache'
import {
  hasUnsavedEdit,
  shouldRequestCombinedDiffSectionLoad
} from './combined-diff-section-load-state'
import {
  COMBINED_DIFF_SECTION_RELOAD_COALESCE_MS,
  type CombinedDiffSectionLoadRegistry
} from './combined-diff-section-load-registry'

export type CombinedDiffSectionRetryActions = {
  ensureSectionLoaded: (index: number) => void
  requestSectionReload: (index: number, pinnedIndexOid?: string) => void
  retryDeferredSectionReload: (index: number) => void
  retrySection: (index: number) => void
}

export function useCombinedDiffSectionRetry({
  invalidateViewStateCache,
  registry,
  sections,
  setSectionHeights,
  setSections
}: {
  invalidateViewStateCache: () => void
  registry: CombinedDiffSectionLoadRegistry
  sections: DiffSection[]
  setSectionHeights: React.Dispatch<React.SetStateAction<Record<number, number>>>
  setSections: React.Dispatch<React.SetStateAction<DiffSection[]>>
}): CombinedDiffSectionRetryActions {
  const {
    loadSchedulerRef,
    loadedIndicesRef,
    loadingIndicesRef,
    pendingIndexOidReloadsRef,
    reloadTimersRef,
    renderedIndicesRef,
    requestSectionReloadRef,
    retryDeferredSectionReloadRef,
    deferredReloadKeysRef,
    registryLiveRef,
    retrySectionRef,
    sectionLoadTokensRef,
    sectionsRef
  } = registry

  const deferredIndices = useRef(new Map<string, { index: number; pinnedIndexOid?: string }>())

  const retrySection = useCallback(
    (index: number) => {
      const collapsed = sectionsRef.current[index]?.collapsed ?? false
      loadedIndicesRef.current.delete(index)
      loadingIndicesRef.current.delete(index)
      pendingIndexOidReloadsRef.current.delete(index)
      invalidateViewStateCache()
      // Use per-section tokens: global generation is in virtualizer keys and would remount every visible Monaco editor.
      sectionLoadTokensRef.current.set(index, (sectionLoadTokensRef.current.get(index) ?? 0) + 1)
      const coalesced = reloadTimersRef.current.get(index)
      if (coalesced !== undefined) {
        window.clearTimeout(coalesced)
        reloadTimersRef.current.delete(index)
      }
      setSectionHeights((prev) => removeDiffSectionMeasuredHeight(prev, index))
      setSections((prev) =>
        prev.map((section, sectionIndex) =>
          sectionIndex === index
            ? {
                ...section,
                loading: !collapsed,
                error: undefined,
                // Retry explicitly refetches disk and discards edits retained after a refused save.
                dirty: false,
                saveConflict: undefined,
                diffResult: null,
                originalContent: '',
                modifiedContent: '',
                largeDiffRenderLimit: null,
                contentGeneration: (section.contentGeneration ?? 0) + 1
              }
            : section
        )
      )
      if (collapsed) {
        return
      }
      loadSchedulerRef.current.rerequest(index)
    },
    [
      invalidateViewStateCache,
      loadSchedulerRef,
      loadedIndicesRef,
      loadingIndicesRef,
      pendingIndexOidReloadsRef,
      reloadTimersRef,
      sectionLoadTokensRef,
      sectionsRef,
      setSectionHeights,
      setSections
    ]
  )

  // Revalidate in place; clearing content first rebuilds Monaco even for identical refetches and stalls rebases.
  const requestSectionReload = useCallback(
    (index: number, pinnedIndexOid?: string): void => {
      const section = sectionsRef.current[index]
      if (!section || !registryLiveRef.current) {
        return
      }
      if (hasUnsavedEdit(section)) {
        if (!section.baselineStale) {
          setSections((prev) =>
            prev.map((item, i) => (i === index ? { ...item, baselineStale: true } : item))
          )
        }
        // Why: the git-status signature does not change for an edit inside an already-modified
        // line, so without this record nothing would ever re-drive the refused reload.
        deferredReloadKeysRef.current.add(section.key)
        deferredIndices.current.set(section.key, { index, pinnedIndexOid })
        return
      }
      deferredReloadKeysRef.current.delete(section.key)
      deferredIndices.current.delete(section.key)
      if (pinnedIndexOid === undefined) {
        pendingIndexOidReloadsRef.current.delete(index)
      } else {
        pendingIndexOidReloadsRef.current.set(index, pinnedIndexOid)
      }
      loadedIndicesRef.current.delete(index)
      invalidateViewStateCache()
      sectionLoadTokensRef.current.set(index, (sectionLoadTokensRef.current.get(index) ?? 0) + 1)
      if (loadingIndicesRef.current.has(index)) {
        // The stale in-flight token schedules its reload on settlement; another schedule here would duplicate the fetch.
        return
      }
      if (section.collapsed || !renderedIndicesRef.current.has(index)) {
        // Refetch only visible expanded rows; rebases invalidate many paths, and offscreen rows reload when mounted.
        return
      }
      // Coalesce repeated path writes without postponing an armed timer, or sustained writes would starve reloads.
      if (reloadTimersRef.current.has(index)) {
        return
      }
      reloadTimersRef.current.set(
        index,
        window.setTimeout(() => {
          reloadTimersRef.current.delete(index)
          loadSchedulerRef.current.rerequest(index, { viewportOnly: true })
        }, COMBINED_DIFF_SECTION_RELOAD_COALESCE_MS)
      )
    },
    [
      invalidateViewStateCache,
      loadSchedulerRef,
      loadedIndicesRef,
      loadingIndicesRef,
      pendingIndexOidReloadsRef,
      reloadTimersRef,
      renderedIndicesRef,
      sectionLoadTokensRef,
      sectionsRef,
      deferredReloadKeysRef,
      setSections,
      registryLiveRef
    ]
  )

  // Why: a row can go clean via save or undo. Reloading on every clean costs a whole
  // `git diff`; only the rows that actually refused a reload need one.
  const retryDeferredSectionReload = useCallback(
    (index: number): void => {
      const section = sectionsRef.current[index]
      if (
        section === undefined ||
        hasUnsavedEdit(section) ||
        !deferredReloadKeysRef.current.has(section.key)
      ) {
        return
      }
      requestSectionReload(index, deferredIndices.current.get(section.key)?.pinnedIndexOid)
    },
    [deferredReloadKeysRef, requestSectionReload, sectionsRef]
  )

  useLayoutEffect(() => {
    retrySectionRef.current = retrySection
    requestSectionReloadRef.current = requestSectionReload
    retryDeferredSectionReloadRef.current = retryDeferredSectionReload
  }, [
    retrySectionRef,
    retrySection,
    requestSectionReloadRef,
    requestSectionReload,
    retryDeferredSectionReloadRef,
    retryDeferredSectionReload
  ])

  useLayoutEffect(() => {
    const deferred = deferredReloadKeysRef.current
    if (deferred.size === 0) {
      return
    }
    for (const entry of deferredIndices.current) {
      const [key, { index }] = entry
      if (!deferred.has(key) || sections[index]?.key !== key) {
        deferredIndices.current.delete(key)
      } else if (!hasUnsavedEdit(sections[index])) {
        retryDeferredSectionReload(index)
      }
    }
  }, [deferredReloadKeysRef, retryDeferredSectionReload, sections])

  const ensureSectionLoaded = useCallback(
    (index: number): void => {
      const section = sectionsRef.current[index]
      if (!shouldRequestCombinedDiffSectionLoad(section, loadingIndicesRef.current.has(index))) {
        return
      }
      loadedIndicesRef.current.delete(index)
      loadSchedulerRef.current.request(index)
    },
    [loadSchedulerRef, loadedIndicesRef, loadingIndicesRef, sectionsRef]
  )

  return { ensureSectionLoaded, requestSectionReload, retryDeferredSectionReload, retrySection }
}
