import { describe, expect, it } from 'vitest'
import { areaCenter, areaFromPoint } from '../game/areas'
import {
  advanceShell,
  createInitialGameState,
  SHELL_BASE_ANGLE_STEP_RAD,
  SHELL_BURST_TIME_RATIO,
  SHELL_LAUNCH_OFFSET_PX,
  SHELL_LAUNCH_Y,
  SHELL_RISE_DECEL,
  shellBaseAngle,
  shellBurstDurationMs,
  shellRiseDecelForPlayAreaHeight,
  shellScaleForPlayAreaHeight,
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

  it('transitDangerSince starts as null (no transit exposure, #43)', () => {
    const state = createInitialGameState()
    expect(state.transitDangerSince).toBeNull()
  })

  it('danger tracking fields survive a JSON round-trip (serialization, #43)', () => {
    const state = createInitialGameState()
    state.redSince[4] = 42
    state.redEpisodeActive = true
    state.redEpisodeStartArea = 4
    state.redEpisodeMoved = true
    state.transitDangerSince = 1234

    const restored = JSON.parse(JSON.stringify(state)) as typeof state
    expect(restored.transitDangerSince).toBe(1234)
    expect(restored.redSince).toEqual(state.redSince)
    expect(restored.redSince[4]).toBe(42)
    expect(restored.redEpisodeActive).toBe(true)
    expect(restored.redEpisodeStartArea).toBe(4)
    expect(restored.redEpisodeMoved).toBe(true)

    // 露出が無い状態 (null) も null のまま往復する
    const fresh = createInitialGameState()
    const restoredFresh = JSON.parse(JSON.stringify(fresh)) as typeof fresh
    expect(restoredFresh.transitDangerSince).toBeNull()
    expect(restoredFresh.redSince).toEqual(fresh.redSince)
    expect(restoredFresh.redEpisodeActive).toBe(false)
    expect(restoredFresh.redEpisodeStartArea).toBeNull()
    expect(restoredFresh.redEpisodeMoved).toBe(false)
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

  // A (#37 テスト追随): 導火時間は初速の大きさだけで決まる
  // (|vy0| / 300 × 0.88 × 1000)。実プレイの初速域 400〜500 の値を固定する
  it('shellBurstDurationMs is about 1173.33ms for |vy0| = 400 (slowest launch)', () => {
    expect(shellBurstDurationMs(-400)).toBeCloseTo(1173.3333, 3)
  })

  it('shellBurstDurationMs is 1320ms for |vy0| = 450 (mid launch)', () => {
    expect(shellBurstDurationMs(-450)).toBeCloseTo(1320, 3)
  })

  it('shellBurstDurationMs is about 1466.67ms for |vy0| = 500 (fastest launch)', () => {
    expect(shellBurstDurationMs(-500)).toBeCloseTo(1466.6667, 3)
  })

  it('shellBurstDurationMs is symmetric in the sign of vy0', () => {
    // 符号は向きの違いだけで、導火時間は |vy0| の関数 (厳密に一致する)
    expect(shellBurstDurationMs(450)).toBe(shellBurstDurationMs(-450))
    expect(shellBurstDurationMs(400)).toBe(shellBurstDurationMs(-400))
  })

  it('shellBurstDurationMs is 0 for a stationary shell (vy0 = 0)', () => {
    expect(shellBurstDurationMs(0)).toBe(0)
  })

  it('shellBurstDurationMs grows strictly with |vy0|', () => {
    expect(shellBurstDurationMs(-400)).toBeLessThan(shellBurstDurationMs(-450))
    expect(shellBurstDurationMs(-450)).toBeLessThan(shellBurstDurationMs(-500))
  })

  it('shell constants are fixed at ratio 0.88 / decel 300 / offset 20', () => {
    // docs/game-balance.md の定数表と一致させる正本値 (#37)
    expect(SHELL_BURST_TIME_RATIO).toBe(0.88)
    expect(SHELL_RISE_DECEL).toBe(300)
    expect(SHELL_LAUNCH_OFFSET_PX).toBe(20)
  })

  // 開花点 y の解析値: 等加速度運動 y = 打ち上げ Y − (|vy0|·t − 減速/2·t²)、
  // t = 導火時間 (秒)。玉は頂点に達する前に開花するため、開花点は
  // プレイエリアの上部〜中部に収まる (docs/game-balance.md の幾何検証)
  const burstY = (vy0: number): number => {
    const t = shellBurstDurationMs(vy0) / 1000
    return SHELL_LAUNCH_Y - (Math.abs(vy0) * t - (SHELL_RISE_DECEL / 2) * t * t)
  }

  it('burst point for |vy0| = 400 is about y=317, inside the play area', () => {
    expect(burstY(-400)).toBeCloseTo(317.17, 2)
    expect(burstY(-400)).toBeGreaterThanOrEqual(PLAY_AREA_TOP)
    expect(burstY(-400)).toBeLessThanOrEqual(PLAY_AREA_BOTTOM)
  })

  it('burst point for |vy0| = 500 is about y=169, inside the play area', () => {
    expect(burstY(-500)).toBeCloseTo(169.33, 2)
    expect(burstY(-500)).toBeGreaterThanOrEqual(PLAY_AREA_TOP)
    expect(burstY(-500)).toBeLessThanOrEqual(PLAY_AREA_BOTTOM)
  })
})

describe('shell base angle (#37 レビュー should-1)', () => {
  it('shellBaseAngle(0) is 0 and each launch advances by the golden angle', () => {
    expect(shellBaseAngle(0)).toBe(0)
    expect(shellBaseAngle(1)).toBeCloseTo(SHELL_BASE_ANGLE_STEP_RAD)
    expect(SHELL_BASE_ANGLE_STEP_RAD).toBeCloseTo(2.39996, 4)
  })

  it('consecutive launches all get different base angles (no repetition in 35 launches)', () => {
    const angles = Array.from({ length: 35 }, (_, i) => shellBaseAngle(i))
    for (const a of angles) {
      expect(a).toBeGreaterThanOrEqual(0)
      expect(a).toBeLessThan(Math.PI * 2)
    }
    // 黄金角ステップは無理数比のため、少なくとも 35 玉では実質重ならない
    for (let i = 0; i < angles.length; i++) {
      for (let j = i + 1; j < angles.length; j++) {
        expect(Math.abs(angles[i] - angles[j])).toBeGreaterThan(0.01)
      }
    }
  })

  it('shellBaseAngle is deterministic (same index, same angle, no rng)', () => {
    expect(shellBaseAngle(7)).toBe(shellBaseAngle(7))
  })
})

describe('shell rise scaling by layout (#37 レビュー question)', () => {
  const PORTRAIT_HEIGHT = 747
  const PORTRAIT_LAUNCH_Y = PORTRAIT_HEIGHT + SHELL_LAUNCH_OFFSET_PX

  it('scale is 1 for the landscape play area height and >1 for portrait', () => {
    expect(shellScaleForPlayAreaHeight(PLAY_AREA_BOTTOM - PLAY_AREA_TOP)).toBe(1)
    expect(shellRiseDecelForPlayAreaHeight(PLAY_AREA_BOTTOM - PLAY_AREA_TOP)).toBe(SHELL_RISE_DECEL)
    expect(shellScaleForPlayAreaHeight(PORTRAIT_HEIGHT)).toBeCloseTo(747 / 560)
  })

  it('scaling vy0 and decel by the same factor keeps the burst duration unchanged', () => {
    const scale = shellScaleForPlayAreaHeight(PORTRAIT_HEIGHT)
    const decel = shellRiseDecelForPlayAreaHeight(PORTRAIT_HEIGHT)
    for (const speed of [400, 450, 500]) {
      expect(shellBurstDurationMs(-speed * scale, decel)).toBeCloseTo(shellBurstDurationMs(-speed))
    }
  })

  // 縦向きの開花帯: スケール後の解析開花点が、横向きと同じ相対帯
  // (プレイエリア高さ比で上部〜中部) に入ることを固定する
  it('portrait burst points fall in the same relative band as landscape', () => {
    const scale = shellScaleForPlayAreaHeight(PORTRAIT_HEIGHT)
    const decel = shellRiseDecelForPlayAreaHeight(PORTRAIT_HEIGHT)
    const portraitBurstY = (speed: number): number => {
      const t = shellBurstDurationMs(-speed * scale, decel) / 1000
      return PORTRAIT_LAUNCH_Y - (speed * scale * t - (decel / 2) * t * t)
    }
    // 横向きの相対帯は 169/560 ≈ 0.302 〜 317/560 ≈ 0.566
    for (const speed of [400, 500]) {
      const ratio = portraitBurstY(speed) / PORTRAIT_HEIGHT
      expect(ratio).toBeGreaterThan(0.28)
      expect(ratio).toBeLessThan(0.58)
    }
    expect(portraitBurstY(400)).toBeCloseTo(416.4, 0)
    expect(portraitBurstY(500)).toBeCloseTo(219.2, 0)
  })
})

describe('advanceShell (#37 レビュー nit-1)', () => {
  const shell = {
    x: 430,
    y: SHELL_LAUNCH_Y,
    vx: 0,
    vy: -400,
    riseDecel: SHELL_RISE_DECEL,
    burstAt: shellBurstDurationMs(-400),
  }

  it('advances with semi-implicit Euler and does not burst before burstAt', () => {
    const r = advanceShell(shell, 100, 100)
    expect(r.vy).toBeCloseTo(-370)
    expect(r.y).toBeCloseTo(SHELL_LAUNCH_Y - 37)
    expect(r.burst).toBe(false)
  })

  it('bursts exactly when the advanced time reaches burstAt', () => {
    const r = advanceShell(shell, shell.burstAt, 16)
    expect(r.burst).toBe(true)
  })

  // 現行挙動の固定: delta が導火時間を大きく超えるフレーム落ちでは、
  // 玉は解析上の開花点 (y≈317) で止まらず、そのフレームの半陰的
  // オイラー積分で行き過ぎた位置 (この条件では y=980、下向きに
  // 転じた後) で開花する。開花位置を burstAt 時点へ巻き戻す補正は
  // しない (実フレーム刻みでは行き過ぎは数 px のため)
  it('overshoots the analytic burst point when one frame delta exceeds the fuse duration', () => {
    const r = advanceShell(shell, 2000, 2000)
    expect(r.burst).toBe(true)
    expect(r.vy).toBeCloseTo(200)
    expect(r.y).toBeCloseTo(980)
    expect(r.y).toBeGreaterThan(317.17)
  })
})

describe('newsPriority の状態形状 (#45)', () => {
  it('newsPriority は初期 null で、{text, until} は JSON 往復しても失われない', () => {
    const state = createInitialGameState()
    expect(state.newsPriority).toBeNull()
    state.newsPriority = { text: '八咫烏\n会場上空に出現', until: 3500 }
    const roundTripped = JSON.parse(JSON.stringify(state)) as typeof state
    expect(roundTripped).toEqual(state)
    expect(roundTripped.newsPriority).toEqual({ text: '八咫烏\n会場上空に出現', until: 3500 })
  })

  it('tickerEventItems は GameState のフィールドではない (シーン側の実行時状態)', () => {
    const state = createInitialGameState()
    expect('tickerEventItems' in state).toBe(false)
    expect(Object.keys(state)).not.toContain('tickerEventItems')
  })
})
