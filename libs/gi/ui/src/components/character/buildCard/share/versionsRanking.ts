import type { ShareKit, ShareLayout } from './kit'
import { investment, pct, setIcons, type VersionsPictureModel } from './model'
import { drawFoot, drawPlate, drawTitle } from './parts'

const M = 36
const ROW = 96
const GAP = 8
const FACE = 72
const MEMBER = 132
const W = 1280

/** A row a team, its bar as long as its DPS: who is in it with what, at a glance */
function drawVersionsRanking(k: ShareKit, s: VersionsPictureModel): number {
  const { p } = k
  const w = W - 2 * M
  let y = 30
  y += drawTitle(k, s.title, M, y, w) + 16
  const most = Math.max(...s.teams.map((t) => t.members.length))
  const rankW = s.ranked ? 56 : 14
  const barX = M + rankW + most * MEMBER + 18
  const barW = M + w - 22 - barX
  s.teams.forEach((team, i) => {
    const cy = y + ROW / 2
    k.box(M, y, w, ROW, 12, p.panel)
    if (s.ranked)
      k.text(`${i + 1}`, M + rankW / 2 + 2, k.middle(cy, 28), {
        size: 28,
        weight: 800,
        align: 'center',
        color: i ? p.muted : p.text,
      })
    team.members.forEach((m, j) => {
      const x = M + rankW + j * MEMBER
      k.avatar(m.face, m.hue, x, cy - FACE / 2, FACE, 12)
      drawPlate(
        k,
        investment(m),
        m.constellation,
        x + 3,
        cy + FACE / 2 - 23,
        14
      )
      k.icon(m.weapon.icon, x + FACE + 5, cy - 37, 37)
      k.icons(setIcons(m), x + FACE + 5, cy + 1, 37)
    })
    const base = cy + 4
    const fw = k.text(team.dps, barX, base, {
      size: 32,
      weight: 800,
      tracking: -0.8,
    })
    k.text(s.labels.dps, barX + fw + 7, base, {
      size: 16,
      weight: 700,
      color: p.muted,
    })
    const share = { size: 21, weight: 700, align: 'right' } as const
    const rw = k.text(pct(team.ratio), barX + barW, base, {
      ...share,
      color: team.ratio >= 0.9995 ? p.text : p.muted,
    })
    if (team.seconds)
      k.text(team.seconds, barX + barW - rw - 18, base, {
        size: 17,
        weight: 550,
        align: 'right',
        color: p.muted,
      })
    k.bar(barX, cy + 18, barW, 12, team.ratio, p.accent)
    y += ROW + GAP
  })
  y += 12
  y += drawFoot(k, s.notes, s.stamp, s.mark, M, y, w)
  return y + 24
}

export const versionsRankingLayout: ShareLayout<VersionsPictureModel> = {
  width: () => W,
  draw: drawVersionsRanking,
}
