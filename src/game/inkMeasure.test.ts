import { describe, expect, it } from 'vitest'
import { measureWhiteInkBoundsX, measureWhiteInkCenterOffset } from './inkMeasure'

type Pixel = { x: number; y?: number; r?: number; g?: number; b?: number; a?: number }

/** width×height の RGBA データ (初期値オール 0) に指定画素だけを塗る */
function makeData(width: number, height: number, pixels: Pixel[]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const p of pixels) {
    const idx = ((p.y ?? 0) * width + p.x) * 4
    data[idx] = p.r ?? 255
    data[idx + 1] = p.g ?? 255
    data[idx + 2] = p.b ?? 255
    data[idx + 3] = p.a ?? 255
  }
  return data
}

describe('measureWhiteInkCenterOffset', () => {
  it('白インクが 1 px も無い場合は 0 ではなく null を返す', () => {
    const data = makeData(10, 4, [])
    expect(measureWhiteInkCenterOffset(data, 10, 4)).toBeNull()
  })

  it('不透明でも黒い画素は白インクとして数えない', () => {
    const data = makeData(10, 4, [{ x: 3, r: 0, g: 0, b: 0, a: 255 }])
    expect(measureWhiteInkCenterOffset(data, 10, 4)).toBeNull()
  })

  it('alpha が 10 の画素は白インクとして数えない (境界値)', () => {
    const data = makeData(10, 4, [{ x: 8, a: 10 }])
    expect(measureWhiteInkCenterOffset(data, 10, 4)).toBeNull()
  })

  it('alpha が 11 の画素は白インクとして数える (境界値)', () => {
    const data = makeData(10, 4, [{ x: 8, a: 11 }])
    // bbox は x=8 のみ: 8 - 10 / 2 = 3
    expect(measureWhiteInkCenterOffset(data, 10, 4)).toBe(3)
  })

  it('RGB のいずれか 1 チャンネルでも 230 の画素は数えない (境界値)', () => {
    for (const channel of ['r', 'g', 'b'] as const) {
      const pixel: Pixel = { x: 8, [channel]: 230 }
      const data = makeData(10, 4, [pixel])
      expect(measureWhiteInkCenterOffset(data, 10, 4)).toBeNull()
    }
  })

  it('RGB の 1 チャンネルが 231 で他が十分大きければ数える (境界値)', () => {
    for (const channel of ['r', 'g', 'b'] as const) {
      const pixel: Pixel = { x: 8, [channel]: 231 }
      const data = makeData(10, 4, [pixel])
      expect(measureWhiteInkCenterOffset(data, 10, 4)).toBe(3)
    }
  })

  it('既知のインク bbox の中心オフセットを返す (resolution 省略時は /1)', () => {
    // x=20..40 にインクがある幅 100 の画像: (20 + 40) / 2 - 100 / 2 = -20
    const data = makeData(100, 4, [
      { x: 20, y: 1 },
      { x: 40, y: 2 },
    ])
    expect(measureWhiteInkCenterOffset(data, 100, 4)).toBe(-20)
    expect(measureWhiteInkCenterOffset(data, 100, 4, 1)).toBe(-20)
  })

  it('resolution=2 ではオフセットが半分になる', () => {
    const data = makeData(100, 4, [
      { x: 20, y: 1 },
      { x: 40, y: 2 },
    ])
    expect(measureWhiteInkCenterOffset(data, 100, 4, 2)).toBe(-10)
  })
})

describe('measureWhiteInkBoundsX', () => {
  it('白インクが 1 px も無い場合は null を返す', () => {
    expect(measureWhiteInkBoundsX(makeData(10, 4, []), 10, 4)).toBeNull()
    const blackOnly = makeData(10, 4, [{ x: 3, r: 0, g: 0, b: 0, a: 255 }])
    expect(measureWhiteInkBoundsX(blackOnly, 10, 4)).toBeNull()
  })

  it('既知の配置で白インクの min/max X を返す', () => {
    const data = makeData(100, 4, [
      { x: 20, y: 1 },
      { x: 40, y: 2 },
      { x: 33, y: 3 },
    ])
    expect(measureWhiteInkBoundsX(data, 100, 4)).toEqual({ minX: 20, maxX: 40 })
  })

  it('白インクが 1 px だけなら minX と maxX が一致する', () => {
    const data = makeData(10, 4, [{ x: 8 }])
    expect(measureWhiteInkBoundsX(data, 10, 4)).toEqual({ minX: 8, maxX: 8 })
  })

  it('measureWhiteInkCenterOffset と整合する (中心が bounds の中点と一致)', () => {
    const data = makeData(100, 4, [
      { x: 20, y: 1 },
      { x: 40, y: 2 },
    ])
    const bounds = measureWhiteInkBoundsX(data, 100, 4)
    expect(bounds).not.toBeNull()
    if (bounds === null) return
    for (const resolution of [1, 2]) {
      const expected = ((bounds.minX + bounds.maxX) / 2 - 100 / 2) / resolution
      expect(measureWhiteInkCenterOffset(data, 100, 4, resolution)).toBe(expected)
    }
  })
})
