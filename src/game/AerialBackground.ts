import { Assets, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js'
import { LANDSCAPE_LAYOUT, type Layout } from './layout'
import plateUrl from '../assets/aerial-plate-square.jpg'
import hazeUrl from '../assets/haze.jpg'

/**
 * 背景レイヤー (v3: 回転 + ドリフト / ドット絵化 / 暗幕)
 *
 * - 地面は画像生成で作った「夜の花火会場の航空写真」プレート (正方形 1440×1440)。
 *   向きに意味のない構図 (川・屋台・市街地・田畑) で、どの回転角でも成立する
 * - プレートはゆっくり 360° 回転し続け (周期 240 秒)、見えている中心も
 *   2 つの正弦波の合成で小さく漂う (ドリフト)。一部は常に画面外に見切れる前提で、
 *   プレートは画面対角 (1000px) に対して 1.6 倍 (1600px) で敷く
 * - 覆いの保証: 傾き (縦圧縮 0.8 + せん断 0.14) の逆変換 + ドリフト最大量を
 *   足しても、画面四隅はプレート中心から半径 約267px (モザイク換算) 以内。
 *   プレートの内接円半径は 320px (同換算) なので、どの回転角でも端は出ない
 * - SFC 風ドット絵化は「後付け」のポスト処理として背景だけに掛ける:
 *   プレートを 320×240 のオフスクリーン Canvas に回転・傾き付きで描き
 *   (imageSmoothing 無効 = ハードサンプリング)、そのテクスチャを
 *   nearest で 800×600 に拡大表示する。実効ドットは 2.5px 四方。
 *   弾・カラス・グリッド・UI はこの経路を通らないので鮮明なまま
 * - 写真の明るさで弾が埋もれないよう、背景の前面 (ゲーム要素の背面) に
 *   半透明黒 (alpha 0.38) を 1 枚かぶせる
 * - 視差レイヤーの靄 (haze) は大気の層として写真の上に screen 合成で流す。
 *   こちらは柔らかい層なのでドット化の対象外 (暗幕で一緒に沈む)
 * - 傾く/回るのはこのコンテナの中だけ。弾の軌道は真下から真っすぐのまま
 *
 * レイアウト (#28): 幾何はアクティブなレイアウトに従う。回転・ドット化の
 * 方式は両向きで維持し、カバー方式として「正方形プレート (1600px 表示)
 * をプレイエリア中心に敷く」を縦向きでもそのまま使う: 縦向きビュー
 * (450×800) の四隅は中心 (242, 373.5) から最大でも約 490px (論理 px、
 * 傾きの逆変換とドリフトを足してもモザイク換算で内接円半径 320px の
 * 範囲内) に収まるため、同じプレート・同じ表示サイズで縦長矩形も
 * 覆える。モザイク解像度は MOSAIC_K = 0.4 を両向き共通とし、縦向きでは
 * 180×320 になる (ドット 1 個の論理サイズ 2.5px は横向きと同一)。
 */

/** 論理 px → モザイク px の換算。ドットは 1/0.4 = 2.5px 四方。花火・弾のドット化 (#32、PixelFireworkLayer) と粒度を共有するため export する */
export const MOSAIC_K = 0.4
/** プレートの表示サイズ (論理 px)。画面対角 1000px に対して 1.6 倍 */
const PLATE_DISPLAY = 1600
/** 回転周期: 360° を 240 秒で 1 周 (穏やかさ優先) */
const ROTATION_PERIOD_MS = 240000
/** 半透明黒オーバーレイの濃さ (弾の視認性とのバランス) */
const DARK_OVERLAY_ALPHA = 0.38

export class AerialBackground {
  readonly container = new Container()
  private layout: Layout
  private ground: Sprite
  private haze = new Sprite()
  private dark = new Graphics()
  private mosaicCtx: CanvasRenderingContext2D
  private mosaicSource: CanvasSource
  private plateImage: HTMLImageElement | null = null
  private elapsed = 0

  constructor(layout: Layout = LANDSCAPE_LAYOUT) {
    this.layout = layout
    // --- ドット絵化パイプライン (背景専用ポスト処理) ---
    const pipeline = this.createMosaicPipeline(layout)
    this.mosaicCtx = pipeline.ctx
    this.mosaicSource = pipeline.source
    this.ground = new Sprite(new Texture({ source: this.mosaicSource }))
    this.ground.width = layout.viewWidth
    this.ground.height = layout.viewHeight
    this.container.addChild(this.ground)

    // 写真プレートは通常の Image で読み、モザイク Canvas への描画元にする
    const img = new Image()
    img.onload = () => {
      this.plateImage = img
    }
    // 読み込み失敗時は暗い単色のまま劣化させる (未処理のエラーを出さない)
    img.onerror = () => {}
    img.src = plateUrl

    // --- 視差レイヤー: 靄 ---
    this.haze.anchor.set(0.5)
    this.haze.width = layout.viewWidth * 1.95
    this.haze.height = layout.viewHeight * 1.95
    this.haze.texture = Texture.EMPTY
    this.haze.blendMode = 'screen'
    this.haze.alpha = 0
    this.haze.position.set(this.centerX, this.centerY)
    this.container.addChild(this.haze)
    void Assets.load<Texture>(hazeUrl)
      .then((haze) => {
        this.haze.texture = haze
        this.haze.alpha = 0.32
      })
      // 読み込み失敗時は靄なしのまま劣化させる (未処理 rejection を出さない)
      .catch(() => {})

    // --- 半透明黒オーバーレイ (背景の前面・ゲーム要素の背面) ---
    this.drawDarkOverlay(layout)
    this.container.addChild(this.dark)
  }

  /** プレートの回転中心 x (プレイエリアの左右中心) */
  private get centerX(): number {
    return this.layout.playAreaCenterX
  }

  /** プレートの回転中心 y (プレイエリアの上下中心) */
  private get centerY(): number {
    return (this.layout.playArea.top + this.layout.playArea.bottom) / 2
  }

  private get mosaicW(): number {
    return Math.round(this.layout.viewWidth * MOSAIC_K)
  }

  private get mosaicH(): number {
    return Math.round(this.layout.viewHeight * MOSAIC_K)
  }

  private createMosaicPipeline(layout: Layout): {
    ctx: CanvasRenderingContext2D
    source: CanvasSource
  } {
    const w = Math.round(layout.viewWidth * MOSAIC_K)
    const h = Math.round(layout.viewHeight * MOSAIC_K)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (ctx === null) throw new Error('2d context が取得できない')
    // 読み込み完了までは暗い単色でつなぐ (真っ黒にしない)
    ctx.fillStyle = '#0a0e14'
    ctx.fillRect(0, 0, w, h)
    const source = new CanvasSource({ resource: canvas, width: w, height: h, scaleMode: 'nearest' })
    source.update()
    return { ctx, source }
  }

  private drawDarkOverlay(layout: Layout): void {
    this.dark.clear()
    this.dark
      .rect(0, 0, layout.viewWidth, layout.viewHeight)
      .fill({ color: 0x000000, alpha: DARK_OVERLAY_ALPHA })
  }

  /**
   * レイアウト切替 (#28): モザイク解像度・表示サイズ・回転中心・暗幕を
   * 新しいレイアウトへ引き直す。プレート画像そのものと回転の位相
   * (elapsed) は保たれるため、切替で背景が跳ぶことはない
   */
  setLayout(layout: Layout): void {
    if (layout.id === this.layout.id) return
    this.layout = layout
    const pipeline = this.createMosaicPipeline(layout)
    const oldTexture = this.ground.texture
    this.mosaicCtx = pipeline.ctx
    this.mosaicSource = pipeline.source
    this.ground.texture = new Texture({ source: this.mosaicSource })
    oldTexture.destroy(true)
    this.ground.width = layout.viewWidth
    this.ground.height = layout.viewHeight
    this.haze.width = layout.viewWidth * 1.95
    this.haze.height = layout.viewHeight * 1.95
    this.haze.position.set(this.centerX, this.centerY)
    this.drawDarkOverlay(layout)
    this.drawMosaic(this.elapsed)
  }

  /**
   * elapsedMs を受けて背景を更新する。
   * 回転 (240 秒/周) + 中心ドリフト + 傾き (約 26 秒周期で真上 ⇔ 斜め) を
   * モザイク Canvas への描画に焼き込み、テクスチャを差し替える。
   */
  update(elapsedMs: number): void {
    this.elapsed = elapsedMs
    this.drawMosaic(elapsedMs)

    // 視差: 靄の層は地面とは独立した位相でゆっくり流れ、傾きでは少し沈む
    const tilt = this.tiltAmount
    this.haze.position.set(
      this.centerX + Math.sin(elapsedMs / 23000 + 1.1) * 90,
      this.centerY + Math.cos(elapsedMs / 29000) * 46 - tilt * 36,
    )
    this.haze.alpha = this.haze.texture === Texture.EMPTY ? 0 : 0.26 + 0.1 * Math.sin(elapsedMs / 15000)
  }

  /** プレートをモザイク解像度で描く (ドット絵化の本体) */
  private drawMosaic(elapsedMs: number): void {
    const ctx = this.mosaicCtx
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#0a0e14'
    ctx.fillRect(0, 0, this.mosaicW, this.mosaicH)
    const img = this.plateImage
    if (img !== null) {
      // 見えている中心のドリフト (論理 px で最大 ±31 / ±24 程度の小さな漂い)
      const driftX = Math.sin(elapsedMs / 47000) * 22 + Math.sin(elapsedMs / 19000 + 1.3) * 9
      const driftY = Math.cos(elapsedMs / 39000) * 16 + Math.sin(elapsedMs / 23000 + 0.6) * 8
      // 疑似 3D の傾き (v1/v2 と同量): 縦圧縮 + せん断
      const tilt = this.tiltAmount
      const scaleY = 1 - 0.2 * tilt
      const scaleX = 1 + 0.05 * tilt
      const skewX = 0.14 * tilt
      // ゆっくりした 360° 回転
      const rotation = ((elapsedMs / ROTATION_PERIOD_MS) * Math.PI * 2) % (Math.PI * 2)

      const pivotX = this.centerX * MOSAIC_K
      const pivotY = this.centerY * MOSAIC_K
      const half = (PLATE_DISPLAY * MOSAIC_K) / 2
      ctx.save()
      ctx.translate(pivotX + driftX * MOSAIC_K, pivotY + driftY * MOSAIC_K)
      ctx.transform(scaleX, 0, skewX, scaleY, 0, 0)
      ctx.rotate(rotation)
      ctx.drawImage(img, -half, -half, half * 2, half * 2)
      ctx.restore()
    }
    this.mosaicSource.update()
  }

  /** 現在の傾き (0..1)。演出の同期用 */
  get tiltAmount(): number {
    return 0.5 + 0.5 * Math.sin((this.elapsed / 26000) * Math.PI * 2)
  }
}
