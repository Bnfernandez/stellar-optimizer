import type { ShareKit, ShareLayout } from './kit'
import {
  investment,
  pct,
  refinement,
  setIcons,
  setsName,
  type VersionPictureMember,
  type VersionsPictureModel,
  weaponName,
} from './model'
import { drawFoot, drawPlate, drawTurnLines } from './parts'

const M = 28
const LEAD = 200
const COL = 226
const TURNS = 350
const HEAD = 72
const TOP = 80
const STAT = 36
const ITEM = 50
const WEAPON = {
  size: 16,
  min: 12,
  near: 15,
  weight: 600,
  lines: 2,
  icon: 38,
  gap: 7,
} as const
const SETS = { ...WEAPON, lines: 3 } as const

const most = (s: VersionsPictureModel) =>
  Math.max(...s.teams.map((t) => t.members.length))
const versionsSheetWidth = (s: VersionsPictureModel) =>
  2 * M + LEAD + most(s) * COL + TURNS + (4 - most(s)) * 60

/**
 * A theorycrafting table: a row a team, a column a member, so the same member's gear is compared
 * down the sheet; each team's DPS before it, its rotation after it
 */
function drawVersionsSheet(k: ShareKit, s: VersionsPictureModel): number {
  const { p } = k
  const W = versionsSheetWidth(s)
  const w = W - 2 * M
  const cols = most(s)
  const cells: [number, number, number, number][] = []
  const cell = (x: number, y: number, cw: number, h: number, color: string) => {
    k.fill(x, y, cw, h, color)
    cells.push([x, y, cw, h])
  }
  const turnsX = M + LEAD + cols * COL
  const turnsW = W - M - turnsX
  let y = M
  cell(M, y, w, HEAD, p.head)
  k.block(s.title, M + 20, y + 6, w - 40, HEAD - 12, {
    size: 31,
    min: 18,
    weight: 780,
    lines: 2,
  })
  y += HEAD

  for (const [i, team] of s.teams.entries()) {
    // (its rotation on as many lines as it needs, the row as tall)
    const lines = (x: number, top: number) => {
      let used = 0
      for (const r of team.rotations) {
        if (!r.turns.length) continue
        if (team.rotations.length > 1) {
          k.text(r.label, x + turnsW / 2, top + used + 14, {
            size: 14,
            weight: 650,
            align: 'center',
            color: p.muted,
          })
          used += 22
        }
        used += drawTurnLines(k, r.turns, x + 14, top + used, turnsW - 28, 17)
        used += 8
      }
      return Math.max(0, used - 8)
    }
    const need = k.measured(() => lines(0, 0))
    const tallest = (
      name: (m: VersionPictureMember) => string,
      type: typeof WEAPON | typeof SETS
    ) =>
      Math.max(
        ...team.members.map((m) => k.itemHeight(name(m), COL - 16, ITEM, type))
      )
    const items = [tallest(weaponName, WEAPON), tallest(setsName, SETS)]
    const row = TOP + STAT + items[0] + items[1]
    const h = Math.max(row, need + 24)
    const extra = (h - row) / 3

    // the team's place, DPS and rotation length
    cell(M, y, LEAD, h, p.head)
    const mid = M + LEAD / 2
    const cy = y + h / 2
    if (s.ranked)
      k.text(`#${i + 1}`, mid, cy - 42, {
        size: 19,
        weight: 700,
        align: 'center',
        color: p.muted,
      })
    k.text(team.dps, mid, cy + 6, {
      size: 38,
      min: 24,
      weight: 800,
      tracking: -1,
      align: 'center',
      max: LEAD - 20,
    })
    k.text(
      [pct(team.ratio), team.seconds].filter(Boolean).join('  ·  '),
      mid,
      cy + 38,
      { size: 17, weight: 620, align: 'center', color: p.muted, max: LEAD - 16 }
    )

    // a column a member
    for (let j = 0; j < cols; j++) {
      const m = team.members[j]
      const x = M + LEAD + j * COL
      if (!m) {
        cell(x, y, COL, h, p.panel)
        continue
      }
      const light = k.tint(m.hue)
      cell(x, y, COL, TOP, light)
      k.fill(x, y, TOP, TOP, k.tint(m.hue, 'portrait'))
      k.face(m.face, x, y, TOP, TOP)
      const tx = x + TOP + 10
      const tw = COL - TOP - 16
      k.block(m.name, tx, y + 6, tw, 38, {
        size: 17,
        min: 13,
        near: 16,
        weight: 720,
        lines: 2,
      })
      drawPlate(k, investment(m), m.constellation, tx, y + 48, 15)
      k.text(m.share, x + COL - 10, k.middle(y + 59, 18), {
        size: 18,
        weight: 760,
        align: 'right',
      })
      let cy2 = y + TOP
      cell(x, cy2, COL, STAT + extra, light)
      const label = { size: 14, weight: 550, color: p.muted } as const
      const value = { size: 16, weight: 680 } as const
      const at = k.middle(cy2 + (STAT + extra) / 2, 15)
      if (m.field) {
        const lw = k.text(s.labels.field, x + 12, at, label)
        k.text(m.field, x + 12 + lw + 5, at, value)
      }
      if (m.er) {
        const vw = k.text(m.er, x + COL - 10, at, { ...value, align: 'right' })
        k.text(s.labels.er, x + COL - 15 - vw, at, { ...label, align: 'right' })
      }
      cy2 += STAT + extra
      const [weaponH, setsH] = items.map((ih) => ih + extra)
      cell(x, cy2, COL, weaponH, light)
      k.item(weaponName(m), [m.weapon.icon], x + 8, cy2, COL - 16, weaponH, {
        ...WEAPON,
        tail: refinement(m),
      })
      cy2 += weaponH
      cell(x, cy2, COL, setsH, light)
      k.item(setsName(m), setIcons(m), x + 8, cy2, COL - 16, setsH, SETS)
    }

    // its rotation
    cell(turnsX, y, turnsW, h, p.panel)
    lines(turnsX, y + (h - need) / 2)
    y += h
  }

  k.ctx.fillStyle = p.line
  for (const [x, cy, cw, h] of cells) {
    const [l, t, r, b] = [x, cy, x + cw, cy + h].map(Math.round)
    k.ctx.fillRect(l, t, r - l, 1)
    k.ctx.fillRect(l, b, r - l + 1, 1)
    k.ctx.fillRect(l, t, 1, b - t)
    k.ctx.fillRect(r, t, 1, b - t)
  }
  y += 14
  y += drawFoot(k, s.notes, s.stamp, s.mark, M, y, w)
  return y + 18
}

export const versionsSheetLayout: ShareLayout<VersionsPictureModel> = {
  width: versionsSheetWidth,
  draw: drawVersionsSheet,
}
