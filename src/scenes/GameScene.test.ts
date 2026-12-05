import { describe, expect, it } from 'vitest'
import {
  FIRST_ENEMY_SPAWN_TIME_MAX_MS,
  FIRST_ENEMY_SPAWN_TIME_MIN_MS,
  FIRST_SHOT_DELAY_MAX_MS,
  FIRST_SHOT_DELAY_MIN_MS,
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
