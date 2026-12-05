import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import {
  areaChebyshevDistance,
  beginPendingLongMove,
  effectiveTransitOffset,
  evaluateLongMoveArrival,
  evaluateLongMoveBonus,
  hoverSwayOffset,
  pickMicroOffset,
  pickTransitOffset,
  planPath,
  replanTransit,
  routeClearance,
  scoreRoute,
  transitWeaveOffset,
  HOVER_SWAY_X_PERIOD_MS,
  HOVER_SWAY_X_PX,
  HOVER_SWAY_Y_PERIOD_MS,
  HOVER_SWAY_Y_PX,
  LONG_MOVE_BONUS,
  LONG_MOVE_MIN_CHEBYSHEV,
  REPLAN_DANGER_CLEARANCE_PX,
  REPLAN_DANGER_MIN_INTERVAL_MS,
  REPLAN_INTERVAL_MS,
  REPLAN_SCORE_MARGIN,
  TRANSIT_OFFSET_HYSTERESIS,
  TRANSIT_OFFSET_MAX_PX,
  TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX,
  TRANSIT_THREAT_CLEARANCE_PX,
  WEAVE_AMPLITUDE_PX,
  WEAVE_FADE_DISTANCE_PX,
  WEAVE_PERIOD_MS,
  type PendingLongMove,
} from './areaControl'
import { DANGER_THRESHOLD, trajectoryClearance, type DangerSource } from './danger'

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

  it('直行経路の上に弾があっても経路は直行のまま (ポイント8: 移動中無敵のため迂回しない)', () => {
    const from = areaCenter(0)
    const goal = areaCenter(5)
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    expect(planPath(from, 5, [still(mid.x, mid.y)])).toEqual([goal])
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

  it('(c) 残り経路が危険でも、候補が直行のみになったため差し替えない (ポイント8)', () => {
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    expect(routeClearance(from, direct, bullets)).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    const lastCheckMs = 3_000
    const nowMs = lastCheckMs + 10
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
    expect(result.nextCheckMs).toBe(nowMs)
  })

  it('(d) 定期再計画でも候補は直行のみで、現在経路が直行なら維持する (ポイント8)', () => {
    const mid = { x: (from.x + goal.x) / 2, y: (from.y + goal.y) / 2 }
    const dx = goal.x - from.x
    const dy = goal.y - from.y
    const len = Math.hypot(dx, dy)
    const bullet = still(mid.x + (-dy / len) * 60, mid.y + (dx / len) * 60)
    const bullets = [bullet]
    expect(planPath(from, 5, bullets)).toEqual(direct)
    const lastCheckMs = 0
    const nowMs = lastCheckMs + REPLAN_INTERVAL_MS
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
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

describe('replanTransit (回帰 M1: 危険時再計画は現在経路より良い候補だけを採用する)', () => {
  // レビューで見つかった実例の再現: 静止弾 3 発の配置で、現在経路の
  // クリアランスは約 26px (危険) だが、planPath の最良候補は約 15px と
  // さらに悪く、スコアも下回る。無条件採用時代はここで悪化していた。
  const from = areaCenter(0)
  const goal = areaCenter(2)
  const waypoint = { x: 430, y: 140 }
  const currentPath = [waypoint, goal]
  const buildBullets = (): DangerSource[] => {
    // 直行候補 (y = from.y の直線) を 15px まで詰める弾
    const b1 = still(430, from.y + 15)
    // 中央エリア経由の候補を、その中継点の 15px まで詰める弾
    const c4 = areaCenter(4)
    const b2 = still(c4.x, c4.y - 15)
    // 現在経路の第 1 区間 (from → waypoint) の中点から垂直に 26px の弾
    const mx = (from.x + waypoint.x) / 2
    const my = (from.y + waypoint.y) / 2
    const dx = waypoint.x - from.x
    const dy = waypoint.y - from.y
    const len = Math.hypot(dx, dy)
    const b3 = still(mx + (-dy / len) * 26, my + (dx / len) * 26)
    return [b1, b2, b3]
  }

  it('現在経路が危険でも、候補がクリアランス・スコアとも悪ければ採用しない', () => {
    const bullets = buildBullets()
    const curClear = routeClearance(from, currentPath, bullets)
    const curScore = scoreRoute(from, currentPath, bullets)
    const candidate = planPath(from, 2, bullets)
    const candClear = routeClearance(from, candidate, bullets)
    const candScore = scoreRoute(from, candidate, bullets)
    // 前提: 現在経路は危険域 (約 26px)、候補はそれより悪い (約 15px・低スコア)
    expect(curClear).toBeCloseTo(26, 0)
    expect(curClear).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    expect(candidate).not.toEqual(currentPath)
    expect(candClear).toBeCloseTo(15, 0)
    expect(candClear).toBeLessThan(curClear)
    expect(candScore).toBeLessThan(curScore)

    const lastCheckMs = 1_000
    const nowMs = lastCheckMs + 10 // 定期間隔は未経過: 危険検知だけが評価理由
    const result = replanTransit(from, currentPath, 2, bullets, nowMs, lastCheckMs, null)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(currentPath)
    // 評価自体は行ったので両タイマーは nowMs に進む
    expect(result.nextCheckMs).toBe(nowMs)
    expect(result.nextDangerReplanMs).toBe(nowMs)
  })

  it('危険な現在経路でも候補は直行のみのため採用は起きない (ポイント8で肯定ケースは消滅)', () => {
    const goal5 = areaCenter(5)
    const direct = [goal5]
    const mid = { x: (from.x + goal5.x) / 2, y: (from.y + goal5.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    expect(routeClearance(from, direct, bullets)).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    expect(planPath(from, 5, bullets)).toEqual(direct)
    const lastCheckMs = 4_000
    const nowMs = lastCheckMs + 10
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs, null)
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(direct)
    expect(result.nextCheckMs).toBe(nowMs)
    expect(result.nextDangerReplanMs).toBe(nowMs)
  })
})

describe('replanTransit (回帰 S1: 危険時再計画の最小間隔)', () => {
  const from = areaCenter(0)
  const goal = areaCenter(2)
  const waypoint = { x: 430, y: 140 }
  const currentPath = [waypoint, goal]
  // M1 と同じ配置: 危険だが候補は現在経路以下なので、評価しても採用されない
  const m1Bullets = (): DangerSource[] => {
    const c4 = areaCenter(4)
    const mx = (from.x + waypoint.x) / 2
    const my = (from.y + waypoint.y) / 2
    const dx = waypoint.x - from.x
    const dy = waypoint.y - from.y
    const len = Math.hypot(dx, dy)
    return [
      still(430, from.y + 15),
      still(c4.x, c4.y - 15),
      still(mx + (-dy / len) * 26, my + (dx / len) * 26),
    ]
  }

  it('初回検知 (lastDangerReplanMs = null) は即座に評価し、危険時再計画時刻を記録する', () => {
    const bullets = m1Bullets()
    expect(routeClearance(from, currentPath, bullets)).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    const t0 = 1_000
    const result = replanTransit(from, currentPath, 2, bullets, t0, t0, null)
    expect(result.nextDangerReplanMs).toBe(t0)
    expect(result.nextCheckMs).toBe(t0)
  })

  it('最小間隔内 (50ms 後・99ms 後) は危険が続いても再評価せず、両タイマーを据え置く', () => {
    const bullets = m1Bullets()
    const t0 = 1_000
    const first = replanTransit(from, currentPath, 2, bullets, t0, t0, null)
    for (const dt of [50, REPLAN_DANGER_MIN_INTERVAL_MS - 1]) {
      const result = replanTransit(
        from,
        currentPath,
        2,
        bullets,
        t0 + dt,
        first.nextCheckMs,
        first.nextDangerReplanMs
      )
      expect(result.replanned).toBe(false)
      expect(result.path).toBe(currentPath)
      expect(result.nextCheckMs).toBe(t0)
      expect(result.nextDangerReplanMs).toBe(t0)
    }
  })

  it('最小間隔ちょうど (100ms 後) で再評価が再開する (境界)', () => {
    const bullets = m1Bullets()
    const t0 = 1_000
    const first = replanTransit(from, currentPath, 2, bullets, t0, t0, null)
    const t1 = t0 + REPLAN_DANGER_MIN_INTERVAL_MS
    const result = replanTransit(
      from,
      currentPath,
      2,
      bullets,
      t1,
      first.nextCheckMs,
      first.nextDangerReplanMs
    )
    // 候補は依然として現在経路以下なので採用はされないが、
    // 評価が走ったことは危険時再計画時刻の前進で分かる
    expect(result.replanned).toBe(false)
    expect(result.path).toBe(currentPath)
    expect(result.nextDangerReplanMs).toBe(t1)
    expect(result.nextCheckMs).toBe(t1)
  })

  it('間隔内は「採用できる候補」が現れても差し替えず、間隔経過後に差し替える', () => {
    const t0 = 2_000
    const first = replanTransit(from, currentPath, 2, m1Bullets(), t0, t0, null)
    expect(first.nextDangerReplanMs).toBe(t0)

    // ウェイポイント上に静止弾: 現在経路はクリアランス 0 で危険なまま、
    // planPath の候補はクリアランス・スコアとも現在経路を大きく上回る
    const bullets = [still(waypoint.x, waypoint.y)]
    const candidate = planPath(from, 2, bullets)
    expect(routeClearance(from, currentPath, bullets)).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    expect(routeClearance(from, candidate, bullets)).toBeGreaterThan(
      routeClearance(from, currentPath, bullets)
    )
    expect(scoreRoute(from, candidate, bullets)).toBeGreaterThan(
      scoreRoute(from, currentPath, bullets)
    )

    const throttled = replanTransit(
      from,
      currentPath,
      2,
      bullets,
      t0 + 50,
      first.nextCheckMs,
      first.nextDangerReplanMs
    )
    expect(throttled.replanned).toBe(false)
    expect(throttled.path).toBe(currentPath)
    expect(throttled.nextDangerReplanMs).toBe(t0)

    const released = replanTransit(
      from,
      currentPath,
      2,
      bullets,
      t0 + REPLAN_DANGER_MIN_INTERVAL_MS,
      first.nextCheckMs,
      first.nextDangerReplanMs
    )
    expect(released.replanned).toBe(true)
    expect(released.path).toEqual(candidate)
    expect(released.nextDangerReplanMs).toBe(t0 + REPLAN_DANGER_MIN_INTERVAL_MS)
  })

  it('解けない危険が 2 秒続いても経路は往復せず、最初から最後まで同一のまま', () => {
    const bullets = m1Bullets()
    let lastCheckMs = 0
    let lastDangerReplanMs: number | null = null
    // 50ms 刻みで 2 秒分 (41 回) 呼び続ける
    for (let t = 0; t <= 2_000; t += 50) {
      const result = replanTransit(from, currentPath, 2, bullets, t, lastCheckMs, lastDangerReplanMs)
      expect(result.replanned).toBe(false)
      expect(result.path).toBe(currentPath)
      lastCheckMs = result.nextCheckMs
      lastDangerReplanMs = result.nextDangerReplanMs
    }
    // 危険時評価は最小間隔ごとに走り続けている (最終評価は t = 2000)
    expect(lastDangerReplanMs).toBe(2_000)
  })

  it('危険な直行経路は差し替え先が無いため 2 秒間同一のまま安定する (ポイント8)', () => {
    const goal5 = areaCenter(5)
    const direct = [goal5]
    const mid = { x: (from.x + goal5.x) / 2, y: (from.y + goal5.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    const first = replanTransit(from, direct, 5, bullets, 0, 0, null)
    expect(first.replanned).toBe(false)
    expect(first.path).toBe(direct)
    let lastCheckMs = first.nextCheckMs
    let lastDangerReplanMs = first.nextDangerReplanMs
    for (let t = 100; t <= 2_000; t += 100) {
      const result = replanTransit(from, direct, 5, bullets, t, lastCheckMs, lastDangerReplanMs)
      expect(result.replanned).toBe(false)
      expect(result.path).toBe(direct)
      lastCheckMs = result.nextCheckMs
      lastDangerReplanMs = result.nextDangerReplanMs
    }
  })
})

describe('pickTransitOffset (回帰 S2: 両点評価とヒステリシス)', () => {
  const pos = areaCenter(4)
  // 現在位置を水平に横切る移動弾: オフセットなしではクリアランス 0
  const crossing: DangerSource = { x: pos.x - 200, y: pos.y, vx: 300, vy: 0 }

  it('(a) 最良オフセットが入れ替わっても改善がヒステリシス以下なら前回オフセットを維持する', () => {
    const snap1 = [crossing]
    const off1 = pickTransitOffset(pos, snap1)
    expect(off1).toEqual({ x: 0, y: -56 })

    // スナップショット 2: 前回の回避先 (0, -56) の近くに静止弾が増え、
    // 素の最良は反対側 (0, +56) に入れ替わるが、クリアランス改善は
    // 56 - 50 = 6px でヒステリシス (12) 以下
    const snap2: DangerSource[] = [...snap1, still(pos.x + 50, pos.y - 56)]
    const rawBest = pickTransitOffset(pos, snap2)
    expect(rawBest).toEqual({ x: 0, y: 56 })
    const clearPrev = trajectoryClearance(pos.x + off1.x, pos.y + off1.y, snap2, 0.8)
    const clearBest = trajectoryClearance(pos.x + rawBest.x, pos.y + rawBest.y, snap2, 0.8)
    expect(clearBest - clearPrev).toBeGreaterThan(0)
    expect(clearBest - clearPrev).toBeLessThanOrEqual(TRANSIT_OFFSET_HYSTERESIS)

    expect(pickTransitOffset(pos, snap2, undefined, off1)).toEqual(off1)
  })

  it('(b) ヒステリシスを大きく超える安全なオフセットがあれば切り替える', () => {
    const prev = pickTransitOffset(pos, [crossing])
    expect(prev).toEqual({ x: 0, y: -56 })
    // 前回の回避先のすぐ近く (20px) に静止弾: 維持側のクリアランスは
    // 20px まで落ち、反対側 (56px) との差はヒステリシスを大きく超える
    const snap: DangerSource[] = [crossing, still(pos.x, pos.y - 36)]
    expect(trajectoryClearance(pos.x + prev.x, pos.y + prev.y, snap, 0.8)).toBeCloseTo(20)
    const switched = pickTransitOffset(pos, snap, undefined, prev)
    expect(switched).toEqual({ x: 0, y: 56 })
    expect(trajectoryClearance(pos.x + switched.x, pos.y + switched.y, snap, 0.8)).toBeCloseTo(56)
  })

  it('(c) ウェイポイントだけが脅かされる配置では非ゼロを返し、ウェイポイント無しでは 0 を返す', () => {
    const waypoint = { x: pos.x + 150, y: pos.y }
    const bullets = [still(waypoint.x, waypoint.y)]
    // 前提: 現在位置は脅威圏外 (150px >= 96px)、ウェイポイントは弾の真上
    expect(trajectoryClearance(pos.x, pos.y, bullets, 0.8)).toBeGreaterThanOrEqual(
      TRANSIT_THREAT_CLEARANCE_PX
    )
    expect(trajectoryClearance(waypoint.x, waypoint.y, bullets, 0.8)).toBe(0)
    // 旧仕様 (現在位置のみ評価) では 0 になる配置
    expect(pickTransitOffset(pos, bullets)).toEqual({ x: 0, y: 0 })
    // 両点評価ではウェイポイント側のクリアランスが増えるオフセットを選ぶ
    const off = pickTransitOffset(pos, bullets, waypoint)
    expect(off).not.toEqual({ x: 0, y: 0 })
    expect(
      trajectoryClearance(waypoint.x + off.x, waypoint.y + off.y, bullets, 0.8)
    ).toBeGreaterThan(trajectoryClearance(waypoint.x, waypoint.y, bullets, 0.8))
    expect(Math.abs(off.x)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
    expect(Math.abs(off.y)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
  })

  it('(d) 新シグネチャでも従来挙動が保たれる: 弾なし・遠方では prevOffset があっても 0', () => {
    const waypoint = { x: pos.x + 150, y: pos.y }
    const prev = { x: 28, y: -28 }
    expect(pickTransitOffset(pos, [], waypoint, prev)).toEqual({ x: 0, y: 0 })
    // 現在位置・ウェイポイントの両方から 96px 以上遠い弾では脅威なし
    const far = [still(pos.x, pos.y - 200)]
    expect(trajectoryClearance(pos.x, pos.y, far, 0.8)).toBeGreaterThanOrEqual(
      TRANSIT_THREAT_CLEARANCE_PX
    )
    expect(trajectoryClearance(waypoint.x, waypoint.y, far, 0.8)).toBeGreaterThanOrEqual(
      TRANSIT_THREAT_CLEARANCE_PX
    )
    expect(pickTransitOffset(pos, far, waypoint, prev)).toEqual({ x: 0, y: 0 })
  })

  it('(d) ウェイポイントと prevOffset を渡してもオフセットは ±56px 以内に収まる', () => {
    const waypoint = areaCenter(5)
    const prev = { x: 28, y: 0 }
    const ring: DangerSource[] = []
    for (let deg = 0; deg < 360; deg += 45) {
      const rad = (deg * Math.PI) / 180
      ring.push(still(pos.x + Math.cos(rad) * 40, pos.y + Math.sin(rad) * 40))
    }
    const off = pickTransitOffset(pos, ring, waypoint, prev)
    expect(Math.abs(off.x)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
    expect(Math.abs(off.y)).toBeLessThanOrEqual(TRANSIT_OFFSET_MAX_PX)
  })
})

describe('effectiveTransitOffset (回帰 S3: 72px カットオフ)', () => {
  const offset = { x: 28, y: -56 }

  it('閾値より遠ければオフセットをそのまま返す (同一参照)', () => {
    expect(effectiveTransitOffset(offset, TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX + 1)).toBe(offset)
    expect(effectiveTransitOffset(offset, 500)).toBe(offset)
  })

  it('ちょうど閾値 (72px) ではオフセットを付けない (境界: 超過時のみ有効)', () => {
    expect(effectiveTransitOffset(offset, TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX)).toEqual({
      x: 0,
      y: 0,
    })
  })

  it('閾値未満・ゼロ・負の距離ではオフセットを付けない', () => {
    for (const dist of [TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX - 1, 1, 0, -10]) {
      expect(effectiveTransitOffset(offset, dist)).toEqual({ x: 0, y: 0 })
    }
  })
})

describe('transitWeaveOffset (蛇行: #25)', () => {
  const FAR = 500 // フェードが効かない十分な残距離

  it('TC-W1: 方向ベクトルが (0,0) ならオフセットは (0,0)', () => {
    expect(transitWeaveOffset(0, 0, 115, FAR)).toEqual({ x: 0, y: 0 })
    expect(transitWeaveOffset(0, 0, 0, FAR)).toEqual({ x: 0, y: 0 })
  })

  it('TC-W2: 残距離が 0 以下ならオフセットは (0,0)', () => {
    expect(transitWeaveOffset(1, 0, 115, 0)).toEqual({ x: 0, y: 0 })
    expect(transitWeaveOffset(1, 0, 115, -1)).toEqual({ x: 0, y: 0 })
    expect(transitWeaveOffset(0.6, 0.8, 345, -100)).toEqual({ x: 0, y: 0 })
  })

  it('TC-W3: 残距離 1px では微小だが 0 でないオフセットになる (フェード下限側)', () => {
    const off = transitWeaveOffset(1, 0, WEAVE_PERIOD_MS / 4, 1)
    const mag = Math.hypot(off.x, off.y)
    expect(mag).toBeGreaterThan(0)
    expect(mag).toBeCloseTo(WEAVE_AMPLITUDE_PX / WEAVE_FADE_DISTANCE_PX, 10)
    expect(mag).toBeLessThan(0.2)
  })

  it('TC-W4: フェード境界 139/140/141px — 139 のみ線形減衰し、140・141 は全振幅', () => {
    const t = WEAVE_PERIOD_MS / 4 // sin = 1 (最大振幅の位相)
    const magAt = (dist: number) => Math.hypot(...Object.values(transitWeaveOffset(1, 0, t, dist)))
    expect(magAt(WEAVE_FADE_DISTANCE_PX - 1)).toBeCloseTo(
      WEAVE_AMPLITUDE_PX * ((WEAVE_FADE_DISTANCE_PX - 1) / WEAVE_FADE_DISTANCE_PX),
      10,
    )
    expect(magAt(WEAVE_FADE_DISTANCE_PX - 1)).toBeLessThan(WEAVE_AMPLITUDE_PX)
    expect(magAt(WEAVE_FADE_DISTANCE_PX)).toBeCloseTo(WEAVE_AMPLITUDE_PX, 10)
    expect(magAt(WEAVE_FADE_DISTANCE_PX + 1)).toBeCloseTo(WEAVE_AMPLITUDE_PX, 10)
  })

  it('TC-W5: オフセットは進行方向と直交する (複数方向で内積 = 0)', () => {
    const dirs: Array<[number, number]> = [
      [1, 0],
      [0, 1],
      [1, 1],
      [3, 4],
      [-2, 1],
      [0.3, -0.7],
    ]
    for (const [dx, dy] of dirs) {
      for (const t of [37, 115, 200, 345]) {
        const off = transitWeaveOffset(dx, dy, t, FAR)
        expect(off.x * dx + off.y * dy).toBeCloseTo(0, 9)
      }
    }
  })

  it('TC-W6: 時刻・方向・残距離を掃引しても |offset| は振幅 18px を超えない', () => {
    const dirs: Array<[number, number]> = [
      [1, 0],
      [0, -1],
      [1, 1],
      [-3, 4],
    ]
    for (const [dx, dy] of dirs) {
      for (const dist of [1, 70, 139, 140, 500]) {
        for (let t = 0; t <= WEAVE_PERIOD_MS * 2; t += 7) {
          const off = transitWeaveOffset(dx, dy, t, dist)
          expect(Math.hypot(off.x, off.y)).toBeLessThanOrEqual(WEAVE_AMPLITUDE_PX + 1e-9)
        }
      }
    }
  })

  it('TC-W7: 位相 — t=115 で最大、t=230 で 0、t=345 で逆向き最大', () => {
    // 進行方向 (1,0) の右手側が正: オフセットは +y に出る
    const quarter = transitWeaveOffset(1, 0, WEAVE_PERIOD_MS / 4, FAR)
    expect(quarter.x).toBeCloseTo(0, 10)
    expect(quarter.y).toBeCloseTo(WEAVE_AMPLITUDE_PX, 10)

    const half = transitWeaveOffset(1, 0, WEAVE_PERIOD_MS / 2, FAR)
    expect(half.x).toBeCloseTo(0, 9)
    expect(half.y).toBeCloseTo(0, 9)

    const threeQuarter = transitWeaveOffset(1, 0, (WEAVE_PERIOD_MS * 3) / 4, FAR)
    expect(threeQuarter.x).toBeCloseTo(0, 10)
    expect(threeQuarter.y).toBeCloseTo(-WEAVE_AMPLITUDE_PX, 10)
  })

  it('TC-W8: 周期性 — offset(t) = offset(t + 460ms)', () => {
    for (const t of [0, 37, 115, 230, 345, 459]) {
      const a = transitWeaveOffset(0.6, 0.8, t, FAR)
      const b = transitWeaveOffset(0.6, 0.8, t + WEAVE_PERIOD_MS, FAR)
      expect(b.x).toBeCloseTo(a.x, 9)
      expect(b.y).toBeCloseTo(a.y, 9)
    }
  })

  it('TC-W10: 非単位ベクトル (3,4) と単位ベクトル (0.6,0.8) で同一結果 (方向のみに依存)', () => {
    for (const t of [0, 115, 200, 345]) {
      const scaled = transitWeaveOffset(3, 4, t, FAR)
      const unit = transitWeaveOffset(0.6, 0.8, t, FAR)
      expect(scaled.x).toBeCloseTo(unit.x, 10)
      expect(scaled.y).toBeCloseTo(unit.y, 10)
    }
  })

  // 特性記録テスト (合否の本筋ではない): 現実装は NaN を検証せず素通しする。
  // 呼び出し側 (GameScene) は実座標ベースの有限な方向しか渡さない前提であり、
  // この挙動を「仕様」として固定するものではない。将来 NaN ガードが入れば
  // このテストは意図的に書き換えること
  it('TC-W9 [特性記録]: transitWeaveOffset は NaN 入力を素通しして NaN を返す (現実装の記録)', () => {
    const off = transitWeaveOffset(Number.NaN, 0, 115, FAR)
    expect(Number.isNaN(off.x)).toBe(true)
    expect(Number.isNaN(off.y)).toBe(true)
  })

  it('TC-W9 [特性記録]: hoverSwayOffset は NaN 時刻を素通しして NaN を返す (現実装の記録)', () => {
    const off = hoverSwayOffset(Number.NaN)
    expect(Number.isNaN(off.x)).toBe(true)
    expect(Number.isNaN(off.y)).toBe(true)
  })
})

describe('hoverSwayOffset (待機揺れ: #25)', () => {
  it('TC-Hv1: t=0 では (0,0)', () => {
    expect(hoverSwayOffset(0)).toEqual({ x: 0, y: 0 })
  })

  it('TC-Hv2: t=975 で x が最大 +3、t=675 で y が最大 +2.5 (前後 1ms はそれ未満)', () => {
    expect(HOVER_SWAY_X_PERIOD_MS / 4).toBe(975)
    expect(HOVER_SWAY_Y_PERIOD_MS / 4).toBe(675)
    expect(hoverSwayOffset(975).x).toBeCloseTo(HOVER_SWAY_X_PX, 10)
    expect(hoverSwayOffset(974).x).toBeLessThan(HOVER_SWAY_X_PX)
    expect(hoverSwayOffset(976).x).toBeLessThan(HOVER_SWAY_X_PX)
    expect(hoverSwayOffset(675).y).toBeCloseTo(HOVER_SWAY_Y_PX, 10)
    expect(hoverSwayOffset(674).y).toBeLessThan(HOVER_SWAY_Y_PX)
    expect(hoverSwayOffset(676).y).toBeLessThan(HOVER_SWAY_Y_PX)
  })

  it('TC-Hv3: 時刻を掃引しても |x| <= 3 かつ |y| <= 2.5', () => {
    for (let t = 0; t <= 30_000; t += 37) {
      const off = hoverSwayOffset(t)
      expect(Math.abs(off.x)).toBeLessThanOrEqual(HOVER_SWAY_X_PX + 1e-9)
      expect(Math.abs(off.y)).toBeLessThanOrEqual(HOVER_SWAY_Y_PX + 1e-9)
    }
  })
})

describe('evaluateLongMoveBonus (長距離移動ボーナス: #25 ポイント7)', () => {
  it('赤エリアからチェビシェフ距離 2 以上の移動は到達時に +30', () => {
    expect(LONG_MOVE_BONUS).toBe(30)
    expect(evaluateLongMoveBonus(0, 8, true)).toBe(LONG_MOVE_BONUS) // 角→対角
    expect(evaluateLongMoveBonus(4, 0, true)).toBe(0) // 中央→角は距離 1 (対照)
    expect(evaluateLongMoveBonus(6, 2, true)).toBe(LONG_MOVE_BONUS) // 角→対角 (逆向き)
  })

  it('隣接移動 (チェビシェフ距離 1) では付かない — 斜め 1 マスも含む', () => {
    for (const to of [1, 3, 5, 7]) {
      expect(evaluateLongMoveBonus(4, to, true)).toBe(0) // 上下左右
    }
    for (const to of [0, 2, 6, 8]) {
      expect(evaluateLongMoveBonus(4, to, true)).toBe(0) // 斜め 1 マス
    }
    expect(evaluateLongMoveBonus(4, 4, true)).toBe(0) // 移動なし
  })

  it('出発エリアが安全なら、どれだけ遠くても付かない', () => {
    expect(evaluateLongMoveBonus(0, 8, false)).toBe(0)
    expect(evaluateLongMoveBonus(0, 2, false)).toBe(0)
    expect(evaluateLongMoveBonus(0, 6, false)).toBe(0)
  })

  it('境界: チェビシェフ距離 1/2 の境目 (真横 2 マス・斜め 2 マス・縦 2 マス)', () => {
    expect(LONG_MOVE_MIN_CHEBYSHEV).toBe(2)
    expect(areaChebyshevDistance(0, 2)).toBe(2)
    expect(evaluateLongMoveBonus(0, 2, true)).toBe(LONG_MOVE_BONUS) // 真横 2 マス
    expect(areaChebyshevDistance(0, 8)).toBe(2)
    expect(evaluateLongMoveBonus(0, 8, true)).toBe(LONG_MOVE_BONUS) // 斜め 2 マス
    expect(areaChebyshevDistance(0, 6)).toBe(2)
    expect(evaluateLongMoveBonus(0, 6, true)).toBe(LONG_MOVE_BONUS) // 縦 2 マス
    expect(areaChebyshevDistance(0, 1)).toBe(1)
    expect(evaluateLongMoveBonus(0, 1, true)).toBe(0) // 真横 1 マス
    expect(areaChebyshevDistance(0, 4)).toBe(1)
    expect(evaluateLongMoveBonus(0, 4, true)).toBe(0) // 斜め 1 マス
    expect(areaChebyshevDistance(0, 3)).toBe(1)
    expect(evaluateLongMoveBonus(0, 3, true)).toBe(0) // 縦 1 マス
  })

  it('安全地帯同士の長距離往復を繰り返し評価しても一度も付かない (純粋関数レベルの稼ぎ対策)', () => {
    // 到達前・引き返しでの非付与は GameScene 側の pending 管理の責務であり
    // 統合レイヤーの観点 (本テストの対象外)。ここでは「出発が安全な評価は
    // 何度繰り返しても 0」という純粋関数側の前提だけを固定する
    for (let i = 0; i < 10; i++) {
      expect(evaluateLongMoveBonus(0, 8, false)).toBe(0)
      expect(evaluateLongMoveBonus(8, 0, false)).toBe(0)
    }
  })
})

describe('planPath (直行経路: #25 ポイント8)', () => {
  /** 経路ポリラインの全長 */
  const routeLength = (from: { x: number; y: number }, route: Array<{ x: number; y: number }>) => {
    let len = 0
    let prev = from
    for (const p of route) {
      len += Math.hypot(p.x - prev.x, p.y - prev.y)
      prev = p
    }
    return len
  }
  /** ポリラインを密にサンプルした点列 */
  const sampleRoute = (from: { x: number; y: number }, route: Array<{ x: number; y: number }>) => {
    const points: Array<{ x: number; y: number }> = []
    let prev = from
    for (const p of route) {
      const segLen = Math.hypot(p.x - prev.x, p.y - prev.y)
      const steps = Math.max(1, Math.ceil(segLen / 2))
      for (let i = 1; i <= steps; i++) {
        points.push({ x: prev.x + ((p.x - prev.x) * i) / steps, y: prev.y + ((p.y - prev.y) * i) / steps })
      }
      prev = p
    }
    return points
  }

  it('角→対角の斜め移動で、経路は目的地中心のみで中間セルの中心をウェイポイントにしない', () => {
    const from = areaCenter(0)
    const route = planPath(from, 8, [])
    expect(route).toEqual([areaCenter(8)])
    const intermediateCenters = [1, 2, 3, 4, 5, 6, 7].map(i => areaCenter(i))
    for (const wp of route.slice(0, -1)) {
      for (const c of intermediateCenters) {
        expect(wp).not.toEqual(c)
      }
    }
  })

  it('辺中央→斜め中央の移動でも、経路サンプルが中間セルの中心を通過しない', () => {
    const cases: Array<[number, number]> = [
      [0, 5], // 左上 → 中段右 (斜め)
      [7, 2], // 下段中央 → 上段右 (斜め)
      [1, 8], // 上段中央 → 下段右 (斜め)
    ]
    for (const [fromIdx, toIdx] of cases) {
      const from = areaCenter(fromIdx)
      const route = planPath(from, toIdx, [])
      expect(route).toEqual([areaCenter(toIdx)])
      const samples = sampleRoute(from, route)
      for (let i = 0; i < 9; i++) {
        if (i === fromIdx || i === toIdx) continue
        const c = areaCenter(i)
        const minDist = Math.min(...samples.map(p => Math.hypot(p.x - c.x, p.y - c.y)))
        expect(minDist).toBeGreaterThan(40)
      }
    }
  })

  it('経路サンプルは出発→目的地の直線回廊上に留まる (迂回による逸脱ゼロ)', () => {
    const cases: Array<[number, number]> = [
      [0, 8],
      [6, 2],
      [3, 5],
      [0, 5],
    ]
    for (const [fromIdx, toIdx] of cases) {
      const from = areaCenter(fromIdx)
      const goal = areaCenter(toIdx)
      const route = planPath(from, toIdx, [])
      const dx = goal.x - from.x
      const dy = goal.y - from.y
      const len = Math.hypot(dx, dy)
      for (const p of sampleRoute(from, route)) {
        // 直線からの垂直距離 (蛇行・マイクロ回避は GameScene 側の描画/追跡点
        // オフセットであり、経路そのものには含まれない)
        const perp = Math.abs((p.x - from.x) * dy - (p.y - from.y) * dx) / len
        expect(perp).toBeLessThan(1e-9)
      }
    }
  })

  it('到達所要時間の見積り: 経路長は直線距離と一致し、L 字迂回より短い (速度 560px/s 帯域)', () => {
    // GameScene の CROW_MOVE_SPEED = 560px/s 前提の見積り (純粋関数レベル)。
    // 経路長 = 直線距離であること自体が「他の移動と同帯域」の根拠になる
    const CROW_MOVE_SPEED_PX_S = 560
    for (const [fromIdx, toIdx] of [
      [0, 8],
      [0, 2],
      [6, 8],
      [0, 6],
    ] as Array<[number, number]>) {
      const from = areaCenter(fromIdx)
      const goal = areaCenter(toIdx)
      const route = planPath(from, toIdx, [])
      const straight = Math.hypot(goal.x - from.x, goal.y - from.y)
      expect(routeLength(from, route)).toBeCloseTo(straight, 9)
      const estimateMs = (routeLength(from, route) / CROW_MOVE_SPEED_PX_S) * 1000
      expect(estimateMs).toBeCloseTo((straight / CROW_MOVE_SPEED_PX_S) * 1000, 6)
      // L 字経路 (横→縦) だった場合の見積りより短い
      const lShape = Math.abs(goal.x - from.x) + Math.abs(goal.y - from.y)
      if (goal.x !== from.x && goal.y !== from.y) {
        expect(routeLength(from, route)).toBeLessThan(lShape)
      }
    }
  })
})

describe('beginPendingLongMove (長距離移動の保留状態の開始: #25 ポイント7)', () => {
  /** 指定エリアだけに危険度を持たせた 9 エリア分のスコア */
  const scoresWith = (index: number, value: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[index] = value
    return scores
  }

  it('(b) 移動中でなければ物理エリアが起点になり、赤ければ originDangerous = true', () => {
    const pending = beginPendingLongMove(null, false, 4, 8, scoresWith(4, DANGER_THRESHOLD + 1))
    expect(pending).toEqual({ fromArea: 4, toArea: 8, originDangerous: true })
  })

  it('(b) 物理エリアが赤でなければ originDangerous = false', () => {
    const pending = beginPendingLongMove(null, false, 4, 8, scoresWith(4, 0))
    expect(pending).toEqual({ fromArea: 4, toArea: 8, originDangerous: false })
  })

  it('(b) 危険度の境界: ちょうど DANGER_THRESHOLD で赤、直下では赤でない', () => {
    expect(beginPendingLongMove(null, false, 0, 8, scoresWith(0, DANGER_THRESHOLD)).originDangerous).toBe(true)
    expect(
      beginPendingLongMove(null, false, 0, 8, scoresWith(0, DANGER_THRESHOLD - 0.01)).originDangerous,
    ).toBe(false)
  })

  it('(b) 移動中でなく current が残っていても、起点は物理エリアから取り直す', () => {
    const current: PendingLongMove = { fromArea: 0, toArea: 2, originDangerous: true }
    const pending = beginPendingLongMove(current, false, 6, 8, scoresWith(6, 0))
    expect(pending).toEqual({ fromArea: 6, toArea: 8, originDangerous: false })
  })

  it('(a) 移動中の再選択では起点と originDangerous を引き継ぎ、目的地だけ差し替える', () => {
    const current: PendingLongMove = { fromArea: 0, toArea: 8, originDangerous: true }
    // 物理エリア (通過中セル) は赤でなくても、継承した originDangerous は変わらない
    const pending = beginPendingLongMove(current, true, 4, 6, scoresWith(4, 0))
    expect(pending).toEqual({ fromArea: 0, toArea: 6, originDangerous: true })
  })

  it('(a) 再選択を繰り返しても起点は最初の移動のまま維持される', () => {
    const first = beginPendingLongMove(null, false, 0, 8, scoresWith(0, DANGER_THRESHOLD + 1))
    const second = beginPendingLongMove(first, true, 4, 6, scoresWith(4, 0))
    const third = beginPendingLongMove(second, true, 7, 2, scoresWith(7, 0))
    expect(third).toEqual({ fromArea: 0, toArea: 2, originDangerous: true })
  })

  it('(c) 移動中でも current が null なら物理エリアにフォールバックする', () => {
    const pending = beginPendingLongMove(null, true, 3, 8, scoresWith(3, DANGER_THRESHOLD + 1))
    expect(pending).toEqual({ fromArea: 3, toArea: 8, originDangerous: true })
  })

  it('dangerScores が空なら ?? 0 フォールバックで originDangerous = false', () => {
    const pending = beginPendingLongMove(null, false, 4, 8, [])
    expect(pending).toEqual({ fromArea: 4, toArea: 8, originDangerous: false })
  })

  it('dangerScores が短く物理エリアの要素が無くても ?? 0 フォールバックで false', () => {
    const pending = beginPendingLongMove(null, false, 8, 0, [DANGER_THRESHOLD + 1])
    expect(pending).toEqual({ fromArea: 8, toArea: 0, originDangerous: false })
  })
})

describe('evaluateLongMoveArrival (到達時の長距離移動ボーナス評価: #25 ポイント7)', () => {
  it('目的地に到達し、出発が赤で距離 2 以上なら +30', () => {
    const pending: PendingLongMove = { fromArea: 0, toArea: 8, originDangerous: true }
    expect(evaluateLongMoveArrival(pending, 8)).toBe(LONG_MOVE_BONUS)
  })

  it('目的地と違うエリアに居れば、条件を満たす保留でも 0', () => {
    const pending: PendingLongMove = { fromArea: 0, toArea: 8, originDangerous: true }
    expect(evaluateLongMoveArrival(pending, 7)).toBe(0)
    expect(evaluateLongMoveArrival(pending, 0)).toBe(0)
  })

  it('出発が安全だった移動は、到達しても 0', () => {
    const pending: PendingLongMove = { fromArea: 0, toArea: 8, originDangerous: false }
    expect(evaluateLongMoveArrival(pending, 8)).toBe(0)
  })

  it('距離 1 の移動は、出発が赤で到達しても 0', () => {
    const pending: PendingLongMove = { fromArea: 4, toArea: 5, originDangerous: true }
    expect(evaluateLongMoveArrival(pending, 5)).toBe(0)
  })

  it('境界: チェビシェフ距離ちょうど 2 なら横・縦・斜め・逆向きの全方向で +30', () => {
    const pairs: Array<[number, number]> = [
      [0, 2], // 横 2
      [0, 6], // 縦 2
      [0, 8], // 斜め 2
      [8, 0], // 斜め 2 (逆向き)
      [2, 0], // 横 2 (逆向き)
      [6, 0], // 縦 2 (逆向き)
    ]
    for (const [fromArea, toArea] of pairs) {
      const pending: PendingLongMove = { fromArea, toArea, originDangerous: true }
      expect(evaluateLongMoveArrival(pending, toArea)).toBe(LONG_MOVE_BONUS)
    }
  })
})
