import { describe, expect, it } from 'vitest'
import { areaCenter, areaFromPoint } from '../game/areas'
import {
  createInitialGameState,
  ENEMY_SPAWN_Y,
  PLAY_AREA_BOTTOM,
  PLAY_AREA_CENTER_X,
  PLAY_AREA_LEFT,
  PLAY_AREA_RIGHT,
  PLAY_AREA_TOP,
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

  it('schedules first enemy spawn ~1000ms after start (enemySpawnAt=1500)', () => {
    const state = createInitialGameState()
    expect(state.enemySpawnAt).toBe(1500)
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

describe('enemy spawn Y constant', () => {
  it('ENEMY_SPAWN_Y is PLAY_AREA_TOP - 20 (currently -20)', () => {
    expect(ENEMY_SPAWN_Y).toBe(PLAY_AREA_TOP - 20)
    expect(ENEMY_SPAWN_Y).toBe(-20)
  })
})
