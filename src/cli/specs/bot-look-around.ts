import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const BOT_LOOK_AROUND_SET_SPEC: CommandSpec = {
  path: ['bot', 'look-around', 'set'],
  hidden: true,
  summary: 'Change what a bot looks for, how often, or turn Look around on or off',
  usage:
    'orca bot look-around set [--bot <name>] [--on|--off] [--every every-4h|every-2h|twice-daily|mornings] [--weekdays-only|--every-day] [--focus <text>] [--json]',
  allowedFlags: [
    ...GLOBAL_FLAGS,
    'bot',
    'on',
    'off',
    'every',
    'weekdays-only',
    'every-day',
    'focus'
  ],
  booleanFlags: ['on', 'off', 'weekdays-only', 'every-day'],
  // Global --focus is a boolean; here it takes text, so `--focus "a b"` and `--focus ""` work.
  valueFlags: ['focus'],
  notes: [
    'Run from a bot’s chat it changes that bot; the chat shows what changed.',
    '--focus "" clears it, so the bot looks for anything waiting on its owner.'
  ]
}
