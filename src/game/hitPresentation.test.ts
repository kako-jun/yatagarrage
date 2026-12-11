import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import { DANGER_THRESHOLD, RED_GRACE_MS, updateDangerTracking, type DangerTracking } from './danger'
import {
  advanceHitCinematic,
  cinematicGameDeltaMs,
  hitCinematicCamera,
  hitCinematicCanSkip,
  hitCinematicFinished,
  hitCinematicFrozenBulletId,
  hitCinematicZoom,
  hitDartPosition,
  isFrozenBullet,
  isPlayerFrozen,
  planHitDart,
  remapHitPresentationAcrossLayouts,
  survivalScoreAccrues,
  HIT_CINEMATIC_DURATION_MS,
  HIT_CINEMATIC_SKIP_MIN_MS,
  HIT_CINEMATIC_SLOWMO_FACTOR,
  HIT_CINEMATIC_ZOOM_MAX,
  HIT_DART_CELL_INSET_PX,
  HIT_DART_LEAD_MS,
  type HitDartBullet,
  type HitDartPlan,
} from './hitPresentation'
import { LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'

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
      transitDangerSince: null,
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
      transitDangerSince: null,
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

describe('hitCinematicCamera (一般の窓に対する純粋関数の性質: 現行の呼び出し経路は窓 = レイアウト全体)', () => {
  // hitCinematicCamera は任意の可視窓 (viewCenter / viewSize) に対する
  // 純粋関数として検証する。現行の呼び出し経路 (GameScene) は
  // 窓 = アクティブなレイアウト全体 (layoutViewWindow) を渡すため、
  // ここで使うオフセットした小さい窓は実プレイには現れない。
  // なお、この describe 内の 800 / 600 という数値は worldSize 引数の
  // 省略時既定 (横向きビュー寸法) への依存であり、呼び出し側が
  // worldSize を明示する縦向きケースは hitCinematicPortrait.test.ts が担う。
  //
  // オフセット窓: 中心 260、左端 91.25、幅 337.5、高さ 600 (縦は全域)
  const WIN_CENTER = { x: 260, y: 300 }
  const WIN_SIZE = { x: 337.5, y: 600 }
  const WIN_LEFT = WIN_CENTER.x - WIN_SIZE.x / 2 // 91.25
  const WIN_TOP = WIN_CENTER.y - WIN_SIZE.y / 2 // 0

  it('窓の中央 focus は窓中心へ一致する (focus·zoom + position = viewCenter)', () => {
    const focus = { x: WIN_CENTER.x, y: WIN_CENTER.y }
    const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
    expect(cam.zoom).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
    expect(focus.x * cam.zoom + cam.x).toBeCloseTo(WIN_CENTER.x, 9)
    expect(focus.y * cam.zoom + cam.y).toBeCloseTo(WIN_CENTER.y, 9)
  })

  it('窓がオフセットしていても、クランプが効かない focus は窓中心 (画面中心ではない) へ一致する', () => {
    // 窓中心 x=260 は画面中心 400 ではない。寄せ先が画面全体基準だと
    // この一致は崩れる (縦向きでカラスが窓外へ押し出された不具合の回帰固定)
    expect(WIN_CENTER.x).not.toBe(400)
    for (const focus of [
      { x: 300, y: 200 },
      { x: 200, y: 400 },
      { x: 350, y: 300 },
    ]) {
      const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
      expect(focus.x * cam.zoom + cam.x).toBeCloseTo(WIN_CENTER.x, 9)
      expect(focus.y * cam.zoom + cam.y).toBeCloseTo(WIN_CENTER.y, 9)
    }
    // 途中ズーム (progress 0.5 → zoom 2.5) でも同じ窓中心へ一致する
    const mid = hitCinematicCamera({ x: 300, y: 200 }, 0.5, WIN_CENTER, WIN_SIZE)
    expect(mid.zoom).toBeCloseTo(2.5, 10)
    expect(300 * mid.zoom + mid.x).toBeCloseTo(WIN_CENTER.x, 9)
    expect(200 * mid.zoom + mid.y).toBeCloseTo(WIN_CENTER.y, 9)
  })

  it('窓内の focus の掃引: クランプが効かない範囲では全て窓中心へ一致する', () => {
    // x は窓の全幅、y はクランプが効かない中央帯を掃引する
    for (const fx of [WIN_LEFT, 150, WIN_CENTER.x, 350, WIN_LEFT + WIN_SIZE.x]) {
      for (const fy of [150, 300, 450]) {
        const focus = { x: fx, y: fy }
        const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
        expect(focus.x * cam.zoom + cam.x).toBeCloseTo(WIN_CENTER.x, 9)
        expect(focus.y * cam.zoom + cam.y).toBeCloseTo(WIN_CENTER.y, 9)
      }
    }
  })

  it('左端 focus では position が窓左端へクランプされ、focus は窓の左端に残る', () => {
    const focus = { x: 0, y: 300 }
    const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
    // クランプ上限は画面全体基準の 0 ではなく窓左端 (91.25)
    expect(cam.x).toBe(WIN_LEFT)
    const screenX = focus.x * cam.zoom + cam.x
    expect(screenX).toBe(WIN_LEFT)
    expect(screenX).toBeGreaterThanOrEqual(WIN_LEFT)
    expect(screenX).toBeLessThanOrEqual(WIN_LEFT + WIN_SIZE.x)
    // 拡大ワールドは窓を覆い続ける (左端一致・右端は窓右端以上)
    expect(cam.x).toBeLessThanOrEqual(WIN_LEFT)
    expect(cam.x + 800 * cam.zoom).toBeGreaterThanOrEqual(WIN_LEFT + WIN_SIZE.x)
  })

  it('右端 focus では position が窓基準の下限へクランプされ、focus は窓の右端に残る', () => {
    const focus = { x: 800, y: 300 }
    const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
    // 下限 = 窓左端 + 窓幅 - 拡大ワールド幅 (窓の左端・幅を基準にする)
    expect(cam.x).toBeCloseTo(WIN_LEFT + WIN_SIZE.x - 800 * cam.zoom, 9)
    const screenX = focus.x * cam.zoom + cam.x
    expect(screenX).toBeCloseTo(WIN_LEFT + WIN_SIZE.x, 9)
    expect(screenX).toBeGreaterThanOrEqual(WIN_LEFT)
    expect(screenX).toBeLessThanOrEqual(WIN_LEFT + WIN_SIZE.x)
    // 拡大ワールドは窓を覆い続ける (右端一致・左端は窓左端以下)
    expect(cam.x + 800 * cam.zoom).toBeCloseTo(WIN_LEFT + WIN_SIZE.x, 9)
    expect(cam.x).toBeLessThanOrEqual(WIN_LEFT)
  })

  it('端 focus の掃引: position は常に窓基準のクランプ範囲内、拡大ワールドが窓を覆い、focus は窓内に残る', () => {
    const corners = [
      { x: 0, y: 0 },
      { x: 800, y: 0 },
      { x: 0, y: 600 },
      { x: 800, y: 600 },
      { x: 0, y: 300 },
      { x: 800, y: 300 },
    ]
    for (const focus of corners) {
      const cam = hitCinematicCamera(focus, 1, WIN_CENTER, WIN_SIZE)
      expect(cam.x).toBeGreaterThanOrEqual(WIN_LEFT + WIN_SIZE.x - 800 * cam.zoom)
      expect(cam.x).toBeLessThanOrEqual(WIN_LEFT)
      expect(cam.y).toBeGreaterThanOrEqual(WIN_TOP + WIN_SIZE.y - 600 * cam.zoom)
      expect(cam.y).toBeLessThanOrEqual(WIN_TOP)
      const screenX = focus.x * cam.zoom + cam.x
      const screenY = focus.y * cam.zoom + cam.y
      expect(screenX).toBeGreaterThanOrEqual(WIN_LEFT)
      expect(screenX).toBeLessThanOrEqual(WIN_LEFT + WIN_SIZE.x)
      expect(screenY).toBeGreaterThanOrEqual(WIN_TOP)
      expect(screenY).toBeLessThanOrEqual(WIN_TOP + WIN_SIZE.y)
    }
  })

  it('横向き窓 (800x600 全体) では従来クランプ [viewSize·(1−zoom), 0] と一致する (zoom 2.6)', () => {
    const viewCenter = { x: 400, y: 300 }
    const viewSize = { x: 800, y: 600 }
    // 左上端 focus → 上限 0 へクランプ
    const tl = hitCinematicCamera({ x: 0, y: 0 }, 1, viewCenter, viewSize)
    expect(tl.zoom).toBeCloseTo(2.6, 10)
    expect(tl.x).toBe(0)
    expect(tl.y).toBe(0)
    // 右下端 focus → 下限 viewSize·(1−zoom) へクランプ
    const br = hitCinematicCamera({ x: 800, y: 600 }, 1, viewCenter, viewSize)
    expect(br.x).toBeCloseTo(viewSize.x * (1 - br.zoom), 9)
    expect(br.y).toBeCloseTo(viewSize.y * (1 - br.zoom), 9)
    expect(br.x).toBeCloseTo(-1280, 6)
    expect(br.y).toBeCloseTo(-960, 6)
  })

  it('横向き窓では従来クランプと一致する (zoom 1.0: 範囲は [0, 0] に潰れ position は常に 0)', () => {
    const viewCenter = { x: 400, y: 300 }
    const viewSize = { x: 800, y: 600 }
    for (const focus of [
      { x: 0, y: 0 },
      { x: 800, y: 600 },
      { x: 430, y: 280 },
      { x: 123, y: 456 },
    ]) {
      const cam = hitCinematicCamera(focus, 0, viewCenter, viewSize)
      expect(cam).toEqual({ zoom: 1, x: 0, y: 0 })
      expect(cam.x).toBe(viewSize.x * (1 - cam.zoom))
      expect(cam.y).toBe(viewSize.y * (1 - cam.zoom))
    }
  })

  it('zoom = 1 では position のクランプ基準が窓左端になる (オフセット窓・端 focus)', () => {
    // focus が窓より左 → position は窓左端そのもの (画面全体基準なら 0 になる)
    const left = hitCinematicCamera({ x: 0, y: 300 }, 0, WIN_CENTER, WIN_SIZE)
    expect(left.zoom).toBe(1)
    expect(left.x).toBe(WIN_LEFT)
    // focus が窓より右 → position は窓左端 + 窓幅 - ワールド幅
    const right = hitCinematicCamera({ x: 800, y: 300 }, 0, WIN_CENTER, WIN_SIZE)
    expect(right.x).toBeCloseTo(WIN_LEFT + WIN_SIZE.x - 800, 9)
    expect(right.x).toBeCloseTo(-371.25, 9)
    // 縦方向は窓 = ワールド全体なので zoom 1 では常に 0 (= 窓上端)
    expect(left.y).toBe(WIN_TOP)
    expect(right.y).toBe(WIN_TOP)
    const topBottom = hitCinematicCamera({ x: 300, y: 600 }, 0, WIN_CENTER, WIN_SIZE)
    expect(topBottom.y).toBe(WIN_TOP)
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

describe('remapHitPresentationAcrossLayouts (レイアウト切替時の被弾演出スナップショット再配置: #28 M1 / TC-L-41〜43)', () => {
  // 横向き中央エリア中心 (430, 280) は縦向きでは (242, 373.5) に対応する
  const plan: HitDartPlan = {
    mode: 'intercept',
    bulletId: 7,
    target: { x: 430, y: 280 },
    deadlineMs: 11_000,
    startMs: 10_650,
  }

  it('TC-L-41: ダートのアンカー・目標とシネマティック焦点が、プレイヤーと同じ再配置で新レイアウトへ移る', () => {
    const result = remapHitPresentationAcrossLayouts(
      {
        dartAnchor: { x: 430, y: 280 },
        dartPlan: plan,
        cinematicFocus: { x: 430, y: 280 },
      },
      LANDSCAPE_LAYOUT,
      PORTRAIT_LAYOUT,
    )
    expect(result.dartAnchor).toEqual({ x: 242, y: 373.5 })
    expect(result.dartPlan?.target).toEqual({ x: 242, y: 373.5 })
    expect(result.cinematicFocus).toEqual({ x: 242, y: 373.5 })
    // 移した焦点で新レイアウトの窓からカメラを計算すると、ズームしても
    // 焦点 (≒カラス位置) が窓の中心に来る = カラスがズーム先に居る
    const window = { center: { x: 225, y: 400 }, size: { x: 450, y: 800 } }
    const cam = hitCinematicCamera(
      result.cinematicFocus!,
      1,
      window.center,
      window.size,
      window.size,
    )
    expect(window.center.x - cam.x).toBeCloseTo(242 * cam.zoom, 9)
    expect(window.center.y - cam.y).toBeCloseTo(373.5 * cam.zoom, 9)
  })

  it('TC-L-42: 計画の target 以外 (mode / bulletId / 開始・締切時刻) は保持され、入力は変更されない', () => {
    const anchors = {
      dartAnchor: { x: 430, y: 280 },
      dartPlan: { ...plan },
      cinematicFocus: { x: 430, y: 280 },
    }
    const result = remapHitPresentationAcrossLayouts(anchors, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    expect(result.dartPlan).toEqual({ ...plan, target: { x: 242, y: 373.5 } })
    expect(anchors.dartPlan.target).toEqual({ x: 430, y: 280 })
    expect(anchors.dartAnchor).toEqual({ x: 430, y: 280 })
  })

  it('TC-L-43: 演出が進行中でない (全て null) 場合は null のまま返り、往復で元の座標に戻る', () => {
    const empty = remapHitPresentationAcrossLayouts(
      { dartAnchor: null, dartPlan: null, cinematicFocus: null },
      LANDSCAPE_LAYOUT,
      PORTRAIT_LAYOUT,
    )
    expect(empty).toEqual({ dartAnchor: null, dartPlan: null, cinematicFocus: null })

    const toPortrait = remapHitPresentationAcrossLayouts(
      { dartAnchor: { x: 430, y: 280 }, dartPlan: plan, cinematicFocus: { x: 430, y: 280 } },
      LANDSCAPE_LAYOUT,
      PORTRAIT_LAYOUT,
    )
    const back = remapHitPresentationAcrossLayouts(toPortrait, PORTRAIT_LAYOUT, LANDSCAPE_LAYOUT)
    expect(back.dartAnchor?.x).toBeCloseTo(430, 9)
    expect(back.dartAnchor?.y).toBeCloseTo(280, 9)
    expect(back.dartPlan?.target.x).toBeCloseTo(430, 9)
    expect(back.cinematicFocus?.y).toBeCloseTo(280, 9)
  })
})

describe('hitCinematicFrozenBulletId (シネマティックの凍結弾決定: #32 / U-01〜U-08)', () => {
  const plan = (mode: HitDartPlan['mode'], bulletId: number | null): HitDartPlan => ({
    mode,
    bulletId,
    target: { x: crow.x, y: crow.y },
    deadlineMs: DEADLINE,
    startMs: DEADLINE - HIT_DART_LEAD_MS,
  })

  it('U-01 intercept の plan があれば、その bulletId を弾リストが空でもそのまま返す', () => {
    expect(hitCinematicFrozenBulletId(plan('intercept', 7), [], crow)).toBe(7)
  })

  it('U-02 clamped の plan があれば、より近い別弾があっても再計算せず plan の bulletId を返す', () => {
    const closer = bullet(9, crow.x, crow.y)
    const far = bullet(5, crow.x + 300, crow.y)
    expect(hitCinematicFrozenBulletId(plan('clamped', 5), [closer, far], crow)).toBe(5)
  })

  it('U-03 burst の plan (bulletId = null) は、弾が実在しても凍結弾なし (null) になる', () => {
    expect(
      hitCinematicFrozenBulletId(plan('burst', null), [bullet(1, crow.x, crow.y)], crow),
    ).toBeNull()
  })

  it('U-04 plan が null で弾が 1 発なら、その弾の id を返す', () => {
    expect(hitCinematicFrozenBulletId(null, [bullet(3, 100, 100)], crow)).toBe(3)
  })

  it('U-05 plan が null の場合は予測位置ではなく現在位置への最寄りで選ぶ (高速弾の予測先は見ない)', () => {
    // 高速弾は現在位置では最も近いが、速度方向の予測では遥か遠くへ行く。
    // planHitDart と違い、ここは現在位置基準であることが仕様
    const fastNear = bullet(1, crow.x + 50, crow.y, 5000, 0)
    const slowFar = bullet(2, crow.x + 80, crow.y, 0, 0)
    expect(hitCinematicFrozenBulletId(null, [slowFar, fastNear], crow)).toBe(1)
  })

  it('U-06 plan が null で同距離タイの場合は先勝ち (dist < bestDist の厳密小なりで入れ替わらない)', () => {
    const left = bullet(11, crow.x - 50, crow.y)
    const right = bullet(12, crow.x + 50, crow.y)
    expect(hitCinematicFrozenBulletId(null, [left, right], crow)).toBe(11)
    expect(hitCinematicFrozenBulletId(null, [right, left], crow)).toBe(12)
  })

  it('U-07 plan が null で弾が 1 発も無ければ null (カラスのみ凍結)', () => {
    expect(hitCinematicFrozenBulletId(null, [], crow)).toBeNull()
  })

  it('U-08 plan が null でカラスと同座標の弾 (距離 0) があればその id を返す', () => {
    const onCrow = bullet(21, crow.x, crow.y)
    const other = bullet(22, crow.x + 10, crow.y)
    expect(hitCinematicFrozenBulletId(null, [other, onCrow], crow)).toBe(21)
  })
})

describe('isFrozenBullet (凍結弾の id 一致判定: #32 / U-09〜U-10)', () => {
  it('U-09 frozenBulletId が null のときは、どの id でも凍結しない', () => {
    for (const id of [0, 1, 42, -1]) {
      expect(isFrozenBullet(id, null)).toBe(false)
    }
  })

  it('U-10 frozenBulletId と id が一致する弾だけが凍結し、±1 の id は凍結しない', () => {
    expect(isFrozenBullet(7, 7)).toBe(true)
    expect(isFrozenBullet(6, 7)).toBe(false)
    expect(isFrozenBullet(8, 7)).toBe(false)
    expect(isFrozenBullet(7, 8)).toBe(false)
  })
})
