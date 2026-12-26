import type { RotationMember } from '@genshin-optimizer/engine/sim'
import { rotationWords, wordsRotationText } from '@genshin-optimizer/engine/sim'
import type { Team } from '@genshin-optimizer/gi/db'
import type { CardOpener } from '@genshin-optimizer/gi/ui'
import type { TFunction } from 'i18next'
import { firstTold } from './RotationSearchRows'

/** The written rotation, its members' turns apart */
export const rotationTurns = (text: string | undefined) =>
  (text ?? '')
    .split(/\s*(?:->|→|\n)+\s*/)
    .map((turn) => turn.replace(/^>\s*/, '').trim())
    .filter(Boolean)

/** A tab's written rotation as a sheet or picture shows it */
export interface ShownRotation {
  turns: string[]
  /** Absent: the fight starts with the rotation itself */
  opener?: CardOpener
}

/**
 * A tab's written rotation and its first one as turns, a member written by its key ("TravelerCryo")
 * by its name; none when the tab plays the attacks entered
 */
export function shownRotation(
  document: NonNullable<Team['rotationDocuments']>['kqm'],
  names: readonly RotationMember[],
  t: TFunction
): ShownRotation {
  if (!document || document.UseAttacks === '1') return { turns: [] }
  const { Text: text = '', Opener: opener = '' } = document
  const turnsOf = (written: string) =>
    rotationTurns(written).map((turn) =>
      names.reduce(
        (line, { characterKey, name }) =>
          line.replace(new RegExp(`\\b${characterKey}\\b`, 'g'), name),
        turn
      )
    )
  const turns = turnsOf(text)
  const first = turns.length
    ? firstTold(opener, rotationWords(text, names), names)
    : undefined
  if (!first) return { turns }
  // (as it was typed, but for what only repeats the rotation after a setup)
  const isWhole = first.steps.length >= rotationWords(opener, names).length
  return {
    turns,
    opener: {
      label:
        first.kind === 'setup'
          ? t('page_team:teamOpt.search.firstSetup', 'Setup')
          : t('page_team:teamOpt.search.firstRotation', 'First rotation'),
      turns: turnsOf(isWhole ? opener : wordsRotationText(first.steps)),
    },
  }
}
