import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import type {
  TeamOpt,
  TeamOptAttack,
  TeamOptBuffState,
} from '@genshin-optimizer/gi/db'
import type { BuffRef, TeamOptMember } from './members'
import { buffRefKey, buffStateKey } from './members'

/** A state set by hand, as the sheets read it */
export interface StateByHand extends TeamOptBuffState {
  /** Set only where it is in this one now ('': only where it is off) */
  over?: string
}
/** Those of `states` to set where the buffs are in `valueNow` */
export const statesOver = (
  states: readonly StateByHand[],
  valueNow: (ref: BuffRef) => string | undefined
): TeamOptBuffState[] =>
  states.flatMap(({ over, ...state }) =>
    over === undefined || (valueNow(state) ?? '') === over ? [state] : []
  )

/** The team's states of the Polestar Field: the opponent in it, and the energy it released */
const OPPONENT: BuffRef = {
  owner: 'team',
  path: ['reaction', 'oppInsidePole'],
}
const RELEASED: BuffRef = {
  owner: 'team',
  path: ['reaction', 'polestarStacks'],
}
const isOpponent = (ref: BuffRef) => buffRefKey(ref) === buffRefKey(OPPONENT)
const isReleased = (ref: BuffRef) => buffRefKey(ref) === buffRefKey(RELEASED)
export const isFieldState = (ref: BuffRef) => isOpponent(ref) || isReleased(ref)

/** "Character inside a Polestar Field" on the sheets that have it: its switch and that state of it */
export const INSIDE_FIELD: Partial<
  Record<CharacterKey, readonly [cond: string, value: string]>
> = {
  Alyosha: ['a0StellarRadianceSc', 'on'],
  Anastasya: ['a0StellarRadianceSc', 'on'],
  Beidou: ['lockStellarRadianceSc', 'on'],
  Cyno: ['lockStellarRadianceSc', 'on'],
  Danica: ['a0StellarRadianceSc', 'on'],
  Diona: ['lockStellarRadianceSc', 'on'],
  Mitya: ['a0StellarRadianceSc', 'on'],
  Odette: ['a0StellarRadiance', 'sc'],
  Qiqi: ['lockStellarRadianceSc', 'on'],
  Sandrone: ['a0StellarRadianceSc', 'on'],
  TravelerCryo: ['a0StellarRadiance', 'sc'],
  Valeriy: ['a0StellarRadianceSc', 'on'],
  Wriothesley: ['lockStellarRadianceSc', 'on'],
  YaeMiko: ['lockStellarRadianceSc', 'on'],
}

/** `INSIDE_FIELD` of those of `characterKeys` that have it, with its state inside */
export const insideStates = (
  characterKeys: readonly CharacterKey[]
): (BuffRef & { value: string })[] =>
  characterKeys.flatMap((owner) => {
    const [cond, value] = INSIDE_FIELD[owner] ?? []
    return cond && value ? [{ owner, path: [owner, cond], value }] : []
  })

/** Whether a state has the characters in the field or out of it (undefined: it doesn't say) */
export function saysInside(state: TeamOptBuffState): boolean | undefined {
  const { owner, path, value } = state
  if (owner === 'team') return (isFieldState(state) && !!value) || undefined
  const [cond, inside] = (path[0] === owner && INSIDE_FIELD[owner]) || []
  if (!cond || cond !== path[1]) return undefined
  return value === inside || (value ? undefined : false)
}

/**
 * `byHand` with one more state set (undefined: none of its own any more). The last one set decides
 * whether the characters are in the field: those that said otherwise go, and any other character's.
 * The opponent can be in one that they are out of
 */
export function withStateSet(
  byHand: readonly TeamOptBuffState[],
  { owner, path }: BuffRef,
  value: string | undefined
): TeamOptBuffState[] {
  const key = buffStateKey({ owner, path })
  const others = byHand.filter((other) => buffStateKey(other) !== key)
  if (value === undefined) return others
  const state = { owner, path: [...path], value }
  const inside = saysInside(state)
  return [
    ...others.filter((other) => {
      const was = saysInside(other)
      return (
        inside === undefined ||
        was === undefined ||
        isOpponent(other) ||
        (was === inside && (isFieldState(other) || isFieldState(state)))
      )
    }),
    state,
  ]
}

/** Whether `byHand` has the characters in the field (undefined: as the rotation has them) */
function insideByHand(byHand: readonly TeamOptBuffState[]) {
  const field = byHand.filter(isFieldState)
  const characters = byHand.flatMap((state) =>
    isFieldState(state) ? [] : (saysInside(state) ?? [])
  )
  if (characters.length) return characters.includes(true)
  if (field.some(({ value }) => value)) return true
  return field.length > 1 ? false : undefined
}

/**
 * The rest of a Polestar Field that `byHand` sets a part of: it is one for the whole team, as in a
 * play. In it a character has its Radiance and the field's bonus (`released`: for this much energy
 * where the rotation has none), out of it neither. Stellar Swirl's Radiance is no field's
 */
export function fieldByHand(
  byHand: readonly TeamOptBuffState[],
  members: readonly Pick<TeamOptMember, 'characterKey'>[],
  released = '0'
): StateByHand[] {
  const inside = insideByHand(byHand)
  if (inside === undefined) return []
  const state = ({ owner, path }: BuffRef, value: string, over?: string) => ({
    owner,
    path: [...path],
    value,
    ...(over !== undefined && { over }),
  })
  const own = new Set(byHand.map(buffRefKey))
  return [
    ...insideStates(members.map(({ characterKey }) => characterKey)).map(
      ({ value, ...ref }) =>
        inside ? state(ref, value) : state(ref, '', value)
    ),
    ...(inside
      ? [state(OPPONENT, 'on'), state(RELEASED, released, '')]
      : [state(RELEASED, '')]),
  ].filter((state) => !own.has(buffRefKey(state)))
}

/** What a field has released for most of `characterKey`'s hits in one, else of the team's ('0': none) */
export function releasedFor(
  attacks: TeamOpt['attacks'],
  characterKey: CharacterKey
) {
  const most = (list: readonly TeamOptAttack[] = []) => {
    const weights = new Map<string, number>()
    for (const { hits, states, limits } of list) {
      const value = states?.find(isReleased)?.value
      if (!value) continue
      const within = Math.min(hits, limits?.find(isReleased)?.hits ?? hits)
      weights.set(value, (weights.get(value) ?? 0) + within)
    }
    return [...weights].sort(([, a], [, b]) => b - a)[0]?.[0]
  }
  return (
    most(attacks[characterKey]) ??
    most(Object.values(attacks).flatMap((list) => list ?? [])) ??
    '0'
  )
}
