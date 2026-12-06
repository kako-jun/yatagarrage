// @vitest-environment happy-dom
import { Container } from 'pixi.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SceneManager, type SceneKey } from '../scenes/SceneManager'
import { shouldShowFooterMeta, syncFooterMeta } from './footer-meta'
import { COUNTER_HOSTNAME, showVisitCounter } from './visit-counter'

const res = (body: string, ok = true): Response => ({ ok, text: async () => body }) as Response

/** index.html のフッター帯と同じ構造を doc に作る */
const buildFooter = (
  doc: Document,
  opts: { footerHidden?: boolean; spanHidden?: boolean; version?: string } = {}
): void => {
  const footerHidden = opts.footerHidden ?? true
  const spanHidden = opts.spanHidden ?? true
  const version = opts.version ?? 'v2026-12-06'
  doc.body.innerHTML =
    `<footer class="footer-meta"${footerHidden ? ' hidden' : ''}>` +
    `<span id="visit-counter"${spanHidden ? ' hidden' : ''}><span id="visit-count"></span> views</span>` +
    `<span id="build-version">${version}</span>` +
    `</footer>`
}

const footerOf = (doc: Document): HTMLElement => doc.querySelector('.footer-meta') as HTMLElement
const spanOf = (doc: Document): HTMLElement => doc.getElementById('visit-counter') as HTMLElement

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resFn, rejFn) => {
    resolve = resFn
    reject = rejFn
  })
  return { promise, resolve, reject }
}

describe('shouldShowFooterMeta', () => {
  it('FM-1: title では true', () => {
    expect(shouldShowFooterMeta('title')).toBe(true)
  })

  it('FM-2: game では false', () => {
    expect(shouldShowFooterMeta('game')).toBe(false)
  })

  it('FM-3: gameover では false', () => {
    expect(shouldShowFooterMeta('gameover')).toBe(false)
  })

  it('FM-4: debug では false', () => {
    expect(shouldShowFooterMeta('debug')).toBe(false)
  })

  it('FM-5: null (シーン未選択) では false', () => {
    expect(shouldShowFooterMeta(null)).toBe(false)
  })

  it("FM-6: 型外の空文字列は例外なく false", () => {
    expect(shouldShowFooterMeta('' as unknown as SceneKey)).toBe(false)
  })

  it('FM-7: 型外の undefined は例外なく false', () => {
    expect(shouldShowFooterMeta(undefined as unknown as SceneKey)).toBe(false)
  })

  it("FM-8: 型外の 'titl' (綴り違い) は例外なく false", () => {
    expect(shouldShowFooterMeta('titl' as unknown as SceneKey)).toBe(false)
  })

  it("FM-9: 型外の 'titles' は例外なく false", () => {
    expect(shouldShowFooterMeta('titles' as unknown as SceneKey)).toBe(false)
  })

  it("FM-10: 型外の 'title ' (末尾空白) は例外なく false", () => {
    expect(shouldShowFooterMeta('title ' as unknown as SceneKey)).toBe(false)
  })
})

describe('syncFooterMeta', () => {
  beforeEach(() => {
    buildFooter(document)
  })

  it('FM-11: title では帯の hidden が外れる (初期 hidden=true から)', () => {
    buildFooter(document, { footerHidden: true })
    syncFooterMeta('title', document)
    expect(footerOf(document).hidden).toBe(false)
  })

  it('FM-12: game では帯が hidden になる (初期 hidden=false から)', () => {
    buildFooter(document, { footerHidden: false })
    syncFooterMeta('game', document)
    expect(footerOf(document).hidden).toBe(true)
  })

  it('FM-13: null では帯が hidden になる (初期 hidden=false から)', () => {
    buildFooter(document, { footerHidden: false })
    syncFooterMeta(null, document)
    expect(footerOf(document).hidden).toBe(true)
  })

  it('FM-14: footer 要素が無い doc では全キーとも例外を投げない', () => {
    const empty = document.implementation.createHTMLDocument('')
    const keys: (SceneKey | null)[] = ['title', 'game', 'gameover', 'debug', null]
    for (const key of keys) {
      expect(() => syncFooterMeta(key, empty)).not.toThrow()
    }
  })

  it('FM-15: #visit-counter span の hidden=true は変更しない', () => {
    buildFooter(document, { spanHidden: true })
    syncFooterMeta('title', document)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('FM-16: #visit-counter span の hidden=false は変更しない', () => {
    buildFooter(document, { spanHidden: false })
    syncFooterMeta('game', document)
    expect(spanOf(document).hidden).toBe(false)
  })

  it('FM-17: #build-version の textContent を変更しない', () => {
    buildFooter(document, { version: 'v2026-12-06' })
    syncFooterMeta('title', document)
    syncFooterMeta('game', document)
    expect(document.getElementById('build-version')!.textContent).toBe('v2026-12-06')
  })

  it('FM-18: 同一キーで 2 回呼んでも冪等', () => {
    syncFooterMeta('game', document)
    const afterFirst = footerOf(document).hidden
    syncFooterMeta('game', document)
    expect(footerOf(document).hidden).toBe(afterFirst)
    expect(footerOf(document).hidden).toBe(true)
  })

  it('FM-19: 引数 doc を渡したら渡した先だけ変わり、既定の document は変わらない', () => {
    const other = document.implementation.createHTMLDocument('')
    buildFooter(other, { footerHidden: false })
    buildFooter(document, { footerHidden: false })
    syncFooterMeta('game', other)
    expect(footerOf(other).hidden).toBe(true)
    expect(footerOf(document).hidden).toBe(false)
  })
})

describe('フッター帯と訪問カウンタの合成 (シーン遷移 × 取得タイミング)', () => {
  let manager: SceneManager

  beforeEach(() => {
    buildFooter(document, { spanHidden: true })
    manager = new SceneManager()
    // main.ts と同じ配線: シーン変更通知で帯だけを切り替える
    manager.onSceneChange(key => syncFooterMeta(key, document))
    for (const key of ['title', 'game', 'gameover', 'debug'] as SceneKey[]) {
      manager.registerScene(key, new Container())
    }
  })

  afterEach(() => vi.unstubAllGlobals())

  it('DT-1: title で取得が成功し title 中に解決すると、帯も span も表示される', async () => {
    manager.show('title')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    const pending = showVisitCounter(document, COUNTER_HOSTNAME)
    d.resolve(res('1234'))
    await pending
    expect(footerOf(document).hidden).toBe(false)
    expect(spanOf(document).hidden).toBe(false)
    expect(document.getElementById('visit-count')!.textContent).toBe((1234).toLocaleString())
    expect(document.getElementById('build-version')!.textContent).toBe('v2026-12-06')
  })

  it('DT-2: game 中に解決しても title 復帰後に表示され、fetch は通算 1 回だけ', async () => {
    manager.show('title')
    const d = deferred<Response>()
    const f = vi.fn().mockReturnValue(d.promise)
    vi.stubGlobal('fetch', f)
    const pending = showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('game')
    d.resolve(res('42'))
    await pending
    manager.show('title')
    expect(footerOf(document).hidden).toBe(false)
    expect(spanOf(document).hidden).toBe(false)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('DT-3: title で取得失敗なら、帯は表示され span は hidden のまま (バージョンのみ)', async () => {
    manager.show('title')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(false)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-4: title で対象外ホストなら、帯は表示され span は hidden のままで fetch は 0 回', async () => {
    manager.show('title')
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, 'localhost')
    expect(footerOf(document).hidden).toBe(false)
    expect(spanOf(document).hidden).toBe(true)
    expect(f).not.toHaveBeenCalled()
  })

  it('DT-5: title で取得が未解決の間は、帯は表示され span は hidden のまま', () => {
    manager.show('title')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    void showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(false)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-6 (game): title 中に解決した後 game へ遷移すると帯は hidden になる (span の内部状態は保持)', async () => {
    manager.show('title')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res('42')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(spanOf(document).hidden).toBe(false)
    manager.show('game')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(false)
  })

  it('DT-6 (gameover): title 中に解決した後 gameover へ遷移すると帯は hidden になる', async () => {
    manager.show('title')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res('42')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('gameover')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(false)
  })

  it('DT-6 (debug): title 中に解決した後 debug へ遷移すると帯は hidden になる', async () => {
    manager.show('title')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res('42')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('debug')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(false)
  })

  it('DT-6 (null): シーン未選択 (null) では帯は hidden になる', () => {
    syncFooterMeta(null, document)
    expect(footerOf(document).hidden).toBe(true)
  })

  it('DT-7: game 中に取得が解決しても帯は hidden のまま漏れない', async () => {
    manager.show('title')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    const pending = showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('game')
    d.resolve(res('42'))
    await pending
    expect(footerOf(document).hidden).toBe(true)
  })

  it('DT-7 (gameover): gameover 中に取得が解決しても帯は hidden のまま漏れない', async () => {
    manager.show('title')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    const pending = showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('gameover')
    d.resolve(res('42'))
    await pending
    expect(footerOf(document).hidden).toBe(true)
  })

  it('DT-7 (debug): debug 中に取得が解決しても帯は hidden のまま漏れない', async () => {
    manager.show('title')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    const pending = showVisitCounter(document, COUNTER_HOSTNAME)
    manager.show('debug')
    d.resolve(res('42'))
    await pending
    expect(footerOf(document).hidden).toBe(true)
  })

  it('DT-8: 非 title で取得失敗なら、帯も span も hidden', async () => {
    manager.show('game')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-8 (gameover): gameover で取得失敗なら、帯も span も hidden', async () => {
    manager.show('gameover')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-8 (debug): debug で取得失敗なら、帯も span も hidden', async () => {
    manager.show('debug')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-9: 非 title で対象外ホストなら、帯も span も hidden で fetch は 0 回', async () => {
    manager.show('game')
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, 'localhost')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
    expect(f).not.toHaveBeenCalled()
  })

  it('DT-9 (gameover): gameover で対象外ホストなら、帯も span も hidden で fetch は 0 回', async () => {
    manager.show('gameover')
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, 'localhost')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
    expect(f).not.toHaveBeenCalled()
  })

  it('DT-9 (debug): debug で対象外ホストなら、帯も span も hidden で fetch は 0 回', async () => {
    manager.show('debug')
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, 'localhost')
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
    expect(f).not.toHaveBeenCalled()
  })

  it('DT-10: 非 title で取得が未解決の間は、帯も span も hidden', () => {
    manager.show('game')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    void showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-10 (gameover): gameover で取得が未解決の間は、帯も span も hidden', () => {
    manager.show('gameover')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    void showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('DT-10 (debug): debug で取得が未解決の間は、帯も span も hidden', () => {
    manager.show('debug')
    const d = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(d.promise))
    void showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
    expect(spanOf(document).hidden).toBe(true)
  })

  it('VC-1: 帯が hidden の状態で showVisitCounter を呼んでも帯は変わらない', async () => {
    manager.show('game')
    expect(footerOf(document).hidden).toBe(true)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res('42')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(true)
  })

  it('VC-2: title で取得失敗でも帯が表示され #build-version が見える状態にある', async () => {
    manager.show('title')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(footerOf(document).hidden).toBe(false)
    const version = document.getElementById('build-version')!
    expect(version.textContent).toBe('v2026-12-06')
    expect((version as HTMLElement).hidden).toBe(false)
  })
})
