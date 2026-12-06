import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  PLAY_AREA_BOTTOM,
  PLAY_AREA_TOP,
  SHELL_BURST_TIME_RATIO,
  SHELL_LAUNCH_OFFSET_PX,
  SHELL_LAUNCH_Y,
  SHELL_RISE_DECEL,
  shellBurstDurationMs,
} from '../../types/GameState'
import { PATTERNS } from './definitions'
import { PATTERN_DESCRIPTIONS, PATTERN_NAMES } from './index'
import { PatternContext, SpawnBulletInput } from './types'

const makeCtx = (): {
  ctx: PatternContext
  spawned: SpawnBulletInput[]
  scheduled: { delayMs: number; fn: () => void }[]
} => {
  const spawned: SpawnBulletInput[] = []
  const scheduled: { delayMs: number; fn: () => void }[] = []
  const ctx: PatternContext = {
    enemy: { x: 400, y: 100 },
    player: { x: 400, y: 500 },
    now: 0,
    spawn: input => {
      spawned.push(input)
      return null
    },
    scheduleDelay: (delayMs, fn) => scheduled.push({ delayMs, fn }),
    spiralAngleRef: { value: 0 },
    rotationAngleRef: { value: 0 },
  }
  return { ctx, spawned, scheduled }
}

const findPattern = (id: number) => {
  const pattern = PATTERNS.find(p => p.id === id)
  if (!pattern) throw new Error(`pattern ${id} missing`)
  return pattern
}

describe('PATTERNS registry', () => {
  it('contains exactly 35 patterns', () => {
    expect(PATTERNS).toHaveLength(35)
  })

  it('has unique ids from 1 to 35', () => {
    const ids = PATTERNS.map(p => p.id).sort((a, b) => a - b)
    expect(ids).toEqual(Array.from({ length: 35 }, (_, i) => i + 1))
  })

  it('every pattern has a non-empty label', () => {
    for (const pattern of PATTERNS) {
      expect(pattern.label.length).toBeGreaterThan(0)
    }
  })

  it('every pattern fire() does not throw with a clean context', () => {
    for (const pattern of PATTERNS) {
      const { ctx } = makeCtx()
      expect(() => pattern.fire(ctx)).not.toThrow()
    }
  })
})

describe('deterministic patterns spawn count', () => {
  const expectedCount: Record<number, number> = {
    1: 5,
    2: 8,
    3: 16,
    4: 24,
    5: 32,
    6: 14,
    7: 22,
    8: 27,
    9: 5,
    11: 8,
    12: 8,
    13: 4,
    14: 4,
    15: 8,
    16: 3,
    17: 5,
    18: 5,
    19: 4,
    21: 20,
    22: 4,
    23: 7,
    24: 7,
    25: 16,
    26: 18,
    29: 1,
    30: 3,
    31: 16,
    32: 24,
    33: 24,
    34: 15,
  }

  for (const [id, count] of Object.entries(expectedCount)) {
    it(`pattern ${id} spawns ${count} bullets`, () => {
      const { ctx, spawned } = makeCtx()
      findPattern(Number(id)).fire(ctx)
      expect(spawned).toHaveLength(count)
    })
  }
})

describe('pattern names (#37)', () => {
  // B: 全パターンへの日本語名付けが本実装の要。name の欠落・重複・
  // index 写像の混線は、ここが唯一の担保になる
  it('every pattern has a non-empty name', () => {
    for (const pattern of PATTERNS) {
      expect(pattern.name.length).toBeGreaterThan(0)
    }
  })

  it('pattern names are unique across all 35 patterns', () => {
    const names = PATTERNS.map(p => p.name)
    expect(new Set(names).size).toBe(PATTERNS.length)
  })

  it('PATTERN_NAMES resolves every id 1..35 to that pattern name', () => {
    expect(Object.keys(PATTERN_NAMES)).toHaveLength(35)
    for (const pattern of PATTERNS) {
      expect(PATTERN_NAMES[pattern.id]).toBe(pattern.name)
    }
  })

  it('PATTERN_DESCRIPTIONS resolves every id 1..35 to that pattern label (no cross-wiring)', () => {
    expect(Object.keys(PATTERN_DESCRIPTIONS)).toHaveLength(35)
    for (const pattern of PATTERNS) {
      expect(PATTERN_DESCRIPTIONS[pattern.id]).toBe(pattern.label)
    }
  })
})

describe('non-deterministic patterns', () => {
  it('pattern 10 (random) spawns 10 bullets', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(10).fire(ctx)
    expect(spawned).toHaveLength(10)
  })

  it('pattern 35 (random homing) spawns 5 bullets all with homing flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(35).fire(ctx)
    expect(spawned).toHaveLength(5)
    for (const bullet of spawned) {
      expect(bullet.flags?.homing).toBe(true)
      expect(bullet.homingDelay).toBeGreaterThanOrEqual(500)
      expect(bullet.homingDelay).toBeLessThanOrEqual(1000)
    }
  })
})

describe('scheduled patterns', () => {
  it('pattern 20 (timed) schedules 5 delays at 100ms intervals', () => {
    const { ctx, scheduled } = makeCtx()
    findPattern(20).fire(ctx)
    expect(scheduled.map(s => s.delayMs)).toEqual([0, 100, 200, 300, 400])
  })

  it('pattern 27 (burst) schedules 3 bursts at 150ms intervals', () => {
    const { ctx, scheduled } = makeCtx()
    findPattern(27).fire(ctx)
    expect(scheduled.map(s => s.delayMs)).toEqual([0, 150, 300])
  })

  it('pattern 28 (stream) schedules 10 shots at 50ms intervals', () => {
    const { ctx, scheduled } = makeCtx()
    findPattern(28).fire(ctx)
    expect(scheduled).toHaveLength(10)
    expect(scheduled[0].delayMs).toBe(0)
    expect(scheduled[9].delayMs).toBe(450)
  })

  // C (#37): 遅延型は開花点のスナップショットから遅れて出るため、
  // 「遅延コールバックを全て実行した後の総発射数」が花火としての
  // 発射数になる (docs のカタログの発射数もこの総数で記載する)
  it('pattern 20 spawns 5 bullets in total once all delayed callbacks run', () => {
    const { ctx, spawned, scheduled } = makeCtx()
    findPattern(20).fire(ctx)
    expect(spawned).toHaveLength(0)
    for (const s of scheduled) s.fn()
    expect(spawned).toHaveLength(5)
  })

  it('pattern 27 spawns 24 bullets in total once all delayed callbacks run', () => {
    const { ctx, spawned, scheduled } = makeCtx()
    findPattern(27).fire(ctx)
    expect(spawned).toHaveLength(0)
    for (const s of scheduled) s.fn()
    expect(spawned).toHaveLength(24)
  })

  it('pattern 28 spawns 10 bullets in total once all delayed callbacks run', () => {
    const { ctx, spawned, scheduled } = makeCtx()
    findPattern(28).fire(ctx)
    expect(spawned).toHaveLength(0)
    for (const s of scheduled) s.fn()
    expect(spawned).toHaveLength(10)
  })
})

describe('flag-bearing patterns', () => {
  it('pattern 9 (wave) marks every bullet with wave flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(9).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.wave).toBe(true)
      expect(bullet.wavePhase).toBeTypeOf('number')
    }
  })

  it('pattern 11 (converging) marks every bullet with converging flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(11).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.converging).toBe(true)
    }
  })

  it('pattern 12 (diverging) marks every bullet with diverging flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(12).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.diverging).toBe(true)
    }
  })

  it('pattern 16 (homing) marks every bullet with homing flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(16).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.homing).toBe(true)
    }
  })

  it('pattern 17 (accelerating) marks every bullet with accelerating flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(17).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.accelerating).toBe(true)
    }
  })

  it('pattern 18 (decelerating) marks every bullet with decelerating flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(18).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.decelerating).toBe(true)
    }
  })

  it('pattern 19 (twoStage) marks every bullet with twoStage flag', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(19).fire(ctx)
    for (const bullet of spawned) {
      expect(bullet.flags?.twoStage).toBe(true)
    }
  })
})

describe('aimed patterns', () => {
  it('pattern 29 (straight aim) spawns a single bullet heading toward player', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(29).fire(ctx)
    expect(spawned).toHaveLength(1)
    const angle = Math.atan2(spawned[0].vy, spawned[0].vx)
    expect(angle).toBeCloseTo(Math.PI / 2)
  })

  it('pattern 30 (predict) uses playerVelocity to lead the target', () => {
    const { ctx, spawned } = makeCtx()
    ctx.playerVelocity = { vx: 100, vy: 0 }
    findPattern(30).fire(ctx)
    expect(spawned).toHaveLength(3)
    // Predicted target: player + velocity * 0.5 = (400+50, 500) → angle from (400,100)
    const expected = Math.atan2(500 - 100, 450 - 400)
    const center = Math.atan2(spawned[1].vy, spawned[1].vx)
    expect(center).toBeCloseTo(expected)
  })

  it('pattern 30 (predict) falls back to current player position when velocity missing', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(30).fire(ctx)
    const expected = Math.atan2(500 - 100, 400 - 400)
    const center = Math.atan2(spawned[1].vy, spawned[1].vx)
    expect(center).toBeCloseTo(expected)
  })
})

describe('geometric patterns', () => {
  const angles = (spawned: { vx: number; vy: number }[]) =>
    spawned
      .map(b => {
        const a = Math.atan2(b.vy, b.vx)
        return a < 0 ? a + Math.PI * 2 : a
      })
      .sort((a, b) => a - b)

  it('pattern 13 (cross) shoots 0 / π/2 / π / 3π/2', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(13).fire(ctx)
    const got = angles(spawned)
    const want = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]
    expect(got.length).toBe(4)
    for (let i = 0; i < 4; i += 1) expect(got[i]).toBeCloseTo(want[i])
  })

  it('pattern 14 (X) shoots π/4 / 3π/4 / 5π/4 / 7π/4', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(14).fire(ctx)
    const got = angles(spawned)
    const want = [
      Math.PI / 4,
      (Math.PI * 3) / 4,
      (Math.PI * 5) / 4,
      (Math.PI * 7) / 4,
    ]
    expect(got.length).toBe(4)
    for (let i = 0; i < 4; i += 1) expect(got[i]).toBeCloseTo(want[i])
  })

  it('pattern 15 (asterisk) shoots 8 evenly spaced angles', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(15).fire(ctx)
    const got = angles(spawned)
    expect(got.length).toBe(8)
    for (let i = 0; i < 8; i += 1) {
      expect(got[i]).toBeCloseTo((Math.PI * 2 * i) / 8)
    }
  })

  it('pattern 2 (ring 8) shoots 8 evenly spaced angles', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(2).fire(ctx)
    const got = angles(spawned)
    expect(got.length).toBe(8)
    for (let i = 0; i < 8; i += 1) {
      expect(got[i]).toBeCloseTo((Math.PI * 2 * i) / 8)
    }
  })

  it('pattern 5 (ring 32) shoots 32 evenly spaced angles', () => {
    const { ctx, spawned } = makeCtx()
    findPattern(5).fire(ctx)
    const got = angles(spawned)
    expect(got.length).toBe(32)
    for (let i = 0; i < 32; i += 1) {
      expect(got[i]).toBeCloseTo((Math.PI * 2 * i) / 32)
    }
  })
})

describe('docs catalog consistency (#37)', () => {
  // B-docs: docs/danmaku-patterns.md のカタログ表と docs/game-balance.md の
  // 定数表が実装の正本 (PATTERNS / GameState 定数) と一致することを守る。
  // docs は手書きのため、パターン名・label・発射数・玉定数の改訂時に
  // 実装だけ / docs だけが進むドリフトが起きやすい
  const repoRoot = new URL('../../../', import.meta.url)
  const readDoc = (name: string) => readFileSync(new URL(`docs/${name}`, repoRoot), 'utf8')

  // カタログの発射数 (遅延型は遅延コールバック実行後の総数)
  const catalogCounts: Record<number, number> = {
    1: 5, 2: 8, 3: 16, 4: 24, 5: 32, 6: 14, 7: 22, 8: 27, 9: 5, 10: 10,
    11: 8, 12: 8, 13: 4, 14: 4, 15: 8, 16: 3, 17: 5, 18: 5, 19: 4, 20: 5,
    21: 20, 22: 4, 23: 7, 24: 7, 25: 16, 26: 18, 27: 24, 28: 10, 29: 1,
    30: 3, 31: 16, 32: 24, 33: 24, 34: 15, 35: 5,
  }

  const catalogRows = () => {
    const rows = new Map<number, { name: string; label: string; count: number }>()
    for (const line of readDoc('danmaku-patterns.md').split('\n')) {
      const m = line.match(/^\| (\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|/)
      if (!m) continue
      rows.set(Number(m[1]), {
        name: m[2].trim(),
        label: m[3].trim(),
        count: Number.parseInt(m[4], 10),
      })
    }
    return rows
  }

  it('danmaku-patterns.md catalog lists all 35 ids with the implementation name and label', () => {
    const rows = catalogRows()
    expect(rows.size).toBe(35)
    for (const pattern of PATTERNS) {
      const row = rows.get(pattern.id)
      expect(row?.name).toBe(pattern.name)
      expect(row?.label).toBe(pattern.label)
    }
  })

  it('danmaku-patterns.md catalog shot counts match the catalog totals (delayed patterns included)', () => {
    const rows = catalogRows()
    for (const [id, count] of Object.entries(catalogCounts)) {
      expect(rows.get(Number(id))?.count).toBe(count)
    }
  })

  it('game-balance.md shell constants match the implementation constants', () => {
    const doc = readDoc('game-balance.md')
    expect(doc).toMatch(new RegExp(`SHELL_RISE_DECEL\` \\| ${SHELL_RISE_DECEL}`))
    expect(doc).toMatch(new RegExp(`SHELL_BURST_TIME_RATIO\` \\| ${SHELL_BURST_TIME_RATIO}`))
    expect(doc).toMatch(new RegExp(`SHELL_LAUNCH_OFFSET_PX\` \\| ${SHELL_LAUNCH_OFFSET_PX}`))
    // 初速域 400〜500 は GameScene の非公開定数のため docs 側の表記で固定する
    expect(doc).toMatch(/SHELL_VY0_SPEED_MIN\/MAX` \| 400-500/)
    expect(doc).toContain(`y = ${SHELL_LAUNCH_Y}`)
  })

  it('game-balance.md burst duration and burst height ranges match the analytic values', () => {
    const doc = readDoc('game-balance.md')
    const durationMin = Math.round(shellBurstDurationMs(-400))
    const durationMax = Math.round(shellBurstDurationMs(-500))
    const burstY = (vy0: number): number => {
      const t = shellBurstDurationMs(vy0) / 1000
      return SHELL_LAUNCH_Y - (Math.abs(vy0) * t - (SHELL_RISE_DECEL / 2) * t * t)
    }
    const ySlow = Math.round(burstY(-400))
    const yFast = Math.round(burstY(-500))
    // 解析範囲そのものがプレイエリア内に収まることが前提
    expect(burstY(-400)).toBeGreaterThanOrEqual(PLAY_AREA_TOP)
    expect(burstY(-500)).toBeLessThanOrEqual(PLAY_AREA_BOTTOM)
    expect(doc).toContain(`${durationMin}`)
    expect(doc).toContain(`${durationMax}`)
    expect(doc).toContain(`${yFast}-${ySlow}`)
  })
})
