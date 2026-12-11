import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CAPTION_FONT_FAMILY } from '../../game/displayRouting'
import { CAPTION_FONT_LOAD_SPEC } from '../../lib/captionFont'

/**
 * 同梱フォントのアセット整合性 (#49)。
 * @font-face 定義 (m-plus-rounded-1c.css) と、コード側の指定
 * (CAPTION_FONT_LOAD_SPEC / CAPTION_FONT_FAMILY) と、実ファイル
 * (WOFF2 本体・OFL ライセンス) が食い違っていないことを固定する。
 * CSS やフォントを差し替えたときに片方だけ更新される事故を防ぐ。
 */

const cssUrl = new URL('./m-plus-rounded-1c.css', import.meta.url)
const css = readFileSync(cssUrl, 'utf8')

function firstQuoted(value: string): string {
  const match = value.match(/'([^']+)'/)
  if (!match) throw new Error(`引用符つきの名前が見つからない: ${value}`)
  return match[1]
}

describe('同梱フォント m-plus-rounded-1c.css (#49)', () => {
  it('@font-face の font-family がコード側の指定と一致する', () => {
    const familyMatch = css.match(/font-family:\s*'([^']+)'/)
    expect(familyMatch).not.toBeNull()
    const cssFamily = (familyMatch as RegExpMatchArray)[1]
    // document.fonts.load へ渡す指定のファミリー名と一致すること
    expect(cssFamily).toBe(firstQuoted(CAPTION_FONT_LOAD_SPEC))
    // PixiJS Text の書体列の先頭 (同梱フォント) と一致すること
    expect(cssFamily).toBe(firstQuoted(CAPTION_FONT_FAMILY.split(',')[0]))
  })

  it('font-weight: 700 (Bold) が宣言されている', () => {
    expect(css).toMatch(/font-weight:\s*700\s*;/)
  })

  it('font-display: swap が宣言されている', () => {
    expect(css).toMatch(/font-display:\s*swap\s*;/)
  })

  it('url(...) の実ファイルが存在し WOFF2 形式で十分な大きさがある', () => {
    const urlMatch = css.match(/url\('([^']+)'\)/)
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
    const oflUrl = new URL('./OFL.txt', import.meta.url)
    expect(existsSync(oflUrl)).toBe(true)
    expect(readFileSync(oflUrl, 'utf8')).toContain('SIL OPEN FONT LICENSE')
  })
})
