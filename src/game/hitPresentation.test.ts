import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import { DANGER_THRESHOLD, RED_GRACE_MS, updateDangerTracking, type DangerTracking } from './danger'
import {
  advanceHitCinematic,
  cinematicGameDeltaMs,
  hitCinematicCamera,
  hitCinematicCanSkip,
  hitCinematicFinished,
  hitCinematicZoom,
  hitDartPosition,
  isPlayerFrozen,
  planHitDart,
  survivalScoreAccrues,
  HIT_CINEMATIC_DURATION_MS,
  HIT_CINEMATIC_SKIP_MIN_MS,
  HIT_CINEMATIC_SLOWMO_FACTOR,
  HIT_CINEMATIC_ZOOM_MAX,
  HIT_DART_CELL_INSET_PX,
  HIT_DART_LEAD_MS,
  type HitDartBullet,
} from './hitPresentation'

const crow = areaCenter(4) // (430, 280)
const RED_SINCE = 10_000
const DEADLINE = RED_SINCE + RED_GRACE_MS
const bullet = (id: number, x: number, y: number, vx = 0, vy = 0): HitDartBullet => ({ id, x, y, vx, vy })

describe('planHitDart (被弾ダート計画: #25 ポイント6)', () => {
  it('所在セルが赤でない (redSince = null) 間は計画されない', () => {
    expect(planHitDart(crow, 4, [bullet(1, crow.x, crow.y)], null, DEADLINE - 100)).toBeNull()
  })

  it('締切まで HIT_DART_LEAD_MS より長く残っている間は計画されない (開始境界の外)', () => {
    expect(HIT_DART_LEAD_MS).toBe(350)
    const bullets = [bullet(1, crow.x, crow.y)]
    expect(planHitDart(crow, 4, bullets, RED_SINCE, RED_SINCE)).toBeNull() // 残り 1000ms
    expect(planHitDart(crow, 4, bullets, RED_SINCE, DEADLINE - HIT_DART_LEAD_MS - 1)).toBeNull() // 残り 351ms
  })

  it('締切ちょうど HIT_DART_LEAD_MS 前から計画され、startMs / deadlineMs が正しい', () => {
    const plan = planHitDart(crow, 4, [bullet(1, crow.x, crow.y)], RED_SINCE, DEADLINE - HIT_DART_LEAD_MS)
    expect(plan).not.toBeNull()
    expect(plan?.deadlineMs).toBe(DEADLINE)
    expect(plan?.startMs).toBe(DEADLINE - HIT_DART_LEAD_MS)
  })

  it('締切を過ぎたら計画されない (残り 0 以下)', () => {
    const bullets = [bullet(1, crow.x, crow.y)]
    expect(planHitDart(crow, 4, bullets, RED_SINCE, DEADLINE)).toBeNull()
    expect(planHitDart(crow, 4, bullets, RED_SINCE, DEADLINE + 1)).toBeNull()
  })

  it('mode=intercept: 締切時点でセル内に来る弾のうち、予測位置が最も近い弾が目標になる', () => {
    const rect = areaRect(4)
    const near = bullet(7, crow.x + 20, crow.y, 0, 0)
    const far = bullet(8, rect.x + 30, rect.y + 30, 0, 0)
    const plan = planHitDart(crow, 4, [far, near], RED_SINCE, DEADLINE - 200)
    expect(plan?.mode).toBe('intercept')
    expect(plan?.bulletId).toBe(7)
    expect(plan?.target).toEqual({ x: crow.x + 20, y: crow.y })
  })

  it('mode=intercept: 現在はセル外でも、締切時点の予測位置がセル内に入る弾が目標になる', () => {
    // 締切まで 350ms: y=100 から vy でちょうど crow.y へ届く弾
    const remainingMs = HIT_DART_LEAD_MS
    const vy = (crow.y - 100) / (remainingMs / 1000)
    const incoming = bullet(3, crow.x, 100, 0, vy)
    const plan = planHitDart(crow, 4, [incoming], RED_SINCE, DEADLINE - remainingMs)
    expect(plan?.mode).toBe('intercept')
    expect(plan?.bulletId).toBe(3)
    expect(plan?.target.x).toBeCloseTo(crow.x, 6)
    expect(plan?.target.y).toBeCloseTo(crow.y, 6)
  })

  it('mode=clamped: セル内に来る弾が無ければ最寄り弾の方向が目標になり、目標はセル内へクランプされる', () => {
    const rect = areaRect(4)
    const outside = bullet(5, rect.x - 200, rect.y + rect.height + 200, 0, 0)
    const plan = planHitDart(crow, 4, [outside], RED_SINCE, DEADLINE - 200)
    expect(plan?.mode).toBe('clamped')
    expect(plan?.bulletId).toBe(5)
    // 目標はセル矩形を inset した範囲の角 (左下) にクランプされる
    expect(plan?.target).toEqual({
      x: rect.x + HIT_DART_CELL_INSET_PX,
      y: rect.y + rect.height - HIT_DART_CELL_INSET_PX,
    })
  })

  it('mode=burst: 弾が 1 発も無ければ動かず、目標はカラスの現在位置で bulletId は null', () => {
    const plan = planHitDart(crow, 4, [], RED_SINCE, DEADLINE - 200)
    expect(plan?.mode).toBe('burst')
    expect(plan?.bulletId).toBeNull()
    expect(plan?.target).toEqual(crow)
  })

  it('目標は常に所在セルの inset 範囲内に収まる (弾配置の掃引)', () => {
    const rect = areaRect(4)
    const layouts: HitDartBullet[][] = [
      [bullet(1, 0, 0)],
      [bullet(1, 800, 600)],
      [bullet(1, rect.x, rect.y)],
      [bullet(1, rect.x + rect.width - 1, rect.y + rect.height - 1)],
      [bullet(1, 430, -500, 0, 3000)],
      [bullet(1, -300, 280, 2500, 0), bullet(2, 1200, 100, -900, 40)],
    ]
    for (const bullets of layouts) {
      const plan = planHitDart(crow, 4, bullets, RED_SINCE, DEADLINE - 123)
      expect(plan).not.toBeNull()
      expect(plan?.target.x).toBeGreaterThanOrEqual(rect.x + HIT_DART_CELL_INSET_PX)
      expect(plan?.target.x).toBeLessThanOrEqual(rect.x + rect.width - HIT_DART_CELL_INSET_PX)
      expect(plan?.target.y).toBeGreaterThanOrEqual(rect.y + HIT_DART_CELL_INSET_PX)
      expect(plan?.target.y).toBeLessThanOrEqual(rect.y + rect.height - HIT_DART_CELL_INSET_PX)
    }
  })

  it('判定不変: ダート計画の有無で updateDangerTracking の被弾タイミングは変わらない', () => {
    const redAt4 = new Array<number>(9).fill(0)
    redAt4[4] = DANGER_THRESHOLD
    const initial = (): DangerTracking => ({
      redSince: new Array<number | null>(9).fill(null),
      redEpisodeActive: false,
      redEpisodeStartArea: null,
      redEpisodeMoved: false,
    })
    // 計画を立てる経路 (毎フレーム planHitDart を呼ぶ) と立てない経路で、
    // 締切 -1ms では被弾せず締切で被弾するという結果が一致する
    for (const withPlan of [false, true]) {
      let tracking = updateDangerTracking(initial(), redAt4, 4, RED_SINCE, 0)
      expect(tracking.redSince[4]).toBe(RED_SINCE)
      for (const now of [DEADLINE - HIT_DART_LEAD_MS, DEADLINE - 100, DEADLINE - 1]) {
        if (withPlan) {
          const plan = planHitDart(crow, 4, [bullet(1, crow.x, crow.y)], tracking.redSince[4], now)
          expect(plan).not.toBeNull()
        }
        tracking = updateDangerTracking(tracking, redAt4, 4, now, 0)
        expect(tracking.playerHit).toBe(false)
      }
      const hit = updateDangerTracking(tracking, redAt4, 4, DEADLINE, 0)
      expect(hit.playerHit).toBe(true)
    }
  })

  it('移動中・無敵中相当では計画の前提 (redSince) 自体が立たず計画されない', () => {
    // 移動中は updateDangerTracking が凍結され redSince が立たないため、
    // その出力をそのまま渡す限りダートも計画されない (GameScene の
    // ゲーティングと合わせた合成確認)
    const frozen: DangerTracking = {
      redSince: new Array<number | null>(9).fill(null),
      redEpisodeActive: false,
      redEpisodeStartArea: null,
      redEpisodeMoved: false,
    }
    const redAt4 = new Array<number>(9).fill(0)
    redAt4[4] = DANGER_THRESHOLD
    const afterTransit = updateDangerTracking(frozen, redAt4, 4, DEADLINE - 100, 0, true)
    expect(planHitDart(crow, 4, [bullet(1, crow.x, crow.y)], afterTransit.redSince[4], DEADLINE - 100)).toBeNull()
    // 無敵中も同様に redSince[playerArea] が null 化されるため計画されない
    const afterInvincible = updateDangerTracking(frozen, redAt4, 4, DEADLINE - 100, DEADLINE + 5000, false)
    expect(planHitDart(crow, 4, [bullet(1, crow.x, crow.y)], afterInvincible.redSince[4], DEADLINE - 100)).toBeNull()
  })
})

describe('hitDartPosition (ダート位置の連続性: #25 ポイント6)', () => {
  const start = { x: 100, y: 100 }
  const target = { x: 400, y: 500 } // 距離 500px
  const START_MS = 1000
  const DEADLINE_MS = START_MS + HIT_DART_LEAD_MS

  it('開始前は start、締切ちょうどで target に一致し、締切後は target のまま', () => {
    expect(hitDartPosition(start, target, START_MS, DEADLINE_MS, START_MS - 1)).toEqual(start)
    expect(hitDartPosition(start, target, START_MS, DEADLINE_MS, START_MS)).toEqual(start)
    expect(hitDartPosition(start, target, START_MS, DEADLINE_MS, DEADLINE_MS)).toEqual(target)
    expect(hitDartPosition(start, target, START_MS, DEADLINE_MS, DEADLINE_MS + 500)).toEqual(target)
  })

  it('中間時刻は ease-in 二次 (progress^2) で進む', () => {
    const mid = hitDartPosition(start, target, START_MS, DEADLINE_MS, START_MS + HIT_DART_LEAD_MS / 2)
    expect(mid.x).toBeCloseTo(start.x + (target.x - start.x) * 0.25, 9)
    expect(mid.y).toBeCloseTo(start.y + (target.y - start.y) * 0.25, 9)
  })

  it('位置連続性: 1ms 刻みの隣接サンプル間に跳びが無い (速度上限は ease-in の最大微分)', () => {
    const dist = Math.hypot(target.x - start.x, target.y - start.y)
    // ease-in 二次曲線の最大速度 = 2 * 距離 / 所要時間 (締切直前)
    const maxStepPerMs = (2 * dist) / HIT_DART_LEAD_MS
    let prev = hitDartPosition(start, target, START_MS, DEADLINE_MS, START_MS)
    for (let now = START_MS + 1; now <= DEADLINE_MS; now++) {
      const pos = hitDartPosition(start, target, START_MS, DEADLINE_MS, now)
      const step = Math.hypot(pos.x - prev.x, pos.y - prev.y)
      expect(step).toBeLessThanOrEqual(maxStepPerMs + 1e-9)
      prev = pos
    }
    expect(prev).toEqual(target)
  })

  it('開始時刻 >= 締切の退化ケースでは target を返す', () => {
    expect(hitDartPosition(start, target, 1000, 1000, 1000)).toEqual(target)
    expect(hitDartPosition(start, target, 1000, 900, 950)).toEqual(target)
  })
})

describe('hitCinematicZoom / hitCinematicCamera (被弾シネマティック: #25 ポイント6拡張)', () => {
  it('ズーム曲線: progress 0 で 1 倍、progress 1 で最大 2.6 倍', () => {
    expect(hitCinematicZoom(0)).toBe(1)
    expect(hitCinematicZoom(1)).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
    expect(HIT_CINEMATIC_ZOOM_MAX).toBe(2.6)
  })

  it('ズーム曲線: 単調増加し、増分は締切側で小さくなる (ease-out 性)', () => {
    let prev = hitCinematicZoom(0)
    let prevDiff = Number.POSITIVE_INFINITY
    for (let p = 0.05; p <= 1.0001; p += 0.05) {
      const z = hitCinematicZoom(Math.min(p, 1))
      expect(z).toBeGreaterThan(prev)
      const diff = z - prev
      expect(diff).toBeLessThanOrEqual(prevDiff + 1e-9)
      prevDiff = diff
      prev = z
    }
    // 前半の増分の方が後半より明確に大きい
    expect(hitCinematicZoom(0.5) - hitCinematicZoom(0)).toBeGreaterThan(
      hitCinematicZoom(1) - hitCinematicZoom(0.5),
    )
  })

  it('ズーム曲線: progress は [0,1] にクランプされる', () => {
    expect(hitCinematicZoom(-0.5)).toBe(1)
    expect(hitCinematicZoom(2)).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
  })

  it('実時間との対応: 締切 (5000ms) で最大倍率に達する', () => {
    expect(HIT_CINEMATIC_DURATION_MS).toBe(5000)
    const atEnd = hitCinematicZoom(HIT_CINEMATIC_DURATION_MS / HIT_CINEMATIC_DURATION_MS)
    expect(atEnd).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
    const atStart = hitCinematicZoom(0 / HIT_CINEMATIC_DURATION_MS)
    expect(atStart).toBe(1)
  })

  it('カメラ: 中央の focus は画面中心へ来る (focus が中心に写る変換)', () => {
    const focus = { x: 430, y: 280 }
    const viewCenter = { x: 400, y: 300 }
    const viewSize = { x: 800, y: 600 }
    const cam = hitCinematicCamera(focus, 1, viewCenter, viewSize)
    expect(cam.zoom).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
    expect(focus.x * cam.zoom + cam.x).toBeCloseTo(viewCenter.x, 9)
    expect(focus.y * cam.zoom + cam.y).toBeCloseTo(viewCenter.y, 9)
  })

  it('カメラ: 画面端の focus では position がクランプされ、拡大ワールドが画面外に空白を作らない', () => {
    const viewCenter = { x: 400, y: 300 }
    const viewSize = { x: 800, y: 600 }
    for (const focus of [
      { x: 60, y: 0 },
      { x: 800, y: 560 },
      { x: 60, y: 560 },
      { x: 800, y: 0 },
    ]) {
      const cam = hitCinematicCamera(focus, 1, viewCenter, viewSize)
      expect(cam.x).toBeGreaterThanOrEqual(viewSize.x * (1 - cam.zoom))
      expect(cam.x).toBeLessThanOrEqual(0)
      expect(cam.y).toBeGreaterThanOrEqual(viewSize.y * (1 - cam.zoom))
      expect(cam.y).toBeLessThanOrEqual(0)
      // focus 自体は画面内 (0..viewSize) に残る
      const screenX = focus.x * cam.zoom + cam.x
      const screenY = focus.y * cam.zoom + cam.y
      expect(screenX).toBeGreaterThanOrEqual(0)
      expect(screenX).toBeLessThanOrEqual(viewSize.x)
      expect(screenY).toBeGreaterThanOrEqual(0)
      expect(screenY).toBeLessThanOrEqual(viewSize.y)
    }
  })

  it('カメラ: progress 0 ではズーム 1・オフセット 0 (無変換)', () => {
    const cam = hitCinematicCamera({ x: 123, y: 456 }, 0, { x: 400, y: 300 }, { x: 800, y: 600 })
    expect(cam).toEqual({ zoom: 1, x: 0, y: 0 })
  })

  it('スキップ可否の時刻境界 999/1000/1001ms', () => {
    expect(HIT_CINEMATIC_SKIP_MIN_MS).toBe(1000)
    expect(hitCinematicCanSkip(HIT_CINEMATIC_SKIP_MIN_MS - 1)).toBe(false)
    expect(hitCinematicCanSkip(HIT_CINEMATIC_SKIP_MIN_MS)).toBe(true)
    expect(hitCinematicCanSkip(HIT_CINEMATIC_SKIP_MIN_MS + 1)).toBe(true)
  })

  it('終了判定の時刻境界 4999/5000ms', () => {
    expect(hitCinematicFinished(HIT_CINEMATIC_DURATION_MS - 1)).toBe(false)
    expect(hitCinematicFinished(HIT_CINEMATIC_DURATION_MS)).toBe(true)
  })
})

describe('isPlayerFrozen (プレイヤー凍結条件: #25 シネマティック)', () => {
  it('生存中かつシネマティックでなければ凍結しない', () => {
    expect(isPlayerFrozen(true, false)).toBe(false)
  })

  it('生存中でもシネマティック中は凍結する', () => {
    expect(isPlayerFrozen(true, true)).toBe(true)
  })

  it('被弾確定後 (playerAlive = false) はシネマティックでなくても凍結する', () => {
    expect(isPlayerFrozen(false, false)).toBe(true)
  })

  it('被弾確定後かつシネマティック中も凍結する', () => {
    expect(isPlayerFrozen(false, true)).toBe(true)
  })
})

describe('survivalScoreAccrues (生存スコア加算条件: #25 シネマティック)', () => {
  it('生存中かつシネマティックでなければ加算する', () => {
    expect(survivalScoreAccrues(true, false)).toBe(true)
  })

  it('生存中でもシネマティック中は加算しない', () => {
    expect(survivalScoreAccrues(true, true)).toBe(false)
  })

  it('被弾確定後はシネマティックでなくても加算しない', () => {
    expect(survivalScoreAccrues(false, false)).toBe(false)
  })

  it('被弾確定後かつシネマティック中も加算しない', () => {
    expect(survivalScoreAccrues(false, true)).toBe(false)
  })

  it('isPlayerFrozen の否定と全真理値表で一致する (凍結中は加算しない原則)', () => {
    for (const alive of [true, false]) {
      for (const cinematic of [true, false]) {
        expect(survivalScoreAccrues(alive, cinematic)).toBe(!isPlayerFrozen(alive, cinematic))
      }
    }
  })
})

describe('cinematicGameDeltaMs (シネマティック中の時間換算: #25 シネマティック)', () => {
  it('シネマティックでなければ実時間をそのまま返す', () => {
    expect(cinematicGameDeltaMs(16, false)).toBe(16)
    expect(cinematicGameDeltaMs(1000, false)).toBe(1000)
  })

  it('シネマティック中はスローモーション倍率 (0.12) が掛かる', () => {
    expect(HIT_CINEMATIC_SLOWMO_FACTOR).toBe(0.12)
    expect(cinematicGameDeltaMs(1000, true)).toBeCloseTo(120, 9)
    expect(cinematicGameDeltaMs(16, true)).toBeCloseTo(16 * HIT_CINEMATIC_SLOWMO_FACTOR, 9)
  })

  it('delta = 0 ではシネマティック中でも通常時でも 0', () => {
    expect(cinematicGameDeltaMs(0, true)).toBe(0)
    expect(cinematicGameDeltaMs(0, false)).toBe(0)
  })
})

describe('advanceHitCinematic (シネマティックの 1 フレーム進行: #25 シネマティック)', () => {
  it('実時間経過が realDeltaMs だけ進み、未達なら finished = false', () => {
    expect(advanceHitCinematic(1000, 16, false)).toEqual({ elapsedRealMs: 1016, finished: false })
  })

  it('負の delta は 0 として扱い、経過は巻き戻らない', () => {
    expect(advanceHitCinematic(1000, -50, false)).toEqual({ elapsedRealMs: 1000, finished: false })
  })

  it('境界: 次の経過が 4999ms ではまだ終了しない', () => {
    expect(advanceHitCinematic(4900, 99, false)).toEqual({ elapsedRealMs: 4999, finished: false })
  })

  it('境界: 次の経過がちょうど 5000ms (HIT_CINEMATIC_DURATION_MS) で終了する', () => {
    expect(advanceHitCinematic(4900, 100, false)).toEqual({ elapsedRealMs: 5000, finished: true })
  })

  it('境界: 次の経過が 5001ms でも終了する', () => {
    expect(advanceHitCinematic(4900, 101, false)).toEqual({ elapsedRealMs: 5001, finished: true })
  })

  it('skipRequested = true なら経過が短くても即座に終了する (経過自体は加算される)', () => {
    expect(advanceHitCinematic(0, 16, true)).toEqual({ elapsedRealMs: 16, finished: true })
  })
})
