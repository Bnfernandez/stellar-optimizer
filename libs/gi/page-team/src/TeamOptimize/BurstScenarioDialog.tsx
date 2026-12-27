import { CardThemed, ModalWrapper } from '@genshin-optimizer/common/ui'
import { burstSchedule } from '@genshin-optimizer/engine/optimizers/rotation'
import { rotationWords } from '@genshin-optimizer/engine/sim'
import { useDatabase } from '@genshin-optimizer/gi/db-ui'
import { Alert, Box, Typography, useMediaQuery, useTheme } from '@mui/material'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EnemyScopeContext } from '../Enemy/enemyScope'
import { useAllowedSets } from './allowedSets'
import { BurstOtherRotation } from './BurstOtherRotation'
import type { PlanAction, PlanRole } from './BurstPlanCard'
import { BurstPlanAction, BurstPlanCard, roleTitle } from './BurstPlanCard'
import { BurstPlanList } from './BurstPlanList'
import { SHOWN_ROTATIONS } from './BurstSchedule'
import { BurstStatus } from './BurstStatus'
import { BurstTable } from './BurstTable'
import type { BurstCell, BurstRow } from './burstBoard'
import { isOther } from './burstBoard'
import { everyOf, gainOf, gearRows, planBursts } from './burstPlanView'
import type { PlanBuilds } from './burstScenarioRun'
import { useFailureText } from './failureText'
import { formatGain, formatRateFull } from './format'
import { useRunFinish, useTitlePrefix } from './motion'
import { DialogHead } from './OptionTile'
import { YourRotation } from './RotationSearchDialog'
import { RunProblem } from './RunProblem'
import type { RunFailure } from './runFailure'
import { runFailureOf } from './runFailure'
import { hairline, numSx, type } from './ui'
import type { BurstScenarioInput, UsedBurstPlan } from './useBurstScenarios'
import { useBurstScenarios } from './useBurstScenarios'
import { useTeamOpt } from './useTeamOpt'

export interface BurstScenarioActions {
  /** Makes a plan the tab's own, with its builds; true once the tab has it */
  onUse: (used: UsedBurstPlan) => Promise<boolean>
}

const dpsText = (dps: number) => formatRateFull(dps, 1)

/** What a run asks for can't be had, whatever it plays */
const isOfSettings = ({ failure }: PlanBuilds) =>
  !!failure && failure.type !== 'unplayable' && failure.type !== 'broken'

type ScenarioDialogProps = BurstScenarioInput &
  BurstScenarioActions & { onClose: () => void }

/**
 * A tab's Burst scenarios: how often each member's Burst is used, every way compared with builds of
 * its own, and the best (or the one picked) offered to use with them
 */
export function BurstScenarioDialog(props: ScenarioDialogProps) {
  return (
    <EnemyScopeContext.Provider value={props.tab}>
      <ScenarioDialog {...props} />
    </EnemyScopeContext.Provider>
  )
}

function ScenarioDialog({ onClose, onUse, ...input }: ScenarioDialogProps) {
  const { t } = useTranslation('page_team')
  const { tab, teamId, text, names, teamOpt } = input
  const isTeam = tab === 'team'
  const database = useDatabase()
  const [, setTeamOpt] = useTeamOpt(teamId)
  const allowedSets = useAllowedSets(teamId)
  const failureText = useFailureText()
  const theme = useTheme()
  const isWide = useMediaQuery(theme.breakpoints.up('sm'), { noSsr: true })
  const isSplit = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true })
  const scenarios = useBurstScenarios(input)
  const {
    board,
    known,
    best,
    plan,
    isPicked,
    pick,
    asIsBuilds,
    now,
    run,
    running,
    ended,
    compared,
    progress,
    fightStart,
    opener,
    usedOf,
    builtOf,
    stop,
  } = scenarios
  const yourWords = useMemo(() => rotationWords(text, names), [text, names])

  const builds = builtOf(plan)
  const bursts = useMemo(
    () => planBursts(plan, board, names, builds),
    [plan, board, names, builds]
  )
  const schedule = useMemo(
    () =>
      burstSchedule(
        everyOf(bursts),
        names,
        fightStart,
        opener,
        SHOWN_ROTATIONS
      ),
    [bursts, names, fightStart, opener]
  )
  /** Everyone as they play, those of the table first */
  const inOrder = useMemo(() => {
    const members = board.rows.map((r) => r.member)
    const order = [...members, ...yourWords, ...names].map(
      (m) => m.characterKey
    )
    return [...new Set(order)].flatMap(
      (k) => names.find((m) => m.characterKey === k) ?? []
    )
  }, [board, yourWords, names])
  const gear = useMemo(
    () => gearRows(database, inOrder, builds, asIsBuilds),
    [database, inOrder, builds, asIsBuilds]
  )

  const isBest = compared && best?.plan.key === plan.key
  /** Every change of one Burst has builds */
  const isComplete = !running && progress.found >= progress.singles
  const role: PlanRole = !isBest
    ? isPicked && plan.key
      ? 'picked'
      : 'yours'
    : isComplete
      ? plan.key
        ? 'best'
        : 'yoursBest'
      : plan.key
        ? 'bestSoFar'
        : 'yours'
  const isFinding = running && !builds
  const used = builds && usedOf({ plan, builds })
  useTitlePrefix(
    running ? `⏳ ${progress.found + progress.combined}` : undefined
  )
  useRunFinish(running, run?.end)

  const [isUsing, setUsing] = useState(false)
  /** The last one picked could not be used */
  const [notUsed, setNotUsed] = useState<{ failure?: RunFailure }>()
  const isShown = useRef(true)
  useEffect(() => {
    isShown.current = true
    return () => {
      isShown.current = false
    }
  }, [])
  const usePlan = async () => {
    if (!used || isUsing) return
    if (running) stop()
    setNotUsed(undefined)
    setUsing(true)
    let isUsed = false
    let failure: RunFailure | undefined
    try {
      isUsed = await onUse(used)
    } catch (error) {
      console.error(error)
      failure = runFailureOf(error)
    }
    if (!isShown.current) return
    if (isUsed) return onClose()
    setUsing(false)
    setNotUsed({ failure })
  }

  /** What stops the rotation as it is, other than its Energy, or every way of it */
  const problem = asIsBuilds?.short
    ? running || best
      ? undefined
      : known.find(({ builds }) => !builds.short && isOfSettings(builds))
          ?.builds.failure
    : asIsBuilds?.failure
  const action = ((): PlanAction | undefined => {
    if (isUsing) return 'using'
    if (used) return 'use'
    if (!builds || (problem && !plan.key))
      return running ? 'finding' : 'compare'
    if (plan.key) return undefined
    if (!compared && !running) return 'compare'
    // (its builds are the tab's: those found here are `used`)
    return builds.short ? undefined : 'inUse'
  })()
  const onCell = ({ member }: BurstRow, { cadence }: BurstCell) => {
    const own = board.rows.find((r) => r.member === member)
    pick({
      choices: {
        ...plan.choices,
        [member.characterKey]: {
          cadence,
          ...(own &&
            own.instead !== member.instead && { instead: own.instead }),
        },
      } as typeof plan.choices,
    })
  }
  const statusAction = running
    ? { label: t('teamOpt.bursts.stop', 'Stop'), onClick: stop }
    : problem || !compared
      ? undefined
      : !isComplete
        ? {
            label: t('teamOpt.bursts.continue', 'Continue'),
            onClick: scenarios.compare,
          }
        : progress.left > 0
          ? {
              label: t('teamOpt.bursts.compareMore', 'More combinations'),
              // (not by a click meant for Stop, as the comparison just ended)
              onClick: () =>
                Date.now() - (run?.end ?? 0) > 600 && scenarios.compareMore(),
            }
          : undefined
  const gain = plan.key ? gainOf(builds, asIsBuilds) : undefined
  const isListed = compared && !problem

  const mainButton = (
    <BurstPlanAction
      action={action}
      isYours={!plan.key}
      isWide={isSplit}
      onCompare={scenarios.compare}
      onFind={() => scenarios.find(plan)}
      onUse={usePlan}
    />
  )
  const yours = (
    <YourRotation
      words={yourWords}
      opener={opener?.text ?? ''}
      names={names}
      shown={asIsBuilds?.shown}
      format={dpsText}
    />
  )
  const pad = { px: { xs: 1.5, sm: 2.5 } } as const
  return (
    <ModalWrapper
      open
      // (a click beside it doesn't close it: Escape and its close button do)
      onClose={(_, reason) => reason !== 'backdropClick' && onClose()}
      containerProps={{
        maxWidth: false,
        sx: { p: { xs: 1 }, maxWidth: 1080 },
      }}
      aria-label={t('teamOpt.bursts.title', 'Burst scenarios')}
    >
      <CardThemed
        sx={{
          display: 'flex',
          flexDirection: 'column',
          maxHeight: 'calc(100dvh - 16px)',
          '& > :first-of-type': { flexShrink: 0 },
        }}
      >
        <DialogHead
          title={t('teamOpt.bursts.title', 'Burst scenarios')}
          info={t(
            'teamOpt.bursts.how',
            'Each character’s Burst is tried every rotation, every 2nd, every 3rd and never, then the combinations that may beat them. Every one gets builds of its own, found as this tab finds them, with the Energy Recharge it needs: once you use it, the tab shows the same DPS. In the table, each percentage is that one change alone, against your rotation.'
          )}
          onClose={onClose}
        />
        {isSplit && yours}
        <Box
          sx={{
            flex: { xs: '0 1 auto', md: '0 1 700px' },
            minHeight: 0,
            display: { xs: 'flex', md: 'grid' },
            flexDirection: 'column',
            gridTemplateColumns: { md: 'minmax(0, 1fr) 384px' },
            gridTemplateRows: { md: 'minmax(0, 1fr)' },
            overflowX: 'hidden',
            overflowY: { xs: 'auto', md: 'hidden' },
            '& > *': { flexShrink: 0 },
          }}
        >
          {!isSplit && yours}
          <Box
            sx={{
              // (a phone: the plan's card between the table and the list)
              display: { xs: 'contents', md: 'flex' },
              flexDirection: 'column',
              minWidth: 0,
              overflowY: 'auto',
              '& > *': { flexShrink: 0 },
            }}
          >
            <Box sx={{ ...pad, pt: 1.75, pb: 1.5, order: 1 }}>
              <BurstTable
                board={board}
                plan={plan}
                asIs={asIsBuilds}
                now={now}
                text={text}
                names={names}
                standIns={scenarios.standIns}
                isWide={isWide}
                disabled={isUsing}
                builtOf={builtOf}
                quickEr={scenarios.quickEr}
                onPick={onCell}
                onInstead={scenarios.setInstead}
              />
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gap: 1,
                  '&:not(:empty)': { mt: 1 },
                }}
              >
                {scenarios.manualEr && (
                  <Typography
                    sx={{
                      fontSize: 12.5,
                      lineHeight: 1.45,
                      color: 'text.secondary',
                    }}
                  >
                    {t(
                      'teamOpt.bursts.manualEr',
                      'Energy Recharge is set to Manual. Each way here gets the ER it needs, and using one switches this tab to Automatic.'
                    )}
                  </Typography>
                )}
                {notUsed && (
                  <Alert
                    severity={notUsed.failure ? 'error' : 'warning'}
                    onClose={() => setNotUsed(undefined)}
                  >
                    {notUsed.failure
                      ? failureText(notUsed.failure)
                      : t(
                          'teamOpt.bursts.notUsed',
                          'With the gear and settings your team has now, nothing in that rotation can be played, so yours is still in use.'
                        )}
                  </Alert>
                )}
                {(running || !problem) && (
                  <BurstStatus
                    run={run}
                    running={running}
                    now={now}
                    ended={ended}
                    progress={progress}
                    compared={known.length}
                    names={names}
                    isWide={isWide}
                    action={isUsing ? undefined : statusAction}
                  />
                )}
                {problem && !running && (
                  <RunProblem
                    failure={problem}
                    teamData={undefined}
                    teamOpt={teamOpt}
                    setTeamOpt={setTeamOpt}
                    automaticEr
                    allowedSets={allowedSets}
                    teamId={teamId}
                    onRetry={scenarios.compare}
                  />
                )}
              </Box>
            </Box>
            <Box sx={{ ...pad, pb: 2, order: 3 }}>
              <BurstOtherRotation
                title={
                  !isListed
                    ? !problem &&
                      t(
                        'teamOpt.bursts.listedHere',
                        'The best ways will be listed here'
                      )
                    : isTeam
                      ? t(
                          'teamOpt.bursts.rankedTeam',
                          'Best first, each with its own builds'
                        )
                      : t(
                          'teamOpt.bursts.rankedKqm',
                          'Best first, each with its own KQM builds'
                        )
                }
                from={plan.text}
                names={names}
                disabled={isUsing}
                onAdd={scenarios.addOther}
              />
              {isListed && (
                <BurstPlanList
                  known={known}
                  asIs={asIsBuilds}
                  shown={plan.key}
                  names={names}
                  isWide={isWide}
                  running={running}
                  disabled={isUsing}
                  onPick={(own) =>
                    pick(
                      isOther(own)
                        ? { other: own.text }
                        : { choices: own.choices }
                    )
                  }
                  onRemove={scenarios.removeOther}
                />
              )}
            </Box>
          </Box>
          <Box
            sx={{
              order: 2,
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              borderTop: { xs: hairline, md: 'none' },
              borderBottom: { xs: hairline, md: 'none' },
              borderLeft: { md: hairline },
              mb: { xs: 1.5, md: 0 },
            }}
          >
            <Box
              sx={{
                ...pad,
                flex: { md: '1 1 0' },
                minHeight: 0,
                pt: 1.75,
                pb: 2,
                overflowY: { md: 'auto' },
              }}
            >
              <BurstPlanCard
                plan={plan}
                role={role}
                builds={builds}
                asIs={asIsBuilds}
                bursts={bursts}
                schedule={schedule}
                gear={gear}
                quickEr={scenarios.quickEr(plan)}
                isFinding={isFinding}
                yourWords={yourWords}
                names={inOrder}
                onBest={
                  isPicked && compared && best && best.plan.key !== plan.key
                    ? () => pick(undefined)
                    : undefined
                }
              />
            </Box>
            {isSplit && (
              <Box
                sx={{
                  ...pad,
                  py: 1.5,
                  minHeight: 64,
                  display: 'flex',
                  gap: 1,
                  borderTop: hairline,
                }}
              >
                {mainButton}
              </Box>
            )}
          </Box>
        </Box>
        {!isSplit && (
          <Box
            sx={{
              ...pad,
              pt: 1,
              pb: 'max(8px, env(safe-area-inset-bottom))',
              minHeight: 58,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              borderTop: hairline,
            }}
          >
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography noWrap sx={{ ...type.label, fontSize: 12 }}>
                {roleTitle(t, role)}
              </Typography>
              {builds?.shown && !builds.short && (
                <Typography
                  noWrap
                  sx={{ ...numSx, fontSize: 14, fontWeight: 650 }}
                >
                  {dpsText(builds.shown.dps)} DPS
                  {gain !== undefined && (
                    <Box
                      component="span"
                      sx={{
                        ml: 0.75,
                        color: gain >= 5e-4 ? 'success.main' : 'text.secondary',
                      }}
                    >
                      {formatGain(gain)}
                    </Box>
                  )}
                </Typography>
              )}
            </Box>
            {mainButton}
          </Box>
        )}
      </CardThemed>
    </ModalWrapper>
  )
}
