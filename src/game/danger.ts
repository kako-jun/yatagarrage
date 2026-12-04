import { PLAY_AREA_BOTTOM, PLAY_AREA_LEFT, PLAY_AREA_RIGHT, PLAY_AREA_TOP } from '../types/GameState'
import { areaFromPoint, areaRect, AREA_COUNT } from './areas'

/**
 * FF14 風 AoE 予告のための危険度算出。
 *
 * 仕様 (notes/dev/yatagarrage.md「スマホ操作の再設計案」):
 * - エリアを危険にするために弾を撃つのではなく「実際に弾が来ているから赤くなる」
 * - 各エリアの弾の位置・数・接近度から危険度を判定し、閾値超えで赤予告
 *
 * スコア内訳 (弾 1 発ごと):
 * - エリア内に実在する弾: +1.0
 * - 0.35 / 0.7 / 1.0 秒後の予測位置がエリア内: +0.55 ずつ (接近度)
 * - エリア境界から 46px 以内に接近した弾: +0.35
 * 敵 (花火) 本体も「これから弾を撃つ源」として弱めに数える (+0.8 / 予測 +0.3)。
 */

export type DangerSource = { x: number; y: number; vx: number; vy: number }

export const DANGER_THRESHOLD = 2.2
export const WARNING_THRESHOLD = DANGER_THRESHOLD * 0.55
/** 赤エリアに居続けたら被弾になるまでの猶予 (ms) */
export const RED_GRACE_MS = 1000

const PROJECTION_TIMES_S = [0.35, 0.7, 1.0] as const
const PROXIMITY_PX = 46

function distanceToRect(x: number, y: number, index: number): number {
  const rect = areaRect(index)
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.width))
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

function addSource(scores: number[], src: DangerSource, insideW: number, projW: number): void {
  if (src.x < PLAY_AREA_LEFT - 80 || src.x > PLAY_AREA_RIGHT + 80) return
  if (src.y < PLAY_AREA_TOP - 80 || src.y > PLAY_AREA_BOTTOM + 80) return
  const home = areaFromPoint(src.x, src.y)
  scores[home] += insideW
  for (const t of PROJECTION_TIMES_S) {
    const px = src.x + src.vx * t
    const py = src.y + src.vy * t
    if (px < PLAY_AREA_LEFT || px > PLAY_AREA_RIGHT || py < PLAY_AREA_TOP || py > PLAY_AREA_BOTTOM) {
      continue
    }
    scores[areaFromPoint(px, py)] += projW
  }
  // 隣接エリアへの接近 (境界付近の弾は両側に弱く効く)
  for (let i = 0; i < AREA_COUNT; i++) {
    if (i === home) continue
    if (distanceToRect(src.x, src.y, i) <= PROXIMITY_PX) {
      scores[i] += 0.35
    }
  }
}

export function computeAreaDanger(bullets: DangerSource[], enemies: DangerSource[]): number[] {
  const scores = new Array<number>(AREA_COUNT).fill(0)
  for (const bullet of bullets) addSource(scores, bullet, 1.0, 0.55)
  for (const enemy of enemies) addSource(scores, enemy, 0.8, 0.3)
  return scores
}

export function isDangerous(score: number): boolean {
  return score >= DANGER_THRESHOLD
}

export function isWarning(score: number): boolean {
  return score >= WARNING_THRESHOLD && score < DANGER_THRESHOLD
}

/**
 * ある点の安全度 = 「今後 horizon 秒の弾道 (直線近似) との最小距離」。
 * 経路選択とエリア内マイクロ回避の両方で使う。
 */
export function trajectoryClearance(x: number, y: number, bullets: DangerSource[], horizonS = 0.8): number {
  let min = Number.POSITIVE_INFINITY
  for (const b of bullets) {
    // 点と弾道線分の距離 (t を [0, horizon] にクランプ)
    const dx = b.vx
    const dy = b.vy
    const lenSq = dx * dx + dy * dy
    let t = 0
    if (lenSq > 0) {
      t = ((x - b.x) * dx + (y - b.y) * dy) / lenSq
      t = Math.max(0, Math.min(horizonS, t))
    }
    const cx = b.x + dx * t
    const cy = b.y + dy * t
    const d = Math.hypot(x - cx, y - cy)
    if (d < min) min = d
  }
  return min
}
