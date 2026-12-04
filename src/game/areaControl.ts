import { areaCenter, areaRect } from './areas'
import { clamp } from './collision'
import { trajectoryClearance, type DangerSource } from './danger'
import type { Vec2 } from '../types/GameState'

/**
 * エリア選択に伴う経路計画とエリア内マイクロ回避の純粋関数群。
 *
 * GameScene に直書きされていた計算を、PixiJS / DOM / 時刻 / 乱数に
 * 依存しない形で切り出したもの (ハウスルール規律 3・4)。
 * 閾値・重みは切り出し前と同一で、挙動は変えていない。
 */

/** 弾道との最小距離が最大になる経路候補を選ぶ */
export function planPath(from: Vec2, targetIndex: number, bullets: DangerSource[]): Vec2[] {
  const goal = areaCenter(targetIndex)
  if (Math.hypot(goal.x - from.x, goal.y - from.y) < 4) return []
  const candidates: Vec2[][] = [
    [goal],
    [
      { x: goal.x, y: from.y },
      goal,
    ],
    [
      { x: from.x, y: goal.y },
      goal,
    ],
    [areaCenter(4), goal],
  ]
  let best: Vec2[] = candidates[0]
  let bestScore = Number.NEGATIVE_INFINITY
  for (const route of candidates) {
    let clearance = Number.POSITIVE_INFINITY
    let length = 0
    let prev = from
    for (const wp of route) {
      const segLen = Math.hypot(wp.x - prev.x, wp.y - prev.y)
      length += segLen
      const steps = Math.max(1, Math.floor(segLen / 24))
      for (let s = 0; s <= steps; s++) {
        const x = prev.x + ((wp.x - prev.x) * s) / steps
        const y = prev.y + ((wp.y - prev.y) * s) / steps
        const c = trajectoryClearance(x, y, bullets, 0.8)
        if (c < clearance) clearance = c
      }
      prev = wp
    }
    const score = Math.min(clearance, 220) - length * 0.05
    if (score > bestScore) {
      bestScore = score
      best = route
    }
  }
  return best
}

/**
 * エリア内マイクロ回避: エリア中心付近の候補点のうち、弾道から最も
 * 遠いオフセット (中心からの相対 px) を返す。
 */
export function pickMicroOffset(selectedArea: number, bullets: DangerSource[]): Vec2 {
  const rect = areaRect(selectedArea)
  const center = areaCenter(selectedArea)
  const inset = 40
  let best = { x: 0, y: 0 }
  let bestScore = Number.NEGATIVE_INFINITY
  for (const ox of [-64, -32, 0, 32, 64]) {
    for (const oy of [-52, -26, 0, 26, 52]) {
      const x = clamp(center.x + ox, rect.x + inset, rect.x + rect.width - inset)
      const y = clamp(center.y + oy, rect.y + inset, rect.y + rect.height - inset)
      const clearance = Math.min(trajectoryClearance(x, y, bullets, 0.7), 170)
      const score = clearance - Math.hypot(x - center.x, y - center.y) * 0.18
      if (score > bestScore) {
        bestScore = score
        best = { x: x - center.x, y: y - center.y }
      }
    }
  }
  return best
}
