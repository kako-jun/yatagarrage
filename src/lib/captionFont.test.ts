// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { CAPTION_LINES } from '../game/displayRouting'
import {
  CAPTION_FONT_LOAD_SPEC,
  CAPTION_FONT_LOAD_TIMEOUT_MS,
  CAPTION_FONT_SAMPLE_TEXT,
  loadCaptionFont,
  type FontFaceSetLike,
} from './captionFont'

describe('loadCaptionFont (字幕フォントの先行読み込み: #49)', () => {
  it('読み込みが成功したら true を返し、同梱フォントを太字で字幕文つきで要求する', async () => {
    const load = vi.fn(async () => [])
    const fonts: FontFaceSetLike = { load }
    await expect(loadCaptionFont(fonts)).resolves.toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
    const [spec, text] = load.mock.calls[0] as unknown as [string, string]
    expect(spec).toBe(CAPTION_FONT_LOAD_SPEC)
    expect(spec).toContain("'M PLUS Rounded 1c'")
    expect(spec).toContain('bold')
    for (const line of CAPTION_LINES) {
      expect(text).toContain(line.text)
    }
    expect(CAPTION_FONT_SAMPLE_TEXT).toBe(text)
  })

  it('読み込みが reject しても例外にせず false を返す (フォールバックで起動)', async () => {
    const fonts: FontFaceSetLike = {
      load: async () => {
        throw new Error('font load failed')
      },
    }
    await expect(loadCaptionFont(fonts)).resolves.toBe(false)
  })

  it('load が同期的に throw しても false を返す', async () => {
    const fonts: FontFaceSetLike = {
      load: () => {
        throw new Error('sync failure')
      },
    }
    await expect(loadCaptionFont(fonts)).resolves.toBe(false)
  })

  it('タイムアウトしたら false を返して起動を止めない', async () => {
    const fonts: FontFaceSetLike = {
      load: () => new Promise(() => {}),
    }
    await expect(loadCaptionFont(fonts, 10)).resolves.toBe(false)
  })

  it('タイムアウト後に load が reject しても unhandled rejection にならない', async () => {
    let rejectLoad: (reason: unknown) => void = () => {}
    const fonts: FontFaceSetLike = {
      load: () =>
        new Promise((_resolve, reject) => {
          rejectLoad = reject
        }),
    }
    // vitest の暗黙の失敗検出に頼らず、unhandledRejection を明示的に監視する
    const onUnhandledRejection = vi.fn()
    process.on('unhandledRejection', onUnhandledRejection)
    try {
      await expect(loadCaptionFont(fonts, 10)).resolves.toBe(false)
      rejectLoad(new Error('late failure'))
      // 後続のマイクロタスク/マクロタスクで握り潰しが効くこと
      await new Promise(resolve => setTimeout(resolve, 0))
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(onUnhandledRejection).not.toHaveBeenCalled()
    } finally {
      process.removeListener('unhandledRejection', onUnhandledRejection)
    }
  })

  it('FontFaceSet が無い環境 (null) では false を返して何もしない', async () => {
    await expect(loadCaptionFont(null)).resolves.toBe(false)
  })

  it('タイムアウトの既定値は起動を妨げない短さ (2〜3 秒台)', () => {
    expect(CAPTION_FONT_LOAD_TIMEOUT_MS).toBeGreaterThanOrEqual(2000)
    expect(CAPTION_FONT_LOAD_TIMEOUT_MS).toBeLessThanOrEqual(3000)
  })

  it('fake timers: タイムアウト境界までは pending で、境界を越えたら false で解決する', async () => {
    vi.useFakeTimers()
    try {
      const timeoutMs = 500
      const fonts: FontFaceSetLike = {
        load: () => new Promise(() => {}),
      }
      let settled = false
      const pending = loadCaptionFont(fonts, timeoutMs).then(value => {
        settled = true
        return value
      })
      await vi.advanceTimersByTimeAsync(timeoutMs - 1)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toBe(false)
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('fake timers: 既定タイムアウト (CAPTION_FONT_LOAD_TIMEOUT_MS) で false になる', async () => {
    vi.useFakeTimers()
    try {
      const fonts: FontFaceSetLike = {
        load: () => new Promise(() => {}),
      }
      let settled = false
      const pending = loadCaptionFont(fonts).then(value => {
        settled = true
        return value
      })
      await vi.advanceTimersByTimeAsync(CAPTION_FONT_LOAD_TIMEOUT_MS - 1)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(pending).resolves.toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('fake timers: 高速に成功したらタイマーが残らない (timer cleanup)', async () => {
    vi.useFakeTimers()
    try {
      const fonts: FontFaceSetLike = { load: async () => [] }
      await expect(loadCaptionFont(fonts)).resolves.toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('引数なし (既定の document.fonts 検出経路) でも例外なく boolean を返す', async () => {
    const result = await loadCaptionFont()
    expect(typeof result).toBe('boolean')
  })

  it('load が関数でない壊れた FontFaceSet-like では false を返す', async () => {
    const malformed = { load: 'not a function' } as unknown as FontFaceSetLike
    await expect(loadCaptionFont(malformed)).resolves.toBe(false)
  })

  // 現行セマンティクスを固定するテスト: FontFaceSet.load は「マッチした
  // フォントが無い」場合も空配列で解決するのが仕様で、現行実装は解決した
  // 時点で true とみなす。呼び出し側 (src/main.ts) は戻り値を起動可否に
  // 使っていない (await するだけ) ため、この緩さは実害がない。意味を
  // 変える場合はこのテストも意図的に更新すること。
  it('load が空配列で解決した場合は true を返す (現行セマンティクスの固定)', async () => {
    const fonts: FontFaceSetLike = { load: async () => [] }
    await expect(loadCaptionFont(fonts)).resolves.toBe(true)
  })

  it('負のタイムアウトでは即座に false を返す (内部で 0ms に丸められる)', async () => {
    const fonts: FontFaceSetLike = {
      load: () => new Promise(() => {}),
    }
    await expect(loadCaptionFont(fonts, -100)).resolves.toBe(false)
  })

  // 現行挙動の固定: timeout 0 でも load 側はマイクロタスクで先に進むため、
  // 高速に成功する load は 0ms タイマー (マクロタスク) より先に解決し true。
  it('タイムアウト 0 でも高速に成功する load は true を返す (現行挙動の固定)', async () => {
    const fonts: FontFaceSetLike = { load: async () => [] }
    await expect(loadCaptionFont(fonts, 0)).resolves.toBe(true)
  })
})

describe('CAPTION_FONT_SAMPLE_TEXT のサブセット範囲 (#49)', () => {
  // 同梱フォントのサブセット範囲 (src/assets/fonts/README.md の
  // pyftsubset --unicodes と同じ範囲)。サンプル文字列 (= 字幕文) の
  // 文字がこの範囲を外れると、その字形は同梱フォントに含まれず
  // フォールバック書体で描かれてしまうため、範囲内であることを固定する。
  // 範囲を変えるときは README.md の再生成コマンドと一緒に更新すること。
  const SUBSET_RANGES: ReadonlyArray<readonly [number, number]> = [
    [0x0020, 0x007e], // 基本ラテン文字・数字・記号
    [0x00a0, 0x00ff], // ラテン補足
    [0x2000, 0x206f], // 一般句読点
    [0x2190, 0x21ff], // 矢印
    [0x3000, 0x30ff], // CJK 記号・句読点、ひらがな、カタカナ
    [0x3400, 0x4dbf], // CJK 漢字 拡張 A
    [0x4e00, 0x9fff], // CJK 統一漢字
    [0xf900, 0xfaff], // CJK 互換漢字
    [0xff00, 0xffef], // 全角形
  ]

  it('サンプル文字列の全コードポイントがサブセット範囲内にある', () => {
    const outOfRange: string[] = []
    for (const char of CAPTION_FONT_SAMPLE_TEXT) {
      const codePoint = char.codePointAt(0) as number
      const inRange = SUBSET_RANGES.some(
        ([lo, hi]) => codePoint >= lo && codePoint <= hi
      )
      if (!inRange) {
        outOfRange.push(
          `${char} (U+${codePoint.toString(16).toUpperCase().padStart(4, '0')})`
        )
      }
    }
    expect(outOfRange).toEqual([])
  })
})
