import { describe, expect, it } from 'vitest'
import { areaCenter, areaRect } from './areas'
import {
  computeAreaDanger,
  DANGER_THRESHOLD,
  isDangerous,
  isWarning,
  RED_GRACE_MS,
  redGraceProgress,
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
    transitDangerSince: null,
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

describe('updateDangerTracking (移動中は判定凍結: #25 デシジョンテーブル H)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const redAt = (area: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[area] = DANGER_THRESHOLD
    return scores
  }
  const allRed = new Array<number>(9).fill(DANGER_THRESHOLD)
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('TC-D1: 移動中でも全エリア危険時は全 9 エリアの redSince が一切変わらない', () => {
    // #27 で「移動中でも安全なエリアの redSince は null 化される」仕様になったため、
    // この不変性が一般に成り立つのは全エリア危険の場合に限られる (安全エリアの
    // null 化は TC-D14 以降の #27 テスト群が担保する)。期待値は従来どおり不変
    const prev: DangerTracking = {
      redSince: [0, null, 500, null, 1200, null, null, 300, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const result = updateDangerTracking(prev, allRed, 4, 60_000, NO_INVINCIBLE, true)
    expect(result.redSince).toEqual([0, null, 500, null, 1200, null, null, 300, null])
  })

  it('TC-D2: 移動中は所在エリアのグレースが既に経過済みでも被弾しない', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 0, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const result = updateDangerTracking(prev, redAt(4), 4, 60_000, NO_INVINCIBLE, true)
    expect(result.playerHit).toBe(false)
    expect(result.redSince[4]).toBe(0)
  })

  it('TC-D3: 移動中は安全エリアへ向かっていても escapeCompleted が立たない', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 0, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: true,
      transitDangerSince: null,
    }
    const result = updateDangerTracking(prev, safe, 5, 300, NO_INVINCIBLE, true)
    expect(result.escapeCompleted).toBe(false)
    expect(result.redEpisodeActive).toBe(true)
  })

  it('TC-D4: 移動中はエピソードの 3 フィールド (active / startArea / moved) が不変', () => {
    const prev: DangerTracking = {
      redSince: new Array<number | null>(9).fill(null),
      redEpisodeActive: true,
      redEpisodeStartArea: 2,
      redEpisodeMoved: true,
      transitDangerSince: null,
    }
    const result = updateDangerTracking(prev, safe, 7, 999, NO_INVINCIBLE, true)
    expect(result.redEpisodeActive).toBe(true)
    expect(result.redEpisodeStartArea).toBe(2)
    expect(result.redEpisodeMoved).toBe(true)
  })

  it('TC-D5 (H2): 移動中＋無敵中では凍結が無敵処理に優先し、redSince[playerArea] は null 化されない', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 1234, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    // 無敵中 (nowMs < invincibleUntilMs) だが移動中でもある: 非移動なら
    // redSince[4] は null 化されエピソードも解消されるはずが、凍結が勝つ
    const result = updateDangerTracking(prev, redAt(4), 4, 2000, 9999, true)
    expect(result.redSince[4]).toBe(1234)
    expect(result.redEpisodeActive).toBe(true)
    expect(result.redEpisodeStartArea).toBe(4)
    expect(result.playerHit).toBe(false)
  })

  it('TC-D6: 移動中の呼び出しは露出開始時刻を除き冪等で、結果を繰り返し入力しても他の状態が進まない', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 100, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    let current: DangerTracking = prev
    // #43 で移動中もトランジット露出だけは進むようになったため、冪等性の
    // 確認は露出猶予 (RED_GRACE_MS) の範囲内の時刻で行う。露出開始時刻は
    // 最初のフレーム (t=200) のまま固定され、それ以外の状態は進まない
    for (const now of [200, 500, 1100]) {
      const result = updateDangerTracking(current, allRed, 4, now, NO_INVINCIBLE, true)
      expect(result.playerHit).toBe(false)
      expect(result.escapeCompleted).toBe(false)
      expect(result.redSince).toEqual(prev.redSince)
      expect(result.redEpisodeActive).toBe(true)
      expect(result.redEpisodeStartArea).toBe(4)
      expect(result.redEpisodeMoved).toBe(false)
      expect(result.transitDangerSince).toBe(200)
      current = result
    }
  })

  it('TC-D7 (H4): 移動中に新しく赤くなったエリアは、着地フレームから猶予が始まる', () => {
    // 移動中 (t=500, 700) にエリア 5 が赤くなっても redSince は立たない
    const transit1 = updateDangerTracking(initialTracking(), redAt(5), 5, 500, NO_INVINCIBLE, true)
    expect(transit1.redSince[5]).toBeNull()
    const transit2 = updateDangerTracking(transit1, redAt(5), 5, 700, NO_INVINCIBLE, true)
    expect(transit2.redSince[5]).toBeNull()

    // 着地フレーム (t=800) から猶予開始: 被弾は t=800 + RED_GRACE_MS
    const landed = updateDangerTracking(transit2, redAt(5), 5, 800, NO_INVINCIBLE, false)
    expect(landed.redSince[5]).toBe(800)
    expect(landed.playerHit).toBe(false)
    const justBefore = updateDangerTracking(landed, redAt(5), 5, 800 + RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(5), 5, 800 + RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D8 (H5): 赤くなってからグレース経過済みのエリアへ着地すると着地フレームで即被弾する', () => {
    // エリア 5 は t=0 に赤くなっていた (プレイヤー不在でも redSince は進む)
    const prev: DangerTracking = {
      redSince: [null, null, null, null, null, 0, null, null, null],
      redEpisodeActive: false,
      redEpisodeStartArea: null,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    // 移動中はグレースを過ぎても被弾しない
    const transit = updateDangerTracking(prev, redAt(5), 5, 1500, NO_INVINCIBLE, true)
    expect(transit.playerHit).toBe(false)
    // 着地したそのフレームで被弾する
    const landed = updateDangerTracking(transit, redAt(5), 5, 1500, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(true)
    expect(landed.escapeCompleted).toBe(false)
  })

  it.each([
    [RED_GRACE_MS - 1, false],
    [RED_GRACE_MS, true],
    [RED_GRACE_MS + 1, true],
  ])('TC-D9 (H8): 赤経過 %d ms のエリアへの着地では playerHit=%s (境界 3 点)', (elapsed, expectedHit) => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 0, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const transit = updateDangerTracking(prev, redAt(4), 4, elapsed - 100, NO_INVINCIBLE, true)
    expect(transit.playerHit).toBe(false)
    const landed = updateDangerTracking(transit, redAt(4), 4, elapsed, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(expectedHit)
  })

  it('TC-D10: エピソード中の着地では escapeCompleted は移動中フレームで立たず、着地フレームで 1 回だけ立つ', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    expect(start.redEpisodeActive).toBe(true)

    // 移動中フレーム (安全エリア 5 へ向かっている) では立たない
    for (const now of [100, 200]) {
      const transit = updateDangerTracking(start, safe, 5, now, NO_INVINCIBLE, true)
      expect(transit.escapeCompleted).toBe(false)
      expect(transit.redEpisodeActive).toBe(true)
    }
    const transitState = updateDangerTracking(start, safe, 5, 200, NO_INVINCIBLE, true)

    // 着地フレームで 1 回だけ立つ
    const landed = updateDangerTracking(transitState, safe, 5, 300, NO_INVINCIBLE, false)
    expect(landed.escapeCompleted).toBe(true)
    expect(landed.redEpisodeActive).toBe(false)

    // 次フレームでは再発しない
    const after = updateDangerTracking(landed, safe, 5, 400, NO_INVINCIBLE, false)
    expect(after.escapeCompleted).toBe(false)
  })

  it('TC-D11 (H7): 無敵明けと着地が重なっても、無敵中着地ではタイマーは始まらず無敵明けから猶予が始まる', () => {
    const invincibleUntil = 5000
    // 移動中＋無敵中: 凍結
    const transit = updateDangerTracking(initialTracking(), redAt(4), 4, 4000, invincibleUntil, true)
    expect(transit.redSince[4]).toBeNull()
    // 無敵が明ける前に着地 (t=4999): タイマーは始まらずエピソードも開始しない
    const landedEarly = updateDangerTracking(transit, redAt(4), 4, invincibleUntil - 1, invincibleUntil, false)
    expect(landedEarly.redSince[4]).toBeNull()
    expect(landedEarly.redEpisodeActive).toBe(false)
    expect(landedEarly.playerHit).toBe(false)
    // 無敵明けのフレーム (t=5000) から猶予が始まる
    const after = updateDangerTracking(landedEarly, redAt(4), 4, invincibleUntil, invincibleUntil, false)
    expect(after.redSince[4]).toBe(invincibleUntil)
    expect(after.redEpisodeActive).toBe(true)
    expect(after.playerHit).toBe(false)
    const hit = updateDangerTracking(after, redAt(4), 4, invincibleUntil + RED_GRACE_MS, invincibleUntil)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D12: 入力 prev を破壊せず、返却される redSince は独立したコピーである', () => {
    const prev: DangerTracking = {
      redSince: [0, null, 500, null, null, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 0,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const snapshot = [...prev.redSince]
    const frozen = updateDangerTracking(prev, allRed, 4, 10_000, NO_INVINCIBLE, true)
    const normal = updateDangerTracking(prev, allRed, 4, 10_000, NO_INVINCIBLE, false)
    expect(prev.redSince).toEqual(snapshot)
    expect(prev.redEpisodeActive).toBe(true)
    expect(frozen.redSince).not.toBe(prev.redSince)
    expect(normal.redSince).not.toBe(prev.redSince)
    // 返却側を書き換えても入力には影響しない
    frozen.redSince[0] = 999_999
    normal.redSince[0] = 999_999
    expect(prev.redSince[0]).toBe(0)

    // 補強 (#27): トランジット＋安全スコアで null 化が実際に起きるケースでも
    // prev は破壊されず、返却配列は独立したコピーである
    const prevSafe: DangerTracking = {
      redSince: [0, null, 500, null, 1200, null, null, 300, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 0,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const snapshotSafe = [...prevSafe.redSince]
    const frozenSafe = updateDangerTracking(prevSafe, safe, 4, 10_000, NO_INVINCIBLE, true)
    // 安全スコアなので全エリアのエポックが破棄される (null 化が起きた証跡)
    expect(frozenSafe.redSince).toEqual(new Array<number | null>(9).fill(null))
    expect(prevSafe.redSince).toEqual(snapshotSafe)
    expect(frozenSafe.redSince).not.toBe(prevSafe.redSince)
    frozenSafe.redSince[0] = 999_999
    expect(prevSafe.redSince[0]).toBe(0)
  })

  it('TC-D13: 第 6 引数 inTransit を省略した呼び出しは false 明示と同一結果 (後方互換)', () => {
    const prev = initialTracking()
    const omitted = updateDangerTracking(prev, redAt(4), 4, 100, NO_INVINCIBLE)
    const explicit = updateDangerTracking(prev, redAt(4), 4, 100, NO_INVINCIBLE, false)
    expect(omitted).toEqual(explicit)
    expect(omitted.redSince[4]).toBe(100)
  })
})

describe('updateDangerTracking (再赤化で猶予リセット: #27)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const trackingWith = (redSince: (number | null)[]): DangerTracking => ({
    redSince,
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  /** 指定エリアだけが危険閾値に達したスコア列 */
  const redAt = (area: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[area] = DANGER_THRESHOLD
    return scores
  }
  /** 複数エリアのスコアを個別に指定するスコア列 */
  const scoresWith = (entries: Record<number, number>): number[] => {
    const scores = new Array<number>(9).fill(0)
    for (const [area, score] of Object.entries(entries)) scores[Number(area)] = score
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('TC-D14: トランジット中に安全化→再赤化したエリアは着地フレームから full に猶予が始まる', () => {
    // エリア 5 が t=0 に赤くなる (プレイヤーはエリア 4 に居る)
    const red = updateDangerTracking(initialTracking(), redAt(5), 4, 0, NO_INVINCIBLE)
    expect(red.redSince[5]).toBe(0)

    // トランジット中に安全化するとエポックが破棄される
    const transitSafe = updateDangerTracking(red, safe, 5, 500, NO_INVINCIBLE, true)
    expect(transitSafe.redSince[5]).toBeNull()

    // トランジット中に再赤化してもタイムスタンプは書かれない
    const transitRed = updateDangerTracking(transitSafe, redAt(5), 5, 700, NO_INVINCIBLE, true)
    expect(transitRed.redSince[5]).toBeNull()

    // 着地フレーム (t=800) から猶予が始まる: 初回赤化 (t=0) の時計は残っていない
    const landed = updateDangerTracking(transitRed, redAt(5), 5, 800, NO_INVINCIBLE, false)
    expect(landed.redSince[5]).toBe(800)
    expect(landed.playerHit).toBe(false)
  })

  it('TC-D15: トランジット中の混在スコアではエリア毎に独立して null 化 / 保持が適用される', () => {
    const prev = trackingWith([null, 111, null, 333, null, null, null, null, null])
    // エリア 1・2 は安全、エリア 3・4 は危険な混在スコアを 1 回だけ適用する
    const result = updateDangerTracking(prev, scoresWith({ 3: DANGER_THRESHOLD, 4: DANGER_THRESHOLD }), 0, 1000, NO_INVINCIBLE, true)
    expect(result.redSince[1]).toBeNull() // 安全・非 null → null 化
    expect(result.redSince[2]).toBeNull() // 安全・null → null のまま
    expect(result.redSince[3]).toBe(333) // 危険・非 null → タイムスタンプ保持
    expect(result.redSince[4]).toBeNull() // 危険・null → null のまま (蓄積開始しない)
  })

  it('TC-D16: 危険継続エリアは複数トランジットフレームを経てもタイムスタンプが逐字保持される', () => {
    const prev = trackingWith([null, null, null, 42, null, null, null, null, null])
    let current: DangerTracking = prev
    // #43 のトランジット露出が満了しない範囲の時刻で確認する
    // (redSince の保持そのものは露出と無関係に維持される)
    for (const now of [100, 500, 999]) {
      const result = updateDangerTracking(current, redAt(3), 3, now, NO_INVINCIBLE, true)
      expect(result.redSince[3]).toBe(42)
      expect(result.playerHit).toBe(false)
      current = result
    }
  })

  it('TC-D17: 危険継続エリアへの着地では、他エリアが安全化されていても即被弾しうる', () => {
    // エリア 5 (対象) とエリア 6 が t=0 に赤くなっていた
    const prev = trackingWith([null, null, null, null, null, 0, 0, null, null])
    // トランジット中: エリア 5 は危険継続で保持、エリア 6 は安全化で null 化される混在状態
    const transit = updateDangerTracking(prev, redAt(5), 5, 1500, NO_INVINCIBLE, true)
    expect(transit.redSince[5]).toBe(0)
    expect(transit.redSince[6]).toBeNull()
    expect(transit.playerHit).toBe(false)

    // 対象エリアへの着地フレームで即被弾する (エポックは t=0 起点のまま)
    const landed = updateDangerTracking(transit, redAt(5), 5, 1500, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(true)
    expect(landed.escapeCompleted).toBe(false)
  })

  it('TC-D18: エポック破棄が起きてもエピソード系 3 フィールドは凍結し被弾もボーナスも発生しない', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, null, 0, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: true,
      transitDangerSince: null,
    }
    const result = updateDangerTracking(prev, safe, 5, 500, NO_INVINCIBLE, true)
    expect(result.redSince[5]).toBeNull() // エポックは破棄される
    expect(result.redEpisodeActive).toBe(true)
    expect(result.redEpisodeStartArea).toBe(4)
    expect(result.redEpisodeMoved).toBe(true)
    expect(result.escapeCompleted).toBe(false)
    expect(result.playerHit).toBe(false)
  })

  it('TC-D19: 着座中の再赤化では再赤化フレームから猶予が仕切り直しになる', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    expect(start.redSince[4]).toBe(0)

    // 安全化でエポックが破棄される
    const subsided = updateDangerTracking(start, safe, 4, 500, NO_INVINCIBLE)
    expect(subsided.redSince[4]).toBeNull()

    // t=2000 の再赤化フレームから猶予が始まり、そのフレームでは被弾しない
    // (初回赤化 t=0 起点なら 2000ms 経過で即被弾していた)
    const reRed = updateDangerTracking(subsided, redAt(4), 4, 2000, NO_INVINCIBLE)
    expect(reRed.redSince[4]).toBe(2000)
    expect(reRed.playerHit).toBe(false)
  })

  it.each([999, 1000, 1001])(
    'TC-D20: 初回赤化から %d ms 後の再赤化では全点で被弾せず redSince は再赤化時刻になる (境界 3 点)',
    (elapsed) => {
      const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
      expect(start.redSince[4]).toBe(0)
      // 安全観測を挟んでエポックを破棄する
      const subsided = updateDangerTracking(start, safe, 4, 500, NO_INVINCIBLE)
      expect(subsided.redSince[4]).toBeNull()

      const reRed = updateDangerTracking(subsided, redAt(4), 4, elapsed, NO_INVINCIBLE)
      expect(reRed.redSince[4]).toBe(elapsed)
      expect(reRed.playerHit).toBe(false)
    },
  )

  it.each([
    [RED_GRACE_MS - 1, false],
    [RED_GRACE_MS, true],
    [RED_GRACE_MS + 1, true],
  ])('TC-D21: TC-D14 の着地から %d ms 後では playerHit=%s (境界 3 点)', (elapsed, expectedHit) => {
    // TC-D14 と同じ経路: 赤 (t=0) → トランジット中安全化 (t=500) → 再赤化 (t=700) → 着地 (t=800)
    const red = updateDangerTracking(initialTracking(), redAt(5), 4, 0, NO_INVINCIBLE)
    const transitSafe = updateDangerTracking(red, safe, 5, 500, NO_INVINCIBLE, true)
    const transitRed = updateDangerTracking(transitSafe, redAt(5), 5, 700, NO_INVINCIBLE, true)
    const landed = updateDangerTracking(transitRed, redAt(5), 5, 800, NO_INVINCIBLE, false)
    expect(landed.redSince[5]).toBe(800)

    const result = updateDangerTracking(landed, redAt(5), 5, 800 + elapsed, NO_INVINCIBLE)
    expect(result.redSince[5]).toBe(800)
    expect(result.playerHit).toBe(expectedHit)
  })

  it('TC-D22: トランジット中、閾値未満のエリアは null 化され閾値ちょうどのエリアは保持される (閾値境界)', () => {
    const prev = trackingWith([null, null, 111, 222, null, null, null, null, null])
    const scores = scoresWith({ 2: DANGER_THRESHOLD - 0.01, 3: DANGER_THRESHOLD })
    const result = updateDangerTracking(prev, scores, 0, 1000, NO_INVINCIBLE, true)
    expect(result.redSince[2]).toBeNull()
    expect(result.redSince[3]).toBe(222)
  })

  it('TC-D23: 1 回のトランジット中に赤→安全を 2 サイクル繰り返しても危険フレームでタイムスタンプは書かれない', () => {
    let current: DangerTracking = initialTracking()
    const sequence: Array<[number[], number]> = [
      [redAt(5), 0],
      [safe, 100],
      [redAt(5), 200],
      [safe, 300],
      [redAt(5), 400],
    ]
    for (const [scores, now] of sequence) {
      const result = updateDangerTracking(current, scores, 5, now, NO_INVINCIBLE, true)
      expect(result.redSince[5]).toBeNull()
      current = result
    }
    // 着地フレームから猶予が始まる
    const landed = updateDangerTracking(current, redAt(5), 5, 500, NO_INVINCIBLE, false)
    expect(landed.redSince[5]).toBe(500)
    expect(landed.playerHit).toBe(false)
  })

  it('TC-D24: 安全↔危険の交互入力でも危険継続エリアのタイムスタンプは不変で安全化エリアは null で安定する', () => {
    const prev = trackingWith([null, null, 123, null, null, 456, null, null, null])
    // エリア 2 は常時危険、エリア 5 は安全↔危険を繰り返す
    const dangerOnly2 = scoresWith({ 2: DANGER_THRESHOLD })
    const danger2And5 = scoresWith({ 2: DANGER_THRESHOLD, 5: DANGER_THRESHOLD })
    let current: DangerTracking = prev
    for (const [scores, now] of [
      [dangerOnly2, 100],
      [danger2And5, 200],
      [dangerOnly2, 300],
      [danger2And5, 400],
    ] as Array<[number[], number]>) {
      const result = updateDangerTracking(current, scores, 0, now, NO_INVINCIBLE, true)
      expect(result.redSince[2]).toBe(123)
      expect(result.redSince[5]).toBeNull()
      current = result
    }
  })

  it('TC-D25: 同一入力の inTransit 呼び出しを繰り返しても結果は同一で null 化は 1 回目で完結する', () => {
    const prev = trackingWith([null, null, null, 333, null, 555, null, null, null])
    const scores = redAt(3)
    const first = updateDangerTracking(prev, scores, 0, 1000, NO_INVINCIBLE, true)
    expect(first.redSince[3]).toBe(333)
    expect(first.redSince[5]).toBeNull()

    // 同一の (prev, scores, nowMs) を再実行しても結果は同一
    const second = updateDangerTracking(prev, scores, 0, 1000, NO_INVINCIBLE, true)
    expect(second).toEqual(first)
    // 結果を再入力してもそれ以上状態は進まない
    const chained = updateDangerTracking(first, scores, 0, 1000, NO_INVINCIBLE, true)
    expect(chained).toEqual(first)
  })

  it('TC-D26: null 化は playerArea に無関係で、対象と異なる所在でも対象自身の所在でも安全なら起きる', () => {
    const elsewhere = updateDangerTracking(
      trackingWith([null, null, null, null, null, 777, null, null, null]),
      safe,
      0,
      100,
      NO_INVINCIBLE,
      true,
    )
    expect(elsewhere.redSince[5]).toBeNull()

    const ownArea = updateDangerTracking(
      trackingWith([null, null, null, null, null, 777, null, null, null]),
      safe,
      5,
      100,
      NO_INVINCIBLE,
      true,
    )
    expect(ownArea.redSince[5]).toBeNull()
  })

  it('TC-D27: 無敵中でもトランジット中の安全エリアは null 化される', () => {
    const prev = trackingWith([null, null, null, null, null, 555, null, null, null])
    // 無敵中 (nowMs < invincibleUntilMs) かつトランジット中: 安全区間を跨いで
    // 時計は生き残らないという決定に無敵の例外は設けない
    const result = updateDangerTracking(prev, safe, 4, 2000, 9999, true)
    expect(result.redSince[5]).toBeNull()
    expect(result.playerHit).toBe(false)
  })
})

describe('updateDangerTracking (トランジット露出: #43 連続タップ無敵化の抜け穴対策)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const redAt = (area: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[area] = DANGER_THRESHOLD
    return scores
  }
  const redAtAreas = (...areas: number[]): number[] => {
    const scores = new Array<number>(9).fill(0)
    for (const area of areas) scores[area] = DANGER_THRESHOLD
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('TC-D28: 連続タップで危険エリアの上をウロウロし続けると、露出 RED_GRACE_MS 到達で移動中でも被弾する', () => {
    // 目的地を変え続けて着座しない = inTransit が続く。自機の下は常に赤エリア 4
    let current: DangerTracking = initialTracking()
    for (const now of [0, 100, 300, 600, RED_GRACE_MS - 1]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.playerHit).toBe(false)
      expect(result.escapeCompleted).toBe(false)
      expect(result.transitDangerSince).toBe(0) // 露出は最初のフレームから継続する
      current = result
    }
    const hit = updateDangerTracking(current, redAt(4), 4, RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
    expect(hit.escapeCompleted).toBe(false)
  })

  it.each([
    [RED_GRACE_MS - 1, false],
    [RED_GRACE_MS, true],
    [RED_GRACE_MS + 1, true],
  ])('TC-D29: 露出開始から %d ms のトランジット継続では playerHit=%s (境界 3 点)', (elapsed, expectedHit) => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(start.transitDangerSince).toBe(0)
    const result = updateDangerTracking(start, redAt(4), 4, elapsed, NO_INVINCIBLE, true)
    expect(result.playerHit).toBe(expectedHit)
  })

  it('TC-D30: 危険エリアから別の危険エリアへ直接移っても露出はリセットされない (赤→赤の徘徊)', () => {
    const start = updateDangerTracking(initialTracking(), redAtAreas(4, 5), 4, 0, NO_INVINCIBLE, true)
    expect(start.transitDangerSince).toBe(0)
    // t=600 に隣の赤エリア 5 の上へ移る: 露出は t=0 起点のまま継続する
    const moved = updateDangerTracking(start, redAtAreas(4, 5), 5, 600, NO_INVINCIBLE, true)
    expect(moved.transitDangerSince).toBe(0)
    expect(moved.playerHit).toBe(false)
    const hit = updateDangerTracking(moved, redAtAreas(4, 5), 5, RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D31: 安全なエリアの上空を通ると露出はリセットされ、次の危険エリアでは仕切り直しになる', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(start.transitDangerSince).toBe(0)
    // t=500 に安全なエリア 5 の上空へ: 露出リセット
    const overSafe = updateDangerTracking(start, safe, 5, 500, NO_INVINCIBLE, true)
    expect(overSafe.transitDangerSince).toBeNull()
    expect(overSafe.playerHit).toBe(false)
    // t=600 に赤エリア 4 へ戻る: 露出は t=600 から再開する
    const back = updateDangerTracking(overSafe, redAt(4), 4, 600, NO_INVINCIBLE, true)
    expect(back.transitDangerSince).toBe(600)
    const justBefore = updateDangerTracking(back, redAt(4), 4, 600 + RED_GRACE_MS - 1, NO_INVINCIBLE, true)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, 600 + RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D32: 着座すると露出はリセットされる (通常の滑らかな目的地変更は壊れない)', () => {
    // 赤エリアの上を 300ms 横切る通常の移動では被弾しない
    let current: DangerTracking = initialTracking()
    for (const now of [0, 150, 300]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.playerHit).toBe(false)
      current = result
    }
    expect(current.transitDangerSince).toBe(0)
    // 安全なエリア 5 に着座したフレームで露出はリセットされる
    const landed = updateDangerTracking(current, safe, 5, 400, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(false)
    expect(landed.transitDangerSince).toBeNull()
  })

  it('TC-D33: 無敵中のトランジットでは露出は蓄積せず、無敵明けから数え始める', () => {
    const invincibleUntil = 5000
    let current: DangerTracking = initialTracking()
    for (const now of [0, 2000, invincibleUntil - 1]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, invincibleUntil, true)
      expect(result.playerHit).toBe(false)
      expect(result.transitDangerSince).toBeNull()
      current = result
    }
    // 無敵明けのフレームから露出が始まる
    const after = updateDangerTracking(current, redAt(4), 4, invincibleUntil, invincibleUntil, true)
    expect(after.transitDangerSince).toBe(invincibleUntil)
    const hit = updateDangerTracking(after, redAt(4), 4, invincibleUntil + RED_GRACE_MS, invincibleUntil, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D34: 露出で被弾したフレームでもエピソードは凍結したままで、露出開始時刻と redSince は保持される', () => {
    const prev: DangerTracking = {
      redSince: [null, null, null, null, 0, null, null, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: true,
      transitDangerSince: 0,
    }
    const hit = updateDangerTracking(prev, redAt(4), 4, RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
    expect(hit.escapeCompleted).toBe(false)
    // 被弾後処理 (gameOver) が前提のため、追跡状態は開始時刻を保持したまま返す
    expect(hit.transitDangerSince).toBe(0)
    expect(hit.redSince[4]).toBe(0)
    expect(hit.redEpisodeActive).toBe(true)
    expect(hit.redEpisodeStartArea).toBe(4)
    expect(hit.redEpisodeMoved).toBe(true)
  })
})

describe('updateDangerTracking (トランジット露出の境界・引き継ぎ・永続性: #43 追加検証)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const trackingWith = (
    redSince: (number | null)[],
    overrides: Partial<DangerTracking> = {},
  ): DangerTracking => ({
    redSince,
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
    ...overrides,
  })
  const redAt = (area: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[area] = DANGER_THRESHOLD
    return scores
  }
  const redAtAreas = (...areas: number[]): number[] => {
    const scores = new Array<number>(9).fill(0)
    for (const area of areas) scores[area] = DANGER_THRESHOLD
    return scores
  }
  /** 複数エリアのスコアを個別に指定するスコア列 */
  const scoresWith = (entries: Record<number, number>): number[] => {
    const scores = new Array<number>(9).fill(0)
    for (const [area, score] of Object.entries(entries)) scores[Number(area)] = score
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('TC-D35 (VP-04): 露出で被弾した後もトランジットが続く限り playerHit は毎フレーム返り続け、露出開始時刻は保持される', () => {
    let current: DangerTracking = initialTracking()
    for (const now of [0, 500, RED_GRACE_MS - 1]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.playerHit).toBe(false)
      expect(result.transitDangerSince).toBe(0)
      current = result
    }
    // 被弾は 1 回きりではなく、危険なまま移動し続ける限り毎フレーム立つ
    for (const now of [RED_GRACE_MS, RED_GRACE_MS + 1, 2000]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.playerHit).toBe(true)
      expect(result.transitDangerSince).toBe(0)
      current = result
    }
  })

  it('TC-D36 (VP-05): 露出開始時刻は相対値ではなく絶対時刻 (nowMs) で記録される', () => {
    const result = updateDangerTracking(initialTracking(), redAt(4), 4, 60_000, NO_INVINCIBLE, true)
    expect(result.transitDangerSince).toBe(60_000)
    expect(result.playerHit).toBe(false)
  })

  it('TC-D37 (VP-06): 露出の危険判定は閾値ちょうど (2.2) で効き、閾値未満 (2.19) では蓄積しない', () => {
    // (a) 閾値未満: 長時間トランジットしても露出は始まらない
    const below = scoresWith({ 4: DANGER_THRESHOLD - 0.01 })
    const belowStart = updateDangerTracking(initialTracking(), below, 4, 0, NO_INVINCIBLE, true)
    expect(belowStart.transitDangerSince).toBeNull()
    expect(belowStart.playerHit).toBe(false)
    const belowLater = updateDangerTracking(belowStart, below, 4, 2000, NO_INVINCIBLE, true)
    expect(belowLater.transitDangerSince).toBeNull()
    expect(belowLater.playerHit).toBe(false)

    // (b) 閾値ちょうど: 露出が蓄積し RED_GRACE_MS 経過で被弾する
    const atStart = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(atStart.transitDangerSince).toBe(0)
    const atLater = updateDangerTracking(atStart, redAt(4), 4, 2000, NO_INVINCIBLE, true)
    expect(atLater.playerHit).toBe(true)
    expect(atLater.transitDangerSince).toBe(0)
  })

  it('TC-D38 (VP-11): 無敵に入ると蓄積済みの露出は一時停止ではなく破棄される', () => {
    const invincibleUntil = 3000
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(start.transitDangerSince).toBe(0)
    const accrued = updateDangerTracking(start, redAt(4), 4, 400, NO_INVINCIBLE, true)
    expect(accrued.transitDangerSince).toBe(0)

    // 無敵が始まったフレームで露出は破棄される (保持・一時停止ではない)
    const invincible = updateDangerTracking(accrued, redAt(4), 4, 500, invincibleUntil, true)
    expect(invincible.transitDangerSince).toBeNull()
    expect(invincible.playerHit).toBe(false)
    const stillInvincible = updateDangerTracking(invincible, redAt(4), 4, invincibleUntil - 1, invincibleUntil, true)
    expect(stillInvincible.transitDangerSince).toBeNull()
    expect(stillInvincible.playerHit).toBe(false)
  })

  it('TC-D39 (VP-12): 無敵明けの露出は明けたフレームから新しいエポックで数え直しになる', () => {
    const invincibleUntil = 3000
    // TC-D38 と同じ経路: 露出 (INV=0) → 無敵で破棄
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    const accrued = updateDangerTracking(start, redAt(4), 4, 400, NO_INVINCIBLE, true)
    const invincible = updateDangerTracking(accrued, redAt(4), 4, 500, invincibleUntil, true)
    expect(invincible.transitDangerSince).toBeNull()

    // 無敵明け (nowMs = invincibleUntilMs) のフレームから露出が再開する
    const after = updateDangerTracking(invincible, redAt(4), 4, invincibleUntil, invincibleUntil, true)
    expect(after.transitDangerSince).toBe(invincibleUntil)
    expect(after.playerHit).toBe(false)
    const justBefore = updateDangerTracking(after, redAt(4), 4, invincibleUntil + RED_GRACE_MS - 1, invincibleUntil, true)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, invincibleUntil + RED_GRACE_MS, invincibleUntil, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D40 (VP-13): トランジット中は他エリアのエポック破棄と自エリアの露出蓄積が同じフレームで両立する', () => {
    const prev = trackingWith([null, null, null, null, null, null, 111, null, null])
    const first = updateDangerTracking(prev, redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(first.redSince[6]).toBeNull() // 安全なエリア 6 のエポックは破棄される
    expect(first.transitDangerSince).toBe(0) // 同時にエリア 4 の露出は蓄積が始まる
    expect(first.playerHit).toBe(false)
    const second = updateDangerTracking(first, redAt(4), 4, 500, NO_INVINCIBLE, true)
    expect(second.redSince[6]).toBeNull()
    expect(second.transitDangerSince).toBe(0)
    expect(second.playerHit).toBe(false)
  })

  it('TC-D41 (VP-14): トランジット中に新しく赤くなったエリアは redSince を立てず、露出だけが蓄積する', () => {
    const first = updateDangerTracking(initialTracking(), redAt(5), 5, 500, NO_INVINCIBLE, true)
    expect(first.redSince[5]).toBeNull()
    expect(first.transitDangerSince).toBe(500)
    const second = updateDangerTracking(first, redAt(5), 5, 700, NO_INVINCIBLE, true)
    expect(second.redSince[5]).toBeNull()
    expect(second.transitDangerSince).toBe(500)
    expect(second.playerHit).toBe(false)
  })

  it('TC-D42 (VP-15): 露出が進んでもエピソードの 3 フィールドは凍結したままでボーナスも被弾も発生しない', () => {
    const prev = trackingWith(new Array<number | null>(9).fill(null), {
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: true,
    })
    let current: DangerTracking = prev
    for (const now of [0, 500, RED_GRACE_MS - 1]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.redEpisodeActive).toBe(true)
      expect(result.redEpisodeStartArea).toBe(4)
      expect(result.redEpisodeMoved).toBe(true)
      expect(result.escapeCompleted).toBe(false)
      expect(result.playerHit).toBe(false)
      current = result
    }
  })

  it('TC-D43 (VP-18): 露出が null から開始するトランジット呼び出しでも prev は破壊されず、返却 redSince は独立したコピーである', () => {
    const prev: DangerTracking = {
      redSince: [0, null, 500, null, 1200, null, null, 300, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 0,
      redEpisodeMoved: false,
      transitDangerSince: null,
    }
    const snapshot = [...prev.redSince]
    const result = updateDangerTracking(prev, redAt(4), 4, 500, NO_INVINCIBLE, true)
    expect(result.transitDangerSince).toBe(500) // 露出の遷移 (null → 500) が起きた
    expect(prev.redSince).toEqual(snapshot)
    expect(prev.transitDangerSince).toBeNull()
    expect(prev.redEpisodeActive).toBe(true)
    expect(result.redSince).not.toBe(prev.redSince)
    result.redSince[0] = 999_999
    expect(prev.redSince[0]).toBe(0)
  })

  it('TC-D44 (VP-21): 露出を抱えたまま着座しても露出分は着座側の時計に合算されず、猶予は着座フレームから始まる', () => {
    // エリア 4・5 が赤い中をエリア 4 の上で t=0..800 トランジット (露出 800ms)
    let current: DangerTracking = initialTracking()
    for (const now of [0, 400, 800]) {
      const result = updateDangerTracking(current, redAtAreas(4, 5), 4, now, NO_INVINCIBLE, true)
      expect(result.transitDangerSince).toBe(0)
      expect(result.playerHit).toBe(false)
      current = result
    }
    expect(current.redSince[5]).toBeNull()

    // t=900 にエリア 5 へ着座: 露出はリセットされ、滞留は着座フレームから始まる
    const landed = updateDangerTracking(current, redAtAreas(4, 5), 5, 900, NO_INVINCIBLE, false)
    expect(landed.transitDangerSince).toBeNull()
    expect(landed.redSince[5]).toBe(900)
    expect(landed.playerHit).toBe(false)

    // 露出 800ms が合算されていれば t=1000 で被弾していたが、合算されない
    const at1000 = updateDangerTracking(landed, redAtAreas(4, 5), 5, 1000, NO_INVINCIBLE)
    expect(at1000.playerHit).toBe(false)
    const justBefore = updateDangerTracking(at1000, redAtAreas(4, 5), 5, 900 + RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAtAreas(4, 5), 5, 900 + RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D45 (VP-22): 既に猶予経過済みのエリア上空では露出は新規に始まり、着座したフレームで着座側の規則で被弾する', () => {
    const prev = trackingWith([null, null, null, null, null, 0, null, null, null])
    // トランジット中は redSince 起点では被弾せず、露出はこのフレームから始まる
    const transit = updateDangerTracking(prev, redAt(5), 5, 1500, NO_INVINCIBLE, true)
    expect(transit.playerHit).toBe(false)
    expect(transit.transitDangerSince).toBe(1500)
    // 同じ時刻に着座すると着座側の規則 (redSince[5]=0 起点) で即被弾し、露出はリセットされる
    const landed = updateDangerTracking(transit, redAt(5), 5, 1500, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(true)
    expect(landed.transitDangerSince).toBeNull()
  })

  it('TC-D46 (VP-23): どちらの時計も満了する前に着座した場合は、着座後も元の redSince 起点で猶予が満了する', () => {
    const prev = trackingWith([null, null, null, null, 0, null, null, null, null])
    const transit = updateDangerTracking(prev, redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(transit.playerHit).toBe(false)
    // t=300 で着座: 露出 (300ms) も滞留 (300ms) も満了していない
    const landed = updateDangerTracking(transit, redAt(4), 4, 300, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(false)
    expect(landed.transitDangerSince).toBeNull()
    // 滞留の基準は redSince[4]=0 のままで、着座フレーム起点にはならない
    const justBefore = updateDangerTracking(landed, redAt(4), 4, RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D47 (VP-24): 複数の赤エリアを短く横切る移動では露出は継続するが満了せず、安全エリアへの着座でリセットされる', () => {
    const overFirst = updateDangerTracking(initialTracking(), redAtAreas(4, 5), 4, 0, NO_INVINCIBLE, true)
    expect(overFirst.transitDangerSince).toBe(0)
    expect(overFirst.playerHit).toBe(false)
    // 赤→赤の移動でも露出は継続する (開始時刻は t=0 のまま)
    const overSecond = updateDangerTracking(overFirst, redAtAreas(4, 5), 5, 300, NO_INVINCIBLE, true)
    expect(overSecond.transitDangerSince).toBe(0)
    expect(overSecond.playerHit).toBe(false)
    // 安全なエリア 6 に着座したフレームで露出はリセットされる
    const landed = updateDangerTracking(overSecond, safe, 6, 600, NO_INVINCIBLE, false)
    expect(landed.transitDangerSince).toBeNull()
    expect(landed.playerHit).toBe(false)
  })

  it('TC-D48 (VP-26): 同じエリアでもスコアが一瞬安全に落ちると露出とエポックの両方が破棄され、再赤化から仕切り直しになる', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE, true)
    expect(start.transitDangerSince).toBe(0)
    const accrued = updateDangerTracking(start, redAt(4), 4, 400, NO_INVINCIBLE, true)
    expect(accrued.transitDangerSince).toBe(0)

    // t=500 にスコアが安全へ落ちたフレームで露出もエポックも破棄される
    const flickered = updateDangerTracking(accrued, safe, 4, 500, NO_INVINCIBLE, true)
    expect(flickered.transitDangerSince).toBeNull()
    expect(flickered.redSince[4]).toBeNull()
    expect(flickered.playerHit).toBe(false)

    // t=600 の再赤化から露出は仕切り直しになる
    const reRed = updateDangerTracking(flickered, redAt(4), 4, 600, NO_INVINCIBLE, true)
    expect(reRed.transitDangerSince).toBe(600)
    const justBefore = updateDangerTracking(reRed, redAt(4), 4, 600 + RED_GRACE_MS - 1, NO_INVINCIBLE, true)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, 600 + RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D49 (VP-28): 両隣が赤いままの安全エリアを挟んでも、露出リセットは自機の下のエリアだけで決まる', () => {
    const scores = redAtAreas(4, 6)
    const overFirst = updateDangerTracking(initialTracking(), scores, 4, 0, NO_INVINCIBLE, true)
    expect(overFirst.transitDangerSince).toBe(0)
    const accrued = updateDangerTracking(overFirst, scores, 4, 400, NO_INVINCIBLE, true)
    expect(accrued.transitDangerSince).toBe(0)

    // エリア 4・6 は赤いまま。安全なエリア 5 の上空を通っただけで露出はリセットされる
    const overSafe = updateDangerTracking(accrued, scores, 5, 500, NO_INVINCIBLE, true)
    expect(overSafe.transitDangerSince).toBeNull()
    expect(overSafe.playerHit).toBe(false)

    // エリア 6 の上では t=600 から露出が仕切り直しになる
    const overSecond = updateDangerTracking(overSafe, scores, 6, 600, NO_INVINCIBLE, true)
    expect(overSecond.transitDangerSince).toBe(600)
    const justBefore = updateDangerTracking(overSecond, scores, 6, 600 + RED_GRACE_MS - 1, NO_INVINCIBLE, true)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, scores, 6, 600 + RED_GRACE_MS, NO_INVINCIBLE, true)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D50 (VP-30): transitDangerSince が undefined の旧データでも例外なく露出が開始する', () => {
    const prev: DangerTracking = {
      redSince: new Array<number | null>(9).fill(null),
      redEpisodeActive: false,
      redEpisodeStartArea: null,
      redEpisodeMoved: false,
      // フィールド追加前の保存データを模す (undefined が入りうる)
      transitDangerSince: undefined as unknown as DangerTracking['transitDangerSince'],
    }
    const result = updateDangerTracking(prev, redAt(4), 4, 5000, NO_INVINCIBLE, true)
    expect(result.transitDangerSince).toBe(5000)
    expect(result.playerHit).toBe(false)
  })

  it('TC-D51 (VP-31): 露出を抱えたまま危険エリアに着座すると露出は破棄され、滞留とエピソードが着座フレームから始まる', () => {
    const prev = trackingWith(new Array<number | null>(9).fill(null), { transitDangerSince: 200 })
    const landed = updateDangerTracking(prev, redAt(4), 4, 1000, NO_INVINCIBLE, false)
    expect(landed.transitDangerSince).toBeNull()
    expect(landed.redSince[4]).toBe(1000)
    expect(landed.redEpisodeActive).toBe(true)
    expect(landed.redEpisodeStartArea).toBe(4)
    expect(landed.playerHit).toBe(false)
  })

  it('TC-D52 (VP-32): 露出を抱えたまま無敵中に着座すると露出は破棄され、滞留もエピソードも始まらない', () => {
    const prev = trackingWith(new Array<number | null>(9).fill(null), {
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: 200,
    })
    const landed = updateDangerTracking(prev, redAt(4), 4, 1000, 5000, false)
    expect(landed.transitDangerSince).toBeNull()
    expect(landed.redSince[4]).toBeNull()
    expect(landed.redEpisodeActive).toBe(false)
    expect(landed.redEpisodeStartArea).toBeNull()
    expect(landed.redEpisodeMoved).toBe(false)
    expect(landed.playerHit).toBe(false)
    expect(landed.escapeCompleted).toBe(false)
  })

  it('TC-D53 (VP-33): 露出が残ったまま着座して離脱した場合も escapeCompleted は通常どおり 1 回だけ立ち、露出は破棄される', () => {
    const prev = trackingWith(new Array<number | null>(9).fill(null), {
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: true,
      transitDangerSince: 200,
    })
    const escaped = updateDangerTracking(prev, safe, 5, 1000, NO_INVINCIBLE, false)
    expect(escaped.escapeCompleted).toBe(true)
    expect(escaped.redEpisodeActive).toBe(false)
    expect(escaped.transitDangerSince).toBeNull()
    const after = updateDangerTracking(escaped, safe, 5, 1100, NO_INVINCIBLE, false)
    expect(after.escapeCompleted).toBe(false)
    expect(after.transitDangerSince).toBeNull()
  })

  it('TC-D54 (VP-34): 着座中の再赤化シーケンスでは全フレームで transitDangerSince が null のまま返る', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    expect(start.transitDangerSince).toBeNull()
    expect(start.redSince[4]).toBe(0)
    const subsided = updateDangerTracking(start, safe, 4, 500, NO_INVINCIBLE)
    expect(subsided.transitDangerSince).toBeNull()
    expect(subsided.redSince[4]).toBeNull()
    // 再赤化では猶予が仕切り直しになり、着座側の返却でも露出は常に null
    const reRed = updateDangerTracking(subsided, redAt(4), 4, 2000, NO_INVINCIBLE)
    expect(reRed.transitDangerSince).toBeNull()
    expect(reRed.redSince[4]).toBe(2000)
    expect(reRed.playerHit).toBe(false)
  })

  it('TC-D55 (VP-35): 露出が満了直前で着座した場合は被弾せず、滞留は着座フレームから full に始まる', () => {
    let current: DangerTracking = initialTracking()
    for (const now of [0, RED_GRACE_MS - 1]) {
      const result = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE, true)
      expect(result.transitDangerSince).toBe(0)
      expect(result.playerHit).toBe(false)
      current = result
    }
    expect(current.redSince[4]).toBeNull()

    // 露出満了と同じ t=1000 に着座しても、着座側のエポックは t=1000 から始まる
    const landed = updateDangerTracking(current, redAt(4), 4, RED_GRACE_MS, NO_INVINCIBLE, false)
    expect(landed.playerHit).toBe(false)
    expect(landed.transitDangerSince).toBeNull()
    expect(landed.redSince[4]).toBe(RED_GRACE_MS)
    const justBefore = updateDangerTracking(landed, redAt(4), 4, RED_GRACE_MS * 2 - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, RED_GRACE_MS * 2, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-D56 (VP-38): 露出途中の追跡状態は JSON 往復後も露出が継続し、未往復の結果と一致する', () => {
    const midExposure: DangerTracking = {
      redSince: [0, null, 300, null, 100, null, 700, null, null],
      redEpisodeActive: true,
      redEpisodeStartArea: 4,
      redEpisodeMoved: false,
      transitDangerSince: 600,
    }
    const restored = JSON.parse(JSON.stringify(midExposure)) as DangerTracking
    expect(restored.transitDangerSince).toBe(600)
    // 露出開始 600 から 1000ms 経過した t=1600 で被弾する (往復で露出は途切れない)
    const fromRestored = updateDangerTracking(restored, redAt(4), 4, 1600, NO_INVINCIBLE, true)
    const fromOriginal = updateDangerTracking(midExposure, redAt(4), 4, 1600, NO_INVINCIBLE, true)
    expect(fromRestored.playerHit).toBe(true)
    expect(fromRestored).toEqual(fromOriginal)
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
    transitDangerSince: null,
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

describe('redGraceProgress (#44)', () => {
  const redSince = 1000

  it('RG-01: redSince が null の場合は nowMs によらず 0 (デフォルト / カスタム猶予とも)', () => {
    for (const nowMs of [0, 500, 999999]) {
      expect(redGraceProgress(nowMs, null)).toBe(0)
      expect(redGraceProgress(nowMs, null, 2000)).toBe(0)
      expect(redGraceProgress(nowMs, null, 500)).toBe(0)
    }
  })

  it('RG-02: nowMs === redSince の場合は 0', () => {
    expect(redGraceProgress(redSince, redSince)).toBe(0)
    expect(redGraceProgress(0, 0)).toBe(0)
    expect(redGraceProgress(redSince, redSince, 2000)).toBe(0)
  })

  it('RG-03: redSince + 1ms では 0 より大きく 0.01 未満で、0.001 に近い (0 から伸びる)', () => {
    const p = redGraceProgress(redSince + 1, redSince)
    expect(p).toBeCloseTo(0.001)
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThan(0.01)
  })

  it('RG-04: redSince + 500ms (デフォルト猶予) では 0.5', () => {
    expect(redGraceProgress(redSince + 500, redSince)).toBe(0.5)
  })

  it('RG-05: redSince + 250ms では 0.25、+750ms では 0.75', () => {
    expect(redGraceProgress(redSince + 250, redSince)).toBe(0.25)
    expect(redGraceProgress(redSince + 750, redSince)).toBe(0.75)
  })

  it('RG-06: redSince + 333ms では 0.333 に近い', () => {
    expect(redGraceProgress(redSince + 333, redSince)).toBeCloseTo(0.333)
  })

  it('RG-07: redSince + RED_GRACE_MS - 1 では 0.999 に近く 1 未満', () => {
    const p = redGraceProgress(redSince + RED_GRACE_MS - 1, redSince)
    expect(p).toBeCloseTo(0.999)
    expect(p).toBeLessThan(1)
  })

  it('RG-08: redSince + RED_GRACE_MS ではちょうど 1', () => {
    expect(redGraceProgress(redSince + RED_GRACE_MS, redSince)).toBe(1)
  })

  it('RG-09: redSince + RED_GRACE_MS + 1 および +10×RED_GRACE_MS では 1 にクランプされる', () => {
    expect(redGraceProgress(redSince + RED_GRACE_MS + 1, redSince)).toBe(1)
    expect(redGraceProgress(redSince + 10 * RED_GRACE_MS, redSince)).toBe(1)
  })

  it('RG-10: nowMs が redSince より前 (redSince - 1 / redSince - 5000) では 0 にクランプされる', () => {
    expect(redGraceProgress(redSince - 1, redSince)).toBe(0)
    expect(redGraceProgress(redSince - 5000, redSince)).toBe(0)
  })

  it('RG-11: カスタム graceMs が進行度に反映される', () => {
    expect(redGraceProgress(redSince + 1000, redSince, 2000)).toBe(0.5)
    expect(redGraceProgress(redSince + 2000, redSince, 2000)).toBe(1)
    expect(redGraceProgress(redSince + 500, redSince, 2000)).toBe(0.25)
    expect(redGraceProgress(redSince + 500, redSince, 500)).toBe(1)
  })

  it('RG-12: カスタム graceMs でも redSince が null なら 0、nowMs < redSince なら 0', () => {
    expect(redGraceProgress(5000, null, 2000)).toBe(0)
    expect(redGraceProgress(redSince - 1, redSince, 2000)).toBe(0)
    expect(redGraceProgress(redSince - 500, redSince, 500)).toBe(0)
  })

  it.each([0, 250, 500, 999, 1000, 1500])(
    'RG-13: 経過 %d ms ではデフォルト引数が明示 RED_GRACE_MS と一致する',
    (elapsed) => {
      expect(redGraceProgress(redSince + elapsed, redSince)).toBe(
        redGraceProgress(redSince + elapsed, redSince, RED_GRACE_MS),
      )
    },
  )

  it('RG-14: redSince = -500、nowMs = 0 では 0.5', () => {
    expect(redGraceProgress(0, -500)).toBe(0.5)
  })

  it('RG-15: 経過 0..2000ms (100ms 刻み) で単調に伸び、満了後は 1 で一定', () => {
    const base = 2000
    const values: number[] = []
    for (let elapsed = 0; elapsed <= 2000; elapsed += 100) {
      values.push(redGraceProgress(base + elapsed, base))
    }
    // 全体として非減少
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1])
    }
    // 0 < p < 1 の区間では狭義単調増加
    for (let i = 1; i < values.length; i++) {
      if (values[i - 1] > 0 && values[i - 1] < 1) {
        expect(values[i]).toBeGreaterThan(values[i - 1])
      }
    }
    // 満了 (elapsed >= RED_GRACE_MS) 後は 1 で一定
    for (let elapsed = RED_GRACE_MS; elapsed <= 2000; elapsed += 100) {
      expect(redGraceProgress(base + elapsed, base)).toBe(1)
    }
  })

  it('RG-16: 経過 -1000..+10000ms (137ms 刻み) の全結果が [0, 1] 内で NaN にならない', () => {
    const base = 5000
    for (let elapsed = -1000; elapsed <= 10000; elapsed += 137) {
      const p = redGraceProgress(base + elapsed, base)
      expect(Number.isNaN(p)).toBe(false)
      expect(p).toBeGreaterThanOrEqual(0)
      expect(p).toBeLessThanOrEqual(1)
    }
  })

  it('RG-17: 純粋関数であり、同じ引数では同一結果、異なる引数を挟んでも状態を持ち越さない', () => {
    const first = redGraceProgress(redSince + 500, redSince)
    expect(redGraceProgress(redSince + 500, redSince)).toBe(first)
    // 間に異なる引数の呼び出しを挟んでも結果は変わらない
    redGraceProgress(redSince + 999999, redSince)
    redGraceProgress(0, null)
    redGraceProgress(redSince + 250, redSince, 2000)
    expect(redGraceProgress(redSince + 500, redSince)).toBe(first)
    expect(redGraceProgress(redSince + 500, redSince)).toBe(0.5)
  })

  it('RG-18: graceMs が 0 以下ではエポック開始時点で 1、開始前は 0 で、NaN にならない', () => {
    // graceMs = 0: 開始時刻ちょうどでも猶予切れ (1)
    expect(redGraceProgress(redSince + 1, redSince, 0)).toBe(1)
    expect(redGraceProgress(redSince, redSince, 0)).toBe(1)
    expect(redGraceProgress(redSince - 1, redSince, 0)).toBe(0)
    // graceMs が負でも同じ
    expect(redGraceProgress(redSince + 1, redSince, -1000)).toBe(1)
    expect(redGraceProgress(redSince, redSince, -1000)).toBe(1)
    expect(redGraceProgress(redSince - 1, redSince, -1000)).toBe(0)
    for (const graceMs of [0, -1000]) {
      for (const nowMs of [redSince - 1, redSince, redSince + 1]) {
        expect(Number.isNaN(redGraceProgress(nowMs, redSince, graceMs))).toBe(false)
      }
    }
  })

  it('RG-19: 進行度が 1 に達する時刻と updateDangerTracking の被弾時刻が一致する', () => {
    const initialTracking = (): DangerTracking => ({
      redSince: new Array<number | null>(9).fill(null),
      redEpisodeActive: false,
      redEpisodeStartArea: null,
      redEpisodeMoved: false,
      transitDangerSince: null,
    })
    const redAt = (playerArea: number): number[] => {
      const scores = new Array<number>(9).fill(0)
      scores[playerArea] = DANGER_THRESHOLD
      return scores
    }
    const NO_INVINCIBLE = 0
    const t0 = 0
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, t0, NO_INVINCIBLE)
    expect(start.redSince[4]).toBe(t0)
    const epoch = start.redSince[4]

    // t0 + RED_GRACE_MS - 1: 進行度は 1 未満で、被弾しない
    expect(redGraceProgress(t0 + RED_GRACE_MS - 1, epoch)).toBeLessThan(1)
    const justBefore = updateDangerTracking(start, redAt(4), 4, t0 + RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)

    // t0 + RED_GRACE_MS: 進行度はちょうど 1 で、被弾する
    expect(redGraceProgress(t0 + RED_GRACE_MS, epoch)).toBe(1)
    const hit = updateDangerTracking(justBefore, redAt(4), 4, t0 + RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })
})

describe('redGraceProgress と再赤化エポックの合成 (#44)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const redAt = (area: number): number[] => {
    const scores = new Array<number>(9).fill(0)
    scores[area] = DANGER_THRESHOLD
    return scores
  }
  const safe = new Array<number>(9).fill(0)
  const NO_INVINCIBLE = 0

  it('RR-01: 着座中の再赤化ではバーが再赤化フレームから伸び直す', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    const subsided = updateDangerTracking(start, safe, 4, 500, NO_INVINCIBLE)
    const reRed = updateDangerTracking(subsided, redAt(4), 4, 2000, NO_INVINCIBLE)
    expect(reRed.redSince[4]).toBe(2000)
    expect(redGraceProgress(2000, reRed.redSince[4])).toBe(0)
    expect(redGraceProgress(2500, reRed.redSince[4])).toBe(0.5)
    expect(redGraceProgress(2999, reRed.redSince[4])).toBeLessThan(1)
    expect(redGraceProgress(3000, reRed.redSince[4])).toBe(1)
  })

  it('RR-02: トランジット中の再赤化ではバーが着地フレームから伸び始める', () => {
    // TC-D14 と同じ経路: 赤 (t=0) → トランジット中安全化 (t=500) → 再赤化 (t=700) → 着地 (t=800)
    const red = updateDangerTracking(initialTracking(), redAt(5), 4, 0, NO_INVINCIBLE)
    const transitSafe = updateDangerTracking(red, safe, 5, 500, NO_INVINCIBLE, true)
    const transitRed = updateDangerTracking(transitSafe, redAt(5), 5, 700, NO_INVINCIBLE, true)
    const landed = updateDangerTracking(transitRed, redAt(5), 5, 800, NO_INVINCIBLE, false)
    expect(landed.redSince[5]).toBe(800)
    expect(redGraceProgress(800, landed.redSince[5])).toBe(0)
    expect(redGraceProgress(1300, landed.redSince[5])).toBe(0.5)
  })

  it('RR-03: 安全化した直後は redSince が null で、バーはどの時刻でも 0', () => {
    const start = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    const subsided = updateDangerTracking(start, safe, 4, 500, NO_INVINCIBLE)
    expect(subsided.redSince[4]).toBeNull()
    for (const nowMs of [0, 500, 999, 5000, 999999]) {
      expect(redGraceProgress(nowMs, subsided.redSince[4])).toBe(0)
    }
  })

  it('RR-04: 安全フレームを挟まない連続赤ではバーは仕切り直しにならず 900ms で 0.9', () => {
    let current: DangerTracking = updateDangerTracking(initialTracking(), redAt(4), 4, 0, NO_INVINCIBLE)
    for (const now of [100, 300, 500, 700, 900]) {
      current = updateDangerTracking(current, redAt(4), 4, now, NO_INVINCIBLE)
    }
    expect(current.redSince[4]).toBe(0)
    expect(redGraceProgress(900, current.redSince[4])).toBe(0.9)
  })

  it('RR-05: 無敵中は redSince が null のままで、バーは無敵区間を通して 0', () => {
    const invincibleUntil = 5000
    let current: DangerTracking = initialTracking()
    for (const now of [0, 1000, 2500, invincibleUntil - 1]) {
      current = updateDangerTracking(current, redAt(4), 4, now, invincibleUntil)
      expect(current.redSince[4]).toBeNull()
      expect(redGraceProgress(now, current.redSince[4])).toBe(0)
    }
    // 無敵区間の任意の時刻で評価しても 0 のまま
    expect(redGraceProgress(invincibleUntil - 1, current.redSince[4])).toBe(0)
  })
})
