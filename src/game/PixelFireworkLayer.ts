import { Container, RenderTexture, Sprite } from 'pixi.js'
import { MOSAIC_K } from './AerialBackground'
import { LANDSCAPE_LAYOUT, type Layout } from './layout'

/**
 * 花火・弾レイヤーのドット化 (#32)。
 *
 * 背景 (AerialBackground) は既に MOSAIC_K = 0.4 (ドット 2.5 論理 px 四方)
 * でドット化されているが、花火の殻・爆発・敵弾・トレイル・不発の火花は
 * 鮮明なベクター描画のままで世界観が割れていた。そこで対象レイヤー全体を
 * 背景と同じ粒度でドット化する。
 *
 * 方式: 対象を 1 つの Container (content) にまとめ、毎フレーム 1 回、
 * 低解像度 RenderTexture へ描いてから Sprite (scaleMode 'nearest') で
 * 論理ビュー寸法に拡大表示する。RenderTexture は論理寸法
 * (viewWidth × viewHeight) に対して resolution = MOSAIC_K で作るため、
 * 実フレームバッファは横向き 320×240 / 縦向き 180×320 になり、
 * 背景のモザイク Canvas と実効粒度が完全一致する (ドット 2.5px 四方)。
 *
 * コスト: 追加の描画パスは「対象レイヤーを小さい RT へ 1 回描く +
 * Sprite 1 枚を描く」だけ。RT が小さいためフィルレートは通常描画の
 * 約 16% (0.4 × 0.4) で済み、対象の Graphics 自体の頂点生成コストは
 * 従来と変わらない。毎フレーム再確保はせず、RT はレイアウト切替時に
 * だけ作り直す。
 *
 * 配置: このレイヤーは GameScene の worldLayer (シネマティックの
 * ズーム対象) の内側に置かれるため、背景と同じくズームに追従する。
 * レイアウト切替 (#28) では setLayout で RT を作り直し、縦向き
 * (450×800) でも同じ MOSAIC_K で追従する。
 *
 * 対象外: カラス (鮮明なまま。見失わないことが最優先の設計のため)、
 * 危険度パネル/グリッド、ニュース/UI、背景 (処理済み)、重力マーカー。
 * 弾の位置・速度・パターン・危険度計算・当たり判定には一切触れない
 * (ドット量子化による縁の粗さは背景と同等として許容する)。
 *
 * renderer 未接続時 (単体テスト等) は content をそのまま表示して
 * 劣化させる (ドット化されないだけで描画はされる)。
 */

/** GameScene が必要とする renderer の最小インターフェース (構造的型付け) */
export interface PixelRenderer {
  render(options: { container: Container; target: RenderTexture; clear?: boolean }): void
}

export class PixelFireworkLayer {
  /** 表示側 (playLayer へ追加する)。Sprite を保持する */
  readonly container = new Container()
  /** 描画先 (トレイル・花火 Graphics・fizzle をここへ追加する) */
  readonly content = new Container()
  private sprite: Sprite
  private texture: RenderTexture
  private renderer: PixelRenderer | null = null
  private layout: Layout

  constructor(layout: Layout = LANDSCAPE_LAYOUT) {
    this.layout = layout
    this.texture = this.createTexture(layout)
    this.sprite = new Sprite(this.texture)
    this.container.addChild(this.sprite)
    // renderer 接続までは content を直接表示する (劣化モード)
    this.container.addChild(this.content)
  }

  private createTexture(layout: Layout): RenderTexture {
    return RenderTexture.create({
      width: layout.viewWidth,
      height: layout.viewHeight,
      resolution: MOSAIC_K,
      scaleMode: 'nearest',
    })
  }

  /**
   * renderer を接続する (main.ts が Application 生成後に 1 回呼ぶ)。
   * 以降 content は表示ツリーから外れ、毎フレーム RT 経由で表示される
   */
  attachRenderer(renderer: PixelRenderer): void {
    this.renderer = renderer
    if (this.content.parent === this.container) {
      this.container.removeChild(this.content)
    }
  }

  /** レイアウト切替 (#28): RT を新しいビュー寸法で作り直す。粒度 (MOSAIC_K) は不変 */
  setLayout(layout: Layout): void {
    if (layout.id === this.layout.id) return
    this.layout = layout
    const old = this.texture
    this.texture = this.createTexture(layout)
    this.sprite.texture = this.texture
    old.destroy(true)
  }

  /** 毎フレーム: content を低解像度 RT へ描き直す (Sprite の表示は自動で追随する) */
  update(): void {
    if (this.renderer === null) return
    this.renderer.render({ container: this.content, target: this.texture, clear: true })
  }
}
