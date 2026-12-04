import { describe, expect, it } from 'vitest'
import type { Bullet, Enemy } from '../types/GameState'
import { areaCenter } from './areas'
import { SpawnGuard } from './spawnGuard'

let nextId = 1
const bullet = (x: number, y: number, vx = 0, vy = 0): Bullet => ({
  id: nextId++,
  x,
  y,
  vx,
  vy,
  radius: 2.2,
  alive: true,
  color: 0xff66ff,
  size: 4,
  spawnedAt: 0,
  lifespan: 6000,
  flags: {},
  data: {},
})

const enemy = (x: number, y: number, vy: number): Enemy => ({
  id: nextId++,
  x,
  y,
  vx: 0,
  vy,
  radius: 15,
  alive: true,
  patternId: 1,
  spawnedAt: 0,
  shootIntervalMs: 1000,
  nextShootAt: 1500,
  spiralAngle: 0,
  rotationAngle: 0,
})

const player = { x: 430, y: 510 }

describe('SpawnGuard.wouldBlanketAllAreas', () => {
  it('弾が無ければ候補弾はスポーンできる', () => {
    const guard = new SpawnGuard()
    expect(guard.wouldBlanketAllAreas(bullet(430, 100, 0, 200), [], [], player, 0)).toBe(false)
  })

  it('全エリアに弾が 1 発ずつある状態 (ガード閾値超え) ではスポーンしない', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      bullets.push(bullet(c.x, c.y))
    }
    expect(guard.wouldBlanketAllAreas(bullet(430, 100, 0, 200), bullets, [], player, 0)).toBe(true)
  })

  it('判定は入力の弾オブジェクトを変更しない', () => {
    const guard = new SpawnGuard()
    const existing = bullet(200, 200, 50, 50)
    const candidate = bullet(430, 100, 0, 200)
    guard.wouldBlanketAllAreas(candidate, [existing], [], player, 0)
    expect(existing.x).toBe(200)
    expect(existing.y).toBe(200)
    expect(candidate.x).toBe(430)
    expect(candidate.y).toBe(100)
  })
})

describe('SpawnGuard.planFizzle', () => {
  it('詰みが予測されなければ null', () => {
    const guard = new SpawnGuard()
    expect(guard.planFizzle([], [], player, 0)).toBeNull()
    const c = areaCenter(4)
    expect(guard.planFizzle([bullet(c.x, c.y)], [], player, 0)).toBeNull()
  })

  it('全エリアが実弾で赤い状態では、救済エリアの寄与弾を返す', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      // 各エリアに静止弾 3 発 (スコア 3.0 で全エリア危険)
      bullets.push(bullet(c.x, c.y), bullet(c.x + 10, c.y), bullet(c.x - 10, c.y))
    }
    const ids = guard.planFizzle(bullets, [], player, 0)
    expect(ids).not.toBeNull()
    expect(ids!.size).toBeGreaterThan(0)
    // 返された弾を除けば、少なくとも 1 エリアは危険でなくなる
    const remaining = bullets.filter(b => !ids!.has(b.id))
    expect(remaining.length).toBeLessThan(bullets.length)
  })
})

describe('SpawnGuard.enemySpawnOk', () => {
  it('敵が居なければどの位置でもスポーンできる (単独の最大寄与 1.7 < 上限)', () => {
    const guard = new SpawnGuard()
    expect(guard.enemySpawnOk(430, 100, [])).toBe(true)
    expect(guard.enemySpawnOk(150, 200, [])).toBe(true)
  })

  it('同じ列を追い越して寄与が重なる位置にはスポーンさせない', () => {
    const guard = new SpawnGuard()
    // 既存の敵が列中央をゆっくり落下中。真後ろから速い敵を出すと
    // 同じエリア内で寄与が重なり、敵だけで赤くなってしまう
    const existing = enemy(430, 0, 100)
    expect(guard.enemySpawnOk(430, 200, [existing])).toBe(false)
    // 別の列なら寄与は重ならない
    expect(guard.enemySpawnOk(150, 200, [existing])).toBe(true)
  })
})
