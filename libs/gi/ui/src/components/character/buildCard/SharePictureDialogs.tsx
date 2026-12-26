import { Box } from '@mui/material'
import type { ReactNode } from 'react'
import { useCallback, useMemo } from 'react'
import { CardImageDialog } from './BuildCardButton'
import {
  KQM_CARD_RATIO,
  type KqmCardData,
  renderKqmCard,
  teamCardHue,
} from './renderKqmCard'
import {
  renderVersionsCard,
  type VersionsCardData,
  versionsCardHue,
} from './renderVersionsCard'
import { ShareStylePicker, useShareStyle } from './ShareStylePicker'
import {
  TEAM_LAYOUT_IDS,
  type TeamLayoutId,
  VERSIONS_LAYOUT_IDS,
  type VersionsLayoutId,
} from './share/style'

type PictureDialogProps = {
  title: string
  alt: string
  /** without its date and extension */
  fileName: string
  /** a hidden record of how the picture was made (`CardImageDialog`) */
  watermark?: () => unknown
  onClose: () => void
}

/** A thumbnail's size: about 300 px across, for a tile of half that on a sharp screen */
const THUMB = 0.24

/** A team's result as a picture to share, in one of its layouts and any of the colors */
export function TeamPictureDialog({
  data,
  ...props
}: PictureDialogProps & {
  /** (kept between renders: a new one is drawn again) */
  data: KqmCardData
}) {
  const [style, setStyle] = useShareStyle('team')
  const { colors } = style
  const render = useMemo(() => () => renderKqmCard(data, style), [data, style])
  const thumb = useCallback(
    (layout: TeamLayoutId) =>
      renderKqmCard(data, { layout, colors }, THUMB, true),
    [data, colors]
  )
  return (
    <CardImageDialog
      {...props}
      aspectRatio={KQM_CARD_RATIO}
      render={render}
      side={
        <ShareStylePicker
          layouts={TEAM_LAYOUT_IDS}
          value={style}
          hue={teamCardHue(data)}
          onChange={setStyle}
          thumb={thumb}
        />
      }
    />
  )
}

/** Teams compared in a picture to share, in one of its layouts and any of the colors */
export function VersionsPictureDialog({
  data,
  children,
  ...props
}: PictureDialogProps & {
  /** (kept between renders: a new one is drawn again) */
  data: VersionsCardData
  /** what the picture shows: its teams and their order */
  children?: ReactNode
}) {
  const [style, setStyle] = useShareStyle('versions')
  const { colors } = style
  const render = useMemo(
    () => () => renderVersionsCard(data, style),
    [data, style]
  )
  const thumb = useCallback(
    (layout: VersionsLayoutId) =>
      renderVersionsCard(data, { layout, colors }, THUMB, true),
    [data, colors]
  )
  return (
    <CardImageDialog
      {...props}
      aspectRatio={KQM_CARD_RATIO}
      render={render}
      side={
        <>
          <ShareStylePicker
            layouts={VERSIONS_LAYOUT_IDS}
            value={style}
            hue={versionsCardHue(data)}
            dense={!!children}
            onChange={setStyle}
            thumb={thumb}
          />
          {children && (
            // (scrolls in what height is left, so that the picture and the buttons stay in view)
            <Box
              sx={{
                mt: 2,
                display: 'flex',
                flexDirection: 'column',
                flex: { md: '1 1 0px' },
                minHeight: { md: 190 },
              }}
            >
              {children}
            </Box>
          )}
        </>
      }
    />
  )
}
