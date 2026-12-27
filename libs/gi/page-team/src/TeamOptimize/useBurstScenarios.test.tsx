// @vitest-environment jsdom

import type { BurstEvery } from '@genshin-optimizer/engine/optimizers/rotation'
import { setBurstCadences } from '@genshin-optimizer/engine/optimizers/rotation'
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import type { TeamOpt } from '@genshin-optimizer/gi/db'
import { initTeamOpt } from '@genshin-optimizer/gi/db'
import { DatabaseContext } from '@genshin-optimizer/gi/db-ui'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetBursts } from './burstMemory'
import type { RotationSearchBase } from './rotationSearchSource'
import { playedRotationKey } from './rotationStore'
import { replayTeam, withMemoryLocalStorage } from './tests/replayTeam'
import { useBurstScenarios } from './useBurstScenarios'

interface Find {
  /** What builds are found for, as "Furina:2" */
  key: string
  isCancelled: () => boolean
  end: () => void
}
/** The engine as these tests have it: what rotations come to, and the builds being found */
const world = vi.hoisted(() => ({
  finds: [] as Find[],
  /** Builds wait for `end` */
  held: false,
  plays: 0,
  source: (_: object): unknown => undefined,
  find: (
    _: { teamOpt: object },
    __: { text: string },
    ___: { isCancelled: () => boolean }
  ): Promise<unknown> => Promise.resolve(undefined),
  play: (_: object): unknown => undefined,
}))
vi.mock('@genshin-optimizer/engine/optimizers/rotation', async (original) => ({
  ...(await original<object>()),
  rotationSearchPool: () => ({
    player: () => ({
      play: async (play: object) => {
        world.plays++
        return world.play(play)
      },
      release: () => undefined,
    }),
    limit: () => undefined,
    threads: () => 1,
    release: () => undefined,
  }),
}))
vi.mock('./rotationSearchSource', async (original) => ({
  ...(await original<object>()),
  teamSearchSource: ({ result }: { result: object }) => world.source(result),
  teamBuilds:
    (args: { teamOpt: object }) =>
    (played: { text: string }, options: { isCancelled: () => boolean }) =>
      world.find(args, played, options),
}))

const keys: CharacterKey[] = ['Furina', 'Bennett']
const names = keys.map((characterKey) => ({ characterKey, name: characterKey }))
const text = 'Furina E Q -> Bennett E Q'

const cadencesIn = (own: string, set: BurstEvery) =>
  Object.fromEntries(
    keys.map((k) => [k, new RegExp(`${k} E Q`).test(own) ? (set[k] ?? 1) : 0])
  ) as Record<'Furina' | 'Bennett', 0 | 1 | 2 | 3>
/** What a rotation comes to: Furina every 2nd rotation is the best */
const dpsOf = (own: string, set: BurstEvery = {}) => {
  const { Furina, Bennett } = cadencesIn(own, set)
  return (
    1000 +
    { 1: 0, 2: 40, 3: 10, 0: -100 }[Furina] +
    { 1: 0, 2: -90, 3: -95, 0: -300 }[Bennett]
  )
}
const keyOf = (own: string, set: BurstEvery) =>
  Object.entries(cadencesIn(own, set))
    .filter(([, every]) => every !== 1)
    .map(([k, every]) => `${k}:${every}`)
    .join(' ')

world.source = (result) => ({
  tab: 'team',
  setup: {},
  er: { Bennett: 180 },
  shown: { dps: (result as { dps: number }).dps, time: 20 },
})
world.play = (play) => {
  const { text: own, burstEvery = {} } = play as {
    text: string
    burstEvery?: BurstEvery
  }
  const { Bennett } = cadencesIn(own, burstEvery)
  return {
    dps: dpsOf(own, burstEvery),
    time: 20,
    er: { Furina: 120, Bennett: Bennett ? 200 / Bennett : 100 },
    warnings: [],
  }
}
world.find = ({ teamOpt }, { text: own }, { isCancelled }) => {
  const set = setBurstCadences((teamOpt as TeamOpt).energyCalculator)
  return new Promise((resolve) => {
    const find: Find = {
      key: keyOf(own, set),
      isCancelled,
      end: () => {
        const result = { dps: dpsOf(own, set) }
        resolve(
          isCancelled()
            ? undefined
            : {
                er: { Bennett: 180 },
                next: world.source(result),
                run: { tab: 'team', teamOpt, result },
              }
        )
      },
    }
    world.finds.push(find)
    if (!world.held) find.end()
  })
}

/** A device with cores for everything, whose player lets runs have this many threads */
function setThreads(threads: number) {
  Object.defineProperty(navigator, 'hardwareConcurrency', {
    configurable: true,
    value: 16,
  })
  localStorage.setItem('num_opt_workers', String(threads))
}

withMemoryLocalStorage()
// (one run at a time)
beforeEach(() => setThreads(3))
afterEach(() => {
  cleanup()
  forgetBursts()
  world.finds = []
  world.held = false
  world.plays = 0
})

/** A team's Burst scenarios as their dialog has them; opened again with `again` */
function open({ base }: { base?: RotationSearchBase } = {}) {
  const { database, teamId } = replayTeam(keys, '')
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DatabaseContext.Provider value={{ database } as never}>
      {children}
    </DatabaseContext.Provider>
  )
  const again = () =>
    renderHook(
      () => {
        const teamOpt = database.teams.get(teamId)?.teamOpt ?? initTeamOpt()
        return useBurstScenarios({
          tab: 'team',
          teamId,
          text,
          names,
          teamOpt,
          base,
        })
      },
      { wrapper }
    )
  return { ...again(), again, database, teamId }
}
type View = ReturnType<typeof open>['result']

const found = () => world.finds.map((f) => f.key)
const known = ({ current }: View) => current.known.map((k) => k.plan.key)
const ended = (view: View) =>
  waitFor(() => expect(view.current.running).toBe(false))
/** Ends the builds under way, and waits for the next ones */
async function endFind() {
  const { length } = world.finds
  await act(async () => world.finds[length - 1].end())
  await waitFor(() => expect(world.finds.length).toBeGreaterThan(length))
}

describe('useBurstScenarios', () => {
  it('finds nothing before it is asked to', async () => {
    const { result } = open()
    await act(async () => undefined)
    expect(found()).toEqual([])
    expect(result.current).toMatchObject({
      running: false,
      compared: false,
      plan: { key: '' },
      progress: { singles: 7, found: 0 },
    })
  })

  it('compares every way, and ends at the best with builds to use', async () => {
    const { result } = open()
    act(() => result.current.compare())
    expect(result.current.running).toBe(true)
    await ended(result)
    expect(found()[0]).toBe('')
    expect(
      found()
        .filter((k) => k && !k.includes(' '))
        .sort()
    ).toEqual([
      'Bennett:0',
      'Bennett:2',
      'Bennett:3',
      'Furina:0',
      'Furina:2',
      'Furina:3',
    ])
    const { best, plan, ended: how, usedOf, asIsBuilds } = result.current
    expect(how).toBe('done')
    expect(known(result).slice(0, 3)).toEqual(['Furina:2', 'Furina:3', ''])
    expect(plan.key).toBe('Furina:2')
    expect(asIsBuilds?.shown?.dps).toBe(1000)
    expect(usedOf(best!)).toMatchObject({
      rotation: { text },
      burstEvery: { Furina: 2 },
      run: { result: { dps: 1040 } },
      dps: 1040,
    })
  })

  it('finds builds for a pick alone only when asked, then for every pick', async () => {
    const { result } = open()
    act(() => result.current.pick({ choices: { Bennett: { cadence: 3 } } }))
    expect(result.current.plan.key).toBe('Bennett:3')
    await act(async () => undefined)
    expect(found()).toEqual([])
    act(() => result.current.find(result.current.plan))
    await ended(result)
    expect(found()).toEqual(['', 'Bennett:3'])
    // (once there is something to compare it with, a pick gets its builds at once)
    act(() =>
      result.current.pick({
        choices: { Bennett: { cadence: 3 }, Furina: { cadence: 0 } },
      })
    )
    await ended(result)
    expect(found()[2]).toBe('Furina:0 Bennett:3')
    expect(result.current.builtOf(result.current.plan)?.shown?.dps).toBe(805)
    expect(result.current.ended).toBeUndefined()
  })

  it('takes what is picked next while it compares', async () => {
    world.held = true
    const { result } = open()
    act(() => result.current.compare())
    await waitFor(() => expect(found()).toEqual(['']))
    await endFind()
    act(() => result.current.pick({ choices: { Bennett: { cadence: 0 } } }))
    expect(found()).not.toContain('Bennett:0')
    await endFind()
    expect(found()[2]).toBe('Bennett:0')
    // (and goes on with the others)
    await endFind()
    expect(result.current.running).toBe(true)
  })

  it('finds builds for three ways at once where there are threads for them', async () => {
    setThreads(16)
    world.held = true
    const { result } = open()
    act(() => result.current.compare())
    // (its own alone: the others begin at them)
    await waitFor(() => expect(found()).toEqual(['']))
    await act(async () => world.finds[0].end())
    await waitFor(() => expect(found()).toHaveLength(4))
    expect(result.current.now.map((plan) => plan.key)).toEqual(found().slice(1))
    act(() => result.current.pick({ choices: { Bennett: { cadence: 0 } } }))
    expect(found()).toHaveLength(4)
    await act(async () => world.finds[2].end())
    await waitFor(() => expect(found()).toHaveLength(5))
    expect(found()[4]).toBe('Bennett:0')
    act(() => result.current.stop())
    expect(result.current).toMatchObject({ running: false, now: [] })
    await act(async () => {
      for (const { end } of world.finds) end()
    })
    expect(known(result).sort()).toEqual(['', found()[2]].sort())
    expect(found()).toHaveLength(5)
  })

  it('keeps what it has when stopped, and goes on with the rest', async () => {
    world.held = true
    const { result } = open()
    act(() => result.current.compare())
    await waitFor(() => expect(found()).toEqual(['']))
    await endFind()
    await endFind()
    act(() => result.current.stop())
    expect(result.current).toMatchObject({ running: false, ended: 'stopped' })
    const last = world.finds[world.finds.length - 1]
    expect(last.isCancelled()).toBe(true)
    await act(async () => last.end())
    expect(known(result)).toHaveLength(2)

    const before = found().slice(0, 2)
    world.held = false
    world.finds = []
    act(() => result.current.compare())
    await ended(result)
    expect(result.current.ended).toBe('done')
    expect(found()).not.toContain(before[0])
    expect(found()).not.toContain(before[1])
    expect(result.current.progress).toMatchObject({ found: 7, singles: 7 })
  })

  it('stops when it closes, and has what was found when it opens again', async () => {
    world.held = true
    const { result, unmount, again } = open()
    act(() => result.current.compare())
    await waitFor(() => expect(found()).toEqual(['']))
    await endFind()
    await endFind()
    unmount()
    expect(world.finds[world.finds.length - 1].isCancelled()).toBe(true)
    const next = again().result
    expect(known(next)).toHaveLength(2)
    expect(next.current).toMatchObject({ running: false, compared: true })
  })

  it('compares anew once a setting changes', async () => {
    const { result, rerender, database, teamId } = open()
    act(() => result.current.compare())
    await ended(result)
    expect(known(result).length).toBeGreaterThan(6)
    act(() =>
      database.teams.set(teamId, (team) => {
        team.enemyOverride = { ...team.enemyOverride, enemyLevel: 103 }
      })
    )
    rerender()
    await waitFor(() => expect(known(result)).toEqual([]))
    expect(result.current).toMatchObject({
      running: false,
      compared: false,
      run: undefined,
      ended: undefined,
      plan: { key: '' },
    })
  })

  it('compares a member’s ways again with something else in its Burst’s place', async () => {
    const { result } = open()
    act(() => result.current.compare())
    await ended(result)
    world.finds = []
    act(() => result.current.setInstead('Furina', 'N2'))
    await ended(result)
    // (those that leave its Burst out: every rotation is as it was)
    expect(result.current.board.rows[0].cells.map((c) => c.plan?.key)).toEqual([
      '',
      'Furina:2/N2',
      'Furina:3/N2',
      'Furina:0/N2',
    ])
    expect(
      result.current.board.rows[0].cells.every(
        (c) => result.current.builtOf(c.plan!)?.shown
      )
    ).toBe(true)
    expect(world.finds.length).toBeGreaterThan(2)
    expect(found()).not.toContain('')
  })

  it('has the last run’s builds for the rotation, and what each way needs with them', async () => {
    const base = {
      tab: 'team',
      teamOpt: initTeamOpt(),
      result: { dps: 1000 },
      rotationKey: playedRotationKey(text, '', { edits: {} } as never, {}),
    } as unknown as RotationSearchBase
    const { result } = open({ base })
    const { board, asIsBuilds } = result.current
    expect(asIsBuilds?.shown?.dps).toBe(1000)
    expect(result.current.compared).toBe(false)
    const [, bennett] = board.rows
    await waitFor(() =>
      expect(result.current.quickEr(bennett.cells[1].plan!)).toEqual({
        Furina: 120,
        Bennett: 100,
      })
    )
    expect(found()).toEqual([])
    // (they are the tab’s already: nothing to use)
    expect(result.current.usedOf(result.current.known[0])).toBeUndefined()
    act(() => result.current.compare())
    await ended(result)
    expect(found()).not.toContain('')
  })
})
