import { describe, expect, it } from 'vitest'
import type { Bullet, Enemy } from '../types/GameState'
import { SHELL_RISE_DECEL, shellBurstDurationMs } from '../types/GameState'
import { areaCenter, areaRect } from './areas'
import { computeAreaDanger, DANGER_THRESHOLD } from './danger'
import { LANDSCAPE_LAYOUT } from './layout'
import { FIZZLE_MARGIN, SpawnGuard } from './spawnGuard'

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

// #37 の最小追随: 旧 shootIntervalMs / nextShootAt を burstAt / riseDecel に
// 置き換えたファクトリ。デフォルト (burstAt = Number.MAX_SAFE_INTEGER・
// riseDecel = 0) は「先読み期間内に開花しない玉」であり、従来テストが
// 前提にした「等速直線で動き続ける敵本体」の配置を保つための既定である
// ことを明示する。実物理の玉 (riseDecel = SHELL_RISE_DECEL、
// burstAt = now + shellBurstDurationMs(vy)) の代表ケースは
// 「玉モデル追加観点 (DT-1)」の describe で別途担保する
const enemy = (
  x: number,
  y: number,
  vy: number,
  burstAt = Number.MAX_SAFE_INTEGER,
  riseDecel = 0,
): Enemy => ({
  id: nextId++,
  x,
  y,
  vx: 0,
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
  it('玉が居なければどの位置でも打ち上げできる (単独の最大寄与 1.7 < 上限)', () => {
    const guard = new SpawnGuard()
    expect(guard.enemySpawnOk(430, -450, [], 0)).toBe(true)
    expect(guard.enemySpawnOk(150, -500, [], 0)).toBe(true)
  })

  it('同じ列で寄与が重なる位置には打ち上げさせない', () => {
    const guard = new SpawnGuard()
    // 既存の玉が下段エリアを上昇中。同じ列へ打ち上げると下段エリアで
    // 寄与が重なり、玉だけで赤くなってしまう
    const existing = enemy(430, 520, -450)
    expect(guard.enemySpawnOk(430, -450, [existing], 0)).toBe(false)
    // 別の列なら寄与は重ならない
    expect(guard.enemySpawnOk(150, -450, [existing], 0)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 追加テスト (観点表 WB / PF / ES / REG: テスト設計エージェントの観点表に基づく)
//
// 重力に関する注意: 先読みは重力場込みで本物と同じ規則で進むため、
// 静止弾でも 1〜3 秒の間に隣エリアへ流れることがある (実測: エリア 5
// 中央の静止弾が 2 秒後にエリア 8 のスコアを 2.65 にした)。そのため
// 「時間が経ってもブランケットにならない」系の否定テストは、重力源の
// 位相 (nowMs) で結果が変わる。GRAVITY_PHASE_MS = 8000 は、spawnedAt を
// nowMs に揃えた実プレイ相当の条件で「装填済みエリアだけではエリア 8 が
// 先読み期間内に危険にならない」ことを実測で確認した位相であり、
// 否定テストはこの位相に固定して決定性を担保する。
const GRAVITY_PHASE_MS = 8000

const richBullet = (
  x: number,
  y: number,
  vx = 0,
  vy = 0,
  extra: Partial<Bullet> = {},
  spawnedAt = 0,
): Bullet => ({
  ...bullet(x, y, vx, vy),
  spawnedAt,
  ...extra,
})

/** 指定エリアを除き各エリア中央に静止弾を per 発ずつ置く */
const loadedAreas = (skip: number[], per = 1, spawnedAt = 0): Bullet[] => {
  const bs: Bullet[] = []
  for (let i = 0; i < 9; i++) {
    if (skip.includes(i)) continue
    const c = areaCenter(i)
    for (let k = 0; k < per; k++) bs.push(richBullet(c.x, c.y, 0, 0, {}, spawnedAt))
  }
  return bs
}

describe('SpawnGuard.wouldBlanketAllAreas 先読みとマージン境界', () => {
  it('WB-02: t=0 では未完成でも、先読み期間内に最後のエリアへ弾が到達してブランケットになる場合は true', () => {
    const guard = new SpawnGuard()
    const existing = loadedAreas([8])
    // エリア 8 (右下) へ向け、到達まで約 1.5 秒かかる候補弾
    const candidate = bullet(183.3, 466.7, 250, 0)
    // 前提: t=0 では全エリア危険 (実閾値 2.2) ではない。特にエリア 8 は 0
    const atStart = computeAreaDanger([...existing, candidate], [])
    expect(atStart.every(s => s >= DANGER_THRESHOLD)).toBe(false)
    expect(atStart[8]).toBeLessThan(DANGER_THRESHOLD)
    expect(guard.wouldBlanketAllAreas(candidate, existing, [], player, 0)).toBe(true)
  })

  it('WB-04: 最後のエリアが投影 1 件分ちょうど (+0.55 = ガード限界) に達すると true', () => {
    const guard = new SpawnGuard()
    // エリア 8 への寄与が 0.7 秒後の投影 1 件だけになる候補弾
    const candidate = bullet(300, 466.7, 300, 0)
    expect(computeAreaDanger([candidate], [])[8]).toBeCloseTo(0.55, 10)
    expect(guard.wouldBlanketAllAreas(candidate, loadedAreas([8]), [], player, 0)).toBe(true)
  })

  it('WB-04: 最後のエリアへの寄与が接近分のみ (+0.35 < ガード限界) では false', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    // エリア 8 の境界から 46px 以内に静止するが、内部にも投影先にも入らない候補弾
    const candidate = richBullet(520, 466.7, 0, 0, {}, now)
    expect(computeAreaDanger([candidate], [])[8]).toBeCloseTo(0.35, 10)
    expect(guard.wouldBlanketAllAreas(candidate, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })

  it('WB-03: ブランケット完成が先読み期間 (3000ms) の先にある遅い弾では false', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const candidate = richBullet(100, 466.7, 50, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(candidate, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })

  it('WB-06: 安全なエリアに候補弾が一切触れなければ false', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const candidate = richBullet(183.3, 93.3, 0, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(candidate, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })

  it('WB-05: 同じ弾配置でも、危険な候補弾は true / プレイエリアを抜ける無害な候補弾は false', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const dangerous = richBullet(676.7, 466.7, 0, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(dangerous, loadedAreas([8], 1, now), [], player, now)).toBe(true)
    const harmless = richBullet(430, 93.3, 0, -300, {}, now)
    expect(guard.wouldBlanketAllAreas(harmless, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })
})

describe('SpawnGuard.wouldBlanketAllAreas 弾ビヘイビアの先読み再現 (WB-09..14)', () => {
  const now = GRAVITY_PHASE_MS

  it('WB-09: ホーミング弾は初期進行方向と逆でもプレイヤーの居る最後のエリアへ入って true', () => {
    const guard = new SpawnGuard()
    const playerAt8 = { x: 676.7, y: 466.7 }
    const homing = richBullet(430, 466.7, -100, 0, { flags: { homing: true } }, now)
    expect(guard.wouldBlanketAllAreas(homing, loadedAreas([8], 1, now), [], playerAt8, now)).toBe(true)
    // 対照: フラグ無しの同条件ではエリア 8 に届かない
    const plain = richBullet(430, 466.7, -100, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(plain, loadedAreas([8], 1, now), [], playerAt8, now)).toBe(false)
  })

  it('WB-14: ホーミングの狙いはプレイヤー位置に依存する (プレイヤーが別のエリアなら false)', () => {
    const guard = new SpawnGuard()
    const homing = richBullet(430, 466.7, -100, 0, { flags: { homing: true } }, now)
    const playerAt0 = { x: 183.3, y: 93.3 }
    expect(guard.wouldBlanketAllAreas(homing, loadedAreas([8], 1, now), [], playerAt0, now)).toBe(false)
  })

  it('WB-09: wave 弾は蛇行によって直進では入らない最後のエリアへ入って true', () => {
    const guard = new SpawnGuard()
    const wave = richBullet(100, 350, 300, 0, { flags: { wave: true } }, now)
    expect(guard.wouldBlanketAllAreas(wave, loadedAreas([8], 1, now), [], player, now)).toBe(true)
    const straight = richBullet(100, 350, 300, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(straight, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })

  it('WB-09: accelerating 弾は加速によって先読み期間内に最後のエリアへ到達して true', () => {
    const guard = new SpawnGuard()
    const accel = richBullet(100, 466.7, 100, 0, { flags: { accelerating: true } }, now)
    expect(guard.wouldBlanketAllAreas(accel, loadedAreas([8], 1, now), [], player, now)).toBe(true)
    const plain = richBullet(100, 466.7, 100, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(plain, loadedAreas([8], 1, now), [], player, now)).toBe(false)
  })

  it('WB-09: converging 弾は画面中央へ収束して中央エリアへ入って true', () => {
    const guard = new SpawnGuard()
    const convNow = 19000 // エリア 4 を空けた装填が自力でブランケットにならない位相 (実測)
    const converging = richBullet(100, 93.3, -100, 0, { flags: { converging: true } }, convNow)
    expect(guard.wouldBlanketAllAreas(converging, loadedAreas([4], 1, convNow), [], player, convNow)).toBe(true)
    const plain = richBullet(100, 93.3, -100, 0, {}, convNow)
    expect(guard.wouldBlanketAllAreas(plain, loadedAreas([4], 1, convNow), [], player, convNow)).toBe(false)
  })

  it('WB-10: 二段階弾は切替時刻が先読み期間内なら再照準で最後のエリアへ入って true、期間外なら false', () => {
    const guard = new SpawnGuard()
    const playerAt8 = { x: 676.7, y: 466.7 }
    const inHorizon = richBullet(
      430, 280, 0, 0,
      { flags: { twoStage: true }, data: { stageSwitchAt: now + 300 } },
      now,
    )
    expect(guard.wouldBlanketAllAreas(inHorizon, loadedAreas([8], 1, now), [], playerAt8, now)).toBe(true)
    const beyond = richBullet(
      430, 280, 0, 0,
      { flags: { twoStage: true }, data: { stageSwitchAt: now + 4000 } },
      now,
    )
    expect(guard.wouldBlanketAllAreas(beyond, loadedAreas([8], 1, now), [], playerAt8, now)).toBe(false)
  })

  it('WB-11: 寿命切れで到達前に消える弾はブランケットに数えず false、寿命が足りれば true', () => {
    const guard = new SpawnGuard()
    const expiring = richBullet(300, 466.7, 150, 0, { lifespan: 800 }, now)
    expect(guard.wouldBlanketAllAreas(expiring, loadedAreas([8], 1, now), [], player, now)).toBe(false)
    const lasting = richBullet(300, 466.7, 150, 0, { lifespan: 6000 }, now)
    expect(guard.wouldBlanketAllAreas(lasting, loadedAreas([8], 1, now), [], player, now)).toBe(true)
  })

  it('WB-11: 最後のエリアの手前でプレイエリア (+60px マージン) を抜ける弾は false、入る弾は true', () => {
    const guard = new SpawnGuard()
    const exiting = richBullet(400, 100, 120, 400, {}, now)
    expect(guard.wouldBlanketAllAreas(exiting, loadedAreas([8], 1, now), [], player, now)).toBe(false)
    const entering = richBullet(400, 100, 200, 400, {}, now)
    expect(guard.wouldBlanketAllAreas(entering, loadedAreas([8], 1, now), [], player, now)).toBe(true)
  })

  it('WB-12: 玉が上昇して最後のエリアへ入る寄与 (内部 0.8 + 投影) でも true', () => {
    // #37 テスト追随: 旧 WB-12 の落下敵 (vy=+200) は玉モデルでは到達不能
    // (玉は必ず上昇する) ため、打ち上げ位置から上昇して最後のエリアへ
    // 入る実玉に置き換える
    const guard = new SpawnGuard()
    const rising = enemy(676.7, 580, -200)
    const candidate = richBullet(183.3, 93.3, 0, 0, {}, now)
    expect(guard.wouldBlanketAllAreas(candidate, loadedAreas([8], 1, now), [rising], player, now)).toBe(true)
  })

  it('WB-13: 重力影響下の弾でも大きな nowMs で例外なく決定的に同じ結果を返す', () => {
    const mk = () => ({
      candidate: richBullet(430, 280, 120, -40, {}, 60000),
      bullets: loadedAreas([8], 1, 60000),
    })
    const a = mk()
    const first = new SpawnGuard().wouldBlanketAllAreas(a.candidate, a.bullets, [], player, 60000)
    const b = mk()
    const second = new SpawnGuard().wouldBlanketAllAreas(b.candidate, b.bullets, [], player, 60000)
    expect(typeof first).toBe('boolean')
    expect(second).toBe(first)
  })
})

describe('SpawnGuard 純粋性と決定性 (WB-07 / WB-08 / ES-06)', () => {
  it('WB-07: ビヘイビアフラグ・data・速度を持つ入力を 3 メソッドとも変更しない (deep-equal)', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = [
      richBullet(200, 200, 50, -30, {
        flags: { homing: true, wave: true, twoStage: true, accelerating: true },
        data: { wavePhase: 1.5, secondStage: false, stageSwitchAt: 1234, homingDelay: 100 },
      }),
      richBullet(430, 280, -80, 60, {
        flags: { converging: true },
        data: { wavePhase: 0.25 },
      }),
    ]
    const candidate = richBullet(430, 100, 0, 200, {
      flags: { homing: true },
      data: { homingDelay: 5 },
    })
    const enemies: Enemy[] = [enemy(430, 0, 100), enemy(150, 300, 150)]
    const snapshot = JSON.parse(
      JSON.stringify({ bullets, candidate, enemies }),
    ) as { bullets: Bullet[]; candidate: Bullet; enemies: Enemy[] }

    guard.wouldBlanketAllAreas(candidate, bullets, enemies, player, 0)
    guard.planFizzle(bullets, enemies, player, 0)
    guard.enemySpawnOk(430, 200, enemies, 0)

    expect(bullets).toEqual(snapshot.bullets)
    expect(candidate).toEqual(snapshot.candidate)
    expect(enemies).toEqual(snapshot.enemies)
    expect(bullets).toHaveLength(2)
    expect(enemies).toHaveLength(2)
  })

  it('WB-07: freeze した入力でも例外を投げずに判定できる', () => {
    const guard = new SpawnGuard()
    const frozen = richBullet(200, 200, 50, 50, {
      flags: { wave: true },
      data: { wavePhase: 1.5 },
    })
    Object.freeze(frozen)
    Object.freeze(frozen.data)
    Object.freeze(frozen.flags)
    const frozenCandidate = richBullet(430, 100, 0, 200, {
      flags: { homing: true },
      data: { homingDelay: 5 },
    })
    Object.freeze(frozenCandidate)
    Object.freeze(frozenCandidate.data)
    Object.freeze(frozenCandidate.flags)
    expect(() =>
      guard.wouldBlanketAllAreas(frozenCandidate, [frozen], [], player, 0),
    ).not.toThrow()
    expect(() => guard.planFizzle([frozen], [], player, 0)).not.toThrow()
  })

  it('WB-08: 同一入力の繰り返し・別インスタンス・異なる nowMs でも結果が一致する', () => {
    const setup = (spawnedAt: number) => ({
      candidate: richBullet(430, 100, 0, 200, {}, spawnedAt),
      bullets: loadedAreas([], 1, spawnedAt),
    })
    const a = setup(0)
    const guard = new SpawnGuard()
    const first = guard.wouldBlanketAllAreas(a.candidate, a.bullets, [], player, 0)
    const b = setup(0)
    expect(new SpawnGuard().wouldBlanketAllAreas(b.candidate, b.bullets, [], player, 0)).toBe(first)
    // nowMs が変わっても (spawnedAt を揃えれば) 全エリア装填済みの判定は変わらない
    const c = setup(GRAVITY_PHASE_MS)
    expect(
      new SpawnGuard().wouldBlanketAllAreas(c.candidate, c.bullets, [], player, GRAVITY_PHASE_MS),
    ).toBe(first)

    // planFizzle は入力を変更しないので、同一の弾配列で 2 回呼んで比較する
    const fizzleBullets = loadedAreas([], 3)
    const ids1 = guard.planFizzle(fizzleBullets, [], player, 0)
    const ids2 = new SpawnGuard().planFizzle(fizzleBullets, [], player, 0)
    expect(ids1).not.toBeNull()
    expect(ids2).toEqual(ids1)
  })
})

describe('SpawnGuard.planFizzle 救済の実効性 (PF-02..PF-07)', () => {
  it('PF-03: 返された弾を除くと少なくとも 1 エリアが実閾値未満になり、返却 id は入力の部分集合', () => {
    const guard = new SpawnGuard()
    const bullets = loadedAreas([], 3)
    const ids = guard.planFizzle(bullets, [], player, 0)
    expect(ids).not.toBeNull()
    const inputIds = new Set(bullets.map(b => b.id))
    for (const id of ids!) expect(inputIds.has(id)).toBe(true)
    const remaining = bullets.filter(b => !ids!.has(b.id))
    const scores = computeAreaDanger(remaining, [])
    expect(scores.some(s => s < DANGER_THRESHOLD)).toBe(true)
  })

  it('PF-02: 8 エリアが赤レベルでも 1 エリアが先読み期間を通して空なら null (誤発動しない)', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    expect(guard.planFizzle(loadedAreas([8], 3, now), [], player, now)).toBeNull()
  })

  it('PF-04: 短期ホライズン (50ms) では約 0.6 秒後に完成するブランケットを捉えず null、通常ホライズンでは非 null', () => {
    const guard = new SpawnGuard()
    const bullets = [...loadedAreas([8], 3), bullet(60, 466.7, 300, 0)]
    expect(guard.planFizzle(bullets, [], player, 0, 50)).toBeNull()
    expect(guard.planFizzle(bullets, [], player, 0)).not.toBeNull()
  })

  it('PF-05: 敵だけで赤いエリアは救済対象から外れ、そのエリアの寄与弾は返されない', () => {
    const guard = new SpawnGuard()
    const bullets = loadedAreas([0], 3)
    const c0 = areaCenter(0)
    const area0Bullet = bullet(c0.x, c0.y)
    bullets.push(area0Bullet)
    const area1Bullets = bullets.slice(0, 3)
    // エリア 0 は敵 2 体だけで実閾値を超える (敵だけの寄与 3.4 >= 2.2)
    const enemies = [enemy(c0.x, c0.y, 0), enemy(c0.x + 5, c0.y, 0)]
    const ids = guard.planFizzle(bullets, enemies, player, 0)
    expect(ids).not.toBeNull()
    expect(ids!.has(area0Bullet.id)).toBe(false)
    // 代わりに救済可能な別エリアの寄与弾が返る
    expect(area1Bullets.some(b => ids!.has(b.id))).toBe(true)
  })

  it('PF-06: 全エリアが敵だけで赤い場合は救済不能で null', () => {
    const guard = new SpawnGuard()
    const enemies: Enemy[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      enemies.push(enemy(c.x, c.y, 0), enemy(c.x + 5, c.y, 0))
    }
    expect(guard.planFizzle(loadedAreas([], 1), enemies, player, 0)).toBeNull()
  })

  it('PF-07: スコアが明確に段差のある配置では、最も安全な 2 エリアの寄与弾ちょうどが返る', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    const byArea: number[][] = []
    for (let i = 0; i < 9; i++) {
      byArea.push([])
      const c = areaCenter(i)
      // エリア i に i+1 発: スコアは単調増加し、最安全はエリア 0 (1 発) とエリア 1 (2 発)
      for (let k = 0; k < i + 1; k++) {
        const b = bullet(c.x, c.y)
        bullets.push(b)
        byArea[i].push(b.id)
      }
    }
    const ids = guard.planFizzle(bullets, [], player, 0)
    expect(ids).not.toBeNull()
    expect([...ids!].sort((a, b) => a - b)).toEqual(
      [...byArea[0], ...byArea[1]].sort((a, b) => a - b),
    )
  })
})

describe('SpawnGuard.planFizzle contributesToArea の境界 (PF-08)', () => {
  // 対象エリア (エリア 0) は静止弾 1 発で最安全にし、他エリアは 3 発で装填する。
  // テスト弾がエリア 0 の寄与弾として選ばれるかで境界を観測する
  const runCase = (testBullet: Bullet): { has: boolean; ids: Set<number> | null } => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      const per = i === 0 ? 1 : 3
      for (let k = 0; k < per; k++) bullets.push(bullet(c.x, c.y))
    }
    const ids = guard.planFizzle([...bullets, testBullet], [], player, 0)
    return { has: ids?.has(testBullet.id) ?? false, ids }
  }

  it('PF-08: 0.35 秒後の投影だけが対象エリアに入る弾は寄与弾として返る', () => {
    expect(runCase(bullet(183.3, 400, 0, -650)).has).toBe(true)
  })

  it('PF-08: 0.7 秒後の投影だけが対象エリアに入る弾は寄与弾として返る', () => {
    expect(runCase(bullet(183.3, 500, 0, -650)).has).toBe(true)
  })

  it('PF-08: 1.0 秒後の投影だけが対象エリアに入る弾は寄与弾として返る', () => {
    expect(runCase(bullet(183.3, 540, 0, -360)).has).toBe(true)
  })

  it('PF-08: 対象エリア (中央) からちょうど 46px の距離にある弾は寄与弾として返る', () => {
    // 中央エリア 4 を最安全 (1 発) にし、左辺からちょうど 46px 外の弾で観測する。
    // 重力は概ね画面中央向きに引くため、この向きでは距離は縮む側にしか動かない
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      const per = i === 4 ? 1 : 3
      for (let k = 0; k < per; k++) bullets.push(bullet(c.x, c.y))
    }
    const rect4 = areaRect(4)
    const testBullet = bullet(rect4.x - 46, 280, 0, 0)
    const ids = guard.planFizzle([...bullets, testBullet], [], player, 0)
    expect(ids?.has(testBullet.id)).toBe(true)
  })

  it('PF-08: 対象エリアから 47px の距離にある弾は寄与弾として返らない', () => {
    const guard = new SpawnGuard()
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      const per = i === 4 ? 1 : 3
      for (let k = 0; k < per; k++) bullets.push(bullet(c.x, c.y))
    }
    const rect4 = areaRect(4)
    const testBullet = bullet(rect4.x - 47, 280, 0, 0)
    const ids = guard.planFizzle([...bullets, testBullet], [], player, 0)
    expect(ids).not.toBeNull()
    expect(ids!.has(testBullet.id)).toBe(false)
  })

  it('PF-08: 投影がプレイエリア外へ抜ける弾は、その先のエリアの寄与弾として返らない', () => {
    // エリア 2 の弾が右へ進み、0.7 / 1.0 秒後の投影はプレイエリア外。
    // 救済対象はエリア 0・1 なので、エリア 2 の寄与弾は返らない
    const { has, ids } = runCase(bullet(676.7, 93.3, 300, 0))
    expect(ids).not.toBeNull()
    expect(has).toBe(false)
  })
})

describe('SpawnGuard.planFizzle 複数ラウンドと特性化 (PF-09 / PF-11)', () => {
  it('PF-09: 1 ラウンド目の救済後に別のブランケットが再形成される場合、追加の寄与弾も含めて返る', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const base = loadedAreas([0, 1], 3, now)
    // 第 1 波: 約 0.8 秒でエリア 0・1 を危険にする上昇弾
    const p0 = richBullet(183.3, 500, 0, -250, {}, now)
    const p1 = richBullet(430, 500, 0, -250, {}, now)
    // 第 2 波: 約 1.6 秒で同じエリアを再び危険にする上昇弾 (1 ラウンド目では除去されない)
    const p2 = richBullet(183.3, 560, 0, -160, {}, now)
    const p3 = richBullet(430, 560, 0, -160, {}, now)
    const ids = guard.planFizzle([...base, p0, p1, p2, p3], [], player, now, 2000)
    expect(ids).not.toBeNull()
    expect(ids!.has(p0.id)).toBe(true)
    expect(ids!.has(p1.id)).toBe(true)
    // 第 2 波が含まれることが「複数ラウンド回った」証拠になる
    expect(ids!.has(p2.id)).toBe(true)
    expect(ids!.has(p3.id)).toBe(true)
  })

  it('PF-09: FIZZLE_MAX_ROUNDS を超える再形成が続く場合はハングせず部分集合で打ち切られる (特性化)', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const base = loadedAreas([0, 1], 3, now)
    const pairs: Bullet[] = []
    for (const y of [336, 361, 386, 411, 436]) {
      pairs.push(richBullet(183.3, y, 0, -100, {}, now), richBullet(430, y, 0, -100, {}, now))
    }
    const ids = guard.planFizzle([...base, ...pairs], [], player, now, 1600)
    expect(ids).not.toBeNull()
    // 最初の波は除去対象に入るが、全波は除去しきれない (部分集合で返る)
    expect(ids!.has(pairs[0].id)).toBe(true)
    expect(ids!.has(pairs[1].id)).toBe(true)
    expect(pairs.every(b => ids!.has(b.id))).toBe(false)
  })

  it('PF-11: t=0 で全エリアが不発判定ライン以上でも、1 ステップで自然解消する配置では null (現行仕様の特性化)', () => {
    const guard = new SpawnGuard()
    // 各エリア中央から超高速で外向きに飛ぶ弾: t=0 のスコアは全エリア 1.0
    // (内部 1 件のみ、投影は全てプレイエリア外) で不発ライン 0.55 以上だが、
    // planFizzle はステップ 1 以降しか見ないため、1 ステップで弾が
    // エリア外へ抜け切るこの配置は検出されず null になる (現行挙動を仕様として記録)
    const speeds: [number, number][] = [
      [-16000, -12000], [0, -20000], [16000, -12000],
      [-20000, 0], [20000, 0], [-20000, 0],
      [-16000, 12000], [0, 20000], [16000, 12000],
    ]
    const bullets: Bullet[] = []
    for (let i = 0; i < 9; i++) {
      const c = areaCenter(i)
      bullets.push(bullet(c.x, c.y, speeds[i][0], speeds[i][1]))
    }
    const atStart = computeAreaDanger(bullets, [])
    expect(atStart.every(s => s >= DANGER_THRESHOLD - FIZZLE_MARGIN)).toBe(true)
    expect(guard.planFizzle(bullets, [], player, 0)).toBeNull()
  })
})

describe('SpawnGuard.enemySpawnOk 追加観点 (ES-02 / ES-03)', () => {
  it('ES-02: 単独候補はプレイエリア全幅・初速の両極 (400 / 500) でも常に打ち上げできる', () => {
    const guard = new SpawnGuard()
    for (let x = 60; x <= 800; x += 37) {
      for (const vy of [-400, -500]) {
        expect(guard.enemySpawnOk(x, vy, [], 0)).toBe(true)
      }
    }
  })

  it('ES-03: 同じ列でも既存の玉が開花直前なら候補と寄与が重ならず打ち上げできる', () => {
    const guard = new SpawnGuard()
    const ahead = enemy(430, 300, -450, 100)
    expect(guard.enemySpawnOk(430, -450, [ahead], 0)).toBe(true)
  })
})

describe('REG-02: 疎な状態では代表的な候補弾はガードに拒否されない', () => {
  it('REG-02: 敵 1 体・弾 1 発だけの状態ではどの候補弾もスポーンできる', () => {
    const guard = new SpawnGuard()
    const sparse = [bullet(430, 280)]
    const enemies = [enemy(150, 100, 100)]
    const candidates: Bullet[] = [
      bullet(183.3, 93.3),
      bullet(676.7, 200, 0, 150),
      bullet(676.7, 466.7),
      bullet(100, 500, 120, -80),
    ]
    for (const candidate of candidates) {
      expect(guard.wouldBlanketAllAreas(candidate, sparse, enemies, player, 0)).toBe(false)
    }
  })
})

// ---------------------------------------------------------------------------
// 玉モデル追加観点 (DT-1: enemySpawnOk のデシジョンテーブル追随、#37)
//
// 実物理の玉は riseDecel = SHELL_RISE_DECEL (300)、
// burstAt = 打ち上げ時刻 + shellBurstDurationMs(vy) で作る。既存玉の
// burstAt は絶対時刻で、enemySpawnOk の nowMs と同じ時計で比べられる
describe('SpawnGuard.enemySpawnOk 玉モデル追加観点 (DT-1)', () => {
  const realShell = (x: number, y: number, vy: number, nowMs = 0): Enemy =>
    enemy(x, y, vy, nowMs + shellBurstDurationMs(vy), SHELL_RISE_DECEL)

  it('DT-1: 同じ列でも寄与の重なりが投影のみ (部分重なり) で合計 < 1.85 なら打ち上げできる', () => {
    const guard = new SpawnGuard()
    // 既存玉は上空 (エリア 1) を上昇中で実物理の開花時刻を持つ。候補の
    // 投影が既存玉のエリアへ届く時間帯はあるが、内部寄与同士は重ならず、
    // 合計は上限 1.85 に届かない
    const existing = realShell(430, 150, -450)
    expect(guard.enemySpawnOk(430, -450, [existing], 0)).toBe(true)
  })

  it('DT-1: 隣の列を並んで上昇する玉とは接近寄与だけが重なり、合計 < 1.85 で打ち上げできる', () => {
    const guard = new SpawnGuard()
    const existing = realShell(676.7, 520, -450)
    expect(guard.enemySpawnOk(430, -450, [existing], 0)).toBe(true)
  })

  it('DT-1: 候補自身の開花が既存玉より先なら、寄与が重なり切る前に開花するので打ち上げできる', () => {
    const guard = new SpawnGuard()
    // 既存玉は候補より上空で飛行の終盤 (開花は打ち上げから 1320ms)。
    // 候補 vy=-400 の開花は 1173ms で既存玉より先に来る
    const existing = realShell(430, 190, -450)
    expect(guard.enemySpawnOk(430, -400, [existing], 0)).toBe(true)
  })

  it('DT-1: 3 玉の寄与が同じ列に多重に重なると打ち上げできない', () => {
    const guard = new SpawnGuard()
    const shells = [enemy(430, 520, -450), enemy(430, 430, -450)]
    expect(guard.enemySpawnOk(430, -450, shells, 0)).toBe(false)
  })

  it('DT-1: 期限切れの既存玉 (burstAt が nowMs の前後) も t=0 の寄与として数える (保守側の現行仕様の特性化)', () => {
    // 司令塔判断 (#37): 実プレイでは updateEnemies が先に開花させるため
    // 期限切れの玉が enemySpawnOk に渡ることはないが、渡った場合は
    // 除去が最初のステップ後になるため、t=0 のスコアには寄与する。
    // その保守側の挙動を仕様として固定する (実装は変えない)
    const guard = new SpawnGuard()
    for (const burstAt of [-1, 0, 1]) {
      const expired = enemy(430, 520, -450, burstAt)
      expect(guard.enemySpawnOk(430, -450, [expired], 0, LANDSCAPE_LAYOUT)).toBe(false)
    }
  })

  it('DT-1: nowMs は絶対時刻として効く: burstAt = nowMs + 100 の既存玉は重なりが始まる前に開花するので打ち上げできる', () => {
    const guard = new SpawnGuard()
    // 幾何は下の対照と同じ。nowMs = 10000 では既存玉は 100ms 後に
    // 開花して消えるため、候補 (vy=-500) が同じエリアへ入る前に消える
    const existing = enemy(430, 250, -100, 10100)
    expect(guard.enemySpawnOk(430, -500, [existing], 10000, LANDSCAPE_LAYOUT)).toBe(true)
  })

  it('DT-1: 対照: 同じ既存玉でも nowMs = 0 では burstAt が遠未来扱いで残り続け、寄与が重なって打ち上げできない', () => {
    const guard = new SpawnGuard()
    const existing = enemy(430, 250, -100, 10100)
    expect(guard.enemySpawnOk(430, -500, [existing], 0, LANDSCAPE_LAYOUT)).toBe(false)
  })

  it('DT-1: 実物理の玉同士が同じ列で重なると打ち上げできない', () => {
    const guard = new SpawnGuard()
    const existing = realShell(430, 520, -450)
    expect(guard.enemySpawnOk(430, -450, [existing], 0)).toBe(false)
  })

  it('DT-1: 実物理の玉が居ても別の列なら打ち上げできる', () => {
    const guard = new SpawnGuard()
    const existing = realShell(430, 520, -450)
    expect(guard.enemySpawnOk(150, -450, [existing], 0)).toBe(true)
  })

  it('DT-1: 遅い既存玉には速い候補の寄与が重なって打ち上げできない (追いつき系)', () => {
    const guard = new SpawnGuard()
    // 既存玉は vy=-100 と遅く自エリアに投影を重ねており (単独で最大
    // 1.7)、速い候補 (vy=-500) の投影が同じエリアへ乗ると上限を超える
    const existing = enemy(430, 350, -100)
    expect(guard.enemySpawnOk(430, -500, [existing], 0)).toBe(false)
  })

  it('DT-1: 速い既存玉が先行する場合は候補が追いつかず打ち上げできる', () => {
    const guard = new SpawnGuard()
    const existing = enemy(430, 350, -450)
    expect(guard.enemySpawnOk(430, -500, [existing], 0)).toBe(true)
  })

  it('DT-1: 実物理の玉を渡しても enemySpawnOk は入力を変更しない', () => {
    const guard = new SpawnGuard()
    const shells = [realShell(430, 520, -450, 5000), realShell(150, 300, -400, 5000)]
    const snapshot = JSON.parse(JSON.stringify(shells)) as Enemy[]
    guard.enemySpawnOk(430, -450, shells, 5000, LANDSCAPE_LAYOUT)
    expect(shells).toEqual(snapshot)
  })
})

// ---------------------------------------------------------------------------
// 先読みと開花 (DT-4、#37): 先読みシミュレーションの中の玉は burstAt で
// 消え、それ以降は寄与ゼロになる。開花で出るはずの弾は先読みに含めない
// (開花弾は改めてスポーン時ガードを通る、という設計前提の特性化)
describe('SpawnGuard 先読みと開花 (DT-4)', () => {
  // 配置: エリア 0 と 8 以外は静止弾で装填し、エリア 8 はプレイエリア
  // 下から上昇してくる玉が、エリア 0 はもう 1 発の玉の投影が覆う。
  // 両方の玉が残れば先読み期間内にブランケットが完成するが、エリア 8 の
  // 玉が +300ms で開花すると、その後の寄与が消えて完成しない
  const shells = (burstAt8: number): Enemy[] => [
    enemy(676.7, 700, -300, burstAt8),
    enemy(183.3, 700, -300),
  ]

  it('DT-4: 玉が残り続ければブランケットが完成するので wouldBlanketAllAreas は true', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const candidate = richBullet(430, 93.3, 0, 0, {}, now)
    expect(
      guard.wouldBlanketAllAreas(candidate, loadedAreas([0, 8], 1, now), shells(Number.MAX_SAFE_INTEGER), player, now),
    ).toBe(true)
  })

  it('DT-4: エリア 8 の玉が先読み期間内に開花すると、開花後の寄与ゼロでブランケットが崩れ false', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    const candidate = richBullet(430, 93.3, 0, 0, {}, now)
    expect(
      guard.wouldBlanketAllAreas(candidate, loadedAreas([0, 8], 1, now), shells(now + 300), player, now),
    ).toBe(false)
  })

  it('DT-4: 玉が残り続ければ planFizzle は救済弾を返す', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    expect(
      guard.planFizzle(loadedAreas([0, 8], 1, now), shells(Number.MAX_SAFE_INTEGER), player, now),
    ).not.toBeNull()
  })

  it('DT-4: エリア 8 の玉が先読み期間内に開花すると詰みが成立せず planFizzle は null', () => {
    const guard = new SpawnGuard()
    const now = GRAVITY_PHASE_MS
    expect(
      guard.planFizzle(loadedAreas([0, 8], 1, now), shells(now + 300), player, now),
    ).toBeNull()
  })
})
