import { useIsFocused } from 'expo-router'
import { useState } from 'react'
import { Alert, Platform, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Plus } from '../../components/icons/app-icons'
import type { ScreenHeaderAction } from '../../components/nav-bar/ScreenHeader'
import { spacing } from '../../theme/mobile-theme'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import type { HomeCreateAction } from '../use-mobile-home-controller'
import type { HomeTabId } from '../tabs/home-tabs'
import { MobileHomeTabContent } from '../tabs/MobileHomeTabContent'
import { useMobileHome } from './mobile-home-context'

function headerCreateAction(create: HomeCreateAction | null): ScreenHeaderAction | undefined {
  if (!create) {
    return undefined
  }
  return {
    id: 'create',
    icon: Plus,
    label: create.label,
    // A bar button can't show a hint beside it, so a disabled one with a reason says it on tap.
    disabled: create.disabled && create.hint === undefined,
    onPress: () => (create.disabled ? Alert.alert(create.label, create.hint) : create.onPress())
  }
}

/** One native Home tab. Its body mounts on first visit, as the drawn bar's tabs do. */
export function MobileHomeTabRoute({ tab }: { tab: HomeTabId }) {
  const home = useMobileHome()
  const colors = useMobileColors()
  const focused = useIsFocused()
  const [visited, setVisited] = useState(focused)
  const [automationsHostId, setAutomationsHostId] = useState<string | null>(null)
  if (focused && !visited) {
    setVisited(true)
  }
  if (!visited) {
    return null
  }
  const content = (
    <MobileHomeTabContent
      id={tab}
      home={home}
      active={focused}
      bottomInset={spacing.xl}
      // Liquid Glass overlays fixed bottom controls; keep search and filters in the list.
      searchInList={Platform.OS === 'ios'}
      createAction={headerCreateAction(home.createAction(tab, automationsHostId))}
      onAutomationsHostChange={setAutomationsHostId}
    />
  )
  // Keep both the list and fixed pairing/search controls inside the native tab's safe area.
  return Platform.OS === 'ios' ? (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.fill, { backgroundColor: colors.groupedPage }]}
    >
      {content}
    </SafeAreaView>
  ) : (
    content
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
