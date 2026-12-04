import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import {
  effectiveTransitOffset,
  pickMicroOffset,
  pickTransitOffset,
  planPath,
  replanTransit,
  routeClearance,
  scoreRoute,
  REPLAN_DANGER_CLEARANCE_PX,
  REPLAN_DANGER_MIN_INTERVAL_MS,
  REPLAN_INTERVAL_MS,
  REPLAN_SCORE_MARGIN,
  TRANSIT_OFFSET_HYSTERESIS,
  TRANSIT_OFFSET_MAX_PX,
  TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX,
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

  it('危険な現在経路に対して明確に良い候補があれば即座に採用する (肯定ケース)', () => {
    const goal5 = areaCenter(5)
    const direct = [goal5]
    const mid = { x: (from.x + goal5.x) / 2, y: (from.y + goal5.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    expect(routeClearance(from, direct, bullets)).toBeLessThan(REPLAN_DANGER_CLEARANCE_PX)
    const candidate = planPath(from, 5, bullets)
    expect(routeClearance(from, candidate, bullets)).toBeGreaterThan(
      routeClearance(from, direct, bullets)
    )
    expect(scoreRoute(from, candidate, bullets)).toBeGreaterThan(scoreRoute(from, direct, bullets))

    const lastCheckMs = 4_000
    const nowMs = lastCheckMs + 10
    const result = replanTransit(from, direct, 5, bullets, nowMs, lastCheckMs, null)
    expect(result.replanned).toBe(true)
    expect(result.path).toEqual(candidate)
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

  it('一度差し替えた経路は、その後 2 秒間同一のまま安定する', () => {
    const goal5 = areaCenter(5)
    const direct = [goal5]
    const mid = { x: (from.x + goal5.x) / 2, y: (from.y + goal5.y) / 2 }
    const bullets = [still(mid.x, mid.y)]
    const first = replanTransit(from, direct, 5, bullets, 0, 0, null)
    expect(first.replanned).toBe(true)
    const adopted = first.path
    // 差し替え後の経路は安全域にある (危険時再計画の対象に戻らない)
    expect(routeClearance(from, adopted, bullets)).toBeGreaterThanOrEqual(
      REPLAN_DANGER_CLEARANCE_PX
    )
    let lastCheckMs = first.nextCheckMs
    let lastDangerReplanMs = first.nextDangerReplanMs
    for (let t = 100; t <= 2_000; t += 100) {
      const result = replanTransit(from, adopted, 5, bullets, t, lastCheckMs, lastDangerReplanMs)
      expect(result.replanned).toBe(false)
      expect(result.path).toBe(adopted)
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
