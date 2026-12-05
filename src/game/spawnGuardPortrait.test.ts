import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Bullet, Enemy } from '../types/GameState'
import { areaCenter } from './areas'
import { computeAreaDanger, DANGER_THRESHOLD } from './danger'
import {
  getActiveLayout,
  LANDSCAPE_LAYOUT,
  PORTRAIT_LAYOUT,
  setActiveLayout,
} from './layout'
import { SpawnGuard } from './spawnGuard'

// ---------------------------------------------------------------------------
// #28 縦向きレイアウトでの SpawnGuard (TC-L-18〜TC-L-25)
//
// spawnGuard はアクティブなレイアウト (グローバル) を参照するため、
// 縦向きテストは setActiveLayout(PORTRAIT_LAYOUT) を前提にする。
// 復元漏れは他のテストファイルを汚染する事故パターンになるため、
// このファイルの全 describe は beforeEach で縦向き化し、afterEach で
// 必ず LANDSCAPE_LAYOUT へ復元する構造にする (TC-L-25 が担保する)。
// ---------------------------------------------------------------------------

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

const enemy = (x: number, y: number, vy: number, vx = 0): Enemy => ({
  id: nextId++,
  x,
  y,
  vx,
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

/** 縦向き中央エリア中心のプレイヤー */
const player = { x: 242, y: 373.5 }

describe('SpawnGuard 縦向き (TC-L-18〜TC-L-24)', () => {
  beforeEach(() => {
    setActiveLayout(PORTRAIT_LAYOUT)
  })
  afterEach(() => {
    setActiveLayout(LANDSCAPE_LAYOUT)
  })

  it('TC-L-18: 縦向きで弾が無ければ wouldBlanketAllAreas は false、全 9 エリア装填では true', () => {
    const guard = new SpawnGuard()
    expect(guard.wouldBlanketAllAreas(bullet(242, 100, 0, 200), [], [], player, 0)).toBe(false)

    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i, PORTRAIT_LAYOUT)
      bullets.push(bullet(c.x, c.y))
    }
    // 前提: 縦向き幾何でも全エリアがガード閾値 (2.2 - 1.65 = 0.55) 以上
    const scores = computeAreaDanger(bullets, [], PORTRAIT_LAYOUT)
    expect(scores.every(s => s >= DANGER_THRESHOLD - 1.65)).toBe(true)
    expect(guard.wouldBlanketAllAreas(bullet(242, 100, 0, 200), bullets, [], player, 0)).toBe(true)
  })

  it('TC-L-19: 縦向きで全エリア赤のとき planFizzle は救済弾を返し、除去後に 1 エリアが閾値未満になる', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i, PORTRAIT_LAYOUT)
      bullets.push(bullet(c.x, c.y), bullet(c.x + 10, c.y), bullet(c.x - 10, c.y))
    }
    const ids = guard.planFizzle(bullets, [], player, 0)
    expect(ids).not.toBeNull()
    expect(ids!.size).toBeGreaterThan(0)
    const remaining = bullets.filter(b => !ids!.has(b.id))
    const scores = computeAreaDanger(remaining, [], PORTRAIT_LAYOUT)
    expect(scores.some(s => s < DANGER_THRESHOLD)).toBe(true)
  })

  it('TC-L-20: 縦向きで敵が居なければ enemySpawnOk はプレイエリア全幅・速度両極で true', () => {
    const guard = new SpawnGuard()
    for (let x = PORTRAIT_LAYOUT.playArea.left; x <= PORTRAIT_LAYOUT.playArea.right; x += 37) {
      for (const vy of [100, 200]) {
        expect(guard.enemySpawnOk(x, vy, [])).toBe(true)
      }
    }
  })

  it('TC-L-21: 先読み上限 (8200ms) 内で初めて重なる遅い重なりを enemySpawnOk は見逃さない', () => {
    // 構成: 既存の敵は中央列の下段エリア (600, vy=10) に居て単独寄与は
    // 1.7 (上限 1.85 未満)。候補 (vy=58) の 1.0 秒投影が下段エリアへ
    // 初めて届くのは t=7950ms で、旧ホライズン 7000ms では見逃す。
    // (同列・同速 vy=100 の対は t=0 から重なるため、ホライズンの検証には
    // 「初めて重なる時刻が遅い」この構成を使う)
    const guard = new SpawnGuard()
    const existing = enemy(242, 600, 10)
    expect(guard.enemySpawnOk(242, 58, [existing])).toBe(false)
    // 対照: 別の列の候補は重ならない
    expect(guard.enemySpawnOk(100, 58, [existing])).toBe(true)
  })

  it('TC-L-22 (特性化): enemySpawnOk の先読み上限境界 — 重なりが 8100/8200ms で始まる候補は false、8250ms で始まる候補は true', () => {
    // 既存の敵 (242, 600, vy=10) の下段エリア寄与 1.7 に対し、候補の
    // 1.0 秒投影 (+0.3) が初めて届く時刻は候補の vy で決まる:
    // vy=57 → t=8100ms、vy=56.5 → t=8200ms、vy=56 → t=8250ms (上限外)。
    // ループ上限 t <= 8200ms (刻み 50ms) の現行挙動を仕様として固定する
    const guard = new SpawnGuard()
    const existing = enemy(242, 600, 10)
    expect(guard.enemySpawnOk(242, 57, [existing])).toBe(false)
    expect(guard.enemySpawnOk(242, 56.5, [existing])).toBe(false)
    expect(guard.enemySpawnOk(242, 56, [existing])).toBe(true)
  })

  it('TC-L-23: 画面外除去の境界 (bottom+30) — y=777 の敵は残って重なり y=778 の敵は除去される', () => {
    // 除去判定は e.y > bottom+30 (縦向きでは 777) の厳密 >。
    // vy=0 で下端に留まる敵: y=777 は先読み中ずっと残り、候補 (vy=100) が
    // 下段エリアへ来た時点で寄与が重なって false。y=778 は初回スコア後に
    // 除去されるため、候補単独の寄与 (最大 1.7) では上限に達せず true
    const guard = new SpawnGuard()
    expect(guard.enemySpawnOk(242, 100, [enemy(242, 777, 0)])).toBe(false)
    expect(guard.enemySpawnOk(242, 100, [enemy(242, 778, 0)])).toBe(true)
  })

  it('TC-L-24: 縦向きでも 3 メソッドは入力を変更せず、freeze 入力で例外を投げない', () => {
    const guard = new SpawnGuard()
    const c = areaCenter(4, PORTRAIT_LAYOUT)
    const bullets: Bullet[] = [
      { ...bullet(c.x, c.y, 50, -30), flags: { homing: true }, data: { homingDelay: 5 } },
      bullet(100, 700, -80, 60),
    ]
    const candidate = bullet(242, 100, 0, 200)
    const enemies: Enemy[] = [enemy(242, 0, 100)]
    const snapshot = JSON.parse(JSON.stringify({ bullets, candidate, enemies })) as {
      bullets: Bullet[]
      candidate: Bullet
      enemies: Enemy[]
    }

    guard.wouldBlanketAllAreas(candidate, bullets, enemies, player, 0)
    guard.planFizzle(bullets, enemies, player, 0)
    guard.enemySpawnOk(242, 200, enemies)

    expect(bullets).toEqual(snapshot.bullets)
    expect(candidate).toEqual(snapshot.candidate)
    expect(enemies).toEqual(snapshot.enemies)

    const frozen = bullet(200, 200, 50, 50)
    Object.freeze(frozen)
    Object.freeze(frozen.data)
    Object.freeze(frozen.flags)
    expect(() => guard.wouldBlanketAllAreas(candidate, [frozen], [], player, 0)).not.toThrow()
    expect(() => guard.planFizzle([frozen], [], player, 0)).not.toThrow()
  })
})

describe('グローバル汚染防止 (TC-L-25)', () => {
  it('TC-L-25: 縦向きテストの後始末でアクティブレイアウトは LANDSCAPE へ復元されている', () => {
    // この describe には beforeEach の縦向き化が無い。上の describe の
    // afterEach が復元を漏らすと、ここが PORTRAIT のままになって落ちる
    expect(getActiveLayout()).toBe(LANDSCAPE_LAYOUT)
  })
})
