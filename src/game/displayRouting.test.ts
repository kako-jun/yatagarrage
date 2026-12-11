import { describe, expect, it } from 'vitest'
import {
  buildTickerItems,
  buildTickerSetText,
  CAPTION_FONT_FAMILY,
  CAPTION_FONT_SIZE_PX,
  CAPTION_LINES,
  pushTickerEvent,
  routeDisplayEvent,
  TELOP_FONT_FAMILY,
  TICKER_EVENT_LIMIT,
  TICKER_ITEMS,
  TICKER_SEPARATOR,
} from './displayRouting'

describe('routeDisplayEvent (事象 → 3 表示の振り分け: #45)', () => {
  it('八咫烏の出現は大きな事象としてテロップへ行く', () => {
    expect(routeDisplayEvent({ kind: 'crowAppeared' })).toEqual({
      target: 'telop',
      text: '八咫烏\n会場上空に出現',
      durationMs: 3500,
    })
  })

  it('神回避はテロップではなくティッカーへ事実として流れる', () => {
    const routing = routeDisplayEvent({ kind: 'divineEscape', bonus: 50 })
    expect(routing).toEqual({ target: 'ticker', text: '神回避 離脱ボーナス +50' })
  })

  it('長距離移動はテロップではなくティッカーへ事実として流れる', () => {
    const routing = routeDisplayEvent({ kind: 'longMove', bonus: 30 })
    expect(routing).toEqual({ target: 'ticker', text: '長距離移動 再配置ボーナス +30' })
  })

  it('ティッカー文には感嘆符が付かない (淡々と事実を流す)', () => {
    for (const event of [
      { kind: 'divineEscape', bonus: 50 },
      { kind: 'longMove', bonus: 30 },
    ] as const) {
      const routing = routeDisplayEvent(event)
      expect(routing.target).toBe('ticker')
      if (routing.target === 'ticker') {
        expect(routing.text).not.toContain('！')
        expect(routing.text).not.toContain('!')
        expect(routing.text).not.toContain('\n')
      }
    }
  })

  it('テロップ文は端的な名詞句で、括弧装飾を使わない', () => {
    const routing = routeDisplayEvent({ kind: 'crowAppeared' })
    expect(routing.target).toBe('telop')
    if (routing.target === 'telop') {
      expect(routing.text).not.toContain('【')
      expect(routing.text).not.toContain('「')
      expect(routing.text).not.toContain('！')
    }
  })
})

describe('字幕の定義 (#45)', () => {
  it('字幕は丸ゴシック系で、テロップの角ゴシックとは別系統', () => {
    expect(CAPTION_FONT_FAMILY).toContain('Maru Gothic')
    expect(CAPTION_FONT_FAMILY).not.toBe(TELOP_FONT_FAMILY)
    expect(TELOP_FONT_FAMILY).not.toContain('Maru Gothic')
  })

  it('字幕は従来 (19px) より大きく、テロップ (24px) とも異なる大きさ', () => {
    expect(CAPTION_FONT_SIZE_PX).toBeGreaterThan(19)
    expect(CAPTION_FONT_SIZE_PX).toBe(26)
  })

  it('字幕文にボーナス告知や「神回避」の連呼は入っていない (言葉中心)', () => {
    for (const line of CAPTION_LINES) {
      expect(line.text).not.toContain('神回避')
      expect(line.text).not.toContain('ボーナス')
      expect(line.text).not.toContain('！')
    }
  })

  it('字幕文は実況 (白) と解説 (黄) の両話者を含む', () => {
    const speakers = new Set(CAPTION_LINES.map(line => line.speaker))
    expect(speakers).toEqual(new Set(['play', 'kaisetsu']))
  })
})

describe('ティッカーの項目組み立て (#45)', () => {
  it('事象が無いときは定常項目だけが流れる', () => {
    expect(buildTickerItems([])).toEqual([...TICKER_ITEMS])
  })

  it('事象項目は定常項目より先に流れる', () => {
    const items = buildTickerItems(['神回避 離脱ボーナス +50'])
    expect(items[0]).toBe('神回避 離脱ボーナス +50')
    expect(items.slice(1)).toEqual([...TICKER_ITEMS])
  })

  it('pushTickerEvent は新しい事象を先頭に足し、上限を超えた古い事象を落とす', () => {
    let recent: string[] = []
    for (let i = 1; i <= TICKER_EVENT_LIMIT + 2; i++) {
      recent = pushTickerEvent(recent, `事象${i}`)
    }
    expect(recent).toHaveLength(TICKER_EVENT_LIMIT)
    expect(recent[0]).toBe(`事象${TICKER_EVENT_LIMIT + 2}`)
    expect(recent).not.toContain('事象1')
    expect(recent).not.toContain('事象2')
  })

  it('pushTickerEvent は元のリストを変更しない (不変)', () => {
    const before = ['既存の事象']
    const after = pushTickerEvent(before, '新しい事象')
    expect(before).toEqual(['既存の事象'])
    expect(after).toEqual(['新しい事象', '既存の事象'])
  })

  it('buildTickerItems は上限を超えた事象を落とす', () => {
    const many = Array.from({ length: TICKER_EVENT_LIMIT + 3 }, (_, i) => `事象${i}`)
    const items = buildTickerItems(many)
    expect(items).toHaveLength(TICKER_EVENT_LIMIT + TICKER_ITEMS.length)
    expect(items.slice(0, TICKER_EVENT_LIMIT)).toEqual(many.slice(0, TICKER_EVENT_LIMIT))
  })

  it('1 セット分の文字列は区切りでつながり、末尾にも区切りが付く (循環用)', () => {
    const setText = buildTickerSetText(['神回避 離脱ボーナス +50'])
    expect(setText.startsWith(`神回避 離脱ボーナス +50${TICKER_SEPARATOR}`)).toBe(true)
    expect(setText.endsWith(TICKER_SEPARATOR)).toBe(true)
    for (const item of TICKER_ITEMS) {
      expect(setText).toContain(item)
    }
  })
})
