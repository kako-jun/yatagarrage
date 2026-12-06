import { describe, expect, it } from 'vitest'
import type { Bullet, Enemy } from '../types/GameState'
import {
  shellBurstDurationMs,
  shellRiseDecelForPlayAreaHeight,
  shellScaleForPlayAreaHeight,
} from '../types/GameState'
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

// #37 の最小追随: burstAt / riseDecel を持つ玉ファクトリ (spawnGuard.test.ts と同じ流儀)
const enemy = (
  x: number,
  y: number,
  vy: number,
  vx = 0,
  burstAt = Number.MAX_SAFE_INTEGER,
  riseDecel = 0,
): Enemy => ({
  id: nextId++,
  x,
  y,
  vx,
  vy,
  radius: 15,
  alive: true,
  patternId: 1,
  spawnedAt: 0,
  burstAt,
  riseDecel,
  spiralAngle: 0,
  rotationAngle: 0,
})

/** 縦向き中央エリア中心のプレイヤー */
const player = { x: 242, y: 373.5 }

// 縦向きの実パラメータ (#37 レビュー第 2 巡 nit-2): 本番の
// GameScene.launchShell は初速・減速をプレイエリア高さ比
// (shellScaleForPlayAreaHeight) でスケールして enemySpawnOk へ渡す。
// 縦向き (高さ 747) では倍率 = 747/560 ≈ 1.334 となり、初速は基本速度
// 400〜500 (GameScene の SHELL_VY0_SPEED_MIN/MAX) のスケール済み
// ≈ -534〜-667、実効減速は 300 のスケール済み ≈ 400.2 になる。
// 縦向きの guard 判定はこの実パラメータで固定する (未スケールの
// -400/-500 や SHELL_RISE_DECEL = 300 を渡すと実機とずれる)
const PORTRAIT_PLAY_AREA_HEIGHT =
  PORTRAIT_LAYOUT.playArea.bottom - PORTRAIT_LAYOUT.playArea.top // 747
const PORTRAIT_RISE_DECEL = shellRiseDecelForPlayAreaHeight(PORTRAIT_PLAY_AREA_HEIGHT) // ≈ 400.2
/** 基本速度 (横向き初速の絶対値) を縦向きの実効初速へスケールする */
const portraitVy = (baseSpeed: number): number =>
  -baseSpeed * shellScaleForPlayAreaHeight(PORTRAIT_PLAY_AREA_HEIGHT)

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

  it('TC-L-20: 縦向きで玉が居なければ enemySpawnOk はプレイエリア全幅・初速両極 (実効 ≈-534/-667) で true', () => {
    const guard = new SpawnGuard()
    for (let x = PORTRAIT_LAYOUT.playArea.left; x <= PORTRAIT_LAYOUT.playArea.right; x += 37) {
      // 初速両極は本番が渡すスケール済み値 (基本速度 400 / 500 × 倍率 ≈ 1.334)
      for (const vy of [portraitVy(400), portraitVy(500)]) {
        expect(guard.enemySpawnOk(x, vy, [], 0, PORTRAIT_LAYOUT)).toBe(true)
      }
    }
  })

  it('TC-L-21: 縦向きでも同じ列で寄与が重なる位置には打ち上げさせない', () => {
    // #37 で玉モデルに合わせて書き換え。旧 TC-L-21 / TC-L-22 (落下敵の
    // 先読みホライズン境界の特性化) と旧 TC-L-23 (下端 +30 除去境界) は
    // 落下モデルの消滅に伴い削除した (玉は導火時刻で開花して消える)
    const guard = new SpawnGuard()
    // 既存玉・候補とも縦向きの実パラメータ (初速 ≈ -600.3、減速 ≈ 400.2)。
    // 導火時間は初速/減速の比がスケール不変なので 1320ms
    // (未スケール -450 / 300 のときと同値)
    const vy = portraitVy(450)
    const existing = enemy(
      242,
      700,
      vy,
      0,
      shellBurstDurationMs(vy, PORTRAIT_RISE_DECEL),
      PORTRAIT_RISE_DECEL,
    )
    expect(guard.enemySpawnOk(242, vy, [existing], 0, PORTRAIT_LAYOUT)).toBe(false)
    // 対照: 別の列の候補は重ならない
    expect(guard.enemySpawnOk(100, vy, [existing], 0, PORTRAIT_LAYOUT)).toBe(true)
  })

  it('DT-1 縦: 縦向きでも既存玉が先に開花すれば同じ列に打ち上げできる', () => {
    const guard = new SpawnGuard()
    // 既存玉は burstAt = 100ms で、候補が同じ列を上昇して寄与が
    // 重なる前に開花して消える。初速・減速は縦向きの実パラメータ
    // (初速 ≈ -600.3、減速 ≈ 400.2) に合わせる
    const existing = enemy(242, 400, portraitVy(450), 0, 100, PORTRAIT_RISE_DECEL)
    expect(guard.enemySpawnOk(242, portraitVy(450), [existing], 0, PORTRAIT_LAYOUT)).toBe(true)
  })

  it('DT-1 縦: 縦向きでも隣の列の実物理の玉とは部分重なり (接近寄与のみ) で打ち上げできる', () => {
    const guard = new SpawnGuard()
    // 既存玉は縦向きの実パラメータ (初速 ≈ -600.3、減速 ≈ 400.2)。
    // 導火時間は shellBurstDurationMs(スケール済み初速, 実効減速)
    // = 1320ms で、初速/減速の比が不変なため未スケール
    // (-450 / SHELL_RISE_DECEL = 300) の従来値と一致する
    const vy = portraitVy(450)
    const existing = enemy(
      380.7,
      700,
      vy,
      0,
      shellBurstDurationMs(vy, PORTRAIT_RISE_DECEL),
      PORTRAIT_RISE_DECEL,
    )
    expect(guard.enemySpawnOk(242, vy, [existing], 0, PORTRAIT_LAYOUT)).toBe(true)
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
    guard.enemySpawnOk(242, 200, enemies, 0, PORTRAIT_LAYOUT)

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
