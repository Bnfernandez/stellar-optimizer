import { clamp } from '@genshin-optimizer/common/util'
import { kqmRunner } from '@genshin-optimizer/engine/optimizers/kqm'
import type { BurstChoices } from '@genshin-optimizer/engine/optimizers/rotation'
import {
  type BurstEvery,
  type BurstPlan,
  fightStart,
  type RotationScore,
  type RotationSearchPlayer,
  type RotationSearchPool,
  rotationSearchPool,
  singleKeys,
} from '@genshin-optimizer/engine/optimizers/rotation'
import { keepTeamOptWorkers } from '@genshin-optimizer/engine/optimizers/team'
import type { RotationMember } from '@genshin-optimizer/engine/sim'
import { openerCounted } from '@genshin-optimizer/engine/sim'
import type { BonusStats, RunAttackState } from '@genshin-optimizer/engine/team'
import { tabStartsWithoutEnergy } from '@genshin-optimizer/engine/team'
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import type { TeamOpt } from '@genshin-optimizer/gi/db'
import { useDatabase, useDBMeta, useTeam } from '@genshin-optimizer/gi/db-ui'
import { useNumWorkers } from '@genshin-optimizer/gi/ui'
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { KnownPlan } from './burstBoard'
import { burstBoards, burstEntry, isReadyPlan, otherPlan } from './burstBoard'
import type { BurstMemory } from './burstMemory'
import { burstStore } from './burstMemory'
import type { PlanBuilds, PlayedWith, ReadyBuilds } from './burstScenarioRun'
import {
  compareBursts,
  isReady,
  MOST_COMBINATIONS,
  NEAR_BEST,
} from './burstScenarioRun'
import {
  isManualEr,
  playedBurstsOf,
  setBurstsOf,
  withBurstEvery,
} from './burstSettings'
import { bestStandIns } from './burstStandIn'
import { burstSettingsKey } from './foundRotation'
import type {
  FindBuilds,
  FoundRun,
  RotationPlayed,
  RotationSearchBase,
  RotationSearchSource,
  TabRotation,
} from './rotationSearchSource'
import {
  kqmBuilds,
  kqmSearchSource,
  teamBuilds,
  teamSearchSource,
} from './rotationSearchSource'
import { sharedThreads } from './rotationSearchStart'
import {
  kqmRotationId,
  playedRotationKey,
  useRotationSettings,
} from './rotationStore'
import { yieldToPage } from './yieldToPage'

/** What a tab's Burst scenarios are of: its rotation, its settings now, and its last run's builds */
export interface BurstScenarioInput {
  tab: 'kqm' | 'team'
  teamId: string
  text: string
  names: RotationMember[]
  /** The last run's own best builds, unless something changed since they were found */
  base?: RotationSearchBase
  teamOpt: TeamOpt
  /** What a run adds now: the states every attack gets… */
  attackStates?: RefObject<readonly RunAttackState[] | undefined>
  /** …and the bonus stats Team optimize ranks builds with */
  rankingBonusStats?: RefObject<
    Partial<Record<CharacterKey, BonusStats>> | undefined
  >
  /** The writer's own rotation settings, when it is opened from there */
  savedOverride?: TabRotation
}

/** A Burst plan as the tab is to use it, with the builds found for it */
export interface UsedBurstPlan {
  rotation: RotationPlayed
  saved: TabRotation
  burstEvery: BurstEvery
  run: FoundRun
  dps: number
  /** It is the tab's rotation as it is: only its builds are new */
  isYours: boolean
}

/** What the player looks at: the rotation with these changes, or another one they wrote */
type Picked = { choices: BurstChoices } | { other: string }

/** A comparison under way */
interface Job {
  cancelled: boolean
  /** It finds builds (else it only plays plans with those there are) */
  finds: boolean
  /** …for every plan that may be the best, not only for those asked for */
  all: boolean
  asked: BurstPlan[]
  /** It goes by what is asked for now, or stops */
  askedAgain?: () => void
}

/** How a comparison ended: nothing more to find, or stopped */
export type BurstsEnded = 'done' | 'stopped'

/** Threads that play plans, at most: each holds the game's data */
const PLAY_THREADS = 4
/** Team optimize's runs at once, at most: each holds the inventory too */
const RUNS_AT_ONCE = 3

/**
 * How many plans get builds at once: one run of Team optimize is mostly one thread's work, one of
 * the KQM tab's has its own threads busy
 */
const runsAtOnce = (tab: 'kqm' | 'team', threads: number) =>
  tab === 'team' ? clamp(Math.floor(threads / 2), 1, RUNS_AT_ONCE) : 1

const noBuilds: BurstMemory['built'] = new Map()
const noPlans: readonly BurstPlan[] = []

/** The same object as long as it says the same */
function useSame<T>(value: T): T {
  const last = useRef(value)
  if (JSON.stringify(last.current) !== JSON.stringify(value))
    last.current = value
  return last.current
}

/**
 * A tab's Burst scenarios as their dialog shows them: how often each member's Burst could be used,
 * what builds were found for that (kept when the dialog closes), and the comparison under way
 */
export function useBurstScenarios({
  tab,
  teamId,
  text,
  names,
  base,
  teamOpt,
  attackStates,
  rankingBonusStats,
  savedOverride,
}: BurstScenarioInput) {
  const database = useDatabase()
  const { gender } = useDBMeta()
  const [maxWorkers] = useNumWorkers()
  const team = useTeam(teamId)
  const stored = useRotationSettings(
    tab === 'team' ? teamId : kqmRotationId(teamId)
  )
  const { opener: first, timing, frameData } = savedOverride ?? stored
  const saved = useMemo<TabRotation>(
    () => ({ opener: first, timing, frameData }),
    [first, timing, frameData]
  )
  const opener = useMemo(
    () =>
      first.trim()
        ? { text: first, counted: openerCounted(timing) }
        : undefined,
    [first, timing]
  )
  const members = useMemo(() => names.map((n) => n.characterKey), [names])
  const manualEr = isManualEr(tab, teamOpt)
  /** The tab's settings on Automatic ER, whichever it has: each plan needs its own */
  const live = useMemo(
    () => withBurstEvery(tab, teamOpt, members),
    [tab, teamOpt, members]
  )
  const start = useMemo(
    () =>
      fightStart(
        timing,
        tabStartsWithoutEnergy(database, teamId, tab === 'kqm', live)
      ),
    [database, teamId, tab, live, timing]
  )

  /** The last run's builds, when they are for this rotation, on Automatic ER */
  const current =
    !manualEr &&
    base?.rotationKey &&
    base.rotationKey === playedRotationKey(text, first, timing, frameData)
      ? base
      : undefined
  const own = useMemo<PlanBuilds | undefined>(() => {
    if (!current) return undefined
    const args = { database, gender, teamId, names, saved }
    const source =
      current.tab === 'kqm'
        ? kqmSearchSource({
            ...args,
            teamOpt: current.teamOpt,
            result: current.result,
          })
        : teamSearchSource({
            ...args,
            teamOpt: current.teamOpt,
            result: current.result,
          })
    return {
      er: source.er,
      ...(source.short && { short: source.short }),
      shown: source.shown,
      every: playedBurstsOf(current.tab, current.teamOpt),
      result: current.result,
      source,
    }
  }, [current, database, gender, teamId, names, saved])

  const set = useSame(setBurstsOf(tab, live))
  const boards = useMemo(
    () =>
      burstBoards({
        text,
        names,
        opener: opener ?? { text: '' },
        edits: timing.edits,
        set,
        own,
      }),
    [text, names, opener, timing, set, own]
  )
  // (`team`, `teamOpt`: the settings it reads are saved there)
  const settings = useMemo(
    () => burstSettingsKey(database, teamId, tab, saved),
    [database, teamId, tab, saved, team, teamOpt]
  )
  const store = useMemo(() => burstStore(tab, teamId), [tab, teamId])
  const kept = useSyncExternalStore(store.subscribe, store.get, store.get)
  const memory = useMemo(() => forSettings(kept, settings), [kept, settings])
  const board = boards.boardOf(memory)
  const known = useMemo(() => boards.knownOf(memory), [boards, memory])
  const best = known.find(isReadyPlan)

  const [picked, setPicked] = useState<Picked>()
  const pickedPlan =
    picked &&
    ('other' in picked ? otherPlan(picked.other) : board.planOf(picked.choices))
  const [asIs] = board.plans
  const plan = pickedPlan ?? best?.plan ?? asIs
  const builtOf = useCallback(
    (own: BurstPlan) => boards.builtOf(memory, own),
    [boards, memory]
  )

  const [now, setNow] = useState(noPlans)
  const [run, setRun] = useState<{ start: number; end?: number }>()
  const [running, setRunning] = useState(false)
  const [ended, setEnded] = useState<BurstsEnded>()
  /** What plans need and do with the builds the rotation has now */
  const [quick, setQuick] =
    useState<ReadonlyMap<string, RotationScore | undefined>>()

  const job = useRef<Job>()
  const pool = useRef<RotationSearchPool>()
  const plays = useRef<{
    source: RotationSearchSource
    player: RotationSearchPlayer
    scores: Map<string, Promise<RotationScore | undefined>>
  }>()

  const cancel = useCallback(() => {
    const own = job.current
    job.current = undefined
    if (!own) return
    own.cancelled = true
    own.askedAgain?.()
  }, [])

  const begin = (all: boolean, asked: BurstPlan[], near: number) => {
    const before = job.current
    if (before?.finds) {
      // (it goes on, with what is asked for now)
      before.all ||= all
      before.asked = asked
      before.askedAgain?.()
      return
    }
    cancel()
    const own: Job = {
      cancelled: false,
      finds: all || asked.length > 0,
      all,
      asked,
    }
    job.current = own
    const isCancelled = () => own.cancelled
    const live =
      <T extends unknown[]>(tell: (...args: T) => void) =>
      (...args: T) => {
        if (job.current === own) tell(...args)
      }
    const memoryNow = () => forSettings(store.get(), settings)
    const boardNow = () => boards.boardOf(memoryNow())
    const { beside, builds } = sharedThreads(tab, PLAY_THREADS, maxWorkers)
    const takesTurns = !beside.threads
    const atOnce = takesTurns ? 1 : runsAtOnce(tab, builds)
    if (own.finds && tab === 'team') keepTeamOptWorkers(atOnce)
    const runner =
      own.finds && tab === 'kqm' ? kqmRunner(database, !takesTurns) : undefined
    if (own.finds) {
      // (what failed for another reason than Energy may not any more)
      const { built } = memoryNow()
      const isOver = ({ failure, short }: PlanBuilds) => !!failure && !short
      if ([...built.values()].some((entry) => isOver(entry.builds)))
        store.set({
          built: new Map([...built].filter(([, e]) => !isOver(e.builds))),
        })
      setRun({ start: Date.now() })
      setRunning(true)
      setEnded(undefined)
    }

    const find = (plan: BurstPlan, options: Parameters<FindBuilds>[1]) => {
      const args = {
        database,
        gender,
        teamId,
        names,
        teamOpt: withBurstEvery(
          tab,
          latest.current.live,
          members,
          plan.burstEvery
        ),
        saved: {
          ...saved,
          timing: { ...saved.timing, edits: plan.edits ?? {} },
        },
        attackStates: () => attackStates?.current ?? undefined,
      }
      const find = runner
        ? kqmBuilds({ ...args, runner })
        : teamBuilds({
            ...args,
            rankingBonusStats: () => rankingBonusStats?.current ?? undefined,
            maxWorkers: {
              alone: maxWorkers,
              beside: Math.max(1, Math.floor(builds / atOnce)),
            },
          })
      return find({ text: plan.text, opener }, options)
    }
    const play = async (some: readonly BurstPlan[], from: PlayedWith) => {
      pool.current ??= rotationSearchPool(database)
      pool.current.limit(PLAY_THREADS)
      if (plays.current?.source !== from.source) {
        plays.current?.player.release()
        plays.current = {
          source: from.source,
          player: pool.current.player(from.source.setup),
          scores: new Map(),
        }
      }
      const { player, scores } = plays.current
      // (the builds' own plan is set on the calculator they came with)
      const asBefore = Object.fromEntries(
        boardNow()
          .rows.filter((r) => from.plan.choices[r.member.characterKey])
          .map(({ member }) => [member.characterKey, member.now])
      )
      const played = await Promise.all(
        some.map(({ key, text, burstEvery, edits }) => {
          let score = scores.get(key)
          if (!score) {
            score = player.play({
              text,
              opener: opener ?? { text: '' },
              burstEvery: { ...asBefore, ...burstEvery },
              edits: edits ?? {},
              likely: true,
            })
            scores.set(key, score)
          }
          return score
        })
      )
      if (takesTurns) pool.current?.limit(0, true)
      return played
    }

    compareBursts({
      plans: () => boardNow().plans,
      combinations: (of) => boardNow().combinations(of),
      built: (plan) => boards.builtOf(memoryNow(), plan),
      keep: (plan, builds) =>
        store.keep(
          settings,
          boards.keyOf(plan),
          burstEntry(boardNow(), plan, builds)
        ),
      find,
      play,
      settle: async (playSome) => {
        if (store.get().settled?.text === text) return
        const instead = await bestStandIns(text, names, boardNow(), playSome)
        if (!isCancelled()) store.set({ settled: { text, instead } })
      },
      asked: () => own.asked,
      onlyAsked: () => !own.all,
      most: MOST_COMBINATIONS,
      near,
      atOnce,
      takesTurns,
      pause: yieldToPage,
      isCancelled,
      onNow: live(setNow),
      onPlayed: live((scores, { plan }) => !plan.key && setQuick(scores)),
      onStart: (askedAgain) => {
        own.askedAgain = askedAgain
      },
    })
      .catch((error) => {
        console.error(error)
        return false
      })
      .then(
        live((isDone: boolean) => {
          job.current = undefined
          if (!own.finds) return
          setRunning(false)
          setRun((r) => r && { ...r, end: Date.now() })
          if (own.all || !isDone) setEnded(isDone ? 'done' : 'stopped')
        })
      )
      .finally(() => {
        runner?.release()
        if (!job.current?.finds) keepTeamOptWorkers(1)
      })
  }
  const latest = useRef({ begin, live })
  latest.current = { begin, live }

  // (what each change needs with the builds there are: played as the dialog opens)
  useEffect(() => {
    setQuick(undefined)
    setRunning(false)
    setNow(noPlans)
    setRun(undefined)
    setEnded(undefined)
    latest.current.begin(false, [], NEAR_BEST)
    return cancel
  }, [boards, settings, cancel])
  useEffect(
    () => () => {
      plays.current?.player.release()
      plays.current = undefined
      pool.current?.release()
      pool.current = undefined
    },
    []
  )

  const compared = known.some((k) => k.builds !== own)
  /** Finds builds for what the player looks at, once anything was compared */
  const ask = (own: BurstPlan | undefined, always = compared || running) => {
    if (!own || !always || builtOf(own)) return
    latest.current.begin(
      false,
      [asIs, own].filter((p) => !builtOf(p)),
      NEAR_BEST
    )
  }
  const pick = (next: Picked | undefined) => {
    setPicked(next)
    ask(
      next &&
        ('other' in next ? otherPlan(next.other) : board.planOf(next.choices))
    )
  }
  const singles = board.plans
  const total = board.rows.reduce(
    (n, { cells }) =>
      n * (1 + new Set(cells.flatMap((c) => c.plan?.key || [])).size),
    1
  )
  const combined = known.filter((k) => singleKeys(k.plan).length > 1).length
  return {
    board,
    known,
    best,
    builtOf,
    /** The rotation as it is, and its builds */
    asIs,
    asIsBuilds: builtOf(asIs),
    /** What the player looks at: what they picked, else the best so far */
    plan,
    isPicked: !!pickedPlan,
    pick,
    /** What everyone needs of Energy Recharge in a plan with the builds the rotation has (%) */
    quickEr: (own: BurstPlan) => quick?.get(own.key)?.er,
    /** The plans builds are being found for */
    now,
    run,
    running,
    ended,
    compared,
    progress: {
      singles: singles.length,
      found: singles.filter((p) => builtOf(p)).length,
      combined,
      /** Combinations without builds yet */
      left: Math.max(
        0,
        total - (singles.length - memory.others.length) - combined
      ),
    },
    compare: () =>
      latest.current.begin(
        true,
        pickedPlan && !builtOf(pickedPlan) ? [asIs, pickedPlan] : [],
        NEAR_BEST
      ),
    /** The next best combinations, however far behind they are expected */
    compareMore: () => latest.current.begin(true, [], 1),
    find: (own: BurstPlan) => ask(own, true),
    stop: () => {
      cancel()
      setRunning(false)
      setNow(noPlans)
      setRun((r) => r && { ...r, end: Date.now() })
      setEnded('stopped')
    },
    setInstead: (k: CharacterKey, instead: string) => {
      store.set({ instead: { ...store.get().instead, [k]: instead } })
      const choice = picked && 'choices' in picked && picked.choices[k]
      if (picked && choice)
        setPicked({
          choices: { ...picked.choices, [k]: { ...choice, instead } },
        })
      // (its row is compared again with it, once everything was)
      if (ended === 'done') latest.current.begin(true, [], NEAR_BEST)
    },
    addOther: (own: string) => {
      const { others } = store.get()
      if (!others.includes(own)) store.set({ others: [...others, own] })
      setPicked({ other: own })
      ask(otherPlan(own))
    },
    removeOther: (own: string) => {
      store.set({ others: store.get().others.filter((o) => o !== own) })
      if (picked && 'other' in picked && picked.other === own)
        setPicked(undefined)
    },
    /** What plays best in Bursts' places, where that was tried and nothing else was picked */
    standIns:
      memory.settled?.text === text ? memory.settled.instead : undefined,
    manualEr,
    opener,
    fightStart: start,
    usedOf: ({ plan, builds }: KnownPlan): UsedBurstPlan | undefined =>
      isReady(builds) && builds.run
        ? used(plan, builds, builds.run)
        : undefined,
  }

  function used(
    { key, text, edits, burstEvery }: BurstPlan,
    { shown }: ReadyBuilds,
    run: FoundRun
  ): UsedBurstPlan {
    return {
      rotation: { text, opener },
      saved: { ...saved, timing: { ...timing, edits: edits ?? {} } },
      burstEvery,
      run,
      dps: shown.dps,
      isYours: !key,
    }
  }
}

/** A memory without builds that were found with other settings */
const forSettings = (memory: BurstMemory, settings: string): BurstMemory =>
  memory.settings === settings || !memory.built.size
    ? memory
    : { ...memory, built: noBuilds }
