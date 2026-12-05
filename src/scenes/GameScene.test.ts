import { describe, expect, it } from 'vitest'
import {
  FIRST_ENEMY_SPAWN_TIME_MAX_MS,
  FIRST_ENEMY_SPAWN_TIME_MIN_MS,
  FIRST_SHOT_DELAY_MAX_MS,
  FIRST_SHOT_DELAY_MIN_MS,
  firstShotDelayFromRatio,
} from './GameScene'

// UT-3 (#33): 開幕タイムラインのランダム化の窓を定義する export 定数。
// GameScene は happy-dom ではインスタンス化できない (実 Canvas を要する
// AerialBackground を生成するため) が、モジュールの import 自体は可能で、
// 定数の値だけならここで担保できる。窓の実際の使われ方 (境界時刻で
// スポーン / 発射すること) は統合テスト INT-N1〜N4 / INT-D1〜D3 が守る
describe('opening timeline windows (#33)', () => {
  it('first enemy spawn window is 2000..3000 ms after start', () => {
    expect(FIRST_ENEMY_SPAWN_TIME_MIN_MS).toBe(2000)
    expect(FIRST_ENEMY_SPAWN_TIME_MAX_MS).toBe(3000)
  })

  it('first shot delay window is 1000..2000 ms after spawn', () => {
    expect(FIRST_SHOT_DELAY_MIN_MS).toBe(1000)
    expect(FIRST_SHOT_DELAY_MAX_MS).toBe(2000)
  })
})

// UT-4 (#33): 初弾遅延の線形写像そのものを純粋関数 firstShotDelayFromRatio
// で直接担保する (従来は定数値のみユニット担保で、写像の境界・単調性は
// 統合テスト INT-D1〜D3 依存だった)。写像は rng を消費しない純粋計算
describe('firstShotDelayFromRatio (#33)', () => {
  it('maps ratio 0 to the minimum delay 1000 ms', () => {
    expect(firstShotDelayFromRatio(0)).toBe(1000)
  })

  it('maps ratio 1 to the maximum delay 2000 ms', () => {
    expect(firstShotDelayFromRatio(1)).toBe(2000)
  })

  it('maps ratio 0.5 to the midpoint 1500 ms', () => {
    expect(firstShotDelayFromRatio(0.5)).toBe(1500)
  })

  it('is monotonically increasing across the ratio range', () => {
    const ratios = [0, 0.25, 0.5, 0.75, 1]
    const delays = ratios.map(ratio => firstShotDelayFromRatio(ratio))
    expect(delays).toEqual([1000, 1250, 1500, 1750, 2000])
    for (let i = 1; i < delays.length; i++) {
      expect(delays[i]).toBeGreaterThan(delays[i - 1])
    }
  })
})
