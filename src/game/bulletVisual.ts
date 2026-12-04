import { Graphics } from 'pixi.js'
import type { Bullet } from '../types/GameState'

/**
 * 花火の弾の見た目 (v9)。
 *
 * 見た目: ただの光る円ではなく「飛んでいる花火の火花」として描く。
 * - 中心の濃いコア (色つき・不透明) + 白熱の芯 … 判定相当として見せる部分
 * - その外側はすべて装飾: 柔らかいハロー、十字に伸びる火花の線 (星)、
 *   周りを回る小さな子火花、瞬き (明滅)
 *
 * bullet.radius はこのモジュールの bulletHitboxRadius で決める
 * 「見た目のコア半径」であり、見た目の本体半径 (size) の 0.55 倍、
 * 外側のグロー (size*2) と比べると約 0.28 倍。弾幕の作法通り
 * 「危ないのは明るい芯だけ、周りの光は安全」という見せ方にするための
 * 描画専用の値で、実際の被弾判定には使われない。被弾はエリア単位の
 * 滞留で決まる (danger.ts / GameScene.updateDanger)。危険度計算は
 * 弾の位置と速度だけを使うため、この値の影響は受けない。弾の軌道・
 * 速度・パターン定義も変更しない。
 */
export const BULLET_HITBOX_RATIO = 0.55

export function bulletHitboxRadius(size: number): number {
  return size * BULLET_HITBOX_RATIO
}

export function drawFireworkBullet(g: Graphics, bullet: Bullet, elapsedMs: number): void {
  const { x, y, size, color } = bullet
  const phase = bullet.id * 2.39
  // 瞬き: 明るさと火花の長さが弾ごとに違う位相で揺れる
  const twinkle = 0.82 + 0.18 * Math.sin(elapsedMs * 0.02 + phase)

  // ハロー (装飾。見た目のコアの外側)
  g.circle(x, y, size * 2).fill({ color, alpha: 0.13 })
  g.circle(x, y, size * 1.35).fill({ color, alpha: 0.16 })

  // 火花の線 (星): 4 本がゆっくり回り、長さが明滅する
  const rot = elapsedMs * 0.004 + phase
  for (let s = 0; s < 4; s++) {
    const a = rot + (s * Math.PI) / 2
    const len = size * (1.3 + 0.35 * Math.sin(elapsedMs * 0.016 + phase + s * 1.7))
    g.moveTo(x - Math.cos(a) * len * 0.3, y - Math.sin(a) * len * 0.3)
      .lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
      .stroke({ width: 1.6, color, alpha: 0.75 * twinkle })
  }

  // 子火花: 本体のすぐ外を回る小さな火花 3 つ (装飾。見た目のコアの外側)
  for (let s = 0; s < 3; s++) {
    const a = -elapsedMs * 0.006 + phase + (s * Math.PI * 2) / 3
    const r = size * 1.05
    g.circle(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.max(0.9, size * 0.22)).fill({
      color,
      alpha: 0.8 * twinkle,
    })
  }

  // 本体: 色のついた半透明の殻 (コアとハローの中間)
  g.circle(x, y, size).fill({ color, alpha: 0.85 })

  // 濃いコア = 判定相当として見せる部分 (bullet.radius): 不透明の色コア
  // + 白熱の芯。ここだけが「当たる場所」として読める明るさと密度にする
  // (実際の被弾判定はエリア滞留方式で、この半径は描画にのみ使う)
  g.circle(x, y, bullet.radius).fill({ color, alpha: 1 })
  g.circle(x, y, bullet.radius * 0.55).fill({ color: 0xffffff, alpha: 0.95 })
}
