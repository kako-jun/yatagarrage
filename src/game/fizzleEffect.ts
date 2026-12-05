import { Container, Graphics } from 'pixi.js'
import { remapPointAcrossLayouts } from './areas'
import type { Layout } from './layout'

/**
 * 不発フィードバック (描画専用)。
 *
 * spawnGuard のセーフティネットが弾を「不発」として消すとき、その弾が
 * 無言で消えるとプレイヤーには瞬間移動や描画バグに見える。そこで
 * 不発になった位置に、その弾の色で小さく短い「火花のパフ」を出す。
 *
 * 設計上の制約 (kako 承認時の要件):
 * - 控えめに: 爆発・被弾・合計7成立のエフェクトや自機のフィードバックと
 *   混同されないよう、半径は弾の見た目以下に抑え、広がりも小さい。
 * - 軽量に: 飽和時は約 2 回/秒の不発イベントが起き、1 イベントで
 *   複数発が同時に消える。同時表示数に上限 (FIZZLE_MAX_ACTIVE) を設け、
 *   超過分は描画だけを落とす (ゲームプレイには影響しない)。
 * - 描画層のみ: 危険度計算・スポーン判定・spawnGuard の純粋な判定
 *   ロジックには一切触れない。発火は GameScene.applyFizzle が実際に
 *   弾を除去したときに限る (スポーン拒否された候補弾には出さない)。
 */

export const FIZZLE_LIFETIME_MS = 300
export const FIZZLE_MAX_ACTIVE = 24
export const FIZZLE_SPARK_COUNT = 5

type FizzleEffect = {
  x: number
  y: number
  color: number
  size: number
  seed: number
  startedAtMs: number
}

export class FizzleEffectLayer {
  readonly container = new Container()
  private graphics = new Graphics()
  private effects: FizzleEffect[] = []

  constructor() {
    this.container.addChild(this.graphics)
  }

  /** 不発 1 発分のフィードバックを登録する。上限超過分は描画を落とす */
  spawn(x: number, y: number, color: number, size: number, seed: number, nowMs: number): void {
    this.effects = this.effects.filter(e => nowMs - e.startedAtMs < FIZZLE_LIFETIME_MS)
    if (this.effects.length >= FIZZLE_MAX_ACTIVE) return
    this.effects.push({ x, y, color, size, seed, startedAtMs: nowMs })
  }

  clear(): void {
    this.effects = []
    this.graphics.clear()
  }

  /**
   * レイアウト切替時の座標再配置 (#28 N1)。エフェクトは発生時の x/y を
   * 保持するため、切替を跨ぐと旧座標に火花が残る。寿命は最大 300ms と
   * 短いが、被弾演出スナップショットを移す方針 (#28 M1) と揃え、
   * アクティブなエフェクトの座標も remapPointAcrossLayouts (所在エリアと
   * セル内相対位置を保つ再配置) で新レイアウトへ移す。色・大きさ・
   * 開始時刻はレイアウトに依らないため保持する
   */
  remapAcrossLayouts(from: Layout, to: Layout): void {
    for (const effect of this.effects) {
      const pos = remapPointAcrossLayouts({ x: effect.x, y: effect.y }, from, to)
      effect.x = pos.x
      effect.y = pos.y
    }
  }

  /** 登録中の不発フィードバックの seed (= 不発になった弾の id) 一覧 (統合テストの観測用) */
  activeSeeds(): number[] {
    return this.effects.map(e => e.seed)
  }

  update(nowMs: number): void {
    this.graphics.clear()
    this.effects = this.effects.filter(e => nowMs - e.startedAtMs < FIZZLE_LIFETIME_MS)
    for (const effect of this.effects) {
      const progress = (nowMs - effect.startedAtMs) / FIZZLE_LIFETIME_MS
      const fade = 1 - progress
      // 小さな火花のパフ: 微粒子が少しだけ広がってすぐ消える
      const spread = 2 + progress * Math.min(7, effect.size * 1.2)
      for (let s = 0; s < FIZZLE_SPARK_COUNT; s++) {
        const angle = effect.seed * 2.39 + (s * Math.PI * 2) / FIZZLE_SPARK_COUNT
        this.graphics
          .circle(
            effect.x + Math.cos(angle) * spread,
            effect.y + Math.sin(angle) * spread,
            Math.max(0.6, 1.6 * fade),
          )
          .fill({ color: effect.color, alpha: 0.85 * fade })
      }
      // 中心の小さい輪が縮みながらフェードする (爆発の拡散リングとは逆向き)
      const ringRadius = Math.max(0.5, (1 - progress) * Math.min(5, effect.size))
      this.graphics
        .circle(effect.x, effect.y, ringRadius)
        .stroke({ width: 1, color: effect.color, alpha: 0.5 * fade })
    }
  }
}
