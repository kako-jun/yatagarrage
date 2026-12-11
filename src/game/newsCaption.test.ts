import { describe, expect, it } from 'vitest'
import { CAPTION_FONT_SIZE_PX, captionFontSizePx } from './displayRouting'
import { LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'
import {
  captionBandRect,
  CAPTION_BAND_BOTTOM_MARGIN_PX,
  CAPTION_BAND_HEIGHT_PX,
  CAPTION_BAND_HORIZONTAL_PADDING_PX,
} from './newsCaption'

describe('captionBandRect (音声字幕帯の幾何: #25)', () => {
  it('具体値: centerX=430, textWidth=200, playAreaBottom=560 の矩形', () => {
    // width = 200 + 36 = 236、x = 430 - 118 = 312、y = 560 - 6 - 46 = 508
    expect(captionBandRect(430, 200, 560)).toEqual({ x: 312, y: 508, width: 236, height: 46 })
  })

  it('帯幅はテキスト幅 + 左右余白 (36px)、高さは 46px で一定 (#45 で字幕拡大に追随)', () => {
    expect(CAPTION_BAND_HORIZONTAL_PADDING_PX).toBe(36)
    expect(CAPTION_BAND_HEIGHT_PX).toBe(46)
    const rect = captionBandRect(400, 123, 600)
    expect(rect.width).toBe(123 + CAPTION_BAND_HORIZONTAL_PADDING_PX)
    expect(rect.height).toBe(CAPTION_BAND_HEIGHT_PX)
  })

  it('帯の中心 x は centerX に一致する', () => {
    const rect = captionBandRect(375, 151, 600)
    expect(rect.x + rect.width / 2).toBe(375)
  })

  it('帯の下端はプレイエリア下端から下マージン (6px) だけ上にある', () => {
    expect(CAPTION_BAND_BOTTOM_MARGIN_PX).toBe(6)
    const rect = captionBandRect(430, 200, 560)
    expect(rect.y + rect.height).toBe(560 - CAPTION_BAND_BOTTOM_MARGIN_PX)
  })

  it('テキスト幅 0 でも帯幅は余白分 (36px) が残り、中心は保たれる', () => {
    const rect = captionBandRect(430, 0, 560)
    expect(rect.width).toBe(CAPTION_BAND_HORIZONTAL_PADDING_PX)
    expect(rect.x + rect.width / 2).toBe(430)
  })
})

describe('字幕帯と字幕フォントの跨モジュール不変条件 (#45 ギャップ検証)', () => {
  it('字幕帯の高さは字幕フォントサイズより大きい (文字が帯に収まる)', () => {
    expect(CAPTION_BAND_HEIGHT_PX).toBeGreaterThan(CAPTION_FONT_SIZE_PX)
  })

  it('帯の中心 y は playAreaBottom - 29 (字幕テキストの中心位置) に一致する', () => {
    for (const playAreaBottom of [560, 600, 800]) {
      const rect = captionBandRect(430, 200, playAreaBottom)
      expect(rect.y + rect.height / 2).toBe(playAreaBottom - 29)
    }
  })

  it('帯の高さは両レイアウトの実効フォントサイズより大きい (#45 レビュー対応)', () => {
    for (const layout of [LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT]) {
      const effective = captionFontSizePx(layout.viewWidth, layout.playAreaCenterX)
      expect(CAPTION_BAND_HEIGHT_PX).toBeGreaterThan(effective)
    }
  })

  it('帯の中心 y の不変条件はレイアウトごとの下端 (560 / 747) でも保たれる', () => {
    for (const layout of [LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT]) {
      const rect = captionBandRect(layout.playAreaCenterX, 200, layout.playArea.bottom)
      expect(rect.y + rect.height / 2).toBe(layout.playArea.bottom - 29)
    }
  })
})
