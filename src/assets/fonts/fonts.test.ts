import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CAPTION_FONT_FAMILY } from '../../game/displayRouting'
import {
  CAPTION_FONT_LOAD_SPEC,
  CAPTION_FONT_SAMPLE_TEXT,
} from '../../lib/captionFont'

/**
 * 同梱フォントのアセット整合性 (#49)。
 * @font-face 定義 (m-plus-rounded-1c.css) と、コード側の指定
 * (CAPTION_FONT_LOAD_SPEC / CAPTION_FONT_FAMILY) と、実ファイル
 * (WOFF2 本体・OFL ライセンス・cmap 一覧) が食い違っていないことを
 * 固定する。CSS やフォントを差し替えたときに片方だけ更新される
 * 事故を防ぐ。
 *
 * ファイル読み込みは各テストの中で行う (モジュール冒頭では読まない)。
 * ファイルが無い・改名された場合に、そのファイルに依存する名前つき
 * テストだけが落ち、無関係なテストまで巻き込まないため。
 */

const cssUrl = new URL('./m-plus-rounded-1c.css', import.meta.url)
const oflUrl = new URL('./OFL.txt', import.meta.url)
// ビルド成果物 (dist/) へ同梱されるライセンス写し。Vite は public/
// 配下をそのまま dist/ へコピーするので、dist/fonts/OFL.txt になる。
const publicOflUrl = new URL('../../../public/fonts/OFL.txt', import.meta.url)
const cmapUrl = new URL('./cmap-codepoints.txt', import.meta.url)
const woff2Url = new URL('./m-plus-rounded-1c-bold.woff2', import.meta.url)

function readCss(): string {
  return readFileSync(cssUrl, 'utf8')
}

function firstQuoted(value: string): string {
  const match = value.match(/'([^']+)'/)
  if (!match) throw new Error(`引用符つきの名前が見つからない: ${value}`)
  return match[1]
}

/** cmap-codepoints.txt (# で始まるコメント行を除く) をコードポイント集合へ展開する */
function readCmapCodePoints(): Set<number> {
  const text = readFileSync(cmapUrl, 'utf8')
  const codePoints = new Set<number>()
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    for (const token of trimmed.split(',')) {
      const part = token.trim()
      if (part === '') continue
      // 不正なトークンを parseInt の NaN として黙って読み飛ばすと、
      // cmap 一覧が壊れていても総数チェック以外で検出できない。
      // 形式が違う・範囲の大小が逆転している場合は即座に落とす。
      const match = part.match(/^([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/)
      if (!match) {
        throw new Error(
          `cmap-codepoints.txt のトークン形式が不正: "${part}" ` +
            '(16 進数 "XXXX" または範囲 "XXXX-YYYY" でなければならない。' +
            'README.md の再生成手順で cmap 一覧を再生成すること)'
        )
      }
      const lo = parseInt(match[1], 16)
      const hi = match[2] === undefined ? lo : parseInt(match[2], 16)
      if (lo > hi) {
        throw new Error(
          `cmap-codepoints.txt の範囲が逆転している: "${part}" ` +
            '(開始コードポイントが終了より大きい。' +
            'README.md の再生成手順で cmap 一覧を再生成すること)'
        )
      }
      for (let cp = lo; cp <= hi; cp++) codePoints.add(cp)
    }
  }
  return codePoints
}

/**
 * cmap-codepoints.txt のヘッダに固定された、同梱 WOFF2 バイナリの
 * SHA-256 ダイジェスト (16 進・小文字) を読み取る。
 * バイナリと cmap 一覧を同じファイルで束ねることで、フォント再生成時に
 * 片方だけ更新される事故を検出できるようにする。
 */
function readPinnedFontSha256(): string {
  const text = readFileSync(cmapUrl, 'utf8')
  const match = text.match(/^# sha256: ([0-9a-f]{64})$/m)
  if (!match) {
    throw new Error(
      'cmap-codepoints.txt のヘッダに "# sha256: <64 桁の 16 進数>" の ' +
        '固定ダイジェストが無い。README.md の再生成手順に従い、cmap 一覧と ' +
        '合わせて WOFF2 バイナリの SHA-256 をヘッダへ記録すること'
    )
  }
  return match[1]
}

describe('同梱フォント m-plus-rounded-1c.css (#49)', () => {
  it('@font-face の font-family がコード側の指定と一致する', () => {
    const familyMatch = readCss().match(/font-family:\s*'([^']+)'/)
    expect(familyMatch).not.toBeNull()
    const cssFamily = (familyMatch as RegExpMatchArray)[1]
    // document.fonts.load へ渡す指定のファミリー名と一致すること
    expect(cssFamily).toBe(firstQuoted(CAPTION_FONT_LOAD_SPEC))
    // PixiJS Text の書体列の先頭 (同梱フォント) と一致すること
    expect(cssFamily).toBe(firstQuoted(CAPTION_FONT_FAMILY.split(',')[0]))
  })

  it('font-weight: 700 (Bold) が宣言されている', () => {
    expect(readCss()).toMatch(/font-weight:\s*700\s*;/)
  })

  it('font-display: swap が宣言されている', () => {
    expect(readCss()).toMatch(/font-display:\s*swap\s*;/)
  })

  it('url(...) の実ファイルが存在し WOFF2 形式で十分な大きさがある', () => {
    const urlMatch = readCss().match(/url\('([^']+)'\)/)
    expect(urlMatch).not.toBeNull()
    const fontUrl = new URL((urlMatch as RegExpMatchArray)[1], cssUrl)
    expect(existsSync(fontUrl)).toBe(true)
    const bytes = readFileSync(fontUrl)
    // WOFF2 のマジックナンバー 'wOF2'
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('wOF2')
    // サブセット済みでも日本語フォントとして成立する大きさ (> 100 KB)。
    // 空ファイルや誤ったファイルへの差し替えを検出する下限として置く
    expect(statSync(fontUrl).size).toBeGreaterThan(100 * 1024)
  })

  it('OFL.txt が同ディレクトリにあり SIL OPEN FONT LICENSE を含む', () => {
    expect(existsSync(oflUrl)).toBe(true)
    expect(readFileSync(oflUrl, 'utf8')).toContain('SIL OPEN FONT LICENSE')
  })
})

describe('OFL ライセンスの配布同梱 (#49)', () => {
  // OFL 1.1 の条件 2 は、再配布するコピーごとに著作権表示とライセンス
  // 全文の同梱を求める。利用者が受け取るコピーはビルド成果物 dist/
  // なので、Vite が dist/ へ verbatim コピーする public/fonts/OFL.txt
  // にも同じライセンスを置き、正本 (同ディレクトリの OFL.txt) と
  // バイト単位で一致することを固定する。
  it('public/fonts/OFL.txt (dist へコピーされる写し) が存在し OFL 全文を含む', () => {
    expect(existsSync(publicOflUrl)).toBe(true)
    const text = readFileSync(publicOflUrl, 'utf8')
    expect(text).toContain('SIL OPEN FONT LICENSE')
    expect(text).toContain(
      'Copyright 2016 The Rounded M+ Project Authors.'
    )
  })

  it('public/fonts/OFL.txt は正本 OFL.txt とバイト単位で一致する', () => {
    expect(existsSync(publicOflUrl)).toBe(true)
    expect(readFileSync(publicOflUrl).equals(readFileSync(oflUrl))).toBe(true)
  })
})

describe('同梱フォントの cmap 実収録字形 (#49)', () => {
  // cmap-codepoints.txt は同梱 WOFF2 の cmap から生成した実収録一覧。
  // サブセット要求範囲 (--unicodes) は元フォントの字形との積集合に
  // なるため、範囲内でもバイナリに実在しない字形がある (拡張 A は
  // 1 コードポイントのみ等)。字幕文の文字が実収録に含まれることを
  // ここで固定し、範囲チェックだけでは検出できない字形単位の
  // フォールバック混入を防ぐ。
  it('cmap 一覧の総数が実測どおり 5,649 コードポイントである', () => {
    expect(readCmapCodePoints().size).toBe(5649)
  })

  it('WOFF2 バイナリの SHA-256 が cmap 一覧ヘッダの固定ダイジェストと一致する', () => {
    // cmap 一覧 (総数・字幕文) だけでは、バイナリを差し替えて cmap の
    // 再生成を忘れた場合を検出できない。実バイナリのハッシュを固定値と
    // 照合し、スナップショットを実物へ束ねる。
    const actual = createHash('sha256').update(readFileSync(woff2Url)).digest('hex')
    expect(
      actual,
      'WOFF2 バイナリが cmap-codepoints.txt ヘッダの sha256 と一致しない。' +
        'フォントを再生成した場合は README.md の手順に従い、cmap 一覧を再生成して ' +
        'ヘッダの sha256 も実バイナリの値へ更新すること'
    ).toBe(readPinnedFontSha256())
  })

  it('字幕文 (CAPTION_FONT_SAMPLE_TEXT) の全コードポイントが cmap に実在する', () => {
    const codePoints = readCmapCodePoints()
    const missing: string[] = []
    for (const char of CAPTION_FONT_SAMPLE_TEXT) {
      const codePoint = char.codePointAt(0) as number
      if (!codePoints.has(codePoint)) {
        missing.push(
          `${char} (U+${codePoint.toString(16).toUpperCase().padStart(4, '0')})`
        )
      }
    }
    expect(missing).toEqual([])
  })
})
