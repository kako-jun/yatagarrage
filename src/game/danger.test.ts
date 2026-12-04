import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import {
  computeAreaDanger,
  DANGER_THRESHOLD,
  isDangerous,
  isWarning,
  RED_GRACE_MS,
  trajectoryClearance,
  updateDangerTracking,
  WARNING_THRESHOLD,
  type DangerSource,
  type DangerTracking,
} from './danger'

const still = (x: number, y: number): DangerSource => ({ x, y, vx: 0, vy: 0 })

describe('computeAreaDanger', () => {
  it('弾が密集したエリアだけ危険になる', () => {
    const center = areaCenter(4)
    const bullets = [still(center.x, center.y), still(center.x + 10, center.y), still(center.x - 8, center.y + 6)]
    const scores = computeAreaDanger(bullets, [])
    expect(isDangerous(scores[4])).toBe(true)
    expect(scores[4]).toBeGreaterThanOrEqual(DANGER_THRESHOLD)
    expect(isDangerous(scores[0])).toBe(false)
  })

  it('弾が向かってくるエリアは予測位置で危険度が上がる', () => {
    // 左上エリアの弾が中央エリアへ向かう
    const from = areaCenter(0)
    const to = areaCenter(4)
    const vx = (to.x - from.x) / 0.7
    const vy = (to.y - from.y) / 0.7
    const bullets: DangerSource[] = [
      { x: from.x, y: from.y, vx, vy },
      { x: from.x + 20, y: from.y, vx, vy },
    ]
    const scores = computeAreaDanger(bullets, [])
    expect(scores[4]).toBeGreaterThan(scores[8])
  })

  it('弾が無ければ全エリア安全', () => {
    const scores = computeAreaDanger([], [])
    expect(scores.every(s => s === 0)).toBe(true)
  })

  it('敵本体も弱い危険源になる', () => {
    const center = areaCenter(2)
    const scores = computeAreaDanger([], [still(center.x, center.y)])
    expect(scores[2]).toBeGreaterThan(0)
    expect(isDangerous(scores[2])).toBe(false)
  })
})

describe('isWarning の境界値 (WARNING_THRESHOLD / DANGER_THRESHOLD)', () => {
  it('警告閾値未満のスコアは警告ではない (境界-1)', () => {
    expect(isWarning(0)).toBe(false)
    expect(isWarning(WARNING_THRESHOLD - 0.01)).toBe(false)
  })

  it('警告閾値ちょうどのスコアは警告になる (境界)', () => {
    expect(isWarning(WARNING_THRESHOLD)).toBe(true)
  })

  it('警告と危険の間のスコアは警告になる', () => {
    expect(isWarning((WARNING_THRESHOLD + DANGER_THRESHOLD) / 2)).toBe(true)
  })

  it('危険閾値ちょうどのスコアは警告ではなく危険側になる (境界)', () => {
    expect(isWarning(DANGER_THRESHOLD)).toBe(false)
    expect(isDangerous(DANGER_THRESHOLD)).toBe(true)
  })
})

/** area `from` の中心から発ち、0.35 秒後の予測位置だけが area `to` の中心に届く弾/敵 */
const singleProjection = (from: number, to: number): DangerSource => {
  const start = areaCenter(from)
  const target = areaCenter(to)
  return { x: start.x, y: start.y, vx: (target.x - start.x) / 0.35, vy: (target.y - start.y) / 0.35 }
}

describe('computeAreaDanger の接近ボーナス境界 (境界から 46px)', () => {
  // エリア 0 の右境界から distance px 手前 (エリア 0 内) に静止弾を置き、
  // 隣接エリア 1 への接近ボーナス +0.35 の有無を見る
  const bulletNearRightEdge = (distance: number): DangerSource => {
    const rect = areaRect(0)
    return still(rect.x + rect.width - distance, areaCenter(0).y)
  }

  it('境界まで 45px の弾は隣接エリアに +0.35 効く (境界内)', () => {
    const scores = computeAreaDanger([bulletNearRightEdge(45)], [])
    expect(scores[1]).toBeCloseTo(0.35)
  })

  it('境界まで ちょうど 46px の弾は隣接エリアに +0.35 効く (境界)', () => {
    const scores = computeAreaDanger([bulletNearRightEdge(46)], [])
    expect(scores[1]).toBeCloseTo(0.35)
  })

  it('境界まで 47px の弾は隣接エリアに効かない (境界+1)', () => {
    const scores = computeAreaDanger([bulletNearRightEdge(47)], [])
    expect(scores[1]).toBe(0)
  })
})

describe('computeAreaDanger の重みと合算境界', () => {
  it('予測位置がプレイエリア外になる弾は予測加算されず、実在の +1.0 だけが残る', () => {
    // エリア 2 の中心から右へ高速で飛ぶ弾: 0.35 秒以降の予測位置は全てエリア外
    const center = areaCenter(2)
    const scores = computeAreaDanger([{ x: center.x, y: center.y, vx: 1000, vy: 0 }], [])
    expect(scores[2]).toBeCloseTo(1.0)
    expect(scores.reduce((a, b) => a + b, 0)).toBeCloseTo(1.0)
  })

  it('敵本体の実在の重みは +0.8 で、弾の +1.0 より小さい', () => {
    const center = areaCenter(2)
    const bulletScores = computeAreaDanger([{ x: center.x, y: center.y, vx: 1000, vy: 0 }], [])
    const enemyScores = computeAreaDanger([], [{ x: center.x, y: center.y, vx: 1000, vy: 0 }])
    expect(bulletScores[2]).toBeCloseTo(1.0)
    expect(enemyScores[2]).toBeCloseTo(0.8)
  })

  it('予測位置の重みは弾 +0.55 / 敵 +0.3 で異なる', () => {
    // エリア 0 の中心から 0.35 秒後にエリア 2 の中心へ届く源を 1 つだけ置く
    const bulletScores = computeAreaDanger([singleProjection(0, 2)], [])
    const enemyScores = computeAreaDanger([], [singleProjection(0, 2)])
    expect(bulletScores[2]).toBeCloseTo(0.55)
    expect(enemyScores[2]).toBeCloseTo(0.3)
  })

  it('複数源の合算が閾値 2.2 の手前 (2.1) では危険にならない (境界-1 相当)', () => {
    // エリア 2 に実在する弾 +1.0 と、エリア 2 へ予測で届く弾 2 発 × +0.55
    const center = areaCenter(2)
    const bullets: DangerSource[] = [
      { x: center.x, y: center.y, vx: 1000, vy: 0 },
      singleProjection(0, 2),
      singleProjection(0, 2),
    ]
    const scores = computeAreaDanger(bullets, [])
    expect(scores[2]).toBeCloseTo(2.1)
    expect(isDangerous(scores[2])).toBe(false)
  })

  it('複数源の合算が閾値 2.2 ちょうどで危険になる (境界相当)', () => {
    // エリア 4 に実在する敵 +0.8 と、四方から境界 20px まで接近した弾 4 発 × +0.35
    const rect = areaRect(4)
    const center = areaCenter(4)
    const bullets: DangerSource[] = [
      still(center.x, rect.y - 20),
      still(rect.x - 20, center.y),
      still(rect.x + rect.width + 20, center.y),
      still(center.x, rect.y + rect.height + 20),
    ]
    const enemies: DangerSource[] = [{ x: center.x, y: center.y, vx: 2000, vy: 0 }]
    const scores = computeAreaDanger(bullets, enemies)
    expect(scores[4]).toBeCloseTo(DANGER_THRESHOLD)
    expect(isDangerous(scores[4])).toBe(true)
  })
})

describe('updateDangerTracking (赤エピソードと滞留判定)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
  })
  /** playerArea だけが危険閾値に達したスコア列 */
  const redAt = (playerArea: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[playerArea] = DANGER_THRESHOLD
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('赤エピソードの開始→継続→離脱で escapeCompleted は離脱時に 1 回だけ立つ', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    expect(start.redEpisodeActive).toBe(true)
    expect(start.redSince[4]).toBe(0)
    expect(start.escapeCompleted).toBe(false)
    expect(start.playerHit).toBe(false)

    // 赤エリアに居続けても (再選択を繰り返す相当) ボーナスは立たない
    const staying = updateDangerTracking(start, redAt(4), 4, 100, NO_INVINCIBLE)
    expect(staying.redEpisodeActive).toBe(true)
    expect(staying.escapeCompleted).toBe(false)
    const staying2 = updateDangerTracking(staying, redAt(4), 4, 200, NO_INVINCIBLE)
    expect(staying2.escapeCompleted).toBe(false)

    // 安全なエリアへ移動して離脱したフレームで 1 回だけ立つ
    // (新仕様: ボーナスはエピソード中にエリア移動した場合のみ。
    //  同じエリアに留まったまま安全化した場合は立たない)
    const escaped = updateDangerTracking(staying2, safe, 5, 300, NO_INVINCIBLE)
    expect(escaped.escapeCompleted).toBe(true)
    expect(escaped.redEpisodeActive).toBe(false)
    expect(escaped.redSince[4]).toBeNull()

    // その後も安全なままだと再発しない
    const after = updateDangerTracking(escaped, safe, 5, 400, NO_INVINCIBLE)
    expect(after.escapeCompleted).toBe(false)
  })

  it('赤エリアから別の赤エリアへ移ってもエピソードは継続し、ボーナスは立たない', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    // エリア 5 も赤い状態でエリア 5 へ移動する
    const moved = updateDangerTracking(start, redAt(5), 5, 100, NO_INVINCIBLE)
    expect(moved.escapeCompleted).toBe(false)
    expect(moved.playerHit).toBe(false)
    expect(moved.redEpisodeActive).toBe(true)

    // 最終的に安全なエリアへ出て初めてボーナスが立つ
    const escaped = updateDangerTracking(moved, safe, 6, 200, NO_INVINCIBLE)
    expect(escaped.escapeCompleted).toBe(true)
  })

  it('滞留 1 秒到達で被弾した場合は escapeCompleted が立たない', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    const justBefore = updateDangerTracking(start, redAt(4), 4, RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    expect(justBefore.redEpisodeActive).toBe(true)

    const hit = updateDangerTracking(justBefore, redAt(4), 4, RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
    expect(hit.escapeCompleted).toBe(false)
    expect(hit.redEpisodeActive).toBe(false)

    // 被弾後に安全なエリアへ出てもボーナスは付かない
    const after = updateDangerTracking(hit, safe, 4, RED_GRACE_MS + 100, NO_INVINCIBLE)
    expect(after.escapeCompleted).toBe(false)
  })

  it('無敵中は redSince が進まずエピソードも開始せず、無敵明けから猶予が始まる', () => {
    const invincibleUntil = 5000
    const during = updateDangerTracking(initialTracking(), redAt(4), 4, 0, invincibleUntil)
    expect(during.redSince[4]).toBeNull()
    expect(during.redEpisodeActive).toBe(false)
    expect(during.playerHit).toBe(false)
    expect(during.escapeCompleted).toBe(false)

    const stillInvincible = updateDangerTracking(during, redAt(4), 4, invincibleUntil - 1, invincibleUntil)
    expect(stillInvincible.redSince[4]).toBeNull()
    expect(stillInvincible.redEpisodeActive).toBe(false)

    // 無敵が明けたフレームから滞留タイマーが始まる
    const after = updateDangerTracking(stillInvincible, redAt(4), 4, invincibleUntil, invincibleUntil)
    expect(after.redSince[4]).toBe(invincibleUntil)
    expect(after.redEpisodeActive).toBe(true)
    expect(after.playerHit).toBe(false)

    const justBeforeHit = updateDangerTracking(
      after,
      redAt(4),
      4,
      invincibleUntil + RED_GRACE_MS - 1,
      invincibleUntil,
    )
    expect(justBeforeHit.playerHit).toBe(false)
    const hit = updateDangerTracking(
      justBeforeHit,
      redAt(4),
      4,
      invincibleUntil + RED_GRACE_MS,
      invincibleUntil,
    )
    expect(hit.playerHit).toBe(true)
  })
})

describe('trajectoryClearance', () => {
  it('弾道から遠い点ほど大きい', () => {
    const bullets: DangerSource[] = [{ x: 100, y: 100, vx: 100, vy: 0 }]
    const near = trajectoryClearance(150, 110, bullets)
    const far = trajectoryClearance(150, 400, bullets)
    expect(far).toBeGreaterThan(near)
  })

  it('弾が無ければ無限大', () => {
    expect(trajectoryClearance(0, 0, [])).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('updateDangerTracking (神回避の移動条件と被弾継続の回帰)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
  })
  /** 指定した複数エリアだけが危険閾値に達したスコア列 */
  const redAtAreas = (...areas: number[]): number[] => {
    const scores = new Array<number>(9).fill(0)
    for (const area of areas) scores[area] = DANGER_THRESHOLD
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('エピソード中にエリア移動せず、同じエリアに留まったまま安全化した場合は escapeCompleted が立たない', () => {
    const start = updateDangerTracking(initialTracking(), redAtAreas(4), 4, 0, NO_INVINCIBLE)
    expect(start.redEpisodeActive).toBe(true)

    const staying = updateDangerTracking(start, redAtAreas(4), 4, 100, NO_INVINCIBLE)
    expect(staying.redEpisodeActive).toBe(true)
    expect(staying.escapeCompleted).toBe(false)

    // 移動しないまま危険度が下がって安全化してもボーナスは付かない
    const subsided = updateDangerTracking(staying, safe, 4, 200, NO_INVINCIBLE)
    expect(subsided.escapeCompleted).toBe(false)
    expect(subsided.playerHit).toBe(false)
    expect(subsided.redEpisodeActive).toBe(false)

    // その後も安全なままで遅れて立つことはない
    const after = updateDangerTracking(subsided, safe, 4, 300, NO_INVINCIBLE)
    expect(after.escapeCompleted).toBe(false)
  })

  it('赤→赤へ移動した後、開始エリアに戻って安全化した場合は escapeCompleted が立つ', () => {
    const start = updateDangerTracking(initialTracking(), redAtAreas(4), 4, 0, NO_INVINCIBLE)
    // 別の赤エリア 5 へ移動する (エピソード継続・その場ではボーナスなし)
    const moved = updateDangerTracking(start, redAtAreas(5), 5, 100, NO_INVINCIBLE)
    expect(moved.escapeCompleted).toBe(false)
    expect(moved.redEpisodeActive).toBe(true)

    // 開始エリア 4 に戻り、そのエリアが安全化したフレームでボーナスが立つ。
    // この離脱は「開始エリアと異なるエリアへの移動」ではないため、
    // エピソード中の移動 (赤→赤) の記録があって初めて立つ
    const back = updateDangerTracking(moved, safe, 4, 200, NO_INVINCIBLE)
    expect(back.escapeCompleted).toBe(true)
    expect(back.redEpisodeActive).toBe(false)
  })

  it('赤から別の赤エリアへ移動した後も、エリアが赤くなってからの滞留満了で被弾する', () => {
    // エリア 4 と 5 が同時に赤くなる。エリア 5 の redSince はプレイヤーが
    // 居ない間も進む (滞留の基準は入場時刻ではなくエリアが赤くなった時刻)
    const start = updateDangerTracking(initialTracking(), redAtAreas(4, 5), 4, 0, NO_INVINCIBLE)
    expect(start.redSince[5]).toBe(0)

    // 赤→赤の移動直後はまだ被弾しない
    const moved = updateDangerTracking(start, redAtAreas(4, 5), 5, 100, NO_INVINCIBLE)
    expect(moved.playerHit).toBe(false)
    expect(moved.redEpisodeActive).toBe(true)

    const justBefore = updateDangerTracking(
      moved,
      redAtAreas(4, 5),
      5,
      RED_GRACE_MS - 1,
      NO_INVINCIBLE,
    )
    expect(justBefore.playerHit).toBe(false)

    // エリア 5 が赤くなってから RED_GRACE_MS 到達で被弾する (入場は 100ms 時点)
    const hit = updateDangerTracking(justBefore, redAtAreas(4, 5), 5, RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
    expect(hit.escapeCompleted).toBe(false)
  })

  it('被弾した後も同じ赤エリアに留まれば playerHit が返り続ける', () => {
    const start = updateDangerTracking(initialTracking(), redAtAreas(4), 4, 0, NO_INVINCIBLE)
    const hit = updateDangerTracking(start, redAtAreas(4), 4, RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)

    // redSince は被弾で消えないため、次のフレーム以降も被弾が返り続ける
    const stillHit = updateDangerTracking(hit, redAtAreas(4), 4, RED_GRACE_MS + 100, NO_INVINCIBLE)
    expect(stillHit.playerHit).toBe(true)
    const stillHit2 = updateDangerTracking(
      stillHit,
      redAtAreas(4),
      4,
      RED_GRACE_MS + 200,
      NO_INVINCIBLE,
    )
    expect(stillHit2.playerHit).toBe(true)
  })
})
