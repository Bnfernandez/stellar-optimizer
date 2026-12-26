// @vitest-environment jsdom
import { DEFAULT_SHARE_STYLE, readShareStyle, saveShareStyle } from './style'

describe('the saved look of the share pictures', () => {
  beforeEach(() => localStorage.clear())

  it('is the sheet on paper before anything is picked', () => {
    expect(readShareStyle()).toEqual(DEFAULT_SHARE_STYLE)
  })

  it('is read back as it was saved', () => {
    const style = {
      team: 'lineup',
      versions: 'ranking',
      colors: 'forest',
    } as const
    saveShareStyle(style)
    expect(readShareStyle()).toEqual(style)
  })

  it('starts from the theme picked before layouts and colors were apart', () => {
    localStorage.setItem('share_sheet_theme', 'lantern')
    expect(readShareStyle()).toEqual({
      team: 'lineup',
      versions: 'lineup',
      colors: 'lantern',
    })
    saveShareStyle({ team: 'rows', versions: 'cards', colors: 'snow' })
    expect(localStorage.getItem('share_sheet_theme')).toBeNull()
    expect(readShareStyle().team).toBe('rows')
  })

  it('leaves out what it does not know', () => {
    localStorage.setItem(
      'share_style',
      JSON.stringify({ team: 'gone', versions: 'sheet', colors: 7 })
    )
    expect(readShareStyle()).toEqual({
      ...DEFAULT_SHARE_STYLE,
      versions: 'sheet',
    })
    localStorage.setItem('share_style', 'not json')
    expect(readShareStyle()).toEqual(DEFAULT_SHARE_STYLE)
  })
})
