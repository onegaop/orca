import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
export const BotEntry = lazyWithPreload(
  () => import('./BotSidebarEntry').then((module) => ({ default: module.BotSidebarEntry })),
  { reloadKey: 'bot-sidebar-entry' }
)
