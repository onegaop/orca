import React from 'react'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { TabBarNewTabMenuContentProps } from './TabBarNewTabMenuContent'

const LazyContent = lazyWithRetry(
  () =>
    import('./TabBarNewTabMenuContent').then((module) => ({
      default: module.TabBarNewTabMenuContent
    })),
  { reloadKey: 'tab-bar-new-tab-menu-content' }
)

export function TabBarNewTabMenuContentHost(
  props: TabBarNewTabMenuContentProps
): React.JSX.Element | null {
  const hasOpened = useLatchedOpen(props.createMenu.newTabMenuOpen)
  return hasOpened ? (
    <React.Suspense fallback={null}>
      <LazyContent {...props} />
    </React.Suspense>
  ) : null
}

type Props = Omit<
  TabBarNewTabMenuContentProps,
  'activeUnifiedTabId' | 'activeClientHostedBrowserRowId'
> & {
  excludedTabId: string | null
  children: React.ReactElement
}

export function TabBarNewTabMenu({ children, excludedTabId, ...props }: Props): React.JSX.Element {
  const { createMenu } = props
  return (
    <DropdownMenu open={createMenu.newTabMenuOpen} onOpenChange={createMenu.setNewTabMenuOpen}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <TabBarNewTabMenuContentHost
        {...props}
        activeUnifiedTabId={excludedTabId}
        activeClientHostedBrowserRowId={null}
      />
    </DropdownMenu>
  )
}
