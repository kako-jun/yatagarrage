import { describe, expect, it } from 'vitest'
import { PLAY_AREA_LEFT, PLAY_AREA_RIGHT, PLAY_AREA_TOP } from '../types/GameState'
import {
  areaCenter,
  areaFromPoint,
  areaIndexFromKeyCode,
  areaNumber,
  areaRect,
  areaWidth,
  indexFromNumber,
} from './areas'

describe('areas', () => {
  it('表示番号はテンキー配置 (上段 7 8 9 / 下段 1 2 3)', () => {
    expect(areaNumber(0)).toBe(7) // 左上
    expect(areaNumber(1)).toBe(8) // 上段中央
    expect(areaNumber(2)).toBe(9) // 右上
    expect(areaNumber(3)).toBe(4) // 中段左
    expect(areaNumber(4)).toBe(5) // 中央
    expect(areaNumber(5)).toBe(6) // 中段右
    expect(areaNumber(6)).toBe(1) // 左下
    expect(areaNumber(7)).toBe(2) // 下段中央
    expect(areaNumber(8)).toBe(3) // 右下
  })

  it('表示番号と index は往復できる', () => {
    for (let i = 0; i < 9; i++) {
      expect(indexFromNumber(areaNumber(i))).toBe(i)
    }
  })

  it('キーコード Digit/Numpad 両対応で数字 = 表示番号', () => {
    expect(areaIndexFromKeyCode('Numpad7')).toBe(0)
    expect(areaIndexFromKeyCode('Digit7')).toBe(0)
    expect(areaIndexFromKeyCode('Numpad1')).toBe(6)
    expect(areaIndexFromKeyCode('Digit3')).toBe(8)
    expect(areaIndexFromKeyCode('Numpad5')).toBe(4)
    expect(areaIndexFromKeyCode('ArrowLeft')).toBeNull()
    expect(areaIndexFromKeyCode('Digit0')).toBeNull()
  })

  it('キーコード Digit1-9 / Numpad1-9 全18コードが正しい index に写る', () => {
    // 表示番号 → index (テンキー配置: 7 8 9 / 4 5 6 / 1 2 3)
    const expectedByNumber: Record<number, number> = {
      1: 6,
      2: 7,
      3: 8,
      4: 3,
      5: 4,
      6: 5,
      7: 0,
      8: 1,
      9: 2,
    }
    for (const [num, index] of Object.entries(expectedByNumber)) {
      expect(areaIndexFromKeyCode(`Digit${num}`)).toBe(index)
      expect(areaIndexFromKeyCode(`Numpad${num}`)).toBe(index)
    }
  })

  it('indexFromNumber(0) は 9 番相当に循環する (範囲ガード)', () => {
    expect(indexFromNumber(0)).toBe(indexFromNumber(9))
    expect(indexFromNumber(0)).toBe(2) // 表示番号 9 = 右上
  })

  it('indexFromNumber(10) は 1 番相当に循環する (範囲ガード)', () => {
    expect(indexFromNumber(10)).toBe(indexFromNumber(1))
    expect(indexFromNumber(10)).toBe(6) // 表示番号 1 = 左下
  })

  it('indexFromNumber は負数でも範囲内 (0..8) の index を返す (範囲ガード)', () => {
    expect(indexFromNumber(-1)).toBe(indexFromNumber(8))
    for (const num of [-1, -8, -9, -10, -100]) {
      const index = indexFromNumber(num)
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThanOrEqual(8)
    }
  })

  it('areaRect は範囲外の index を 0..8 にクランプする (範囲ガード)', () => {
    expect(areaRect(-1)).toEqual(areaRect(0))
    expect(areaRect(9)).toEqual(areaRect(8))
    expect(areaRect(100)).toEqual(areaRect(8))
  })

  it('数字なし・空のキーコードは null (エリアに写らない)', () => {
    expect(areaIndexFromKeyCode('')).toBeNull()
    expect(areaIndexFromKeyCode('Numpad')).toBeNull()
  })

  it('中心と矩形がプレイエリア内に収まる', () => {
    for (let i = 0; i < 9; i++) {
      const rect = areaRect(i)
      const center = areaCenter(i)
      expect(center.x).toBeCloseTo(rect.x + rect.width / 2)
      expect(center.y).toBeCloseTo(rect.y + rect.height / 2)
      expect(rect.x).toBeGreaterThanOrEqual(PLAY_AREA_LEFT)
      expect(rect.y).toBeGreaterThanOrEqual(PLAY_AREA_TOP)
    }
  })

  it('座標からエリアを引ける (端はクランプ)', () => {
    const topLeft = areaCenter(0)
    expect(areaFromPoint(topLeft.x, topLeft.y)).toBe(0)
    const bottomRight = areaCenter(8)
    expect(areaFromPoint(bottomRight.x, bottomRight.y)).toBe(8)
    expect(areaFromPoint(-100, -100)).toBe(0)
    expect(areaFromPoint(10000, 10000)).toBe(8)
  })

  it('右端ちょうど (x = PLAY_AREA_RIGHT) は列クランプで右列になる', () => {
    // floor((800 - 60) / areaWidth) = 3 になるため、クランプが無いと範囲外の列になる
    expect(areaFromPoint(PLAY_AREA_RIGHT, areaCenter(2).y)).toBe(2)
    expect(areaFromPoint(PLAY_AREA_RIGHT, areaCenter(5).y)).toBe(5)
    expect(areaFromPoint(PLAY_AREA_RIGHT, areaCenter(8).y)).toBe(8)
  })

  it('列境界ちょうどでは次列を返し、境界の前後でも列が正しい', () => {
    // PLAY_AREA_LEFT + areaWidth は浮動小数の丸めで (x - LEFT) / areaWidth が
    // 1 未満 (0.9999999999999999) になるため、実装の式上で境界になる最小の
    // 値 = その和の 1 ULP 上を境界として構成する
    const boundaryX = nextUp(PLAY_AREA_LEFT + areaWidth())
    const y = areaCenter(0).y // 上段の行
    expect(areaFromPoint(boundaryX - 1, y)).toBe(0)
    expect(areaFromPoint(boundaryX, y)).toBe(1)
    expect(areaFromPoint(boundaryX + 1, y)).toBe(1)
  })

  it('areaRect は非有限値 (NaN / Infinity) を index 0 として扱う', () => {
    expect(areaRect(NaN)).toEqual(areaRect(0))
    expect(areaRect(Infinity)).toEqual(areaRect(0))
  })

  it('areaNumber は非有限値 (NaN) を index 0 として扱う', () => {
    expect(areaNumber(NaN)).toBe(areaNumber(0))
    expect(areaNumber(NaN)).toBe(7) // index 0 = 左上 = 表示番号 7
  })

  it('indexFromNumber は非有限値 (NaN / -Infinity) を表示番号 1 として扱う', () => {
    expect(indexFromNumber(NaN)).toBe(indexFromNumber(1))
    expect(indexFromNumber(-Infinity)).toBe(indexFromNumber(1))
    expect(indexFromNumber(NaN)).toBe(6) // 表示番号 1 = 左下
  })
})

/** 浮動小数 x の 1 ULP 上の値を返す */
function nextUp(x: number): number {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, x)
  view.setBigUint64(0, view.getBigUint64(0) + 1n)
  return view.getFloat64(0)
}
