import type { Vec2 } from '../types/GameState'

/**
 * レイアウト概念 (#28): 画面の向きごとに「論理ビュー + L 字フレームを
 * 除いたプレイエリア」の幾何を 1 つの値として持つ。
 *
 * - 横向き (landscape): 論理ビュー 800×600、プレイエリアは左帯 60px /
 *   下帯 40px を除いた矩形。数値は #28 以前の現行値と完全同一であり、
 *   横向きの挙動は一切変わらない (GameState の PLAY_AREA_* 定数とも一致)。
 * - 縦向き (portrait): 論理ビュー 450×800 (アスペクト 0.5625 = 実機
 *   360×640 と一致)。L 字フレーム自体を縦向きに組み替え、残りの縦長い
 *   矩形を 3×3 に分割する。セルが縦長矩形になるのは仕様通り。
 *   旧来の「横向き画面を拡大・クロップしてカラスを追うカメラ」
 *   (PR #26 の viewportCamera 方式) は廃止し、縦向きでも 9 エリア全部が
 *   常に全て見える (クロップ・カメラパンはしない)。
 *
 * プレイエリア幾何に依存するもの (エリア矩形・危険度・スポーン・重力・
 * ニュース L・上部スーパー・シネマティック・背景) は全てアクティブな
 * レイアウトから導出する。アクティブなレイアウトは main.ts がアスペクト
 * から決めて setActiveLayout で差し替え、GameScene.setLayout が UI の
 * 再構築とプレイヤーの再配置を行う。純粋関数群 (areas / danger 等) は
 * 引数で Layout を受け取れる (省略時はアクティブなレイアウト) ため、
 * テストはグローバル状態に触れずに両レイアウトを検証できる。
 */

export type LayoutId = 'landscape' | 'portrait'

export type PlayAreaRect = { left: number; right: number; top: number; bottom: number }

export type Layout = {
  id: LayoutId
  /** 論理ビューの幅・高さ (px) */
  viewWidth: number
  viewHeight: number
  /** L 字フレーム (左帯・下帯) を除いたプレイエリアの矩形 */
  playArea: PlayAreaRect
  /** 映像エリア (L 字左帯を除いた領域) の左右中心 x = 中央エリアの中心 x */
  playAreaCenterX: number
  /** ビュー全体の中心 (重力源の公転中心・弾の収束点) */
  viewCenter: Vec2
}

function defineLayout(
  id: LayoutId,
  viewWidth: number,
  viewHeight: number,
  playArea: PlayAreaRect,
): Layout {
  return {
    id,
    viewWidth,
    viewHeight,
    playArea,
    playAreaCenterX: (playArea.left + playArea.right) / 2,
    viewCenter: { x: viewWidth / 2, y: viewHeight / 2 },
  }
}

/** 横向きレイアウト: 800×600、左帯 60px (7.5%) / 下帯 40px (6.7%)。現行値と完全同一 */
export const LANDSCAPE_LAYOUT: Layout = defineLayout('landscape', 800, 600, {
  left: 60,
  right: 800,
  top: 0,
  bottom: 560,
})

/**
 * 縦向きレイアウト: 450×800 (アスペクト 0.5625 = 360×640 実寸と一致)。
 *
 * 寸法の決め方 (横向き版と同じ実測ベースの比率を縦向きフレームへ適用):
 * - 左帯幅 34px = 画面幅の 7.56% (実測比率 7.5–7.8% の範囲内。横向きは
 *   60/800 = 7.5%)
 * - 下帯高さ 53px = 画面高の 6.625% (横向きの下帯比率 40/600 ≒ 6.7% を
 *   縦向き高さへ適用)。プレイエリア下端 = 800 − 53 = 747
 * - プレイエリア = 左帯の右端 (34) 〜 右端 (450)、上端 (0) 〜 下帯の
 *   上端 (747)。これを 3×3 等分すると 1 セルは約 138.7×249 の縦長矩形
 *   になる (仕様通り)
 * - 左帯の縦書き見出しの字サイズは比率 (画面高の 5.8–6.3% → 46–50px) を
 *   そのまま適用すると 1 字の幅が帯幅 34px を超えて帯からはみ出すため、
 *   帯に収まる大きさへ落とす (具体値は GameScene.buildUI のコメント参照)
 */
export const PORTRAIT_LAYOUT: Layout = defineLayout('portrait', 450, 800, {
  left: 34,
  right: 450,
  top: 0,
  bottom: 747,
})

let activeLayout: Layout = LANDSCAPE_LAYOUT

/** 現在アクティブなレイアウト (初期値は横向き = 従来挙動) */
export function getActiveLayout(): Layout {
  return activeLayout
}

/** アクティブなレイアウトを差し替える (main.ts のレイアウト切替からのみ呼ぶ) */
export function setActiveLayout(layout: Layout): void {
  activeLayout = layout
}

/**
 * 利用可能領域のアスペクトからレイアウトを選ぶ純粋関数。
 * 縦長 (高さ > 幅) なら縦向き、それ以外 (横長・正方形・退化値) は横向き。
 * 境界は「画面が縦長かどうか」であり、旧 viewportCamera の
 * 800:600 基準とは異なる: 縦向きレイアウトは fit-inside でそのまま
 * 収まるため、4:3 より横長でも縦長でもない中間アスペクトでは
 * 横向きレイアウトの方が余白が小さい。
 */
export function layoutForAspect(availW: number, availH: number): Layout {
  return availW > 0 && availH > availW ? PORTRAIT_LAYOUT : LANDSCAPE_LAYOUT
}

/**
 * レイアウトの論理ビューを、アスペクト比を保って利用可能領域へ
 * fit-inside する表示サイズ (px) を返す純粋関数。
 * 横向きでは #28 以前の main.ts の計算式と同一 (displayH を先に決め、
 * displayW をアスペクトから導く)。
 */
export function fitInsideDisplaySize(
  layout: Layout,
  availW: number,
  availH: number,
): { width: number; height: number } {
  const aspect = layout.viewWidth / layout.viewHeight
  const availAspect = availW / availH
  const displayH = availAspect > aspect ? Math.floor(availH) : Math.floor(availW / aspect)
  const displayW = Math.floor(displayH * aspect)
  return { width: displayW, height: displayH }
}

/**
 * タイトル画面の配置 (純粋関数、#28 追加ラウンド)。
 * 横向きでは従来の固定座標 (VIEW 800×600 前提) と完全一致する。
 * 縦向きでは、縦位置はビュー高さの比率 (viewHeight / 600) で伸ばして
 * フレーム全体へ自然に散らし、横位置はビュー中心に置く。帯 (上部
 * ネイビー帯・下部帯) は幅 = ビュー幅、高さはビュー高さの比率で
 * 追随させる。文字サイズは横向きでは従来値のまま、縦向きでは
 * ビュー幅 450 に収まるようタイトル・サブタイトル・説明だけ落とす
 * (スタート表示と帯ラベルは従来サイズでも収まるため据え置き)。
 */
export type TitleSceneLayout = {
  viewWidth: number
  viewHeight: number
  centerX: number
  /** 上部ネイビー帯の高さ */
  topBandHeight: number
  /** 上部帯左端の赤セグメント幅 */
  redSegmentWidth: number
  /** 上部帯の見出しテキストの左端 x (赤セグメントの右 + 余白) */
  frameLabelX: number
  /** 下部ネイビー帯の y と高さ */
  bottomBandY: number
  bottomBandHeight: number
  titleY: number
  titleFontSize: number
  subtitleY: number
  subtitleFontSize: number
  instructionsY: number
  instructionsFontSize: number
  instructionsLineHeight: number
  startY: number
  /** Debug ボタンの左上 (従来通り右下から固定オフセット) */
  debugButtonX: number
  debugButtonY: number
}

export function titleSceneLayout(layout: Layout): TitleSceneLayout {
  const { viewWidth, viewHeight } = layout
  const portrait = layout.id === 'portrait'
  const yScale = viewHeight / 600
  const topBandHeight = Math.round(34 * yScale)
  const bottomBandHeight = Math.round(30 * yScale)
  const redSegmentWidth = Math.round((64 * viewWidth) / 800)
  return {
    viewWidth,
    viewHeight,
    centerX: viewWidth / 2,
    topBandHeight,
    redSegmentWidth,
    frameLabelX: redSegmentWidth + 12,
    bottomBandY: viewHeight - bottomBandHeight,
    bottomBandHeight,
    titleY: Math.round(170 * yScale),
    titleFontSize: portrait ? 54 : 64,
    subtitleY: Math.round(232 * yScale),
    subtitleFontSize: portrait ? 21 : 26,
    instructionsY: Math.round(356 * yScale),
    instructionsFontSize: portrait ? 15 : 18,
    instructionsLineHeight: portrait ? 26 : 30,
    startY: Math.round(472 * yScale),
    debugButtonX: viewWidth - 130,
    debugButtonY: viewHeight - 50,
  }
}

/**
 * ゲームオーバー画面の配置 (純粋関数、#28 追加ラウンド)。
 * 横向きでは従来の固定座標と完全一致する。縦向きでは縦位置を
 * ビュー高さの比率で伸ばし、'GAME OVER' とヒントの字サイズを
 * ビュー幅に収まるよう落とす。ヒント文言は #36 で
 * 「クリック / タップ / Enter / Space で再スタート」に長くなり、
 * 22px の実測幅 (Noto Sans CJK) は約 464px で縦向きビュー幅 450px を
 * 超えるため、縦向きでは 20px (実測約 422px、両端に約 14px の余白)
 * に落とす。横向き (800px) では 22px のまま問題ない。
 */
export type GameOverSceneLayout = {
  viewWidth: number
  viewHeight: number
  centerX: number
  gameOverY: number
  gameOverFontSize: number
  scoreY: number
  hintY: number
  hintFontSize: number
}

export function gameOverSceneLayout(layout: Layout): GameOverSceneLayout {
  const { viewWidth, viewHeight } = layout
  const yScale = viewHeight / 600
  return {
    viewWidth,
    viewHeight,
    centerX: viewWidth / 2,
    gameOverY: Math.round(220 * yScale),
    gameOverFontSize: layout.id === 'portrait' ? 54 : 72,
    scoreY: Math.round(320 * yScale),
    hintY: Math.round(420 * yScale),
    hintFontSize: layout.id === 'portrait' ? 20 : 22,
  }
}

/**
 * 被弾シネマティックへ渡す「実際に見えている窓」(純粋関数)。
 * 新レイアウト方式では両向きともビュー全体が常に見えているため、
 * 窓 = アクティブなレイアウト全体 (中心 = ビュー中心、大きさ =
 * ビュー全体)。横向きでは従来の引数 (中心 (400, 300)・大きさ
 * 800×600) と完全一致する。戻り値は
 * hitPresentation.hitCinematicCamera の viewCenter / viewSize 引数
 * としてそのまま渡せる形で返す。
 */
export function layoutViewWindow(layout: Layout): { center: Vec2; size: Vec2 } {
  return {
    center: { x: layout.viewWidth / 2, y: layout.viewHeight / 2 },
    size: { x: layout.viewWidth, y: layout.viewHeight },
  }
}

/**
 * 重力源の公転半径のレイアウト間スケール (純粋関数、#28 Q1)。
 *
 * 既定の公転半径 (最大は beta の 240px) は横向き前提で、縦向き中心
 * (x=225) の周りでは源がビュー (幅 450)・プレイエリア (34〜450) の
 * 外へ周期的に出てしまう。そこで半径をプレイエリア幅の比率で
 * スケールし、縦向きでも全源が常時プレイエリア内に収まるようにする。
 * 横向きでは比率がちょうど 1 になり、従来の数値は完全不変。
 * 縦向きでは 416 / 740 ≒ 0.562 で、beta の実効半径は約 135px になり、
 * 中心 225 ± 135 = 90〜360 がプレイエリア (34〜450) に収まる。
 * 角度には触れない (GravityField.setCenterAndOrbitScale が担う)。
 */
export function gravityOrbitRadiusScale(layout: Layout): number {
  const landscapeWidth = LANDSCAPE_LAYOUT.playArea.right - LANDSCAPE_LAYOUT.playArea.left
  return (layout.playArea.right - layout.playArea.left) / landscapeWidth
}
