import { describe, expect, it } from 'vitest'
import { playHitSound } from './hitSound'

describe('playHitSound (被弾音: #25 ポイント6拡張)', () => {
  it('window の無いテスト環境では例外を投げず false を返す', () => {
    // 前提: Vitest の node 環境には window が無い (音声環境なし相当)
    expect(typeof window).toBe('undefined')
    let result: boolean | undefined
    expect(() => {
      result = playHitSound()
    }).not.toThrow()
    expect(result).toBe(false)
  })

  it('繰り返し呼んでも例外なく false のまま (失敗が状態を壊さない)', () => {
    for (let i = 0; i < 3; i++) {
      expect(playHitSound()).toBe(false)
    }
  })
})
