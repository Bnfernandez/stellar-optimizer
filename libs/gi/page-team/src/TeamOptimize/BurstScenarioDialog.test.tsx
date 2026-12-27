// @vitest-environment jsdom

import type { BurstChoices } from '@genshin-optimizer/engine/optimizers/rotation'
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { DatabaseContext } from '@genshin-optimizer/gi/db-ui'
import { createTheme, ThemeProvider } from '@mui/material'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import i18n from 'i18next'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { BurstScenarioDialog } from './BurstScenarioDialog'
import { burstShare, burstStatusText, secondsLeft } from './BurstStatus'
import { burstBoards, burstEntry, isReadyPlan, otherPlan } from './burstBoard'
import { burstStore, forgetBursts } from './burstMemory'
import type { PlanBuilds } from './burstScenarioRun'
import { isReady } from './burstScenarioRun'
import { replayTeam } from './tests/replayTeam'
import type { UsedBurstPlan, useBurstScenarios } from './useBurstScenarios'
import { useTeamOpt } from './useTeamOpt'

type Scenarios = ReturnType<typeof useBurstScenarios>

const hook = vi.hoisted(() => ({ scenarios: {} as unknown }))
vi.mock('./useBurstScenarios', () => ({
  useBurstScenarios: () => hook.scenarios,
}))
vi.mock('./MemberAvatar', () => ({ MemberAvatar: () => null }))
vi.mock('./RotationTimeline', () => ({ laneColor: () => '#ddd' }))

/** A desktop's width (jsdom has none) */
const setWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      width >=
      Number(/min-width:\s*(\d+)/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }))
beforeAll(() => i18n.loadNamespaces('page_team'))
beforeEach(() => setWidth(1440))
afterEach(() => {
  cleanup()
  forgetBursts()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const theme = createTheme({ palette: { mode: 'dark' } })
const keys: CharacterKey[] = ['Furina', 'Navia']
const names = keys.map((characterKey) => ({ characterKey, name: characterKey }))
const written = 'Furina E Q -> Navia E Q N3'

const buildsOf = (dps: number, more?: object) =>
  ({
    shown: { dps, time: 20 },
    every: {},
    er: { Furina: 150, Navia: 100 },
    result: { builds: {}, constellations: {} },
    source: {},
    run: {},
    ...more,
  }) as unknown as PlanBuilds
const short = (dps: number) =>
  buildsOf(dps, { short: { Furina: { needs: 250, reached: 180 } } })

/** The plans that have builds, by what they change ('': the rotation as it is) */
interface Found {
  choices?: BurstChoices
  other?: string
  builds: PlanBuilds
}
const every = (n: 0 | 1 | 2 | 3) => ({ cadence: n })
/** What a comparison of the two members found: Furina every 2nd is the best */
const all: Found[] = [
  { builds: buildsOf(100_000) },
  { choices: { Furina: every(2) }, builds: buildsOf(110_000) },
  { choices: { Furina: every(3) }, builds: buildsOf(104_000) },
  { choices: { Furina: every(0) }, builds: buildsOf(92_000) },
  { choices: { Navia: every(2) }, builds: buildsOf(97_000) },
  { choices: { Navia: every(3) }, builds: buildsOf(96_000) },
  { choices: { Navia: every(0) }, builds: buildsOf(95_000) },
]

/** The dialog of a tab, with its settings as they are */
function Dialog(
  props: Omit<Parameters<typeof BurstScenarioDialog>[0], 'teamOpt'>
) {
  const [teamOpt] = useTeamOpt(props.teamId)
  return <BurstScenarioDialog {...props} teamOpt={teamOpt} />
}

/** The dialog over a comparison as its hook tells it */
function open(
  found: Found[] = [],
  over: Partial<Scenarios> & { picked?: BurstChoices | string } = {},
  onUse = vi.fn(async (_: UsedBurstPlan) => true)
) {
  const { database, teamId } = replayTeam(keys, '')
  const boards = burstBoards({
    text: written,
    names,
    opener: { text: '' },
    edits: {},
    set: {},
  })
  const store = burstStore('team', teamId)
  const board = () => boards.boardOf(store.get())
  store.set({ others: found.flatMap(({ other }) => other ?? []) })
  for (const { choices = {}, other, builds } of found) {
    const plan =
      other === undefined ? board().planOf(choices)! : otherPlan(other)
    store.keep('', boards.keyOf(plan), burstEntry(board(), plan, builds))
  }
  const { picked, ...rest } = over
  const memory = store.get()
  const known = boards.knownOf(memory)
  const best = known.find(isReadyPlan)
  const pickedPlan =
    picked === undefined
      ? undefined
      : typeof picked === 'string'
        ? otherPlan(picked)
        : board().planOf(picked)
  const [asIs] = board().plans
  const singles = board().plans
  const builtOf: Scenarios['builtOf'] = (plan) => boards.builtOf(memory, plan)
  const scenarios: Scenarios = {
    board: board(),
    known,
    best,
    builtOf,
    asIs,
    asIsBuilds: builtOf(asIs),
    plan: pickedPlan ?? best?.plan ?? asIs,
    isPicked: !!pickedPlan,
    pick: vi.fn(),
    quickEr: () => undefined,
    now: [],
    run: found.length ? { start: 0, end: 60_000 } : undefined,
    running: false,
    ended: found.length ? 'done' : undefined,
    compared: found.length > 0,
    progress: {
      singles: singles.length,
      found: singles.filter((p) => builtOf(p)).length,
      combined: 0,
      left: 9,
    },
    compare: vi.fn(),
    compareMore: vi.fn(),
    find: vi.fn(),
    stop: vi.fn(),
    setInstead: vi.fn(),
    addOther: vi.fn(),
    removeOther: vi.fn(),
    standIns: undefined,
    manualEr: false,
    opener: undefined,
    fightStart: { fromStart: false, zeroEnergy: false } as never,
    usedOf: ({ plan, builds }) =>
      isReady(builds) && builds.run
        ? ({ burstEvery: plan.burstEvery, dps: builds.shown.dps } as never)
        : undefined,
    ...rest,
  }
  hook.scenarios = scenarios
  const onClose = vi.fn()
  render(
    <DatabaseContext.Provider value={{ database } as never}>
      <ThemeProvider theme={theme}>
        <Dialog
          tab="team"
          teamId={teamId}
          text={written}
          names={names}
          onClose={onClose}
          onUse={onUse}
        />
      </ThemeProvider>
    </DatabaseContext.Provider>
  )
  return { scenarios, onClose, onUse }
}

const row = (name: string) => screen.getByRole('radiogroup', { name })
const cells = (name: string) =>
  within(row(name))
    .getAllByRole('radio')
    .map((c) => c.getAttribute('aria-label'))
const ranked = () =>
  within(screen.getByRole('radiogroup', { name: 'Compared, best first' }))
    .getAllByRole('radio')
    .map((c) => c.getAttribute('aria-label'))
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole('button', { name })).toBeNull()

describe('BurstScenarioDialog: before anything is compared', () => {
  it('has each Burst’s ways, the one in use marked, and one thing to do', () => {
    const { scenarios } = open()
    expect(cells('Furina')).toEqual([
      'Furina every rotation, Now',
      'Furina every 2nd',
      'Furina every 3rd',
      'Furina never',
    ])
    expect(
      within(row('Navia'))
        .getByRole('radio', { name: /every rotation/ })
        .getAttribute('aria-checked')
    ).toBe('true')
    expect(screen.getByText('7 ways to compare')).toBeTruthy()
    expect(screen.getByText('The best ways will be listed here')).toBeTruthy()
    noButton(/Use with builds|Continue/)
    fireEvent.click(button('Compare DPS'))
    expect(scenarios.compare).toHaveBeenCalledOnce()
  })

  it('shows a way that is picked, and finds builds for it alone if wanted', () => {
    const picked = { Furina: every(2) }
    const { scenarios } = open([], { picked })
    expect(screen.getByText('Your pick')).toBeTruthy()
    expect(screen.getByText('DPS not compared yet')).toBeTruthy()
    fireEvent.click(button('Only this one'))
    expect(scenarios.find).toHaveBeenCalledWith(scenarios.plan)
    // (another member’s cell is that change with this one)
    fireEvent.click(screen.getByRole('radio', { name: 'Navia never' }))
    expect(scenarios.pick).toHaveBeenCalledWith({
      choices: { Furina: every(2), Navia: every(0) },
    })
  })

  it('tells what each way needs with the builds there are', () => {
    open([], {
      quickEr: ({ key }) => ({ Furina: key === 'Furina:2' ? 120 : 1500 }),
    })
    expect(cells('Furina').slice(1)).toEqual([
      'Furina every 2nd, 120% ER',
      // (a need no build has is not a figure)
      'Furina every 3rd',
      'Furina never',
    ])
  })
})

describe('BurstScenarioDialog: what was compared', () => {
  it('has each change’s gain in its cell and all of them ranked', () => {
    open(all)
    expect(cells('Furina')).toEqual([
      'Furina every rotation, Now, 150% ER',
      'Furina every 2nd, +10%, 150% ER',
      'Furina every 3rd, +4.0%, 150% ER',
      'Furina never, −8.0%, 150% ER',
    ])
    expect(ranked()).toEqual([
      'Furina every 2nd, 110,000 DPS, +10%',
      'Furina every 3rd, 104,000 DPS, +4.0%',
      'Your rotation, 100,000 DPS, now',
      'Navia every 2nd, 97,000 DPS, −3.0%',
      'Navia every 3rd, 96,000 DPS, −4.0%',
      'Navia never, 95,000 DPS, −5.0%',
      'Furina never, 92,000 DPS, −8.0%',
    ])
    expect(screen.getByText('7 ways compared')).toBeTruthy()
  })

  it('offers the best to use with its builds, and closes once the tab has it', async () => {
    const { onUse, onClose } = open(all)
    expect(screen.getByText('Best')).toBeTruthy()
    await act(async () => void fireEvent.click(button('Use with builds')))
    expect(onUse).toHaveBeenCalledWith({
      burstEvery: { Furina: 2 },
      dps: 110_000,
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('stays open and says so when the tab could not take it', async () => {
    const { onClose } = open(
      all,
      {},
      vi.fn(async () => false)
    )
    await act(async () => void fireEvent.click(button('Use with builds')))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(
      /yours is still in use/
    )
    expect(button('Use with builds')).toBeTruthy()
  })

  it('has nothing to use where the tab has the best builds already', () => {
    const own = { builds: buildsOf(100_000, { run: undefined }) }
    open([own, ...all.slice(3)])
    // (some ways have no builds yet: it is only what is in use)
    expect(screen.getByText('As it is now')).toBeTruthy()
    expect(screen.getByText('In use')).toBeTruthy()
    noButton(/^Use/)
    cleanup()
    forgetBursts()
    open([
      own,
      ...all.slice(1).map((f) => ({ ...f, builds: buildsOf(99_000) })),
    ])
    expect(screen.getByText('Best of these')).toBeTruthy()
    expect(screen.getByText('In use')).toBeTruthy()
  })

  it('offers builds found for the rotation as it is, which the tab has not', async () => {
    const { onUse } = open([all[0], ...all.slice(3)])
    expect(screen.getByText('As it is now')).toBeTruthy()
    expect(screen.queryByText('In use')).toBeNull()
    await act(async () => void fireEvent.click(button('Use these builds')))
    expect(onUse).toHaveBeenCalledWith({ burstEvery: {}, dps: 100_000 })
  })

  it('goes on with more combinations, never by a click meant for Stop', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const run = { start: Date.now() - 5000, end: Date.now() }
    const { scenarios } = open(all, { run })
    fireEvent.click(button('More combinations'))
    expect(scenarios.compareMore).not.toHaveBeenCalled()
    vi.setSystemTime(run.end + 1000)
    fireEvent.click(button('More combinations'))
    expect(scenarios.compareMore).toHaveBeenCalledOnce()
  })

  it('goes on where it was stopped', () => {
    const { scenarios } = open(all.slice(0, 3), { ended: 'stopped' })
    expect(screen.getByText('3 ways compared · stopped')).toBeTruthy()
    fireEvent.click(button('Continue'))
    expect(scenarios.compare).toHaveBeenCalledOnce()
  })

  it('shows eight rows, the one looked at too, and all of them if wanted', () => {
    const combined: Found[] = [2, 3, 0].map((n, i) => ({
      choices: { Furina: every(3), Navia: every(n as 0) },
      builds: buildsOf(50_000 - i),
    }))
    open([...all, ...combined], {
      picked: { Furina: every(3), Navia: every(0) },
    })
    expect(ranked()).toHaveLength(9)
    expect(ranked()[8]).toBe('Furina every 3rd, Navia never, 49,998 DPS, −50%')
    fireEvent.click(button('Show all 10'))
    expect(ranked()).toHaveLength(10)
    noButton(/Show all/)
  })

  it('shows the best again after a pick', () => {
    const { scenarios } = open(all, { picked: { Navia: every(2) } })
    expect(screen.getByText('Your pick')).toBeTruthy()
    fireEvent.click(button('Show the best'))
    expect(scenarios.pick).toHaveBeenCalledWith(undefined)
  })
})

describe('BurstScenarioDialog: a comparison under way', () => {
  it('says what it does, can be stopped, and the best so far can be used', () => {
    const { scenarios } = open(all.slice(0, 2), {
      running: true,
      ended: undefined,
      run: { start: Date.now() },
      now: [planOf({ Navia: every(2) }), planOf({ Furina: every(0) })],
    })
    expect(screen.getByRole('status').textContent).toBe(
      'Finding builds: Navia every 2nd · Furina never'
    )
    expect(screen.getByText('2 of 7')).toBeTruthy()
    const busy = screen
      .getAllByRole('radio')
      .filter((cell) => cell.getAttribute('aria-busy') === 'true')
    expect(busy.map((cell) => cell.getAttribute('aria-label'))).toEqual([
      expect.stringMatching(/^Furina never/),
      expect.stringMatching(/^Navia every 2nd/),
    ])
    expect(screen.getByText('Best so far')).toBeTruthy()
    expect(button('Use with builds')).toHaveProperty('disabled', false)
    fireEvent.click(button('Stop'))
    expect(scenarios.stop).toHaveBeenCalledOnce()
  })

  it('has nothing to use before there are any builds', () => {
    open([], { running: true, run: { start: Date.now() } })
    expect(screen.getByText('Finding its builds…')).toBeTruthy()
    expect(button('Use these builds')).toHaveProperty('disabled', true)
    noButton('Compare DPS')
  })

  it('has nothing to use before a pick has builds', () => {
    open(all.slice(0, 1), {
      running: true,
      ended: undefined,
      run: { start: Date.now() },
      picked: { Navia: every(2) },
    })
    expect(screen.getByText('Finding its builds…')).toBeTruthy()
    expect(button('Use with builds')).toHaveProperty('disabled', true)
  })
})

describe('BurstScenarioDialog: Energy Recharge', () => {
  it('says whose is short, in the rotation as it is and in a way of it', () => {
    open([
      { builds: short(80_000) },
      { choices: { Furina: every(2) }, builds: buildsOf(90_000) },
      { choices: { Navia: every(2) }, builds: short(80_000) },
    ])
    expect(cells('Furina')[0]).toBe('Furina every rotation, Now, needs 250%')
    expect(ranked()).toContain(
      'Your rotation, Out of reach, Furina needs 250% ER, now'
    )
    // (its DPS counts for nothing: the others show their own)
    expect(cells('Furina')[1]).toBe('Furina every 2nd, 90K, 150% ER')
    // (out of reach for a teammate: whose, not what Navia needs)
    expect(cells('Navia')[1]).toBe(
      'Navia every 2nd, Out of reach, Furina needs 250% ER'
    )
    expect(cells('Navia')[0]).toBe('Navia every rotation, Now, 100% ER')
    expect(ranked()[0]).toBe('Furina every 2nd, 90,000 DPS')
    expect(button('Use with builds')).toBeTruthy()
    // (what can't be played is not in the way of what can)
    expect(ranked()).toHaveLength(2)
    fireEvent.click(button('Show 1 out of reach'))
    expect(ranked()[2]).toBe(
      'Navia every 2nd, Out of reach, Furina needs 250% ER'
    )
    noButton(/Show/)
  })

  it('lists the ways out of reach where there are no others', () => {
    const none = [
      { builds: short(80_000) },
      { choices: { Navia: every(2) }, builds: short(80_000) },
    ]
    open(none)
    expect(ranked()).toHaveLength(2)
    cleanup()
    forgetBursts()
    // (one that can be played may still come)
    open(none, { running: true, ended: undefined, run: { start: Date.now() } })
    expect(ranked()).toHaveLength(1)
    expect(button('Show 1 out of reach')).toBeTruthy()
  })

  it('says what else stops every way, once all of them were tried', () => {
    const missed = [{ path: ['total', 'critRate_'], value: 1.18, min: 2.5 }]
    const failure = { type: 'requirements', shortfalls: { Navia: missed } }
    const none = [
      {
        builds: {
          failure,
          short: { Navia: { needs: 160, reached: 160 } },
        } as unknown as PlanBuilds,
      },
      {
        choices: { Navia: every(2) },
        builds: { failure } as unknown as PlanBuilds,
      },
    ]
    open(none, { running: true, ended: undefined, run: { start: Date.now() } })
    expect(
      screen.getByText(
        'With the 160% Energy Recharge Navia needs, another minimum you set is out of reach: CRIT Rate 118%, needs 250%.'
      )
    ).toBeTruthy()
    expect(screen.queryByText('A minimum is out of reach')).toBeNull()
    cleanup()
    forgetBursts()
    open(none)
    expect(screen.getByText('A minimum is out of reach')).toBeTruthy()
    expect(button('Compare DPS')).toBeTruthy()
    cleanup()
    forgetBursts()
    // (one that can be played: only the others are stopped by it)
    open([...none, { choices: { Navia: every(0) }, builds: buildsOf(90_000) }])
    expect(screen.queryByText('A minimum is out of reach')).toBeNull()
  })

  it('says that using one ends typed-in requirements', () => {
    open()
    expect(screen.queryByText(/switches this tab to Automatic/)).toBeNull()
    cleanup()
    open([], { manualEr: true })
    expect(screen.getByText(/switches this tab to Automatic/)).toBeTruthy()
  })
})

describe('BurstScenarioDialog: what else can be compared', () => {
  it('changes what is played in a Burst’s place', () => {
    const { scenarios } = open(all, { standIns: { Navia: 'N3' } })
    fireEvent.click(button('In place of Navia’s Burst: nothing'))
    const menu = screen.getByRole('dialog', {
      name: 'In place of Navia’s Burst',
    })
    expect(
      within(menu)
        .getAllByRole('radio')
        .map((o) => o.textContent)
    ).toEqual(['Nothing', 'N3plays best'])
    const own = within(menu).getByRole('textbox')
    const set = within(menu).getByRole('button', { name: 'Set' })
    expect(set).toHaveProperty('disabled', true)
    fireEvent.change(own, { target: { value: 'xyz' } })
    expect(within(menu).getByRole('alert')).toBeTruthy()
    expect(set).toHaveProperty('disabled', true)
    fireEvent.change(own, { target: { value: ' N2  D ' } })
    fireEvent.click(set)
    expect(scenarios.setInstead).toHaveBeenCalledWith('Navia', 'N2 D')
  })

  it('takes another rotation, and out again', () => {
    const other = 'Navia E Q N3 -> Furina E Q'
    const { scenarios } = open([...all, { other, builds: buildsOf(98_000) }], {
      picked: other,
    })
    expect(screen.getByText('Other rotation')).toBeTruthy()
    // (it is none of the table’s)
    expect(
      screen
        .getAllByRole('radio', { name: /^(Furina|Navia) every/ })
        .filter((c) => c.getAttribute('aria-checked') === 'true')
    ).toHaveLength(0)
    fireEvent.click(button('Remove this rotation'))
    expect(scenarios.removeOther).toHaveBeenCalledWith(other)

    fireEvent.click(button('Compare another rotation'))
    const field = screen.getByRole('textbox', { name: 'Another rotation' })
    expect(field).toHaveProperty('value', other)
    fireEvent.change(field, { target: { value: ' Navia E Q -> Furina E ' } })
    fireEvent.click(button('Add'))
    expect(scenarios.addOther).toHaveBeenCalledWith('Navia E Q -> Furina E')
  })
})

describe('BurstScenarioDialog on a phone', () => {
  it('has the main action with its DPS in a bar at the bottom', async () => {
    setWidth(390)
    const { onUse } = open(all)
    expect(screen.getByText('2nd')).toBeTruthy()
    expect(screen.getAllByText('Best')).toHaveLength(2)
    await act(async () => void fireEvent.click(button('Use with builds')))
    expect(onUse).toHaveBeenCalledOnce()
  })
})

const planOf = (choices: BurstChoices) =>
  burstBoards({
    text: written,
    names,
    opener: { text: '' },
    edits: {},
    set: {},
  })
    .boardOf(burstStore('team', 'x').get())
    .planOf(choices)!

describe('a comparison’s line', () => {
  const t = ((_: string, own: string | { defaultValue?: string }) =>
    typeof own === 'string' ? own : (own.defaultValue ?? '')) as never
  const say = (own: Partial<Parameters<typeof burstStatusText>[1]>) =>
    burstStatusText(t, { running: true, now: [], compared: 3, names, ...own })

  it('changes with what happens', () => {
    expect(say({ isInSingles: true })).toBe('Trying each way…')
    expect(say({})).toBe('Trying combinations…')
    expect(say({ now: [planOf({})] })).toBe('Finding your rotation’s builds')
  })

  it('never goes back, and is full only at the end', () => {
    const began = { start: 0, known: 1, open: 12 }
    expect(burstShare({ found: 1, combined: 0 }, began)).toEqual({
      done: 0,
      share: 0,
      next: 1 / 12,
    })
    expect(burstShare({ found: 7, combined: 0 }, began).share).toBe(0.5)
    // (more were found than it was expected to)
    const { share, next } = burstShare({ found: 13, combined: 4 }, began)
    expect(share).toBeLessThan(1)
    expect(next).toBe(1)
    // (what was known is gone: another rotation taken out)
    expect(burstShare({ found: 0, combined: 0 }, began).share).toBe(0)
  })

  it('goes on towards the end of all the builds being found at once', () => {
    const began = { start: 0, known: 1, open: 12 }
    expect(burstShare({ found: 4, combined: 0 }, began, 3)).toEqual({
      done: 3,
      share: 3 / 12,
      next: 6 / 12,
    })
    expect(burstShare({ found: 12, combined: 0 }, began, 3).next).toBe(1)
    // (three at once, found in 12 s: the next three take about as long)
    expect(secondsLeft(12, 3, 3)).toBe(12)
    expect(secondsLeft(0, 0, 3)).toBeGreaterThan(secondsLeft(0, 0, 1))
  })
})
