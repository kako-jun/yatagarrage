import { describe, expect, it } from 'vitest'
import { areaCenter, areaFromPoint } from '../game/areas'
import {
  createInitialGameState,
  SHELL_LAUNCH_OFFSET_PX,
  SHELL_LAUNCH_Y,
  SHELL_RISE_DECEL,
  shellBurstDurationMs,
  PLAY_AREA_BOTTOM,
  PLAY_AREA_CENTER_X,
  PLAY_AREA_LEFT,
  PLAY_AREA_RIGHT,
  TWO_STAGE_AIM_SPEED,
  VIEW_HEIGHT,
  VIEW_WIDTH,
} from './GameState'

describe('createInitialGameState', () => {
  it('starts with score 0 and game not over', () => {
    const state = createInitialGameState()
    expect(state.score).toBe(0)
    expect(state.gameOver).toBe(false)
  })

  it('TC-G1: starts the player exactly at the center area center (430, 280)', () => {
    const { player } = createInitialGameState()
    expect(player.x).toBe(430)
    expect(player.y).toBe(280)
  })

  it('TC-G2: start position equals areaCenter(4)', () => {
    const { player } = createInitialGameState()
    const center = areaCenter(4)
    // areaCenter は 740/3 の割り算経由のため x に 1e-13 級の浮動小数誤差が
    // 乗る (PLAY_AREA_CENTER_X は (60+800)/2 で厳密に 430)。幾何的な一致は
    // 高精度の近似一致で確認する
    expect(player.x).toBeCloseTo(center.x, 9)
    expect(player.y).toBeCloseTo(center.y, 9)
  })

  it('TC-G3: selectedArea starts at 4 (center area)', () => {
    const state = createInitialGameState()
    expect(state.selectedArea).toBe(4)
  })

  it('TC-G4: areaFromPoint of the start position is 4', () => {
    const { player } = createInitialGameState()
    expect(areaFromPoint(player.x, player.y)).toBe(4)
  })

  it('TC-G5: start y is not the old bottom start (PLAY_AREA_BOTTOM - 50 = 510)', () => {
    const { player } = createInitialGameState()
    expect(PLAY_AREA_BOTTOM - 50).toBe(510)
    expect(player.y).not.toBe(510)
    expect(player.y).not.toBe(PLAY_AREA_BOTTOM - 50)
  })

  it('starts the player alive with non-zero radius', () => {
    const { player } = createInitialGameState()
    expect(player.alive).toBe(true)
    expect(player.radius).toBeGreaterThan(0)
  })

  it('initializes invincibility to 2500 ms', () => {
    const state = createInitialGameState()
    expect(state.invincibleUntilMs).toBe(2500)
  })

  // UT-1 (#33): enemySpawnAt は仮の値のまま。実際の初回スポーン時刻は
  // GameScene.initWithState が rng で 2000〜3000ms の窓から抽選して
  // 上書きするため、ここでは「初期状態生成時点では 1500 で固定」という
  // ことだけを守る (窓の境界は統合テスト INT-N1〜N4 が守る)
  it('keeps enemySpawnAt at the placeholder 1500 (initWithState overwrites it with the drawn first-spawn time)', () => {
    const state = createInitialGameState()
    expect(state.enemySpawnAt).toBe(1500)
  })

  // UT-2 (#33): createInitialGameState は rng を持たない純粋な生成で、
  // 開幕抽選はここでは起きていないこと。2 回呼んで全フィールドが
  // 決定的に一致すれば、生成のたびに変わる値 (抽選結果) は混ざっていない
  it('is pure: two calls return deeply equal states (no opening draw happens here)', () => {
    const first = createInitialGameState()
    const second = createInitialGameState()
    expect(first).not.toBe(second)
    expect(first).toEqual(second)
  })

  it('starts with empty entity arrays', () => {
    const state = createInitialGameState()
    expect(state.bullets).toEqual([])
    expect(state.enemies).toEqual([])
    expect(state.enemyBullets).toEqual([])
  })
})

describe('view constants', () => {
  it('exposes 800x600 view', () => {
    expect(VIEW_WIDTH).toBe(800)
    expect(VIEW_HEIGHT).toBe(600)
  })

  it('reserves a left UI band and a bottom UI band', () => {
    expect(PLAY_AREA_LEFT).toBeGreaterThan(0)
    expect(PLAY_AREA_BOTTOM).toBeLessThan(VIEW_HEIGHT)
  })

  it('PLAY_AREA_CENTER_X is the center of the play area (currently 430)', () => {
    expect(PLAY_AREA_CENTER_X).toBe((PLAY_AREA_LEFT + PLAY_AREA_RIGHT) / 2)
    expect(PLAY_AREA_CENTER_X).toBe(430)
  })

  it('PLAY_AREA_CENTER_X is not the whole-view center (400)', () => {
    // ニューススーパーは画面全体ではなく映像エリアの中央に置く
    expect(PLAY_AREA_CENTER_X).not.toBe(VIEW_WIDTH / 2)
  })
})

describe('REG-04: two-stage aim speed constant', () => {
  it('TWO_STAGE_AIM_SPEED is 250', () => {
    expect(TWO_STAGE_AIM_SPEED).toBe(250)
  })
})

describe('shell launch constants (#37)', () => {
  it('SHELL_LAUNCH_Y is PLAY_AREA_BOTTOM + 20 (currently 580)', () => {
    expect(SHELL_LAUNCH_Y).toBe(PLAY_AREA_BOTTOM + SHELL_LAUNCH_OFFSET_PX)
    expect(SHELL_LAUNCH_Y).toBe(580)
  })

  it('shellBurstDurationMs peaks at 88% of the rise to the apex', () => {
    // 初速 300 px/s・減速 300 px/s² なら頂点は 1 秒後、導火はその 88%
    expect(shellBurstDurationMs(-300)).toBeCloseTo(880)
    expect(SHELL_RISE_DECEL).toBe(300)
  })
})
