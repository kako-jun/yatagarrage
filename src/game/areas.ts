import { PLAY_AREA_BOTTOM, PLAY_AREA_LEFT, PLAY_AREA_RIGHT, PLAY_AREA_TOP } from '../types/GameState'

/**
 * 9 分割エリア (3×3) の幾何と入力マッピング。
 *
 * エリア番号はプレイヤー視点の表示番号 1..9 で持ち、並びはテンキー準拠:
 *   7 8 9   (上段)
 *   4 5 6   (中段)
 *   1 2 3   (下段)
 * 内部 index は row-major (0 = 左上) で、表示番号とは分けて扱う。
 */

export const AREA_COLS = 3
export const AREA_ROWS = 3
export const AREA_COUNT = AREA_COLS * AREA_ROWS

export type AreaRect = { x: number; y: number; width: number; height: number }

export const areaWidth = (): number => (PLAY_AREA_RIGHT - PLAY_AREA_LEFT) / AREA_COLS
export const areaHeight = (): number => (PLAY_AREA_BOTTOM - PLAY_AREA_TOP) / AREA_ROWS

/**
 * index (0=左上, row-major) → 矩形。範囲外の index は 0..8 にクランプする (全域関数)。
 * 非有限値 (NaN / ±Infinity) は index 0 として扱い、NaN の矩形を返さない
 */
export function areaRect(index: number): AreaRect {
  const safeIndex = Number.isFinite(index) ? index : 0
  const clamped = Math.min(AREA_COUNT - 1, Math.max(0, Math.trunc(safeIndex)))
  const col = clamped % AREA_COLS
  const row = Math.floor(clamped / AREA_COLS)
  return {
    x: PLAY_AREA_LEFT + col * areaWidth(),
    y: PLAY_AREA_TOP + row * areaHeight(),
    width: areaWidth(),
    height: areaHeight(),
  }
}

/** index → 中心座標 */
export function areaCenter(index: number): { x: number; y: number } {
  const rect = areaRect(index)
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

/** 座標 → エリア index (プレイエリア外は端にクランプ) */
export function areaFromPoint(x: number, y: number): number {
  const col = Math.min(
    AREA_COLS - 1,
    Math.max(0, Math.floor((x - PLAY_AREA_LEFT) / areaWidth())),
  )
  const row = Math.min(
    AREA_ROWS - 1,
    Math.max(0, Math.floor((y - PLAY_AREA_TOP) / areaHeight())),
  )
  return row * AREA_COLS + col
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
