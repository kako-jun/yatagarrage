import { Assets, Container, Sprite, Texture } from 'pixi.js'
import { PLAY_AREA_BOTTOM, PLAY_AREA_LEFT, VIEW_WIDTH } from '../types/GameState'
import plateUrl from '../assets/aerial-plate.jpg'
import hazeUrl from '../assets/haze.jpg'

/**
 * 背景レイヤー (v2: 写実化)
 *
 * - 地面は画像生成で作った「夜の花火会場の航空写真」プレート (実写風・単一の写真)。
 *   v1 の Canvas 手続き描画 (矩形の組み合わせに見える) は廃止した
 * - プレートは表示領域より大きく敷く (オーバースキャン)。視点の傾き
 *   (縦圧縮 + せん断 + 回転 + ドリフト) で端が見えないようにするための余白で、
 *   傾き最大時でも画面の四隅は常に写真で覆われる
 * - 視差レイヤーとして、生成した「靄 (haze)」写真を screen 合成で薄く重ね、
 *   地面とは独立にゆっくり流す。雲の影の代わりの大気の層
 * - 傾くのはこのコンテナの中だけ。弾・グリッド・ニュース枠・緊急字幕は
 *   画面固定で、花火/弾の軌道も真下から真っすぐのまま傾けない
 */

const WORLD_W = 1560
const WORLD_H = 1170
const CENTER_X = (PLAY_AREA_LEFT + VIEW_WIDTH) / 2
const CENTER_Y = PLAY_AREA_BOTTOM / 2

export class AerialBackground {
  readonly container = new Container()
  private tiltGroup = new Container()
  private ground = new Sprite()
  private haze = new Sprite()
  private elapsed = 0

  constructor() {
    this.ground.anchor.set(0.5)
    this.ground.width = WORLD_W
    this.ground.height = WORLD_H
    // 読み込み完了までは暗い単色でつなぐ (真っ黒にしない)
    this.ground.texture = Texture.EMPTY
    this.ground.tint = 0x0a0e14

    this.haze.anchor.set(0.5)
    this.haze.width = WORLD_W * 1.3
    this.haze.height = WORLD_H * 1.3
    this.haze.texture = Texture.EMPTY
    this.haze.blendMode = 'screen'
    this.haze.alpha = 0

    this.tiltGroup.addChild(this.ground)
    this.tiltGroup.position.set(CENTER_X, CENTER_Y)
    this.haze.position.set(CENTER_X, CENTER_Y)
    this.container.addChild(this.tiltGroup)
    this.container.addChild(this.haze)

    // 写真プレートは非同期に読み、届いたら差し替える (生成は同期のまま)
    void Promise.all([Assets.load<Texture>(plateUrl), Assets.load<Texture>(hazeUrl)]).then(
      ([plate, haze]) => {
        this.ground.texture = plate
        this.ground.tint = 0xffffff
        this.haze.texture = haze
        this.haze.alpha = 0.32
      },
    )
  }

  /**
   * elapsedMs を受けて視点を更新する。
   * tilt: 0 = 真上, 1 = 最大の斜め見下ろし。約 26 秒周期でゆっくり往復する (v1 と同じ)。
   */
  update(elapsedMs: number): void {
    this.elapsed = elapsedMs
    const phase = (elapsedMs / 26000) * Math.PI * 2
    const tilt = 0.5 + 0.5 * Math.sin(phase)
    const driftX = Math.sin(elapsedMs / 17000) * 16
    const driftY = Math.cos(elapsedMs / 21000) * 10

    // 疑似 3D: 縦圧縮 (cos) + せん断 + わずかな拡大で斜め見下ろしを偽装する
    const scaleY = 1 - 0.2 * tilt
    const scaleX = 1 + 0.05 * tilt
    this.tiltGroup.scale.set(scaleX, scaleY)
    this.tiltGroup.skew.set(0.14 * tilt, 0)
    this.tiltGroup.rotation = 0.02 * Math.sin(elapsedMs / 31000)
    this.tiltGroup.position.set(CENTER_X + driftX, CENTER_Y + driftY)

    // 視差: 靄の層は地面より大きく・位相をずらして独立に流れ、傾きでは少し沈む
    this.haze.position.set(
      CENTER_X + Math.sin(elapsedMs / 23000 + 1.1) * 90 - driftX * 1.6,
      CENTER_Y + Math.cos(elapsedMs / 29000) * 46 - tilt * 36,
    )
    this.haze.alpha = this.haze.texture === Texture.EMPTY ? 0 : 0.26 + 0.1 * Math.sin(elapsedMs / 15000)
  }

  /** 現在の傾き (0..1)。演出の同期用 */
  get tiltAmount(): number {
    return 0.5 + 0.5 * Math.sin((this.elapsed / 26000) * Math.PI * 2)
  }
}
