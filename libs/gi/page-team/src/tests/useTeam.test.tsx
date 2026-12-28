// @vitest-environment jsdom

import { DatabaseContext, useTeam } from '@genshin-optimizer/gi/db-ui'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it } from 'vitest'
import {
  replayTeam,
  withMemoryLocalStorage,
} from '../TeamOptimize/tests/replayTeam'

withMemoryLocalStorage()

it('draws again only when the part of the team it reads changes', () => {
  const { database, teamId } = replayTeam(['Bennett', 'Sucrose'], '')
  let draws = 0
  const { result, rerender } = renderHook(
    ({ part }: { part: 'name' | 'teamOpt' }) => {
      draws++
      return useTeam(teamId, (team) => team?.[part])
    },
    {
      initialProps: { part: 'name' },
      wrapper: ({ children }: { children: ReactNode }) => (
        <DatabaseContext.Provider value={{ database } as never}>
          {children}
        </DatabaseContext.Provider>
      ),
    }
  )
  const rename = (name: string) =>
    act(() => {
      database.teams.set(teamId, { name })
    })
  rename('one')
  expect(result.current).toBe('one')
  const before = draws
  act(() => {
    database.teams.set(teamId, { description: 'other' })
  })
  expect(draws).toBe(before)

  // (another part: as saved now, also what was saved while it was not read)
  rerender({ part: 'teamOpt' })
  expect(result.current).toBe(database.teams.get(teamId)?.teamOpt)
  rename('two')
  rerender({ part: 'name' })
  expect(result.current).toBe('two')
  rename('three')
  expect(result.current).toBe('three')
})
