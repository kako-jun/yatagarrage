import { describe, expect, it } from 'vitest'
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

  it('places the player inside the play area', () => {
    const { player } = createInitialGameState()
    expect(player.x).toBeGreaterThanOrEqual(PLAY_AREA_LEFT)
    expect(player.x).toBeLessThanOrEqual(PLAY_AREA_RIGHT)
    expect(player.y).toBeLessThanOrEqual(PLAY_AREA_BOTTOM)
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
