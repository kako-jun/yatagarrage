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
  type DisplayEvent,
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

describe('routeDisplayEvent の追加不変条件 (#45 ギャップ検証)', () => {
  // DisplayEvent の全バリアント (新しい kind を足したらここにも足すこと)
  const ALL_EVENTS: DisplayEvent[] = [
    { kind: 'crowAppeared' },
    { kind: 'divineEscape', bonus: 50 },
    { kind: 'longMove', bonus: 30 },
  ]

  it('どの事象も字幕 (caption) へは振り分けられない (字幕は実況・解説の言葉専用)', () => {
    for (const event of ALL_EVENTS) {
      const routing = routeDisplayEvent(event)
      expect(routing.target).not.toBe('caption')
      expect(['telop', 'ticker']).toContain(routing.target)
    }
  })

  it('ボーナス 0 と大きな値 (9999) はそのまま表示され、桁区切りは付かない', () => {
    expect(routeDisplayEvent({ kind: 'divineEscape', bonus: 0 })).toEqual({
      target: 'ticker',
      text: '神回避 離脱ボーナス +0',
    })
    expect(routeDisplayEvent({ kind: 'divineEscape', bonus: 9999 })).toEqual({
      target: 'ticker',
      text: '神回避 離脱ボーナス +9999',
    })
    expect(routeDisplayEvent({ kind: 'longMove', bonus: 9999 })).toEqual({
      target: 'ticker',
      text: '長距離移動 再配置ボーナス +9999',
    })
    const routing = routeDisplayEvent({ kind: 'divineEscape', bonus: 9999 })
    if (routing.target === 'ticker') {
      // '+' は接頭辞として 1 つだけ、桁区切り (',' / '，') は付かない
      expect(routing.text.split('+')).toHaveLength(2)
      expect(routing.text).not.toContain(',')
      expect(routing.text).not.toContain('，')
    }
  })

  it('純粋関数: 同じ入力には深く等しい出力が返り、入力オブジェクトは変更されない', () => {
    for (const event of ALL_EVENTS) {
      const snapshot = JSON.parse(JSON.stringify(event)) as DisplayEvent
      const first = routeDisplayEvent(event)
      const second = routeDisplayEvent(event)
      expect(second).toEqual(first)
      expect(event).toEqual(snapshot)
    }
  })

  it('テロップの表示時間は正で有限である', () => {
    const routing = routeDisplayEvent({ kind: 'crowAppeared' })
    expect(routing.target).toBe('telop')
    if (routing.target === 'telop') {
      expect(routing.durationMs).toBeGreaterThan(0)
      expect(Number.isFinite(routing.durationMs)).toBe(true)
    }
  })

  it('ティッカー文に括弧装飾や引用符は付かない', () => {
    const forbidden = ['【', '】', '「', '」', '『', '』', '"', "'"]
    for (const event of ALL_EVENTS) {
      const routing = routeDisplayEvent(event)
      if (routing.target === 'ticker') {
        for (const ch of forbidden) {
          expect(routing.text).not.toContain(ch)
        }
      }
    }
  })

  it('テロップ文の制約一式: 装飾括弧・感嘆符・引用符なし、最大 2 行', () => {
    const routing = routeDisplayEvent({ kind: 'crowAppeared' })
    expect(routing.target).toBe('telop')
    if (routing.target === 'telop') {
      for (const ch of ['【', '】', '「', '」', '『', '』', '！', '!', '"', "'"]) {
        expect(routing.text).not.toContain(ch)
      }
      expect(routing.text.split('\n').length).toBeLessThanOrEqual(2)
    }
  })
})

describe('ティッカー事象キューの境界 (#45 ギャップ検証)', () => {
  it('TICKER_EVENT_LIMIT は 3 で固定されている', () => {
    expect(TICKER_EVENT_LIMIT).toBe(3)
  })

  it('上限ちょうど (3 件目) までは何も落ちず、4 件目で最古の 1 件だけが落ちる', () => {
    let recent: string[] = []
    recent = pushTickerEvent(recent, '事象A')
    recent = pushTickerEvent(recent, '事象B')
    recent = pushTickerEvent(recent, '事象C')
    expect(recent).toEqual(['事象C', '事象B', '事象A'])
    recent = pushTickerEvent(recent, '事象D')
    expect(recent).toEqual(['事象D', '事象C', '事象B'])
  })

  it('既に上限を超えたリスト (5 件) へ足すと上限ちょうどに戻り、最新が先頭になる', () => {
    const result = pushTickerEvent(['旧1', '旧2', '旧3', '旧4', '旧5'], '最新')
    expect(result).toHaveLength(TICKER_EVENT_LIMIT)
    expect(result).toEqual(['最新', '旧1', '旧2'])
  })

  it('同じ事象を 2 回足すと重複したまま 2 件残る (重複排除はしない)', () => {
    let recent: string[] = []
    recent = pushTickerEvent(recent, '神回避 離脱ボーナス +50')
    recent = pushTickerEvent(recent, '神回避 離脱ボーナス +50')
    expect(recent).toEqual(['神回避 離脱ボーナス +50', '神回避 離脱ボーナス +50'])
  })

  it('buildTickerItems は入力を変更せず、結果を書き換えても定常項目と入力に影響しない', () => {
    const input = ['事象X']
    const items = buildTickerItems(input)
    items.push('改竄')
    items[0] = '改竄'
    expect(input).toEqual(['事象X'])
    expect(buildTickerItems(input)[0]).toBe('事象X')
    expect(buildTickerItems([])).toEqual([...TICKER_ITEMS])
  })

  it('事象なしの 1 セット文字列は定常項目から始まり (先頭に区切りなし)、区切りの数は項目数と一致する', () => {
    const setText = buildTickerSetText([])
    expect(setText.startsWith(TICKER_SEPARATOR)).toBe(false)
    expect(setText.startsWith(`${TICKER_ITEMS[0]}${TICKER_SEPARATOR}`)).toBe(true)
    const separatorCount = setText.split(TICKER_SEPARATOR).length - 1
    expect(separatorCount).toBe(buildTickerItems([]).length)
  })
})

describe('字幕・書体の追加不変条件 (#45 ギャップ検証)', () => {
  it('書体のフォールバック列は sans-serif で終わり、字幕は丸ゴシックの後に角ゴシックへ落ちる', () => {
    expect(CAPTION_FONT_FAMILY.endsWith('sans-serif')).toBe(true)
    expect(TELOP_FONT_FAMILY.endsWith('sans-serif')).toBe(true)
    const lastMaru = CAPTION_FONT_FAMILY.lastIndexOf('Maru Gothic')
    const kaku = CAPTION_FONT_FAMILY.indexOf('Kaku Gothic')
    expect(lastMaru).toBeGreaterThanOrEqual(0)
    expect(kaku).toBeGreaterThan(lastMaru)
  })

  it('字幕文は 1 件以上あり、全て非空・重複なし、話者は play / kaisetsu のみ', () => {
    expect(CAPTION_LINES.length).toBeGreaterThan(0)
    const texts = CAPTION_LINES.map(line => line.text)
    expect(new Set(texts).size).toBe(texts.length)
    for (const line of CAPTION_LINES) {
      expect(line.text.length).toBeGreaterThan(0)
      expect(['play', 'kaisetsu']).toContain(line.speaker)
    }
  })
})

describe('表示文全体の内容ガード (#45 回帰ガード)', () => {
  const allDisplayTexts = (): string[] => [
    ...(
      [
        { kind: 'crowAppeared' },
        { kind: 'divineEscape', bonus: 50 },
        { kind: 'longMove', bonus: 30 },
      ] as DisplayEvent[]
    ).map(event => routeDisplayEvent(event).text),
    ...CAPTION_LINES.map(line => line.text),
    ...TICKER_ITEMS,
  ]

  it('危険な場所を言葉で指し示す文はどの表示にも無い (赤い予告エリアが伝える)', () => {
    // 対象は「エリアそのもの・位置語・危険/赤の告知」。ティッカーの
    // 「北西の風」は気象情報 (風向) で危険エリアの位置ではないため、
    // 位置語は左上/右上/左下/右下/中央に限定して検査する
    const forbidden = ['エリア', '左上', '右上', '左下', '右下', '中央', '危険', '赤']
    for (const text of allDisplayTexts()) {
      for (const word of forbidden) {
        expect(text).not.toContain(word)
      }
    }
  })

  it('ティッカー定常項目は感嘆符・括弧なし、重複なし、全て非空', () => {
    expect(TICKER_ITEMS.length).toBeGreaterThan(0)
    expect(new Set(TICKER_ITEMS).size).toBe(TICKER_ITEMS.length)
    for (const item of TICKER_ITEMS) {
      expect(item.length).toBeGreaterThan(0)
      for (const ch of ['！', '!', '【', '】', '「', '」', '『', '』']) {
        expect(item).not.toContain(ch)
      }
    }
  })

  it('表示面の分離: 「神回避」はティッカーだけに現れ、テロップ文はティッカーに出ない', () => {
    const tickerRouting = routeDisplayEvent({ kind: 'divineEscape', bonus: 50 })
    expect(tickerRouting.target).toBe('ticker')
    if (tickerRouting.target === 'ticker') {
      expect(tickerRouting.text).toContain('神回避')
    }
    for (const line of CAPTION_LINES) {
      expect(line.text).not.toContain('神回避')
    }
    const telop = routeDisplayEvent({ kind: 'crowAppeared' })
    expect(telop.target).toBe('telop')
    if (telop.target === 'telop') {
      expect(telop.text).not.toContain('神回避')
      const tickerAll = buildTickerSetText([
        '神回避 離脱ボーナス +50',
        '長距離移動 再配置ボーナス +30',
      ])
      expect(tickerAll).not.toContain(telop.text)
      for (const line of telop.text.split('\n')) {
        expect(tickerAll).not.toContain(line)
      }
    }
  })
})
