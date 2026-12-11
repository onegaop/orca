import { defaultFilter } from 'cmdk'

/** Constant-score filter over cmdk's default matcher so local setup search preserves modelPickerSections order. */
export const agentLaunchSetupModelFilter = (
  value: string,
  query: string,
  keywords?: string[]
): number => (defaultFilter(value, query, keywords) > 0 ? 1 : 0)
