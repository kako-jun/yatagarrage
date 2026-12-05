import { describe, expect, it } from 'vitest'
import {
  captionBandRect,
  CAPTION_BAND_BOTTOM_MARGIN_PX,
  CAPTION_BAND_HEIGHT_PX,
  CAPTION_BAND_HORIZONTAL_PADDING_PX,
} from './newsCaption'

describe('captionBandRect (音声字幕帯の幾何: #25)', () => {
  it('具体値: centerX=430, textWidth=200, playAreaBottom=560 の矩形', () => {
    // width = 200 + 36 = 236、x = 430 - 118 = 312、y = 560 - 6 - 36 = 518
    expect(captionBandRect(430, 200, 560)).toEqual({ x: 312, y: 518, width: 236, height: 36 })
  })

  it('帯幅はテキスト幅 + 左右余白 (36px)、高さは 36px で一定', () => {
    expect(CAPTION_BAND_HORIZONTAL_PADDING_PX).toBe(36)
    expect(CAPTION_BAND_HEIGHT_PX).toBe(36)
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
