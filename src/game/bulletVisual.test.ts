import { describe, expect, it } from 'vitest'
import { Graphics } from 'pixi.js'
import { BULLET_HITBOX_RATIO, bulletHitboxRadius, drawFireworkBullet } from './bulletVisual'
import type { Bullet } from '../types/GameState'

describe('bulletHitboxRadius (v9: hitbox smaller than the visual)', () => {
  it('is 0.55x the visual body size', () => {
    expect(BULLET_HITBOX_RATIO).toBe(0.55)
    expect(bulletHitboxRadius(4)).toBeCloseTo(2.2)
    expect(bulletHitboxRadius(8)).toBeCloseTo(4.4)
  })

  it('is smaller than the visual body (size) and far smaller than the glow (size * 2)', () => {
    for (const size of [3, 4, 6, 10]) {
      expect(bulletHitboxRadius(size)).toBeLessThan(size)
      expect(bulletHitboxRadius(size)).toBeLessThan(size * 2 * 0.3)
    }
  })
})

describe('drawFireworkBullet', () => {
  it('draws without throwing for a typical bullet', () => {
    const bullet: Bullet = {
      id: 7,
      x: 100,
      y: 120,
      vx: 0,
      vy: 0,
      radius: bulletHitboxRadius(4),
      alive: true,
      color: 0xff66ff,
      size: 4,
      spawnedAt: 0,
      lifespan: 6000,
      flags: {},
      data: {},
    }
    const g = new Graphics()
    expect(() => drawFireworkBullet(g, bullet, 1234)).not.toThrow()
  })
})

describe('drawFireworkBullet の描画位相の決定性 (#32 / U-11〜U-12)', () => {
  const makeBullet = (): Bullet => ({
    id: 7,
    x: 100,
    y: 120,
    vx: 0,
    vy: 0,
    radius: bulletHitboxRadius(4),
    alive: true,
    color: 0xff66ff,
    size: 4,
    spawnedAt: 0,
    lifespan: 6000,
    flags: {},
    data: {},
  })

  // Pixi v8 の Graphics 命令列を観測する。命令には生成ごとの uid と
  // 循環参照を持つ texture オブジェクト (白テクスチャの定数) が含まれる
  // ため、その 2 種だけを取り除いてから比較する (幾何・色・alpha・
  // 位相由来の値は全て残る)
  const instructionsOf = (g: Graphics): string =>
    JSON.stringify(
      (g as unknown as { context: { instructions: unknown } }).context.instructions,
      (key, value: unknown) =>
        key === 'uid' || key === 'texture' || key === '_source' ? undefined : value,
    )

  const draw = (elapsedMs: number): string => {
    const g = new Graphics()
    drawFireworkBullet(g, makeBullet(), elapsedMs)
    return instructionsOf(g)
  }

  it('U-11 同一の弾・同一の elapsedMs では描画命令が完全一致する (凍結位相で絵が固定される前提)', () => {
    expect(draw(1234)).toBe(draw(1234))
  })

  it('U-12 elapsedMs が異なれば描画命令が変わる (U-11 の対照: 位相が実際に効いている)', () => {
    expect(draw(1234)).not.toBe(draw(2234))
  })
})
