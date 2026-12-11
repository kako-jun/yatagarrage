import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  FIRST_ENEMY_SPAWN_TIME_MAX_MS,
  FIRST_ENEMY_SPAWN_TIME_MIN_MS,
} from './GameScene'

// UT-3 (#33): 開幕タイムラインのランダム化の窓を定義する export 定数。
// GameScene は happy-dom ではインスタンス化できない (実 Canvas を要する
// AerialBackground を生成するため) が、モジュールの import 自体は可能で、
// 定数の値だけならここで担保できる。窓の実際の使われ方 (境界時刻で
// 打ち上がること) は統合テストが守る
describe('opening timeline windows (#33)', () => {
  it('first shell launch window is 2000..3000 ms after start', () => {
    expect(FIRST_ENEMY_SPAWN_TIME_MIN_MS).toBe(2000)
    expect(FIRST_ENEMY_SPAWN_TIME_MAX_MS).toBe(3000)
  })

})

// UT-4 (#33 の初弾遅延写像 firstShotDelayFromRatio) は #37 で玉モデルへの
// 置き換えに伴い関数ごと削除したため、このファイルの対象からも外した

describe('GameScene の表示データ参照 (#45 回帰ガード)', () => {
  it('GameScene は NEWS_ITEMS を参照しない (定常文の巡回表示は廃止され、表示文は displayRouting へ集約された)', () => {
    const source = readFileSync(new URL('./GameScene.ts', import.meta.url), 'utf8')
    expect(source).not.toContain('NEWS_ITEMS')
  })
})
