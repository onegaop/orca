import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { OverlayBoundary } from './app-root-surface-boundaries'

const RemoteServerUpdateDialog = lazy(
  () => import('../../components/settings/runtime-environments/updates/RemoteServerUpdateDialog')
)

export function RemoteServerUpdateSurface(): React.JSX.Element | null {
  const open = useAppStoreKey('remoteServerUpdateDialogOpen')
  return open ? (
    <Suspense fallback={null}>
      <OverlayBoundary boundaryId="overlay.remote-server-update-dialog">
        <RemoteServerUpdateDialog />
      </OverlayBoundary>
    </Suspense>
  ) : null
}
