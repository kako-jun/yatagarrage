// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COUNTER_HOSTNAME,
  fetchVisitCount,
  shouldCount,
  showVisitCounter,
  VISIT_COUNTER_URL,
} from './visit-counter'

const res = (body: string, ok = true): Response => ({ ok, text: async () => body }) as Response

describe('fetchVisitCount', () => {
  it('成功時は桁区切りの文字列を返し、no-store で increment を呼ぶ', async () => {
    const f = vi.fn().mockResolvedValue(res('1234567\n'))
    expect(await fetchVisitCount(f)).toBe((1234567).toLocaleString())
    expect(f).toHaveBeenCalledWith(VISIT_COUNTER_URL, { cache: 'no-store' })
    expect(VISIT_COUNTER_URL).toBe(
      'https://api.nostalgic.llll-ll.com/visit?action=increment&id=yatagarrage-1565d26c&format=text'
    )
  })

  it('非数字なら null', async () => {
    expect(await fetchVisitCount(vi.fn().mockResolvedValue(res('<html>x</html>')))).toBeNull()
    expect(await fetchVisitCount(vi.fn().mockResolvedValue(res('')))).toBeNull()
  })

  it('ok でなければ null', async () => {
    expect(await fetchVisitCount(vi.fn().mockResolvedValue(res('12', false)))).toBeNull()
  })

  it('ネットワーク失敗なら null', async () => {
    expect(await fetchVisitCount(vi.fn().mockRejectedValue(new TypeError('x')))).toBeNull()
  })
})

describe('shouldCount', () => {
  it('本番ホスト名だけ true', () => {
    expect(shouldCount(COUNTER_HOSTNAME)).toBe(true)
    expect(shouldCount('localhost')).toBe(false)
    expect(shouldCount('127.0.0.1')).toBe(false)
    expect(shouldCount('evil.yatagarrage.llll-ll.com')).toBe(false)
  })
})

describe('showVisitCounter', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<span id="visit-counter" hidden><span id="visit-count"></span> views</span>'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('成功時は表示する', async () => {
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(document.getElementById('visit-counter')!.hidden).toBe(false)
    expect(document.getElementById('visit-count')!.textContent).toBe('42')
  })

  it('失敗時は hidden のまま', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await showVisitCounter(document, COUNTER_HOSTNAME)
    expect(document.getElementById('visit-counter')!.hidden).toBe(true)
  })

  it('本番以外のホストでは fetch せず hidden のまま', async () => {
    const f = vi.fn().mockResolvedValue(res('42'))
    vi.stubGlobal('fetch', f)
    await showVisitCounter(document, 'localhost')
    expect(f).not.toHaveBeenCalled()
    expect(document.getElementById('visit-counter')!.hidden).toBe(true)
  })
})
