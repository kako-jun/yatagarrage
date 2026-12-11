import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  buildTickerItems,
  buildTickerSetText,
  CAPTION_FONT_FAMILY,
  CAPTION_FONT_SIZE_PX,
  CAPTION_FULL_WIDTH_ADVANCE_EM,
  captionFontSizePx,
  CAPTION_LINES,
  pushTickerEvent,
  routeDisplayEvent,
  TELOP_FONT_FAMILY,
  tickerPhaseAfterRebuild,
  TICKER_EVENT_LIMIT,
  TICKER_ITEMS,
  TICKER_SEPARATOR,
  type DisplayEvent,
  type DisplayRoutingTarget,
} from './displayRouting'
import { LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'
import { CAPTION_BAND_HORIZONTAL_PADDING_PX } from './newsCaption'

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

  it('字幕は同梱 Web フォント (M PLUS Rounded 1c) が先頭で、全 OS で同じ丸字になる (#49)', () => {
    expect(CAPTION_FONT_FAMILY.startsWith("'M PLUS Rounded 1c',")).toBe(true)
    // テロップ (角ゴシック) には同梱丸ゴシックを混ぜない
    expect(TELOP_FONT_FAMILY).not.toContain('M PLUS Rounded 1c')
    // 同梱フォントが読めない場合の受け皿として端末の丸ゴシックが残る
    expect(CAPTION_FONT_FAMILY).toContain('Hiragino Maru Gothic ProN')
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

describe('captionFontSizePx (レイアウトごとの字幕実効サイズ: #45 レビュー対応)', () => {
  const longestChars = Math.max(...CAPTION_LINES.map(line => line.text.length))

  it('最長文は 25 字 (以下の具体値の前提)', () => {
    expect(longestChars).toBe(25)
  })

  it('横向き (ビュー幅 800・中心 430) では上限の 26px がそのまま使える', () => {
    expect(
      captionFontSizePx(LANDSCAPE_LAYOUT.viewWidth, LANDSCAPE_LAYOUT.playAreaCenterX),
    ).toBe(CAPTION_FONT_SIZE_PX)
    expect(captionFontSizePx(800, 430)).toBe(26)
  })

  it('縦向き (ビュー幅 450・中心 242) では最長文が収まる 14px になる', () => {
    // 使える幅 = 2 * min(242, 450 - 242) = 416、(416 - 36) / (25 * 1.05) = 14.47… → 14
    expect(captionFontSizePx(PORTRAIT_LAYOUT.viewWidth, PORTRAIT_LAYOUT.playAreaCenterX)).toBe(14)
    expect(captionFontSizePx(450, 242)).toBe(14)
  })

  it('両レイアウトで推定帯幅 (最長文字数 × 実効サイズ × 送り幅 1.05em + 帯余白) がビュー幅に収まる', () => {
    for (const layout of [LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT]) {
      const size = captionFontSizePx(layout.viewWidth, layout.playAreaCenterX)
      const estimatedBandWidth =
        longestChars * size * CAPTION_FULL_WIDTH_ADVANCE_EM + CAPTION_BAND_HORIZONTAL_PADDING_PX
      expect(estimatedBandWidth).toBeLessThanOrEqual(layout.viewWidth)
      // 字幕は中心基準で置かれるため、近い方の端までの幅にも収まること
      const aroundCenter = 2 * Math.min(layout.playAreaCenterX, layout.viewWidth - layout.playAreaCenterX)
      expect(estimatedBandWidth).toBeLessThanOrEqual(aroundCenter)
      // 実効サイズは「次に大きいサイズでは収まらない」最大値であること
      // (上限 26px で頭打ちの横向きは除く)
      if (size < CAPTION_FONT_SIZE_PX) {
        expect(
          longestChars * (size + 1) * CAPTION_FULL_WIDTH_ADVANCE_EM +
            CAPTION_BAND_HORIZONTAL_PADDING_PX,
        ).toBeGreaterThan(aroundCenter)
      }
    }
  })

  it('安全マージン: 送り幅が 1em を超えても帯がビューの端からはみ出さない', () => {
    // 見積もりの前提そのものを確認する: 送り幅は 1em ちょうどではなく余裕を持たせる
    expect(CAPTION_FULL_WIDTH_ADVANCE_EM).toBeGreaterThan(1)
    for (const layout of [LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT]) {
      const size = captionFontSizePx(layout.viewWidth, layout.playAreaCenterX)
      // 前提どおり送り幅 1.05em で帯幅を見積もっても、帯の左右端がビュー内に収まる
      const estimatedBandWidth =
        longestChars * size * CAPTION_FULL_WIDTH_ADVANCE_EM + CAPTION_BAND_HORIZONTAL_PADDING_PX
      const rightEdge = layout.playAreaCenterX + estimatedBandWidth / 2
      const leftEdge = layout.playAreaCenterX - estimatedBandWidth / 2
      expect(rightEdge).toBeLessThanOrEqual(layout.viewWidth)
      expect(leftEdge).toBeGreaterThanOrEqual(0)
    }
    // 縦向きでは帯の右端とビューの右端の間に 6px 以上の余白が残る
    // (1em ちょうどの見積もりで 15px にしていた頃は 2.5px しか無かった)
    const portraitSize = captionFontSizePx(
      PORTRAIT_LAYOUT.viewWidth,
      PORTRAIT_LAYOUT.playAreaCenterX,
    )
    const portraitBandWidth =
      longestChars * portraitSize * CAPTION_FULL_WIDTH_ADVANCE_EM +
      CAPTION_BAND_HORIZONTAL_PADDING_PX
    const portraitRightSlack =
      PORTRAIT_LAYOUT.viewWidth - (PORTRAIT_LAYOUT.playAreaCenterX + portraitBandWidth / 2)
    expect(portraitRightSlack).toBeGreaterThanOrEqual(6)
  })

  it('境界: 上限の境目 (使える幅 718.5 = 25 字 × 26px × 1.05 + 余白 36) を挟んで 26px / 25px', () => {
    expect(captionFontSizePx(720, 360)).toBe(26)
    expect(captionFontSizePx(718, 359)).toBe(25)
  })

  it('境界: 20px の境目 (使える幅 561 = 25 字 × 20px × 1.05 + 余白 36) を挟んで 20px / 19px', () => {
    expect(captionFontSizePx(562, 281)).toBe(20)
    expect(captionFontSizePx(560, 280)).toBe(19)
  })

  it('中心が端へ寄るほど使える幅が狭まり、サイズが落ちる', () => {
    // 中心 100 (ビュー幅 800): 使える幅 200、(200 - 36) / (25 * 1.05) = 6.24… → 6
    expect(captionFontSizePx(800, 100)).toBe(6)
    expect(captionFontSizePx(800, 400)).toBe(CAPTION_FONT_SIZE_PX)
  })

  it('退化した入力 (幅 0・中心が範囲外) でも最低 1 を返す', () => {
    expect(captionFontSizePx(0, 0)).toBe(1)
    expect(captionFontSizePx(450, 500)).toBe(1)
    expect(captionFontSizePx(-100, -50)).toBe(1)
  })
})

describe('tickerPhaseAfterRebuild (ティッカー位相の付け替え: #45 レビュー対応)', () => {
  // 付け替え後の位相で組み直しの瞬間のオフセットを再現できるか
  const offsetAfter = (current: number, elapsed: number, newWidth: number): number => {
    const phase = tickerPhaseAfterRebuild(current, elapsed, newWidth)
    return (phase + elapsed) % newWidth
  }

  it('組み直し直前のオフセットが 0 のとき、組み直し後も 0 から続く', () => {
    expect(offsetAfter(0, 1234, 500)).toBe(0)
    expect(offsetAfter(0, 0, 500)).toBe(0)
  })

  it('オフセットが幅の直前 (境界) でもその位置から続く', () => {
    expect(offsetAfter(499, 0, 500)).toBe(499)
    expect(offsetAfter(499, 7200, 500)).toBe(499)
  })

  it('経過量 0 では位相はオフセットそのもの (新幅で割った剰余)', () => {
    expect(tickerPhaseAfterRebuild(300, 0, 500)).toBe(300)
    expect(tickerPhaseAfterRebuild(500, 0, 500)).toBe(0)
  })

  it('新幅が旧幅より大きい場合もオフセットが連続する', () => {
    // 旧幅 200 でオフセット 100、新幅 2000 へ広がっても 100 のまま
    expect(offsetAfter(100, 1234.5, 2000)).toBeCloseTo(100)
  })

  it('新幅が旧幅より小さい場合、オフセットは新幅の剰余へ丸まって続く', () => {
    // 旧幅 2000 でオフセット 1500、新幅 400 では 1500 % 400 = 300
    expect(offsetAfter(1500, 260, 400)).toBe(300)
  })

  it('新幅が 0 以下では循環できないため位相は 0', () => {
    expect(tickerPhaseAfterRebuild(100, 50, 0)).toBe(0)
    expect(tickerPhaseAfterRebuild(100, 50, -10)).toBe(0)
  })

  it('戻り値は常に [0, 新幅) の範囲に収まる', () => {
    const cases: Array<[number, number, number]> = [
      [0, 0, 500],
      [499, 7200, 500],
      [1500, 260, 400],
      [100, 1234.5, 2000],
      [12345, 98765, 777],
    ]
    for (const [current, elapsed, newWidth] of cases) {
      const phase = tickerPhaseAfterRebuild(current, elapsed, newWidth)
      expect(phase).toBeGreaterThanOrEqual(0)
      expect(phase).toBeLessThan(newWidth)
      expect(offsetAfter(current, elapsed, newWidth)).toBeCloseTo(current % newWidth)
    }
  })
})

describe('DisplayRoutingTarget (振り分け先の型: #45 レビュー対応)', () => {
  it('振り分け先は telop / ticker のみで、caption を含まない (型レベル)', () => {
    expectTypeOf<DisplayRoutingTarget>().toEqualTypeOf<'telop' | 'ticker'>()
  })
})
