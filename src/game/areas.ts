import type { Vec2 } from '../types/GameState'
import { getActiveLayout, type Layout } from './layout'

/**
 * 9 分割エリア (3×3) の幾何と入力マッピング。
 *
 * エリア番号はプレイヤー視点の表示番号 1..9 で持ち、並びはテンキー準拠:
 *   7 8 9   (上段)
 *   4 5 6   (中段)
 *   1 2 3   (下段)
 * 内部 index は row-major (0 = 左上) で、表示番号とは分けて扱う。
 *
 * 幾何はアクティブなレイアウト (#28 の layout.ts) のプレイエリアを
 * 3×3 等分して導く。関数は Layout を引数で受け取れる (省略時は
 * アクティブなレイアウト) ため、横向き・縦向きどちらの幾何でも
 * 同じ関数で扱える。
 */

export const AREA_COLS = 3
export const AREA_ROWS = 3
export const AREA_COUNT = AREA_COLS * AREA_ROWS

export type AreaRect = { x: number; y: number; width: number; height: number }

export const areaWidth = (layout: Layout = getActiveLayout()): number =>
  (layout.playArea.right - layout.playArea.left) / AREA_COLS
export const areaHeight = (layout: Layout = getActiveLayout()): number =>
  (layout.playArea.bottom - layout.playArea.top) / AREA_ROWS

/**
 * index (0=左上, row-major) → 矩形。範囲外の index は 0..8 にクランプする (全域関数)。
 * 非有限値 (NaN / ±Infinity) は index 0 として扱い、NaN の矩形を返さない
 */
export function areaRect(index: number, layout: Layout = getActiveLayout()): AreaRect {
  const safeIndex = Number.isFinite(index) ? index : 0
  const clamped = Math.min(AREA_COUNT - 1, Math.max(0, Math.trunc(safeIndex)))
  const col = clamped % AREA_COLS
  const row = Math.floor(clamped / AREA_COLS)
  return {
    x: layout.playArea.left + col * areaWidth(layout),
    y: layout.playArea.top + row * areaHeight(layout),
    width: areaWidth(layout),
    height: areaHeight(layout),
  }
}

/** index → 中心座標 */
export function areaCenter(index: number, layout: Layout = getActiveLayout()): { x: number; y: number } {
  const rect = areaRect(index, layout)
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

/**
 * index → 表示番号 (テンキー配置: 上段 7 8 9 / 中段 4 5 6 / 下段 1 2 3)。
 * 非有限値 (NaN / ±Infinity) は index 0 として扱い、NaN を返さない
 */
export function areaNumber(index: number): number {
  const safeIndex = Number.isFinite(index) ? index : 0
  const col = safeIndex % AREA_COLS
  const row = Math.floor(safeIndex / AREA_COLS)
  return (AREA_ROWS - 1 - row) * AREA_COLS + col + 1
}

/**
 * 表示番号 (1..9) → index。範囲外の整数は 1..9 の循環として正規化する (全域関数)。
 * 非有限値 (NaN / ±Infinity) は表示番号 1 として扱い、NaN を返さない
 */
export function indexFromNumber(num: number): number {
  const safeNum = Number.isFinite(num) ? num : 1
  const normalized = (((Math.trunc(safeNum) - 1) % AREA_COUNT) + AREA_COUNT) % AREA_COUNT + 1
  const row = AREA_ROWS - 1 - Math.floor((normalized - 1) / AREA_COLS)
  const col = (normalized - 1) % AREA_COLS
  return row * AREA_COLS + col
}

/**
 * 座標 → エリア index (プレイエリア外は端にクランプ、全域関数)。
 * 非有限の x/y (NaN / ±Infinity) はプレイエリアの原点側 (left / top)
 * として扱い、兄弟関数 (areaRect 等) の「非有限→既定値」方針と同様に
 * 常に 0..8 の有効な index を返す (既定は左上 = index 0)
 */
export function areaFromPoint(x: number, y: number, layout: Layout = getActiveLayout()): number {
  const safeX = Number.isFinite(x) ? x : layout.playArea.left
  const safeY = Number.isFinite(y) ? y : layout.playArea.top
  const col = Math.min(
    AREA_COLS - 1,
    Math.max(0, Math.floor((safeX - layout.playArea.left) / areaWidth(layout))),
  )
  const row = Math.min(
    AREA_ROWS - 1,
    Math.max(0, Math.floor((safeY - layout.playArea.top) / areaHeight(layout))),
  )
  return row * AREA_COLS + col
}

/**
 * レイアウト切替時の点の再配置 (純粋関数、#28)。
 * from レイアウトでの所在エリア index とセル内相対位置 (0..1) を保った
 * まま、to レイアウトでの対応点へ移す。回転・リサイズでレイアウトが
 * 切り替わっても、プレイヤーが同じエリアの同じ相対位置に留まる。
 */
export function remapPointAcrossLayouts(point: Vec2, from: Layout, to: Layout): Vec2 {
  const index = areaFromPoint(point.x, point.y, from)
  const fromRect = areaRect(index, from)
  const toRect = areaRect(index, to)
  const relX = fromRect.width > 0 ? (point.x - fromRect.x) / fromRect.width : 0.5
  const relY = fromRect.height > 0 ? (point.y - fromRect.y) / fromRect.height : 0.5
  return {
    x: toRect.x + relX * toRect.width,
    y: toRect.y + relY * toRect.height,
  }
}

/**
 * キーボードのコード (Digit1..9 / Numpad1..9) → エリア index。
 * テンキーも通常の数字キーも、キーの数字 = 表示番号として扱う。
 */
export function areaIndexFromKeyCode(code: string): number | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  if (!match) return null
  return indexFromNumber(Number(match[1]))
}
