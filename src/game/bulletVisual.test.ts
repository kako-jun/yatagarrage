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
