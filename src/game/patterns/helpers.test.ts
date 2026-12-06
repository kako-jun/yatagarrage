import { describe, expect, it } from 'vitest'
import { angleTo, baseAngle, fan, ring, rotating, spiral, SPIRAL_STEP_ANGLE } from './helpers'
import { PatternContext, SpawnBulletInput } from './types'

const makeCtx = (
  overrides: Partial<PatternContext> = {}
): {
  ctx: PatternContext
  spawned: SpawnBulletInput[]
  scheduled: { delayMs: number; fn: () => void }[]
} => {
  const spawned: SpawnBulletInput[] = []
  const scheduled: { delayMs: number; fn: () => void }[] = []
  const ctx: PatternContext = {
    enemy: { x: 400, y: 100 },
    player: { x: 400, y: 500 },
    now: 0,
    spawn: input => {
      spawned.push(input)
      return null
    },
    scheduleDelay: (delayMs, fn) => scheduled.push({ delayMs, fn }),
    spiralAngleRef: { value: 0 },
    rotationAngleRef: { value: 0 },
    ...overrides,
  }
  return { ctx, spawned, scheduled }
}

describe('angleTo', () => {
  it('returns 0 for points on positive X axis', () => {
    expect(angleTo(0, 0, 10, 0)).toBeCloseTo(0)
  })

  it('returns PI/2 for points directly below', () => {
    expect(angleTo(0, 0, 0, 10)).toBeCloseTo(Math.PI / 2)
  })

  it('returns PI for points on negative X axis', () => {
    expect(angleTo(0, 0, -10, 0)).toBeCloseTo(Math.PI)
  })

  it('returns -PI/2 for points directly above', () => {
    expect(angleTo(0, 0, 0, -10)).toBeCloseTo(-Math.PI / 2)
  })
})

describe('baseAngle', () => {
  it('returns the angle from enemy to player', () => {
    const { ctx } = makeCtx({
      enemy: { x: 400, y: 100 },
      player: { x: 400, y: 500 },
    })
    expect(baseAngle(ctx)).toBeCloseTo(Math.PI / 2)
  })
})

describe('fan', () => {
  it('spawns the requested number of bullets', () => {
    const { ctx, spawned } = makeCtx()
    fan(ctx, 5, 0.3, 200)
    expect(spawned).toHaveLength(5)
  })

  it('centers bullets around baseAngle', () => {
    const { ctx, spawned } = makeCtx()
    fan(ctx, 3, 0.2, 200)
    const angles = spawned.map(b => Math.atan2(b.vy, b.vx))
    const base = Math.PI / 2
    expect(angles[0]).toBeCloseTo(base - 0.2)
    expect(angles[1]).toBeCloseTo(base)
    expect(angles[2]).toBeCloseTo(base + 0.2)
  })

  it('spawns bullets at enemy position', () => {
    const { ctx, spawned } = makeCtx()
    fan(ctx, 3, 0.2, 200)
    for (const bullet of spawned) {
      expect(bullet.x).toBe(400)
      expect(bullet.y).toBe(100)
    }
  })
})

describe('ring', () => {
  it('spawns count bullets evenly around the circle', () => {
    const { ctx, spawned } = makeCtx()
    ring(ctx, 8, 200)
    expect(spawned).toHaveLength(8)
    const speeds = spawned.map(b => Math.hypot(b.vx, b.vy))
    for (const speed of speeds) {
      expect(speed).toBeCloseTo(200)
    }
  })

  it('distributes bullets at 360/count degree intervals', () => {
    const { ctx, spawned } = makeCtx()
    ring(ctx, 4, 100)
    const angles = spawned.map(b => Math.atan2(b.vy, b.vx))
    expect(angles[0]).toBeCloseTo(0)
    expect(angles[1]).toBeCloseTo(Math.PI / 2)
    expect(angles[2]).toBeCloseTo(Math.PI)
    expect(angles[3]).toBeCloseTo(-Math.PI / 2)
  })

  it('forwards color to each spawn call', () => {
    const { ctx, spawned } = makeCtx()
    ring(ctx, 3, 100, 0xff0000)
    for (const bullet of spawned) {
      expect(bullet.color).toBe(0xff0000)
    }
  })
})

describe('spiral', () => {
  // #37: 1 回の呼び出しで腕 × ステップ数分を出し切り、基準角
  // (spiralAngleRef) は進めない (一発完結化に合わせた最小修正)
  it('spawns arms * steps bullets in a single call', () => {
    const { ctx, spawned } = makeCtx()
    spiral(ctx, 2, 11, 100)
    expect(spawned).toHaveLength(22)
  })

  it('does not advance spiralAngleRef', () => {
    const { ctx } = makeCtx()
    spiral(ctx, 2, 11, 100)
    expect(ctx.spiralAngleRef.value).toBeCloseTo(0)
  })

  // C (#37 テスト追随): 角度列は offset + step × 0.36 + arm × 2π/arms の
  // 完全列で、ステップ外周 → 腕の順に出る
  it('SPIRAL_STEP_ANGLE is fixed at 0.36 rad', () => {
    expect(SPIRAL_STEP_ANGLE).toBe(0.36)
  })

  it('emits the full angle sequence offset + step*0.36 + arm*2π/arms in order', () => {
    const { ctx, spawned } = makeCtx({ spiralAngleRef: { value: 0.7 } })
    spiral(ctx, 2, 3, 100)
    const expectedAngles: number[] = []
    for (let step = 0; step < 3; step += 1) {
      for (let arm = 0; arm < 2; arm += 1) {
        expectedAngles.push(0.7 + step * SPIRAL_STEP_ANGLE + (Math.PI * 2 * arm) / 2)
      }
    }
    expect(spawned).toHaveLength(expectedAngles.length)
    spawned.forEach((bullet, i) => {
      expect(bullet.vx).toBeCloseTo(Math.cos(expectedAngles[i]) * 100)
      expect(bullet.vy).toBeCloseTo(Math.sin(expectedAngles[i]) * 100)
    })
  })

  it('uses a non-zero spiralAngleRef as the base angle without advancing it', () => {
    const { ctx, spawned } = makeCtx({ spiralAngleRef: { value: 1.3 } })
    spiral(ctx, 1, 1, 100)
    expect(Math.atan2(spawned[0].vy, spawned[0].vx)).toBeCloseTo(1.3)
    expect(ctx.spiralAngleRef.value).toBe(1.3)
  })

  it('produces an identical angle sequence on a second call with the same ref', () => {
    const first = makeCtx({ spiralAngleRef: { value: 0.5 } })
    spiral(first.ctx, 3, 4, 100)
    const second = makeCtx({ spiralAngleRef: { value: 0.5 } })
    spiral(second.ctx, 3, 4, 100)
    expect(second.spawned.map(b => [b.vx, b.vy])).toEqual(
      first.spawned.map(b => [b.vx, b.vy]),
    )
  })

  it('gives every spiral bullet exactly the requested speed', () => {
    const { ctx, spawned } = makeCtx()
    spiral(ctx, 3, 9, 200)
    for (const bullet of spawned) {
      expect(Math.hypot(bullet.vx, bullet.vy)).toBeCloseTo(200)
    }
  })
})

describe('rotating', () => {
  // #37: 1 回の呼び出しで count × rings 分を出し切り、基準角
  // (rotationAngleRef) は進めない (一発完結化に合わせた最小修正)
  it('spawns count * rings bullets in a single call', () => {
    const { ctx, spawned } = makeCtx()
    rotating(ctx, 6, 4, 0.35, 200)
    expect(spawned).toHaveLength(24)
  })

  it('does not advance rotationAngleRef', () => {
    const { ctx } = makeCtx()
    rotating(ctx, 6, 4, 0.35, 200)
    expect(ctx.rotationAngleRef.value).toBeCloseTo(0)
  })

  // C (#37 テスト追随): 重ごとの回転ずれは ringStep の累積で、
  // #32 (+0.35) と #33 (−0.35) は符号反転の鏡像になる
  it('offsets each ring by ringStep * ringIndex from the base angle', () => {
    const { ctx, spawned } = makeCtx()
    rotating(ctx, 6, 4, 0.35, 200)
    for (let ringIndex = 0; ringIndex < 4; ringIndex += 1) {
      const firstOfRing = spawned[ringIndex * 6]
      expect(Math.atan2(firstOfRing.vy, firstOfRing.vx)).toBeCloseTo(ringIndex * 0.35)
    }
  })

  it('offsets each ring by -0.35 * ringIndex for the counter-clockwise variant', () => {
    const { ctx, spawned } = makeCtx()
    rotating(ctx, 6, 4, -0.35, 200)
    for (let ringIndex = 0; ringIndex < 4; ringIndex += 1) {
      const firstOfRing = spawned[ringIndex * 6]
      expect(Math.atan2(firstOfRing.vy, firstOfRing.vx)).toBeCloseTo(-ringIndex * 0.35)
    }
  })

  it('the +0.35 and -0.35 sequences are mirror images across each ring', () => {
    // 重のねじれ方向だけが反転するため、鏡像の対応は「同じ重の
    // index を反転した弾」同士になる (angle_ccw(r, i) = -angle_cw(r, -i))
    const cw = makeCtx()
    rotating(cw.ctx, 6, 4, 0.35, 200)
    const ccw = makeCtx()
    rotating(ccw.ctx, 6, 4, -0.35, 200)
    expect(ccw.spawned).toHaveLength(cw.spawned.length)
    for (let ringIndex = 0; ringIndex < 4; ringIndex += 1) {
      for (let i = 0; i < 6; i += 1) {
        const mirrored = cw.spawned[ringIndex * 6 + ((6 - i) % 6)]
        const bullet = ccw.spawned[ringIndex * 6 + i]
        expect(bullet.vx).toBeCloseTo(mirrored.vx)
        expect(bullet.vy).toBeCloseTo(-mirrored.vy)
      }
    }
  })

  it('gives every rotating bullet exactly the requested speed', () => {
    const { ctx, spawned } = makeCtx()
    rotating(ctx, 6, 4, 0.35, 200)
    for (const bullet of spawned) {
      expect(Math.hypot(bullet.vx, bullet.vy)).toBeCloseTo(200)
    }
  })
})
