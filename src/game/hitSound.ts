/**
 * 被弾音 (#25 ポイント6拡張): 既存の音声の仕組みがリポジトリに無いため、
 * WebAudio 合成による最小の被弾音をここで出す。アセットは追加しない。
 *
 * 音の設計: 接触の瞬間に鳴る短い衝撃音。
 * - ノイズバースト (約 0.2 秒): 花火が弾ける破裂感
 * - 鋸波オシレータのピッチドロップ (320Hz → 40Hz、約 0.35 秒): 衝撃の重み
 * どちらも指数減衰のゲインエンベロープで、全体は HIT_SOUND_DURATION_MS 以内に収まる。
 *
 * AudioContext は初回再生時に遅延生成する (ブラウザの自動再生ポリシー上、
 * ユーザー操作を経た後でないと resume できない場合がある。その場合は
 * 無音のまま false を返し、ゲーム進行には一切影響しない)。
 */
export const HIT_SOUND_DURATION_MS = 450

let sharedContext: AudioContext | null = null

/** 被弾音を 1 回鳴らす。鳴らせたら true、環境が無ければ false */
export function playHitSound(): boolean {
  // 音声環境が無い (window 自体が無いテスト環境を含む) 場合は例外なく false
  if (typeof window === 'undefined') return false
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return false
    sharedContext ??= new Ctor()
    const ctx = sharedContext
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime

    const master = ctx.createGain()
    master.gain.setValueAtTime(0.5, t)
    master.gain.exponentialRampToValueAtTime(0.001, t + HIT_SOUND_DURATION_MS / 1000)
    master.connect(ctx.destination)

    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(320, t)
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.35)
    osc.connect(master)
    osc.start(t)
    osc.stop(t + 0.4)

    const noiseLength = Math.floor(ctx.sampleRate * 0.2)
    const buffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < noiseLength; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / noiseLength)
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.6, t)
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2)
    noise.connect(noiseGain)
    noiseGain.connect(ctx.destination)
    noise.start(t)
    return true
  } catch {
    return false
  }
}
