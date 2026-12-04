import { areaCenter, areaRect } from './areas'
import { clamp } from './collision'
import { trajectoryClearance, type DangerSource } from './danger'
import type { Vec2 } from '../types/GameState'

/**
 * エリア選択に伴う経路計画、移動中の経路再計画・マイクロ回避、
 * エリア内マイクロ回避の純粋関数群。
 *
 * GameScene に直書きされていた計算を、PixiJS / DOM / 時刻 / 乱数に
 * 依存しない形で切り出したもの (ハウスルール規律 3・4)。
 * 時刻は引数で受け取る (replanTransit の nowMs / lastCheckMs)。
 */

/**
 * 経路の最小クリアランス (px): from から route の全ウェイポイントを
 * 24px 刻みでサンプルし、各点の弾道クリアランスの最小を取る。
 * 経路が空なら Infinity (脅威なし)。
 */
export function routeClearance(from: Vec2, route: Vec2[], bullets: DangerSource[]): number {
  let clearance = Number.POSITIVE_INFINITY
  let prev = from
  for (const wp of route) {
    const segLen = Math.hypot(wp.x - prev.x, wp.y - prev.y)
    const steps = Math.max(1, Math.floor(segLen / 24))
    for (let s = 0; s <= steps; s++) {
      const x = prev.x + ((wp.x - prev.x) * s) / steps
      const y = prev.y + ((wp.y - prev.y) * s) / steps
      const c = trajectoryClearance(x, y, bullets, 0.8)
      if (c < clearance) clearance = c
    }
    prev = wp
  }
  return clearance
}

/**
 * 経路のスコア: 最小クリアランス (220px で頭打ち) から総距離の
 * ペナルティを引いたもの。大きいほど安全で短い。
 * planPath の候補比較と、移動中の再計画の差し替え判定で共有する。
 */
export function scoreRoute(from: Vec2, route: Vec2[], bullets: DangerSource[]): number {
  let length = 0
  let prev = from
  for (const wp of route) {
    length += Math.hypot(wp.x - prev.x, wp.y - prev.y)
    prev = wp
  }
  return Math.min(routeClearance(from, route, bullets), 220) - length * 0.05
}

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
    const score = scoreRoute(from, route, bullets)
    if (score > bestScore) {
      bestScore = score
      best = route
    }
  }
  return best
}

/**
 * 移動中の経路再評価の間隔 (ms)。選択時のスナップショットだけで
 * 突っ切らないよう、移動中も現在の弾で経路を見直す。毎フレーム
 * planPath を回すと候補の微差で経路が震えるため、150ms に間引く
 * (危険検知だけは毎フレーム行う。下記 replanTransit 参照)。
 */
export const REPLAN_INTERVAL_MS = 150
/**
 * 残り経路の最小クリアランスがこの値 (px) を下回ったら「危険」とし、
 * 定期間隔を待たず即座に再計画する。自機半径 12px + 弾の見た目を
 * 考えると 48px を割る経路は弾の間近を掠める経路と言える。
 */
export const REPLAN_DANGER_CLEARANCE_PX = 48
/**
 * 定期再計画で経路を差し替えるために必要なスコア改善幅。
 * クリアランス換算で 24px 分より小さい改善では差し替えない
 * (微差での差し替えは進路の震えになるため)。
 */
export const REPLAN_SCORE_MARGIN = 24

export type TransitReplan = {
  /** 採用する残り経路。差し替えなければ currentPath そのもの */
  path: Vec2[]
  /** 経路を差し替えたか */
  replanned: boolean
  /**
   * 次回チェックの基準時刻 (ms)。評価を行った場合は nowMs、
   * 行わなかった場合は lastCheckMs のまま。呼び出し側はこれを保持し、
   * 次フレームの lastCheckMs として渡す
   */
  nextCheckMs: number
}

function routesEqual(a: Vec2[], b: Vec2[]): boolean {
  if (a.length !== b.length) return false
  return a.every((wp, i) => wp.x === b[i].x && wp.y === b[i].y)
}

/**
 * 移動中の経路再計画の判定 (純粋関数)。
 *
 * 選択時に一度だけ組んだ経路は、その後に出現・移動・重力で曲がった
 * 弾を一切反映しない。そこで移動中も現在の弾で残り経路を評価する:
 * - 残り経路のクリアランスが REPLAN_DANGER_CLEARANCE_PX 未満なら
 *   間隔を待たず即座に再計画し、新経路を無条件で採用する
 * - そうでなくても REPLAN_INTERVAL_MS ごとに再計画し、スコアが
 *   REPLAN_SCORE_MARGIN を超えて改善する場合だけ差し替える
 * 目標エリアは変えない (goal は常に targetIndex の中心)。
 */
export function replanTransit(
  pos: Vec2,
  currentPath: Vec2[],
  targetIndex: number,
  bullets: DangerSource[],
  nowMs: number,
  lastCheckMs: number,
): TransitReplan {
  if (currentPath.length === 0) {
    return { path: currentPath, replanned: false, nextCheckMs: lastCheckMs }
  }
  const dangerous = routeClearance(pos, currentPath, bullets) < REPLAN_DANGER_CLEARANCE_PX
  const due = nowMs - lastCheckMs >= REPLAN_INTERVAL_MS
  if (!dangerous && !due) {
    return { path: currentPath, replanned: false, nextCheckMs: lastCheckMs }
  }
  const candidate = planPath(pos, targetIndex, bullets)
  if (routesEqual(candidate, currentPath)) {
    return { path: currentPath, replanned: false, nextCheckMs: nowMs }
  }
  if (dangerous) {
    return { path: candidate, replanned: true, nextCheckMs: nowMs }
  }
  const improved =
    scoreRoute(pos, candidate, bullets) > scoreRoute(pos, currentPath, bullets) + REPLAN_SCORE_MARGIN
  return improved
    ? { path: candidate, replanned: true, nextCheckMs: nowMs }
    : { path: currentPath, replanned: false, nextCheckMs: nowMs }
}

/**
 * 現在位置のクリアランスがこの値 (px) 以上なら「脅威なし」として
 * 移動中オフセットは 0。弾道が 96px 以遠しか通らない状況でまで
 * 蛇行させないための線引き。
 */
export const TRANSIT_THREAT_CLEARANCE_PX = 96
/** 移動中マイクロ回避のオフセット上限 (px・各軸)。経路から大きく外れない範囲 */
export const TRANSIT_OFFSET_MAX_PX = 56

/**
 * 移動中のマイクロ回避: 追跡点へ付ける横オフセット (現在位置からの相対 px)。
 * pickMicroOffset と同じ流儀で、現在位置の周囲の候補格子 (各軸 ±56px)
 * のうち弾道クリアランスが最大になる点を選ぶ。脅威が無ければ 0 を返し、
 * 追跡は素直にウェイポイントへ向かう。オフセットは各軸 ±56px 以内に
 * 収まるため、プレイエリアのクランプと合わせても経路から大きく外れない。
 */
export function pickTransitOffset(pos: Vec2, bullets: DangerSource[]): Vec2 {
  if (bullets.length === 0) return { x: 0, y: 0 }
  if (trajectoryClearance(pos.x, pos.y, bullets, 0.8) >= TRANSIT_THREAT_CLEARANCE_PX) {
    return { x: 0, y: 0 }
  }
  let best = { x: 0, y: 0 }
  let bestScore = Number.NEGATIVE_INFINITY
  for (const ox of [-56, -28, 0, 28, 56]) {
    for (const oy of [-56, -28, 0, 28, 56]) {
      const clearance = Math.min(trajectoryClearance(pos.x + ox, pos.y + oy, bullets, 0.8), 170)
      const score = clearance - Math.hypot(ox, oy) * 0.18
      if (score > bestScore) {
        bestScore = score
        best = { x: ox, y: oy }
      }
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
