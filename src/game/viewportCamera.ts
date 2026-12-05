import { PLAY_AREA_CENTER_X, VIEW_HEIGHT, VIEW_WIDTH, type Vec2 } from '../types/GameState'
import { clamp } from './collision'

/**
 * 縦向きスマホ向けビューポートカメラ (#25 ポイント9) の純粋関数群。
 *
 * 採用方式: 縦向き (アスペクト比が 800:600 未満) では高さ基準フィット
 * (ステージ scale = 画面高 / 600) にし、横方向はクロップする。カメラは
 * カラスの x に指数減衰で滑らかに追従し (ジャンプなし)、全 9 セルは
 * カメラの移動に伴って順に画面内へ入り到達可能になる。縦方向は画面高と
 * ワールド高が一致するためパンは横のみ。
 * 横向きでは本モジュールを使わず、従来の fit-inside と完全同一に保つ。
 *
 * 座標変換の単一出所: 描画もタップも PixiJS のステージ変換 (scale +
 * position) ただ 1 つから導出される。Input は getLocalPosition で同じ
 * 変換の逆変換を受けるため、カメラがパンしてもタップ判定は自動で一致する。
 */

/** カメラパンの時定数 (ms)。指数減衰の追従で、急なジャンプを作らない */
export const CAMERA_PAN_TAU_MS = 180

/** 縦向き判定: ワールドのアスペクト (800:600) より画面が縦長か */
export function isPortraitViewport(availW: number, availH: number): boolean {
  return availH > 0 && availW / availH < VIEW_WIDTH / VIEW_HEIGHT
}

/** 高さ基準フィットのステージ scale */
export function portraitStageScale(availW: number, availH: number): number {
  void availW
  return availH / VIEW_HEIGHT
}

/** その scale で画面に映るワールド幅 (px) */
export function visibleWorldWidth(availW: number, scale: number): number {
  return scale > 0 ? availW / scale : VIEW_WIDTH
}

/** カメラ中心を「ワールド全体が画面端からはみ出し続けない」範囲へクランプ */
export function clampCameraCenterX(centerX: number, visibleW: number): number {
  if (visibleW >= VIEW_WIDTH) return PLAY_AREA_CENTER_X
  return clamp(centerX, visibleW / 2, VIEW_WIDTH - visibleW / 2)
}

/** カメラ中心の滑らかな追従 (指数減衰。dtMs に対して連続でジャンプしない) */
export function smoothCameraCenterX(
  prevCenterX: number,
  targetX: number,
  dtMs: number,
  visibleW: number,
): number {
  const target = clampCameraCenterX(targetX, visibleW)
  const k = 1 - Math.exp(-Math.max(0, dtMs) / CAMERA_PAN_TAU_MS)
  return clampCameraCenterX(prevCenterX + (target - prevCenterX) * k, visibleW)
}

/** カメラ中心からステージの x オフセット (px) を導く */
export function stageOffsetX(centerX: number, scale: number, availW: number): number {
  return availW / 2 - centerX * scale
}

/**
 * 被弾シネマティックへ渡す「実際に見えている窓」(純粋関数)。
 *
 * シネマティックのズーム (worldLayer 変換) はステージ変換の内側で合成
 * されるため、focus を寄せる先は画面全体の中心ではなく、ビューポート
 * カメラが実際に見せている窓の中心でなければならない。横向き
 * (camLeftX = null) では窓 = 画面全体であり、従来のシネマティック引数
 * (中心 (VIEW_WIDTH/2, VIEW_HEIGHT/2)・大きさ VIEW_WIDTH × VIEW_HEIGHT)
 * と完全一致する。縦向きでは窓は横クロップされた矩形で、左端が
 * camLeftX、幅は UI ローカル中心の 2 倍 (可視幅)、高さはワールド高
 * そのもの (縦はクロップしない)。
 *
 * 戻り値は hitPresentation.hitCinematicCamera の viewCenter / viewSize
 * 引数としてそのまま渡せる形で返す。
 */
export function cinematicViewFromViewport(
  camLeftX: number | null,
  localCenterX: number,
): { center: Vec2; size: Vec2 } {
  if (camLeftX === null) {
    return {
      center: { x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2 },
      size: { x: VIEW_WIDTH, y: VIEW_HEIGHT },
    }
  }
  const visibleW = localCenterX * 2
  return {
    center: { x: camLeftX + visibleW / 2, y: VIEW_HEIGHT / 2 },
    size: { x: visibleW, y: VIEW_HEIGHT },
  }
}

/**
 * カメラ中心 (ワールド座標) を UI 層のローカル座標での中心へ変換する。
 * UI 層は原点が可視領域の左端 (camLeftX) へ寄せられるため、ローカル中心は
 * centerX - camLeftX (= 可視幅 / 2) になる。ワールド中心をそのまま
 * ローカル中心として渡すと camLeftX 分だけ二重にオフセットされ、
 * センタリングされた UI (上部スーパー・字幕帯) が画面外へずれる
 */
export function uiLocalCenterX(centerX: number, camLeftX: number): number {
  return centerX - camLeftX
}
