import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import {
  pickMicroOffset,
  pickTransitOffset,
  planPath,
  replanTransit,
  routeClearance,
  scoreRoute,
  REPLAN_DANGER_CLEARANCE_PX,
  REPLAN_INTERVAL_MS,
  REPLAN_SCORE_MARGIN,
  TRANSIT_OFFSET_MAX_PX,
  TRANSIT_THREAT_CLEARANCE_PX,
} from './areaControl'
import { trajectoryClearance, type DangerSource } from './danger'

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

describe('planPath (回帰: 終端)', () => {
  it('全目標エリアで、経路は目標エリア中心で終わる (開始エリア自身は空)', () => {
    const from = areaCenter(0)
    for (let target = 0; target < 9; target++) {
      const route = planPath(from, target, [])
      if (target === 0) {
        expect(route).toEqual([])
      } else {
        expect(route.length).toBeGreaterThan(0)
        expect(route[route.length - 1]).toEqual(areaCenter(target))
      }
    }
  })

  it('弾がある場合でも、経路は目標エリア中心で終わる', () => {
    const from = areaCenter(6)
    const bullets: DangerSource[] = [
      still(areaCenter(4).x, areaCenter(4).y),
      { x: areaCenter(7).x, y: areaCenter(7).y, vx: 120, vy: -60 },
    ]
    for (let target = 0; target < 9; target++) {
      if (target === 6) continue
      const route = planPath(from, target, bullets)
      expect(route.length).toBeGreaterThan(0)
      expect(route[route.length - 1]).toEqual(areaCenter(target))
    }
  })
})

describe('replanTransit', () => {
  const from = areaCenter(0)
  const goal = areaCenter(5)
  const direct: ReturnType<typeof planPath> = [goal]

  it('(a) 安全な経路では、再計画間隔が経過するまで再計画しない (nextCheckMs も据え置き)', () => {
    const lastCheckMs = 1_000
    const result = replanTransit(
      from,
      direct,
      5,
      [],
      lastCheckMs + REPLAN_INTERVAL_MS - 1,
      lastCheckMs
    )
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
    expect(result.nextCheckMs).toBe(lastCheckMs)
  })

  it('(a) 弾があっても残り経路が安全なら、間隔内は再計画しない', () => {
    // 経路から十分遠い静止弾: クリアランスは危険閾値を大きく上回る
    const bullets = [still(goal.x, from.y)]
    expect(routeClearance(from, direct, bullets)).toBeGreaterThan(
      REPLAN_DANGER_CLEARANCE_PX
    )
    const lastCheckMs = 500
    const result = replanTransit(
      from,
      direct,
      5,
      bullets,
      lastCheckMs + 10,
      lastCheckMs
    )
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
    expect(result.nextCheckMs).toBe(lastCheckMs)
  })

  it('(b) 定期再計画: 間隔ちょうどで評価し、より良い経路が無ければ同じ経路を維持する', () => {
    const lastCheckMs = 2_000
    const nowMs = lastCheckMs + REPLAN_INTERVAL_MS
    const result = replanTransit(from, direct, 5, [], nowMs, lastCheckMs)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
    // 評価は行ったので次回チェック基準は nowMs に進む
    expect(result.nextCheckMs).toBe(nowMs)
  })

  it('(b) 定期再計画: 候補があってもスコア改善がマージン以下なら差し替えない (震え防止)', () => {
    // 現在経路 = L 字 (上辺経由)。弾なしでは直行候補の方が短いが、
    // スコア差は距離ペナルティ分のみで REPLAN_SCORE_MARGIN に届かない
    const lRoute = [{ x: goal.x, y: from.y }, goal]
    const candidate = planPath(from, 5, [])
    expect(candidate).toEqual(direct)
    const gain = scoreRoute(from, candidate, []) - scoreRoute(from, lRoute, [])
    expect(gain).toBeGreaterThan(0)
    expect(gain).toBeLessThanOrEqual(REPLAN_SCORE_MARGIN)
    const lastCheckMs = 0
    const nowMs = lastCheckMs + REPLAN_INTERVAL_MS
    const result = replanTransit(from, lRoute, 5, [], nowMs, lastCheckMs)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(lRoute)
    expect(result.nextCheckMs).toBe(nowMs)
  })

  it('(c) 残り経路が危険 (クリアランス < 48px) なら間隔を待たず即座に再計画し、目標中心に着く別経路になる', () => {
    // 直行セグメントの中点に静止弾を置き、現在経路を危険にする
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    expect(routeClearance(from, direct, bullets)).toBeLessThan(
      REPLAN_DANGER_CLEARANCE_PX
    )
    const lastCheckMs = 3_000
    const nowMs = lastCheckMs + 10 // 間隔 (150ms) はまだ経過していない
    expect(nowMs - lastCheckMs).toBeLessThan(REPLAN_INTERVAL_MS)
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs)
    expect(result.replanned).toBe(true)
    expect(result.path).not.toEqual(direct)
    expect(result.path.length).toBeGreaterThan(0)
    expect(result.path[result.path.length - 1]).toEqual(goal)
    expect(result.nextCheckMs).toBe(nowMs)
    // 新経路は旧経路より安全になっている
    expect(routeClearance(from, result.path, bullets)).toBeGreaterThan(
      routeClearance(from, direct, bullets)
    )
  })

  it('(d) 明確に安全な別経路がある場合は、定期再計画でそちらへ切り替える', () => {
    // 直行線から垂直に 60px ずらした静止弾: 現在経路のクリアランスは
    // 危険閾値 (48px) を上回る (即時再計画の対象ではない) が、
    // 上辺経由の候補はクリアランス・スコアとも大きく上回る
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    const dx = goal.x - from.x
    const dy = goal.y - from.y
    const len = Math.hypot(dx, dy)
    const bullet = still(mid.x + (-dy / len) * 60, mid.y + (dx / len) * 60)
    const bullets = [bullet]
    const currentClearance = routeClearance(from, direct, bullets)
    expect(currentClearance).toBeGreaterThanOrEqual(REPLAN_DANGER_CLEARANCE_PX)
    const candidate = planPath(from, 5, bullets)
    expect(candidate).not.toEqual(direct)
    expect(scoreRoute(from, candidate, bullets)).toBeGreaterThan(
      scoreRoute(from, direct, bullets) + REPLAN_SCORE_MARGIN
    )
    const lastCheckMs = 0
    const nowMs = lastCheckMs + REPLAN_INTERVAL_MS
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs)
    expect(result.replanned).toBe(true)
    expect(result.path).toEqual(candidate)
    expect(result.path[result.path.length - 1]).toEqual(goal)
    expect(result.nextCheckMs).toBe(nowMs)
  })

  it('(e) 現在経路が空なら、危険な弾や期限到来があっても再計画しない', () => {
    const empty: ReturnType<typeof planPath> = []
    const lastCheckMs = 100
    const result = replanTransit(
      from,
      empty,
      5,
      [still(from.x, from.y)],
      lastCheckMs + REPLAN_INTERVAL_MS * 10,
      lastCheckMs
    )
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(empty)
    expect(result.nextCheckMs).toBe(lastCheckMs)
  })

  it('(e) 既に目標中心に居る場合は再計画しない (空経路・残り 1 点の両方)', () => {
    const lastCheckMs = 0
    const nowMs = lastCheckMs + REPLAN_INTERVAL_MS * 10
    const emptyResult = replanTransit(goal, [], 5, [], nowMs, lastCheckMs)
    expect(emptyResult.replanned).toBe(false)
    expect(emptyResult.path).toEqual([])

    const atGoalPath = [goal]
    const result = replanTransit(goal, atGoalPath, 5, [], nowMs, lastCheckMs)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(atGoalPath)
    expect(result.nextCheckMs).toBe(nowMs)
  })
})

describe('pickTransitOffset', () => {
  const pos = areaCenter(4)

  it('(a) 弾が無ければオフセット 0', () => {
    expect(pickTransitOffset(pos, [])).toEqual({ x: 0, y: 0 })
  })

  it('(b) 弾道が遠ければ (クリアランス >= 96px) オフセット 0', () => {
    const far = [still(pos.x + 200, pos.y)]
    expect(trajectoryClearance(pos.x, pos.y, far, 0.8)).toBeGreaterThanOrEqual(
      TRANSIT_THREAT_CLEARANCE_PX
    )
    expect(pickTransitOffset(pos, far)).toEqual({ x: 0, y: 0 })
  })

  it('(b) クリアランスちょうど 96px (境界) でもオフセット 0', () => {
    const boundary = [still(pos.x + TRANSIT_THREAT_CLEARANCE_PX, pos.y)]
    expect(trajectoryClearance(pos.x, pos.y, boundary, 0.8)).toBeCloseTo(
      TRANSIT_THREAT_CLEARANCE_PX
    )
    expect(pickTransitOffset(pos, boundary)).toEqual({ x: 0, y: 0 })
  })

  it('(c) 弾道が現在位置を横切る弾があると、クリアランスが増える非ゼロのオフセットを返す', () => {
    // 左から右へ現在位置をまっすぐ横切る弾
    const bullets: DangerSource[] = [
      { x: pos.x - 200, y: pos.y, vx: 300, vy: 0 },
    ]
    expect(trajectoryClearance(pos.x, pos.y, bullets, 0.8)).toBe(0)
    const off = pickTransitOffset(pos, bullets)
    expect(off).not.toEqual({ x: 0, y: 0 })
    expect(
      trajectoryClearance(pos.x + off.x, pos.y + off.y, bullets, 0.8)
    ).toBeGreaterThan(trajectoryClearance(pos.x, pos.y, bullets, 0.8))
  })

  it('(c) 現在位置に静止弾がある場合も、クリアランスが増えるオフセットを返す', () => {
    const bullets = [still(pos.x, pos.y)]
    const off = pickTransitOffset(pos, bullets)
    expect(off).not.toEqual({ x: 0, y: 0 })
    expect(
      trajectoryClearance(pos.x + off.x, pos.y + off.y, bullets, 0.8)
    ).toBeGreaterThan(trajectoryClearance(pos.x, pos.y, bullets, 0.8))
  })

  it('(d) 弾に囲まれた配置でも、オフセットの各成分は ±56px 以内に収まる', () => {
    const layouts: DangerSource[][] = []
    // 現在位置を中心とする 8 方向 40px の静止弾の輪
    const ring: DangerSource[] = []
    for (let deg = 0; deg < 360; deg += 45) {
      const rad = (deg * Math.PI) / 180
      ring.push(still(pos.x + Math.cos(rad) * 40, pos.y + Math.sin(rad) * 40))
    }
    layouts.push(ring)
    // 現在位置を含む格子状の静止弾
    const grid: DangerSource[] = []
    for (const gx of [-40, 0, 40]) {
      for (const gy of [-40, 0, 40]) {
        grid.push(still(pos.x + gx, pos.y + gy))
      }
    }
    layouts.push(grid)
    // 四方から現在位置へ向かう移動弾
    layouts.push([
      { x: pos.x - 150, y: pos.y, vx: 260, vy: 0 },
      { x: pos.x + 150, y: pos.y, vx: -260, vy: 0 },
      { x: pos.x, y: pos.y - 150, vx: 0, vy: 260 },
      { x: pos.x, y: pos.y + 150, vx: 0, vy: -260 },
    ])
    // 中心の静止弾 1 発 (最も寄せられるケース)
    layouts.push([still(pos.x, pos.y)])

    for (const bullets of layouts) {
      const off = pickTransitOffset(pos, bullets)
      expect(Math.abs(off.x)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
      expect(Math.abs(off.y)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
    }
  })
})
