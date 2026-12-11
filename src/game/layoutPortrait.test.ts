import { afterEach, describe, expect, it } from 'vitest'
import { createInitialGameState } from '../types/GameState'
import { areaCenter, areaFromPoint, areaRect, remapPointAcrossLayouts } from './areas'
import {
  computeAreaDanger,
  DANGER_THRESHOLD,
  RED_GRACE_MS,
  updateDangerTracking,
  type DangerSource,
  type DangerTracking,
} from './danger'
import {
  fitInsideDisplaySize,
  getActiveLayout,
  LANDSCAPE_LAYOUT,
  layoutForAspect,
  PORTRAIT_LAYOUT,
  setActiveLayout,
} from './layout'

// ---------------------------------------------------------------------------
// #28 縦向きレイアウトの追加テスト (TC-L-01〜TC-L-17 / TC-L-31 / TC-L-35〜37)
//
// layout.test.ts の 17 件 (両レイアウト寸法・代表値・中心点タップ行列・
// remap 往復・縦向き danger 代表ケース) で充足済みの観点はここでは
// 繰り返さない。ここでは境界値の 3 点 (境界-1 / 境界 / 境界+1) と
// 特性化 (現行挙動を仕様として固定するもの) を中心に守る。
//
// 縦向き幾何の前提 (PORTRAIT_LAYOUT):
// - プレイエリア = { left: 34, right: 450, top: 0, bottom: 747 }
// - セル幅 = 416/3 ≒ 138.667、セル高 = 747/3 = 249
// ---------------------------------------------------------------------------

const P = PORTRAIT_LAYOUT
const L = LANDSCAPE_LAYOUT
const CELL_W = (P.playArea.right - P.playArea.left) / 3 // 416/3
const CELL_H = (P.playArea.bottom - P.playArea.top) / 3 // 249

const still = (x: number, y: number): DangerSource => ({ x, y, vx: 0, vy: 0 })

describe('layoutForAspect の境界 3 点 (TC-L-01〜TC-L-05)', () => {
  it('TC-L-01: 幅が 1px だけ小さい (599×600) と縦向きになる (availH > availW の厳密 >)', () => {
    expect(layoutForAspect(599, 600)).toBe(P)
  })

  it('TC-L-02: 幅が 1px だけ大きい (601×600) と横向きになる', () => {
    expect(layoutForAspect(601, 600)).toBe(L)
  })

  it('TC-L-03: 幅 0 (退化値) は高さが大きくても横向きになる (availW > 0 ガード)', () => {
    expect(layoutForAspect(0, 800)).toBe(L)
  })

  it('TC-L-04: 負の幅・負の高さは例外なく横向きになる', () => {
    expect(layoutForAspect(-1, 800)).toBe(L)
    expect(layoutForAspect(-100, -50)).toBe(L)
    expect(layoutForAspect(800, -1)).toBe(L)
  })

  it('TC-L-05: NaN を含む入力でも例外なく横向きになる', () => {
    expect(() => layoutForAspect(Number.NaN, 800)).not.toThrow()
    expect(layoutForAspect(Number.NaN, 800)).toBe(L)
    expect(layoutForAspect(800, Number.NaN)).toBe(L)
    expect(layoutForAspect(Number.NaN, Number.NaN)).toBe(L)
  })
})

describe('fitInsideDisplaySize の境界と性質 (TC-L-06〜TC-L-08)', () => {
  it('TC-L-06: availAspect がレイアウトのアスペクトちょうどのときは幅基準分岐で {225, 400} になる', () => {
    // 縦向きアスペクト 0.5625。225/400 = 0.5625 ちょうど: 厳密 > でないため
    // 高さ基準分岐には入らず、displayH = floor(225 / 0.5625) = 400
    expect(fitInsideDisplaySize(P, 225, 400)).toEqual({ width: 225, height: 400 })
    // アスペクト -ε (幅が僅かに小さい) も幅基準分岐
    expect(fitInsideDisplaySize(P, 224, 400)).toEqual({ width: 223, height: 398 })
    // アスペクト +ε (幅が僅かに大きい) は高さ基準分岐: displayH = 400
    expect(fitInsideDisplaySize(P, 226, 400)).toEqual({ width: 225, height: 400 })
  })

  it('TC-L-07 (特性化): 退化入力 (0・負値・NaN) の現行挙動を仕様として固定する', () => {
    // 幅 0 → 表示サイズは 0 に潰れる (例外なし)
    expect(fitInsideDisplaySize(P, 0, 800)).toEqual({ width: 0, height: 0 })
    // 負の幅は負の表示サイズを返す (クランプされない現行挙動)
    expect(fitInsideDisplaySize(P, -450, 800)).toEqual({ width: -450, height: -800 })
    // NaN は NaN のまま伝播する (例外なし)
    const nanResult = fitInsideDisplaySize(P, Number.NaN, 800)
    expect(Number.isNaN(nanResult.width)).toBe(true)
    expect(Number.isNaN(nanResult.height)).toBe(true)
  })

  it('TC-L-08: 縦向きの結果は常に対象領域内に収まり、アスペクト比を保つ (複数アスペクト掃引)', () => {
    const cases: Array<[number, number]> = [
      [360, 640],
      [720, 1280],
      [450, 800],
      [500, 500],
      [1000, 700],
      [200, 900],
      [451, 799],
      [1080, 2400],
    ]
    for (const [availW, availH] of cases) {
      const { width, height } = fitInsideDisplaySize(P, availW, availH)
      expect(width).toBeGreaterThan(0)
      expect(height).toBeGreaterThan(0)
      expect(width).toBeLessThanOrEqual(availW)
      expect(height).toBeLessThanOrEqual(availH)
      // floor の誤差 (1px 未満) を除いてアスペクト比が保たれる
      expect(width / height).toBeCloseTo(P.viewWidth / P.viewHeight, 2)
    }
  })
})

describe('縦向きセル境界とクランプ (TC-L-09〜TC-L-11)', () => {
  it('TC-L-09: セル境界ちょうどは次のセルになる (floor 境界、列・行とも)', () => {
    const colBoundary = P.playArea.left + CELL_W // ≒172.667
    const y = 100 // 上段
    expect(areaFromPoint(colBoundary - 0.001, y, P)).toBe(0)
    expect(areaFromPoint(colBoundary, y, P)).toBe(1)
    expect(areaFromPoint(colBoundary + 0.001, y, P)).toBe(1)

    const colBoundary2 = P.playArea.left + 2 * CELL_W
    expect(areaFromPoint(colBoundary2 - 0.001, y, P)).toBe(1)
    expect(areaFromPoint(colBoundary2, y, P)).toBe(2)

    const x = P.playArea.left + 10 // 左列
    expect(areaFromPoint(x, CELL_H - 0.001, P)).toBe(0)
    expect(areaFromPoint(x, CELL_H, P)).toBe(3)
    expect(areaFromPoint(x, CELL_H + 0.001, P)).toBe(3)
    expect(areaFromPoint(x, 2 * CELL_H - 0.001, P)).toBe(3)
    expect(areaFromPoint(x, 2 * CELL_H, P)).toBe(6)
  })

  it('TC-L-10: プレイエリア四隅の外側は端のセルへクランプされる', () => {
    const colOf = (index: number) => index % 3
    const rowOf = (index: number) => Math.floor(index / 3)
    // 左端の 1px 外 (x=33) → 列 0
    expect(colOf(areaFromPoint(33, 373, P))).toBe(0)
    // 右端ちょうど (x=450) → 列 2 (クランプ)
    expect(colOf(areaFromPoint(450, 373, P))).toBe(2)
    // 下端ちょうど (y=747) → 行 2 (クランプ)
    expect(rowOf(areaFromPoint(242, 747, P))).toBe(2)
    // 上端の 1px 外 (y=-1) → 行 0
    expect(rowOf(areaFromPoint(242, -1, P))).toBe(0)
  })

  it('TC-L-11: areaFromPoint の非有限入力は原点側へ寄せられ、有効な index を返す (縦・横とも)', () => {
    expect(areaFromPoint(Number.NaN, Number.NaN, P)).toBe(0)
    expect(areaFromPoint(Number.NaN, Number.NaN, L)).toBe(0)
    // x だけ非有限 → x は left として扱われ、y の行だけが効く
    expect(areaFromPoint(Number.NaN, 400, P)).toBe(3)
    // y だけ非有限 → y は top として扱われ、x の列だけが効く
    expect(areaFromPoint(400, Number.NaN, P)).toBe(2)
    // ±Infinity も同様に原点側へ寄る
    expect(areaFromPoint(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, P)).toBe(0)
    const index = areaFromPoint(Number.NaN, Number.NaN, P)
    expect(Number.isInteger(index)).toBe(true)
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThanOrEqual(8)
  })
})

describe('remapPointAcrossLayouts の隅と外側 (TC-L-12 / TC-L-13)', () => {
  it('TC-L-12: セル隅の相対位置 (0,0) と (1,1) がそのまま移る', () => {
    // 左上セルの左上隅 (相対 (0,0))
    const topLeft = remapPointAcrossLayouts({ x: L.playArea.left, y: L.playArea.top }, L, P)
    expect(topLeft.x).toBeCloseTo(P.playArea.left, 9)
    expect(topLeft.y).toBeCloseTo(P.playArea.top, 9)
    // 右下セルの右下隅 = プレイエリア右下隅 (相対 (1,1))。
    // areaFromPoint が端へクランプするため、この点は右下セル自身に属する
    const bottomRight = remapPointAcrossLayouts({ x: L.playArea.right, y: L.playArea.bottom }, L, P)
    expect(bottomRight.x).toBeCloseTo(P.playArea.right, 9)
    expect(bottomRight.y).toBeCloseTo(P.playArea.bottom, 9)
  })

  it('TC-L-13 (特性化): プレイエリア外の点は相対位置が負値のまま移る (クランプされない)', () => {
    // 横向きプレイエリアの左端より 60px 外側の点: 左列・中段に属し、
    // セル内相対 x は負値になる。その負値が縦向きでも保たれる現行挙動を固定する
    const fromRect = areaRect(3, L)
    const relX = (0 - fromRect.x) / fromRect.width
    expect(relX).toBeLessThan(0)
    const mapped = remapPointAcrossLayouts({ x: 0, y: 280 }, L, P)
    const toRect = areaRect(3, P)
    expect((mapped.x - toRect.x) / toRect.width).toBeCloseTo(relX, 9)
    expect(mapped.x).toBeLessThan(P.playArea.left)
    // y は中段の相対 0.5 が保たれる
    expect(mapped.y).toBeCloseTo(373.5, 9)
  })
})

describe('縦向き danger の排出マージンと接近・投影境界 (TC-L-14〜TC-L-17)', () => {
  const midY = 373.5 // 中段の中心 y
  const midX = 242 // 中央列の中心 x

  it('TC-L-14: 排出マージン ±80px の境界 3 点 (左方向: x = left-80 の前後)', () => {
    // x = left-81 (-47): 排出され全エリア 0
    expect(computeAreaDanger([still(-47, midY)], [], P).every(s => s === 0)).toBe(true)
    // x = left-80 (-46) ちょうど: 厳密 < でないため排出されず、home (エリア 3) に +1.0
    expect(computeAreaDanger([still(-46, midY)], [], P)[3]).toBeCloseTo(1.0)
    // x = left-79 (-45): 同様に数えられる
    expect(computeAreaDanger([still(-45, midY)], [], P)[3]).toBeCloseTo(1.0)
  })

  it('TC-L-14: 排出マージン ±80px の境界 3 点 (右方向: x = right+80 の前後)', () => {
    expect(computeAreaDanger([still(529, midY)], [], P)[5]).toBeCloseTo(1.0)
    expect(computeAreaDanger([still(530, midY)], [], P)[5]).toBeCloseTo(1.0)
    expect(computeAreaDanger([still(531, midY)], [], P).every(s => s === 0)).toBe(true)
  })

  it('TC-L-14: 排出マージン ±80px の境界 3 点 (上方向: y = top-80 の前後)', () => {
    expect(computeAreaDanger([still(midX, -81)], [], P).every(s => s === 0)).toBe(true)
    expect(computeAreaDanger([still(midX, -80)], [], P)[1]).toBeCloseTo(1.0)
    expect(computeAreaDanger([still(midX, -79)], [], P)[1]).toBeCloseTo(1.0)
  })

  it('TC-L-14: 排出マージン ±80px の境界 3 点 (下方向: y = bottom+80 の前後)', () => {
    expect(computeAreaDanger([still(midX, 826)], [], P)[7]).toBeCloseTo(1.0)
    expect(computeAreaDanger([still(midX, 827)], [], P)[7]).toBeCloseTo(1.0)
    expect(computeAreaDanger([still(midX, 828)], [], P).every(s => s === 0)).toBe(true)
  })

  it('TC-L-15: 接近ボーナス 46px の境界 3 点 (縦長セルの縦方向)', () => {
    // 中央エリア 4 の上辺から distance px 上 (エリア 1 内) に静止弾を置き、
    // エリア 4 への接近 +0.35 の有無を縦方向で見る (横方向は既存テストが担保)
    const rect4 = areaRect(4, P)
    const bulletAbove = (distance: number): DangerSource => still(midX, rect4.y - distance)
    expect(computeAreaDanger([bulletAbove(45)], [], P)[4]).toBeCloseTo(0.35)
    expect(computeAreaDanger([bulletAbove(46)], [], P)[4]).toBeCloseTo(0.35)
    expect(computeAreaDanger([bulletAbove(47)], [], P)[4]).toBe(0)
  })

  it('TC-L-16: 投影位置がプレイエリア右端ちょうど (x=450) なら加算され、451 では加算されない', () => {
    // 0.35 秒後の投影が x=450 ちょうどに届く弾 (エリア 2 内、静止でない)
    const toEdge: DangerSource = { x: 380, y: 100, vx: 200, vy: 0 }
    const scoresEdge = computeAreaDanger([toEdge], [], P)
    // home の +1.0 に投影 +0.55 が乗る
    expect(scoresEdge[2]).toBeCloseTo(1.55)
    // 0.35 秒後の投影が x=451 になる弾は投影加算されない (home の +1.0 のみ)
    const pastEdge: DangerSource = { x: 380, y: 100, vx: 203, vy: 0 }
    const scoresPast = computeAreaDanger([pastEdge], [], P)
    expect(scoresPast[2]).toBeCloseTo(1.0)
  })

  it('TC-L-17: 左帯の中 (x=10) の弾は home = 左列として明示的に数えられる', () => {
    const scores = computeAreaDanger([still(10, 400)], [], P)
    // x=10 はプレイエリア外 (左帯) だが ±80px の範囲内のため、
    // areaFromPoint のクランプで左列中段 (エリア 3) が home になる
    expect(scores[3]).toBeCloseTo(1.0)
    expect(scores.reduce((a, b) => a + b, 0)).toBeCloseTo(1.0)
  })
})

describe('レイアウト切替と赤滞留の相互作用 (TC-L-31: #27 × #28)', () => {
  const initialTracking = (): DangerTracking => ({
    redSince: new Array<number | null>(9).fill(null),
    redEpisodeActive: false,
    redEpisodeStartArea: null,
    redEpisodeMoved: false,
    transitDangerSince: null,
  })
  const NO_INVINCIBLE = 0
  const PLAYER_AREA = 4
  // 縦向き中央エリア中心に静止弾 3 発: 縦向き幾何ではエリア 4 が危険になるが、
  // 横向き幾何では同じ座標はエリア 6 に属し、エリア 4 は安全なまま
  const portraitCenterBullets = (): DangerSource[] => {
    const c = areaCenter(4, P)
    return [still(c.x, c.y), still(c.x, c.y), still(c.x, c.y)]
  }
  // 両幾何でエリア 4 が危険になる弾配置 (横向き中心と縦向き中心に 3 発ずつ)
  const bothDangerBullets = (): DangerSource[] => {
    const cl = areaCenter(4, L)
    return [...portraitCenterBullets(), still(cl.x, cl.y), still(cl.x, cl.y), still(cl.x, cl.y)]
  }

  it('TC-L-31: 切替後の新幾何でのみ危険になるエリアは、切替時点から新しい猶予が始まる (即被弾しない)', () => {
    const bullets = portraitCenterBullets()
    // 横向き幾何ではプレイヤーエリア (4) は安全: redSince は立たない
    const landscapeScores = computeAreaDanger(bullets, [], L)
    expect(landscapeScores[PLAYER_AREA]).toBeLessThan(DANGER_THRESHOLD)
    const before = updateDangerTracking(initialTracking(), landscapeScores, PLAYER_AREA, 0, NO_INVINCIBLE)
    expect(before.redSince[PLAYER_AREA]).toBeNull()

    // レイアウト切替 (t=5000) で縦向き幾何になると初めて危険になる。
    // 旧幾何の時計は存在しないため、切替フレームから猶予が始まる
    const portraitScores = computeAreaDanger(bullets, [], P)
    expect(portraitScores[PLAYER_AREA]).toBeGreaterThanOrEqual(DANGER_THRESHOLD)
    const landed = updateDangerTracking(before, portraitScores, PLAYER_AREA, 5000, NO_INVINCIBLE)
    expect(landed.redSince[PLAYER_AREA]).toBe(5000)
    expect(landed.playerHit).toBe(false)

    const justBefore = updateDangerTracking(landed, portraitScores, PLAYER_AREA, 5000 + RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, portraitScores, PLAYER_AREA, 5000 + RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })

  it('TC-L-31: 両幾何で継続して赤いエリアは、切替を跨いでもカウントダウンが継続する', () => {
    const bullets = bothDangerBullets()
    const landscapeScores = computeAreaDanger(bullets, [], L)
    const portraitScores = computeAreaDanger(bullets, [], P)
    expect(landscapeScores[PLAYER_AREA]).toBeGreaterThanOrEqual(DANGER_THRESHOLD)
    expect(portraitScores[PLAYER_AREA]).toBeGreaterThanOrEqual(DANGER_THRESHOLD)

    // 横向きで t=0 に赤化
    const start = updateDangerTracking(initialTracking(), landscapeScores, PLAYER_AREA, 0, NO_INVINCIBLE)
    expect(start.redSince[PLAYER_AREA]).toBe(0)
    // 切替 (t=500) を跨いでも redSince は保持され、猶予は t=0 起点のまま
    const switched = updateDangerTracking(start, portraitScores, PLAYER_AREA, 500, NO_INVINCIBLE)
    expect(switched.redSince[PLAYER_AREA]).toBe(0)
    expect(switched.playerHit).toBe(false)
    const justBefore = updateDangerTracking(switched, portraitScores, PLAYER_AREA, RED_GRACE_MS - 1, NO_INVINCIBLE)
    expect(justBefore.playerHit).toBe(false)
    const hit = updateDangerTracking(justBefore, portraitScores, PLAYER_AREA, RED_GRACE_MS, NO_INVINCIBLE)
    expect(hit.playerHit).toBe(true)
  })
})

describe('createInitialGameState のレイアウト従属 (TC-L-35〜TC-L-37)', () => {
  afterEach(() => {
    setActiveLayout(LANDSCAPE_LAYOUT)
  })

  it('TC-L-35: 縦向きレイアウトでは中央エリア中心 (242, 373.5)・selectedArea 4・score 0 で始まる', () => {
    const state = createInitialGameState(P)
    expect(state.player.x).toBeCloseTo(242, 9)
    expect(state.player.y).toBeCloseTo(373.5, 9)
    expect(state.selectedArea).toBe(4)
    expect(state.score).toBe(0)
    expect(state.gameOver).toBe(false)
  })

  it('TC-L-36: 横向きレイアウトでは中央エリア中心 (430, 280) で始まる (従来値)', () => {
    const state = createInitialGameState(L)
    expect(state.player.x).toBeCloseTo(430, 9)
    expect(state.player.y).toBeCloseTo(280, 9)
    expect(state.selectedArea).toBe(4)
    expect(state.score).toBe(0)
  })

  it('TC-L-37: レイアウト省略時はアクティブなレイアウトに従う', () => {
    setActiveLayout(PORTRAIT_LAYOUT)
    const state = createInitialGameState()
    expect(state.player.x).toBeCloseTo(242, 9)
    expect(state.player.y).toBeCloseTo(373.5, 9)
    // afterEach で LANDSCAPE へ復元されることの確認を兼ねる
    setActiveLayout(LANDSCAPE_LAYOUT)
    expect(getActiveLayout()).toBe(LANDSCAPE_LAYOUT)
    const landscapeState = createInitialGameState()
    expect(landscapeState.player.x).toBeCloseTo(430, 9)
  })
})
