import { Assets, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js'
import { PLAY_AREA_BOTTOM, PLAY_AREA_CENTER_X, VIEW_HEIGHT, VIEW_WIDTH } from '../types/GameState'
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
 */

const CENTER_X = PLAY_AREA_CENTER_X
const CENTER_Y = PLAY_AREA_BOTTOM / 2

/** モザイク描画用オフスクリーンの解像度 (= ドット絵の実解像度) */
const MOSAIC_W = 320
const MOSAIC_H = 240
const MOSAIC_K = MOSAIC_W / VIEW_WIDTH // 論理 px → モザイク px の換算 (0.4)
/** プレートの表示サイズ (論理 px)。画面対角 1000px に対して 1.6 倍 */
const PLATE_DISPLAY = 1600
/** 回転周期: 360° を 240 秒で 1 周 (穏やかさ優先) */
const ROTATION_PERIOD_MS = 240000
/** 半透明黒オーバーレイの濃さ (弾の視認性とのバランス) */
const DARK_OVERLAY_ALPHA = 0.38

export class AerialBackground {
  readonly container = new Container()
  private ground: Sprite
  private haze = new Sprite()
  private mosaicCanvas: HTMLCanvasElement
  private mosaicCtx: CanvasRenderingContext2D
  private mosaicSource: CanvasSource
  private plateImage: HTMLImageElement | null = null
  private elapsed = 0

  constructor() {
    // --- ドット絵化パイプライン (背景専用ポスト処理) ---
    this.mosaicCanvas = document.createElement('canvas')
    this.mosaicCanvas.width = MOSAIC_W
    this.mosaicCanvas.height = MOSAIC_H
    const ctx = this.mosaicCanvas.getContext('2d')
    if (ctx === null) throw new Error('2d context が取得できない')
    this.mosaicCtx = ctx
    // 読み込み完了までは暗い単色でつなぐ (真っ黒にしない)
    this.mosaicCtx.fillStyle = '#0a0e14'
    this.mosaicCtx.fillRect(0, 0, MOSAIC_W, MOSAIC_H)
    this.mosaicSource = new CanvasSource({
      resource: this.mosaicCanvas,
      width: MOSAIC_W,
      height: MOSAIC_H,
      scaleMode: 'nearest',
    })
    this.mosaicSource.update()
    this.ground = new Sprite(new Texture({ source: this.mosaicSource }))
    this.ground.width = VIEW_WIDTH
    this.ground.height = VIEW_HEIGHT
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
    this.haze.width = VIEW_WIDTH * 1.95
    this.haze.height = VIEW_HEIGHT * 1.95
    this.haze.texture = Texture.EMPTY
    this.haze.blendMode = 'screen'
    this.haze.alpha = 0
    this.haze.position.set(CENTER_X, CENTER_Y)
    this.container.addChild(this.haze)
    void Assets.load<Texture>(hazeUrl)
      .then((haze) => {
        this.haze.texture = haze
        this.haze.alpha = 0.32
      })
      // 読み込み失敗時は靄なしのまま劣化させる (未処理 rejection を出さない)
      .catch(() => {})

    // --- 半透明黒オーバーレイ (背景の前面・ゲーム要素の背面) ---
    const dark = new Graphics()
    dark.rect(0, 0, VIEW_WIDTH, VIEW_HEIGHT).fill({ color: 0x000000, alpha: DARK_OVERLAY_ALPHA })
    this.container.addChild(dark)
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
      CENTER_X + Math.sin(elapsedMs / 23000 + 1.1) * 90,
      CENTER_Y + Math.cos(elapsedMs / 29000) * 46 - tilt * 36,
    )
    this.haze.alpha = this.haze.texture === Texture.EMPTY ? 0 : 0.26 + 0.1 * Math.sin(elapsedMs / 15000)
  }

  /** プレートをモザイク解像度で描く (ドット絵化の本体) */
  private drawMosaic(elapsedMs: number): void {
    const ctx = this.mosaicCtx
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#0a0e14'
    ctx.fillRect(0, 0, MOSAIC_W, MOSAIC_H)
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

      const pivotX = CENTER_X * MOSAIC_K
      const pivotY = CENTER_Y * MOSAIC_K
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
