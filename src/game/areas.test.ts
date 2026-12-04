import { describe, expect, it } from 'vitest'
import { PLAY_AREA_LEFT, PLAY_AREA_TOP } from '../types/GameState'
import {
  areaCenter,
  areaFromPoint,
  areaIndexFromKeyCode,
  areaNumber,
  areaRect,
  indexFromNumber,
} from './areas'

describe('areas', () => {
  it('表示番号はテンキー配置 (上段 7 8 9 / 下段 1 2 3)', () => {
    expect(areaNumber(0)).toBe(7) // 左上
    expect(areaNumber(2)).toBe(9) // 右上
    expect(areaNumber(4)).toBe(5) // 中央
    expect(areaNumber(6)).toBe(1) // 左下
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
})
