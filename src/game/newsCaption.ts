/**
 * 音声字幕帯 (クローズドキャプション) の幾何の純粋関数群。
 *
 * 帯は「テキスト幅 + 左右余白」の黒帯で、中心は UI の中心 (uiCenterX) に
 * 合わせ、プレイエリア下端のすぐ上に置く。中心はレイアウト (#28) で
 * 変わりうるため、帯の矩形は表示のたびにこの関数で引き直す。
 * レイアウト切替時は GameScene.setLayout が buildUI で帯ごと UI を
 * 再構築し、captionShown / captionVisible をリセットするため、次の
 * 表示で新しい中心 (uiCenterX) から captionBandRect で引き直される
 * (setLayout が captionBandRect を直接呼ぶわけではない)。
 */

/**
 * 字幕帯の高さ (px)。#45 で字幕を 26px へ拡大したのに合わせ、
 * 文字が帯に収まる高さ (26px + 上下余白) として 46 にした
 */
export const CAPTION_BAND_HEIGHT_PX = 46
/** 帯幅 = テキスト幅 + この値 (px)。左右に 18px ずつの余白になる */
export const CAPTION_BAND_HORIZONTAL_PADDING_PX = 36
/** 帯の下端とプレイエリア下端の間隔 (px) */
export const CAPTION_BAND_BOTTOM_MARGIN_PX = 6

export type CaptionBandRect = { x: number; y: number; width: number; height: number }

/**
 * 字幕帯の矩形 (UI 層ローカル座標)。
 * centerX = 帯の中心 x、textWidth = 字幕テキストの実幅 (px)、
 * playAreaBottom = プレイエリアの下端 y。
 * 帯の中心 y は playAreaBottom - 29 (字幕テキストの中心位置) に一致する。
 */
export function captionBandRect(
  centerX: number,
  textWidth: number,
  playAreaBottom: number,
): CaptionBandRect {
  const width = textWidth + CAPTION_BAND_HORIZONTAL_PADDING_PX
  return {
    x: centerX - width / 2,
    y: playAreaBottom - CAPTION_BAND_BOTTOM_MARGIN_PX - CAPTION_BAND_HEIGHT_PX,
    width,
    height: CAPTION_BAND_HEIGHT_PX,
  }
}
