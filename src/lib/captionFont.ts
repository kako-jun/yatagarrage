import { CAPTION_LINES } from '../game/displayRouting'

/**
 * 字幕用丸ゴシック (同梱 Web フォント M PLUS Rounded 1c) の読み込み (#49)。
 *
 * 字幕は PixiJS Text で描かれ、生成・計測の時点でフォントが未読み込み
 * だとフォールバック字形がテクスチャへ焼き込まれてしまう。そのため
 * シーン構築前に document.fonts.load で読み込みを待ち合わせる。
 * ただしフォントは装飾であり、読み込み失敗や遅延で起動を止めては
 * ならない: タイムアウト付きで待ち、失敗時は false を返して呼び出し
 * 側が既存のフォールバック書体列 (CAPTION_FONT_FAMILY の後続) のまま
 * 起動を続ける。この関数は決して reject / throw しない。
 */

/** 字幕フォントの読み込み待ちの上限 (ms)。過ぎたらフォールバックで起動する */
export const CAPTION_FONT_LOAD_TIMEOUT_MS = 3000

/** document.fonts.load へ渡すフォント指定。字幕は太字のみを使う */
export const CAPTION_FONT_LOAD_SPEC = "bold 26px 'M PLUS Rounded 1c'"

/**
 * 読み込み対象のサンプル文字列: 実際の字幕文を渡し、字幕で使う字形を
 * 確実に読み込ませる (将来 unicode-range 分割した際にも効く)。
 */
export const CAPTION_FONT_SAMPLE_TEXT = CAPTION_LINES.map(
  line => line.text
).join('')

/**
 * FontFaceSet (document.fonts) のうち load だけを使う最小の型。
 * テストでは実フォント無しで差し替えられるよう duck-typing にする。
 */
export interface FontFaceSetLike {
  load: (font: string, text?: string) => Promise<unknown>
}

function defaultFontFaceSet(): FontFaceSetLike | null {
  if (typeof document === 'undefined') return null
  const fonts = (document as Document & { fonts?: unknown }).fonts
  if (fonts === null || typeof fonts !== 'object') return null
  if (typeof (fonts as FontFaceSetLike).load !== 'function') return null
  return fonts as FontFaceSetLike
}

/**
 * 字幕フォントの読み込みをタイムアウト付きで待つ。
 * 戻り値: 読み込めたら true、それ以外 (API 不在・失敗・タイムアウト)
 * は false。例外は外へ出さない。
 */
export async function loadCaptionFont(
  fonts: FontFaceSetLike | null = defaultFontFaceSet(),
  timeoutMs: number = CAPTION_FONT_LOAD_TIMEOUT_MS
): Promise<boolean> {
  if (fonts === null || typeof fonts.load !== 'function') return false

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<'timeout'>(resolve => {
      timer = setTimeout(() => resolve('timeout'), Math.max(0, timeoutMs))
    })
    // load 側の reject は race 後でも unhandled rejection にしない。
    // FontFaceSet.load は「マッチした @font-face が無い」場合も空配列で
    // 解決する仕様なので、空配列の解決は「何も読み込めていない」として
    // false 側 ('failed') に倒す。配列でない解決値は従来どおり読み込み
    // 成功として扱う (テスト用の duck-typing 実装との互換のため)。
    const loading = Promise.resolve()
      .then(() => fonts.load(CAPTION_FONT_LOAD_SPEC, CAPTION_FONT_SAMPLE_TEXT))
      .then(
        value =>
          (Array.isArray(value) && value.length === 0
            ? 'failed'
            : 'loaded') as 'loaded' | 'failed',
        () => 'failed' as const
      )
    const result = await Promise.race([loading, timeout])
    return result === 'loaded'
  } catch {
    return false
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
