import type { BurstPlan } from '@genshin-optimizer/engine/optimizers/rotation'
import { singleKeys } from '@genshin-optimizer/engine/optimizers/rotation'
import type { RotationMember } from '@genshin-optimizer/engine/sim'
import type { CharacterKey } from '@genshin-optimizer/gi/consts'
import { giTokens } from '@genshin-optimizer/gi/theme'
import { alpha, Box, ButtonBase } from '@mui/material'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BurstInstead } from './BurstInstead'
import { CadenceDots } from './BurstSchedule'
import type { BurstBoard, BurstCell, BurstRow } from './burstBoard'
import { isOther } from './burstBoard'
import {
  cadenceText,
  cadenceTitle,
  gainOf,
  shortNeeds,
  shownEr,
} from './burstPlanView'
import type { PlanBuilds } from './burstScenarioRun'
import { formatDamage, formatGain } from './format'
import { MemberAvatar } from './MemberAvatar'
import { bloomInSx, workingSx } from './motion'
import { laneColor } from './RotationTimeline'
import { focusSx, hairline, numSx, quickSx, selectedSx, type } from './ui'

/**
 * How often each member's Burst may be used: a row each, a column per cadence. A cell is that one
 * change alone against the rotation as it is, and the Energy Recharge its member needs then; the
 * plan shown (`plan`) has its cells marked.
 */
export function BurstTable({
  board,
  plan,
  asIs,
  now,
  text,
  names,
  standIns,
  isWide,
  disabled,
  builtOf,
  quickEr,
  onPick,
  onInstead,
}: {
  board: BurstBoard
  plan: BurstPlan
  /** The rotation's own builds */
  asIs?: PlanBuilds
  /** The plans builds are being found for */
  now: readonly BurstPlan[]
  text: string
  names: readonly RotationMember[]
  standIns?: Partial<Record<CharacterKey, string>>
  isWide: boolean
  disabled?: boolean
  builtOf: (plan: BurstPlan) => PlanBuilds | undefined
  /** What everyone needs in a plan with the builds there are now (%) */
  quickEr: (
    plan: BurstPlan
  ) => Partial<Record<CharacterKey, number>> | undefined
  onPick: (row: BurstRow, cell: BurstCell) => void
  onInstead: (characterKey: CharacterKey, instead: string) => void
}) {
  const { t } = useTranslation('page_team')
  const { cadences, rows } = board
  /** The changes builds are being found for, one by one or several at once */
  const working = new Set(
    now.flatMap((own) => (own.key ? singleKeys(own) : ''))
  )
  const columns = {
    display: 'grid',
    gridTemplateColumns: isWide
      ? `minmax(0, 1.5fr) repeat(${cadences.length}, minmax(0, 1fr))`
      : `repeat(${cadences.length}, minmax(0, 1fr))`,
    columnGap: 0.5,
    alignItems: 'center',
  } as const
  return (
    <Box
      role="group"
      aria-label={t('teamOpt.bursts.table', 'How often each Burst is used')}
    >
      <Box aria-hidden sx={{ ...columns, pb: 0.75 }}>
        {isWide && (
          <Box
            component="span"
            sx={{ ...type.label, alignSelf: 'start', lineHeight: 1.2 }}
          >
            {t('teamOpt.bursts.used', 'Burst used')}
          </Box>
        )}
        {cadences.map((cadence) => (
          <Box
            key={cadence}
            sx={{
              display: 'grid',
              justifyItems: 'center',
              rowGap: 0.625,
              fontSize: 12.5,
              fontWeight: 600,
              lineHeight: 1.2,
              textAlign: 'center',
              color: 'text.secondary',
            }}
          >
            {cadenceTitle(t, cadence, !isWide)}
            <CadenceDots cadence={cadence} />
          </Box>
        ))}
      </Box>
      {rows.map((row) => {
        const { characterKey, name, now: usual } = row.member
        // (another rotation is none of its cells)
        const shown = isOther(plan)
          ? undefined
          : (plan.choices[characterKey]?.cadence ?? usual)
        return (
          <Box
            key={characterKey}
            role="radiogroup"
            aria-label={name}
            sx={{
              ...columns,
              rowGap: 0.5,
              py: 0.75,
              borderTop: hairline,
            }}
          >
            <Box
              sx={{
                gridColumn: isWide ? undefined : '1 / -1',
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                minWidth: 0,
              }}
            >
              <MemberAvatar
                characterKey={characterKey}
                size={isWide ? 32 : 24}
              />
              <Box
                sx={{
                  flexGrow: 1,
                  minWidth: 0,
                  display: isWide ? 'grid' : 'flex',
                  justifyItems: 'start',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  columnGap: 1,
                }}
              >
                <Box
                  component="span"
                  sx={(theme) => ({
                    fontSize: 13.5,
                    fontWeight: 650,
                    lineHeight: 1.3,
                    whiteSpace: 'nowrap',
                    color: laneColor(theme, characterKey),
                  })}
                >
                  {name}
                </Box>
                <Box sx={{ minWidth: 0, maxWidth: '100%', display: 'flex' }}>
                  <BurstInstead
                    row={row}
                    text={text}
                    names={names}
                    best={standIns?.[characterKey]}
                    disabled={disabled}
                    onChange={(instead) => onInstead(characterKey, instead)}
                  />
                </Box>
              </Box>
            </Box>
            {row.cells.map((cell) => (
              <Cell
                key={cell.cadence}
                cell={cell}
                name={name}
                characterKey={characterKey}
                names={names}
                builds={cell.plan && builtOf(cell.plan)}
                asIs={asIs}
                quickEr={cell.plan && quickEr(cell.plan)?.[characterKey]}
                isPicked={cell.cadence === shown}
                isWide={isWide}
                isWorking={!!cell.plan && working.has(cell.plan.key)}
                disabled={disabled}
                onClick={() => onPick(row, cell)}
              />
            ))}
          </Box>
        )
      })}
    </Box>
  )
}

function Cell({
  cell: { cadence, isNow, plan },
  name,
  characterKey,
  names,
  builds,
  asIs,
  quickEr,
  isPicked,
  isWide,
  isWorking,
  disabled,
  onClick,
}: {
  cell: BurstCell
  name: string
  characterKey: CharacterKey
  names: readonly RotationMember[]
  builds?: PlanBuilds
  asIs?: PlanBuilds
  /** What it needs with the builds there are now (%) */
  quickEr?: number
  isPicked: boolean
  isWide: boolean
  isWorking: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const { t } = useTranslation('page_team')
  const gain = gainOf(builds, asIs)
  const isGain = gain !== undefined && gain >= 5e-4
  let figure: ReactNode = '–'
  let said = ''
  if (isNow) figure = said = t('teamOpt.bursts.now', 'Now')
  else if (builds?.short)
    figure = said = t('teamOpt.bursts.outOfReach', 'Out of reach')
  else if (builds?.failure)
    figure = said = t('teamOpt.bursts.noBuilds', 'No builds')
  else if (builds)
    figure = said =
      gain === undefined
        ? formatDamage(builds.shown.dps, true)
        : formatGain(gain)
  else if (!plan) said = t('teamOpt.bursts.notPlayable', 'Can’t be played')
  const isFigure = !isNow && !builds?.short && !builds?.failure && !!builds
  const found = builds?.er?.[characterKey]
  /** No builds have what this member needs in it: its own, else a teammate */
  const [who] = builds?.short?.[characterKey]
    ? [characterKey]
    : isNow
      ? []
      : names.map((m) => m.characterKey).filter((k) => builds?.short?.[k])
  const short = who && builds?.short?.[who]
  const teammate = who !== characterKey ? who : undefined
  const er = shownEr(short ? short.needs : (found ?? quickEr))
  const erText =
    er === undefined
      ? short && isNow
        ? t('teamOpt.bursts.outOfReach', 'Out of reach')
        : ''
      : short && (isWide || !teammate)
        ? t('teamOpt.bursts.erShort', { defaultValue: 'needs {{er}}%', er })
        : t('teamOpt.bursts.er', { defaultValue: '{{er}}% ER', er })
  return (
    <ButtonBase
      role="radio"
      aria-checked={isPicked}
      aria-busy={isWorking || undefined}
      aria-label={[
        `${name} ${cadenceText(t, cadence)}`,
        said,
        teammate && short
          ? shortNeeds(t, { [teammate]: short }, names)
          : erText,
      ]
        .filter(Boolean)
        .join(', ')}
      disabled={disabled || !plan}
      onClick={onClick}
      sx={(theme) => ({
        ...quickSx,
        ...focusSx,
        ...numSx,
        ...(isWorking && workingSx),
        width: '100%',
        minHeight: 48,
        px: 0.25,
        display: 'grid',
        alignContent: 'center',
        justifyItems: 'center',
        rowGap: 0.25,
        borderRadius: 1,
        bgcolor: isGain
          ? alpha(theme.palette.success.main, 0.1)
          : alpha(giTokens.parchment, 0.025),
        ...(isPicked && {
          ...selectedSx(theme),
          ...(isGain && { bgcolor: alpha(theme.palette.success.main, 0.16) }),
        }),
        '&:hover': {
          bgcolor: isGain
            ? alpha(theme.palette.success.main, 0.2)
            : isPicked
              ? alpha(theme.palette.primary.main, 0.14)
              : alpha(giTokens.parchment, 0.06),
        },
        '&.Mui-disabled': { opacity: plan ? 0.7 : 0.35 },
      })}
    >
      <Box
        key={said}
        component="span"
        sx={{
          ...(said && !isNow && bloomInSx()),
          fontSize: isFigure ? 14 : 12.5,
          fontWeight: isFigure ? 650 : 600,
          lineHeight: '18px',
          whiteSpace: 'nowrap',
          color: isGain
            ? 'success.main'
            : isNow || isFigure
              ? 'text.primary'
              : 'text.secondary',
          opacity: builds || isNow ? 1 : 0.6,
        }}
      >
        {figure}
      </Box>
      {!!erText && (
        <Box
          component="span"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.5,
            fontSize: 11.5,
            fontWeight: short ? 600 : 500,
            lineHeight: '15px',
            whiteSpace: 'nowrap',
            color: short ? 'text.primary' : 'text.secondary',
            opacity: short || found !== undefined ? 1 : 0.7,
          }}
        >
          {teammate && <MemberAvatar characterKey={teammate} size={15} />}
          {erText}
        </Box>
      )}
    </ButtonBase>
  )
}
