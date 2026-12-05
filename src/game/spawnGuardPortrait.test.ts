import { describe, expect, it } from 'vitest'
import type { Bullet, Enemy } from '../types/GameState'
import { areaCenter } from './areas'
import { computeAreaDanger, DANGER_THRESHOLD } from './danger'
import { getActiveLayout, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'
import { FIZZLE_HORIZON_MS, SpawnGuard } from './spawnGuard'

// ---------------------------------------------------------------------------
// #28 縦向きレイアウトでの SpawnGuard (TC-L-18〜TC-L-25)
//
// #28 S2 以降、SpawnGuard はレイアウトをメソッド引数で明示的に受け取る
// ため、縦向きテストは PORTRAIT_LAYOUT を各呼び出しへ渡すだけでよく、
// グローバルなアクティブレイアウトの差し替え・復元は不要になった
// (旧構造は beforeEach/afterEach で setActiveLayout を切り替えていた)。
// TC-L-25 はその不変条件 (引数で渡したレイアウトで判定し、グローバル
// 状態には触れない) を担保する形に変わっている。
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
  it('TC-L-18: 縦向きで弾が無ければ wouldBlanketAllAreas は false、全 9 エリア装填では true', () => {
    const guard = new SpawnGuard()
    expect(
      guard.wouldBlanketAllAreas(bullet(242, 100, 0, 200), [], [], player, 0, PORTRAIT_LAYOUT),
    ).toBe(false)

    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i, PORTRAIT_LAYOUT)
      bullets.push(bullet(c.x, c.y))
    }
    // 前提: 縦向き幾何でも全エリアがガード閾値 (2.2 - 1.65 = 0.55) 以上
    const scores = computeAreaDanger(bullets, [], PORTRAIT_LAYOUT)
    expect(scores.every(s => s >= DANGER_THRESHOLD - 1.65)).toBe(true)
    expect(
      guard.wouldBlanketAllAreas(bullet(242, 100, 0, 200), bullets, [], player, 0, PORTRAIT_LAYOUT),
    ).toBe(true)
  })

  it('TC-L-19: 縦向きで全エリア赤のとき planFizzle は救済弾を返し、除去後に 1 エリアが閾値未満になる', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i, PORTRAIT_LAYOUT)
      bullets.push(bullet(c.x, c.y), bullet(c.x + 10, c.y), bullet(c.x - 10, c.y))
    }
    const ids = guard.planFizzle(bullets, [], player, 0, FIZZLE_HORIZON_MS, PORTRAIT_LAYOUT)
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
        expect(guard.enemySpawnOk(x, vy, [], PORTRAIT_LAYOUT)).toBe(true)
      }
    }
  })

  it('TC-L-21: 先読み上限 (8200ms) 内で初めて重なる遅い重なりを enemySpawnOk は見逃さない', () => {
    // 注: ここで使う vy (既存敵 10 / 候補 58) は実ゲームの敵の落下速度
    // 範囲 (100〜200) の外であり、実プレイでは到達しない。本テストは
    // 先読みホライズンの境界を固定する特性化テストであり、「先読み
    // 漏れ」の指摘と誤読しないこと (TC-L-22 も同じ)
    // 構成: 既存の敵は中央列の下段エリア (600, vy=10) に居て単独寄与は
    // 1.7 (上限 1.85 未満)。候補 (vy=58) の 1.0 秒投影が下段エリアへ
    // 初めて届くのは t=7950ms で、旧ホライズン 7000ms では見逃す。
    // (同列・同速 vy=100 の対は t=0 から重なるため、ホライズンの検証には
    // 「初めて重なる時刻が遅い」この構成を使う)
    const guard = new SpawnGuard()
    const existing = enemy(242, 600, 10)
    expect(guard.enemySpawnOk(242, 58, [existing], PORTRAIT_LAYOUT)).toBe(false)
    // 対照: 別の列の候補は重ならない
    expect(guard.enemySpawnOk(100, 58, [existing], PORTRAIT_LAYOUT)).toBe(true)
  })

  it('TC-L-22 (特性化): enemySpawnOk の先読み上限境界 — 重なりが 8100/8200ms で始まる候補は false、8250ms で始まる候補は true', () => {
    // 注: vy=56〜57 の候補と vy=10 の既存敵は実ゲームの敵の落下速度
    // 範囲 (100〜200) の外で実プレイでは到達しない (TC-L-21 の注記参照)。
    // 既存の敵 (242, 600, vy=10) の下段エリア寄与 1.7 に対し、候補の
    // 1.0 秒投影 (+0.3) が初めて届く時刻は候補の vy で決まる:
    // vy=57 → t=8100ms、vy=56.5 → t=8200ms、vy=56 → t=8250ms (上限外)。
    // ループ上限 t <= 8200ms (刻み 50ms) の現行挙動を仕様として固定する
    const guard = new SpawnGuard()
    const existing = enemy(242, 600, 10)
    expect(guard.enemySpawnOk(242, 57, [existing], PORTRAIT_LAYOUT)).toBe(false)
    expect(guard.enemySpawnOk(242, 56.5, [existing], PORTRAIT_LAYOUT)).toBe(false)
    expect(guard.enemySpawnOk(242, 56, [existing], PORTRAIT_LAYOUT)).toBe(true)
  })

  it('TC-L-23: 画面外除去の境界 (bottom+30) — y=777 の敵は残って重なり y=778 の敵は除去される', () => {
    // 除去判定は e.y > bottom+30 (縦向きでは 777) の厳密 >。
    // vy=0 で下端に留まる敵: y=777 は先読み中ずっと残り、候補 (vy=100) が
    // 下段エリアへ来た時点で寄与が重なって false。y=778 は初回スコア後に
    // 除去されるため、候補単独の寄与 (最大 1.7) では上限に達せず true
    const guard = new SpawnGuard()
    expect(guard.enemySpawnOk(242, 100, [enemy(242, 777, 0)], PORTRAIT_LAYOUT)).toBe(false)
    expect(guard.enemySpawnOk(242, 100, [enemy(242, 778, 0)], PORTRAIT_LAYOUT)).toBe(true)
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

    guard.wouldBlanketAllAreas(candidate, bullets, enemies, player, 0, PORTRAIT_LAYOUT)
    guard.planFizzle(bullets, enemies, player, 0, FIZZLE_HORIZON_MS, PORTRAIT_LAYOUT)
    guard.enemySpawnOk(242, 200, enemies, PORTRAIT_LAYOUT)

    expect(bullets).toEqual(snapshot.bullets)
    expect(candidate).toEqual(snapshot.candidate)
    expect(enemies).toEqual(snapshot.enemies)

    const frozen = bullet(200, 200, 50, 50)
    Object.freeze(frozen)
    Object.freeze(frozen.data)
    Object.freeze(frozen.flags)
    expect(() =>
      guard.wouldBlanketAllAreas(candidate, [frozen], [], player, 0, PORTRAIT_LAYOUT),
    ).not.toThrow()
    expect(() =>
      guard.planFizzle([frozen], [], player, 0, FIZZLE_HORIZON_MS, PORTRAIT_LAYOUT),
    ).not.toThrow()
  })
})

describe('レイアウト引数の明示性 (TC-L-25)', () => {
  it('TC-L-25: 引数で渡した縦向きレイアウトで判定し、アクティブレイアウト (横向き) には触れない', () => {
    // #28 S2 以前は SpawnGuard が getActiveLayout() を直接参照していた
    // ため、縦向きの判定にはグローバルの差し替えが必須だった。引数化
    // 以降は、アクティブが横向きのままでも縦向き幾何で判定でき、かつ
    // 判定の前後でグローバル状態が変わらないことを固定する
    expect(getActiveLayout()).toBe(LANDSCAPE_LAYOUT)
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i, PORTRAIT_LAYOUT)
      bullets.push(bullet(c.x, c.y))
    }
    // 縦向き幾何では全エリア装填 = 詰み判定 (横向き幾何では弾の位置が
    // エリア外へ寄るため同じ結果にはならない)
    expect(
      guard.wouldBlanketAllAreas(bullet(242, 100, 0, 200), bullets, [], player, 0, PORTRAIT_LAYOUT),
    ).toBe(true)
    expect(getActiveLayout()).toBe(LANDSCAPE_LAYOUT)
  })
})
