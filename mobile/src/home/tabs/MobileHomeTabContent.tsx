import type { ScreenHeaderAction } from '../../components/nav-bar/ScreenHeader'
import type { MobileHomeController } from '../use-mobile-home-controller'
import type { HomeTabId } from './home-tabs'
import { MobileHomeAgentsTab } from './MobileHomeAgentsTab'
import { MobileHomeAutomationsTab } from './MobileHomeAutomationsTab'
import { MobileHomeBotsTab } from './MobileHomeBotsTab'
import { MobileHomeFeedTab } from './MobileHomeFeedTab'
import { MobileHomeUsageTab } from './MobileHomeUsageTab'

/** One Home tab's body, drawn the same under the drawn bar and the native one. */
export function MobileHomeTabContent(props: {
  id: HomeTabId
  home: MobileHomeController
  bottomInset: number
  active?: boolean
  searchInList?: boolean
  /** The tab's creating action, when the header carries it instead of a floating button. */
  createAction?: ScreenHeaderAction
  onAutomationsHostChange: (hostId: string | null) => void
}) {
  const { home, bottomInset } = props
  switch (props.id) {
    case 'feed':
      return (
        <MobileHomeFeedTab
          data={home.data}
          bottomInset={bottomInset}
          agentHandlers={home.agentHandlers}
          active={props.active ?? true}
          createAction={props.createAction}
          onSeeAllAgents={home.onSeeAllAgents}
          onOpenBot={home.openBot}
          onSeeAllBots={home.onSeeAllBots}
          onOpenHost={home.openHost}
          onOpenHostActions={home.openHostActions}
          onPairDesktop={home.pairDesktop}
          onPastePairingCode={home.pastePairingCode}
          onOpenTasks={home.openTasks}
          onOpenSettings={home.openSettings}
        />
      )
    case 'bots':
      return (
        <MobileHomeBotsTab
          data={home.data}
          bottomInset={bottomInset}
          active={props.active ?? true}
          searchInList={props.searchInList}
          onBarHeightChange={home.setAgentsBarHeight}
          onNewBot={home.onNewBot}
          onOpenBot={home.openBot}
        />
      )
    case 'agents':
      return (
        <MobileHomeAgentsTab
          bottomInset={bottomInset}
          data={home.data}
          handlers={home.agentHandlers}
          active={props.active ?? true}
          searchInList={props.searchInList}
          onBarHeightChange={home.setAgentsBarHeight}
          onNewWorkspace={home.data.connectedHosts.length > 0 ? home.newWorkspace : undefined}
        />
      )
    case 'usage':
      return (
        <MobileHomeUsageTab
          hosts={home.data.sortedHosts}
          connectedHosts={home.data.connectedHosts}
          hostCatalog={home.data.hostCatalog}
          hostCatalogLoaded={home.data.hostCatalogLoaded}
          hostCatalogAuthoritative={home.data.hostCatalogAuthoritative}
          hostStates={home.data.hostStates}
          accountsByHost={home.data.accountsByHost}
          stats={home.data.stats}
          bottomInset={bottomInset}
          onOpenAccounts={home.openMobileAccounts}
        />
      )
    case 'automations':
      return (
        <MobileHomeAutomationsTab
          hosts={home.data.sortedHosts}
          connectedHosts={home.data.connectedHosts}
          hostCatalog={home.data.hostCatalog}
          hostCatalogLoaded={home.data.hostCatalogLoaded}
          hostCatalogAuthoritative={home.data.hostCatalogAuthoritative}
          hostStates={home.data.hostStates}
          bottomInset={bottomInset}
          active={props.active ?? true}
          createAction={props.createAction}
          onOpenAutomations={(hostId) => home.openMobileAutomations(hostId)}
          onHostChange={props.onAutomationsHostChange}
        />
      )
  }
}
