import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import { pickMicroOffset, planPath } from './areaControl'
import type { DangerSource } from './danger'

const still = (x: number, y: number): DangerSource => ({ x, y, vx: 0, vy: 0 })

describe('planPath', () => {
  it('目標エリア中心ちょうどに居る場合は経路なし (空配列) を返す', () => {
    const goal = areaCenter(4)
    expect(planPath(goal, 4, [])).toEqual([])
  })

  it('目標まで 4px 未満なら経路なし (空配列) を返す', () => {
    const goal = areaCenter(4)
    expect(planPath({ x: goal.x + 3, y: goal.y }, 4, [])).toEqual([])
  })

  it('目標までちょうど 4px では経路を返す (境界: 空になるのは 4px 未満だけ)', () => {
    const goal = areaCenter(4)
    const route = planPath({ x: goal.x + 4, y: goal.y }, 4, [])
    expect(route.length).toBeGreaterThan(0)
    expect(route[route.length - 1]).toEqual(goal)
  })

  it('弾が無ければ直行経路 (目標中心のみ) が選ばれる', () => {
    const from = areaCenter(0)
    expect(planPath(from, 5, [])).toEqual([areaCenter(5)])
  })

  it('開始点がプレイエリア外でも、弾が無ければ直行経路が選ばれる', () => {
    expect(planPath({ x: 0, y: 0 }, 4, [])).toEqual([areaCenter(4)])
  })

  it('直行経路の上に弾がある場合は直行が回避され、目標に着く別経路が選ばれる', () => {
    const from = areaCenter(0)
    const goal = areaCenter(5)
    // 直行セグメントの中点に静止弾を置く (直行候補のクリアランスがほぼ 0 になる)
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    const route = planPath(from, 5, [still(mid.x, mid.y)])
    expect(route).not.toEqual([goal])
    expect(route.length).toBeGreaterThanOrEqual(2)
    expect(route[route.length - 1]).toEqual(goal)
  })
})

describe('pickMicroOffset', () => {
  it('弾が無ければ全エリアで中心 (オフセット 0) が選ばれる', () => {
    for (let area = 0; area < 9; area++) {
      expect(pickMicroOffset(area, [])).toEqual({ x: 0, y: 0 })
    }
  })

  it('返すオフセットは端のエリアを含む全エリアで inset (40px) の範囲内に収まる', () => {
    for (let area = 0; area < 9; area++) {
      const rect = areaRect(area)
      const center = areaCenter(area)
      // 自エリア中心の静止弾 + 横切る移動弾で、中心からずれる候補を選ばせる
      const bullets: DangerSource[] = [
        still(center.x, center.y),
        { x: rect.x, y: center.y, vx: 300, vy: 40 },
      ]
      const off = pickMicroOffset(area, bullets)
      const x = center.x + off.x
      const y = center.y + off.y
      expect(x).toBeGreaterThanOrEqual(rect.x + 40)
      expect(x).toBeLessThanOrEqual(rect.x + rect.width - 40)
      expect(y).toBeGreaterThanOrEqual(rect.y + 40)
      expect(y).toBeLessThanOrEqual(rect.y + rect.height - 40)
    }
  })

  it('エリア中心に弾がある場合は中心からずれたオフセットが選ばれる', () => {
    const center = areaCenter(4)
    const off = pickMicroOffset(4, [still(center.x, center.y)])
    expect(off).not.toEqual({ x: 0, y: 0 })
  })
})
