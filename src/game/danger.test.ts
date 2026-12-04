import { describe, expect, it } from 'vitest'
import { areaCenter } from './areas'
import {
  computeAreaDanger,
  DANGER_THRESHOLD,
  isDangerous,
  trajectoryClearance,
  type DangerSource,
} from './danger'

const still = (x: number, y: number): DangerSource => ({ x, y, vx: 0, vy: 0 })

describe('computeAreaDanger', () => {
  it('弾が密集したエリアだけ危険になる', () => {
    const center = areaCenter(4)
    const bullets = [still(center.x, center.y), still(center.x + 10, center.y), still(center.x - 8, center.y + 6)]
    const scores = computeAreaDanger(bullets, [])
    expect(isDangerous(scores[4])).toBe(true)
    expect(scores[4]).toBeGreaterThanOrEqual(DANGER_THRESHOLD)
    expect(isDangerous(scores[0])).toBe(false)
  })

  it('弾が向かってくるエリアは予測位置で危険度が上がる', () => {
    // 左上エリアの弾が中央エリアへ向かう
    const from = areaCenter(0)
    const to = areaCenter(4)
    const vx = (to.x - from.x) / 0.7
    const vy = (to.y - from.y) / 0.7
    const bullets: DangerSource[] = [
      { x: from.x, y: from.y, vx, vy },
      { x: from.x + 20, y: from.y, vx, vy },
    ]
    const scores = computeAreaDanger(bullets, [])
    expect(scores[4]).toBeGreaterThan(scores[8])
  })

  it('弾が無ければ全エリア安全', () => {
    const scores = computeAreaDanger([], [])
    expect(scores.every(s => s === 0)).toBe(true)
  })

  it('敵本体も弱い危険源になる', () => {
    const center = areaCenter(2)
    const scores = computeAreaDanger([], [still(center.x, center.y)])
    expect(scores[2]).toBeGreaterThan(0)
    expect(isDangerous(scores[2])).toBe(false)
  })
})

describe('trajectoryClearance', () => {
  it('弾道から遠い点ほど大きい', () => {
    const bullets: DangerSource[] = [{ x: 100, y: 100, vx: 100, vy: 0 }]
    const near = trajectoryClearance(150, 110, bullets)
    const far = trajectoryClearance(150, 400, bullets)
    expect(far).toBeGreaterThan(near)
  })

  it('弾が無ければ無限大', () => {
    expect(trajectoryClearance(0, 0, [])).toBe(Number.POSITIVE_INFINITY)
  })
})
