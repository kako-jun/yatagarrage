// 訪問カウンタ (Nostalgic Counter)。カウンタは本番 URL に紐づくため、
// 本番ホスト名でだけ increment する (dev / localhost で水増ししない)。
export const COUNTER_ID = 'yatagarrage-1565d26c'
export const COUNTER_HOSTNAME = 'yatagarrage.llll-ll.com'
export const COUNTER_API_ORIGIN = 'https://api.nostalgic.llll-ll.com'
export const VISIT_COUNTER_URL = `${COUNTER_API_ORIGIN}/visit?action=increment&id=${COUNTER_ID}&format=text`

export function shouldCount(hostname: string): boolean {
  return hostname === COUNTER_HOSTNAME
}

/**
 * 訪問カウンタを 1 増やし、桁区切りの文字列を返す。
 * 取得失敗・非数字のときは null (カウンタは任意機能なので何も出さない)。
 */
export async function fetchVisitCount(fetchFn: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetchFn(VISIT_COUNTER_URL, { cache: 'no-store' })
    if (!response.ok) return null
    const count = (await response.text()).trim()
    if (!/^\d+$/.test(count)) return null
    return Number(count).toLocaleString()
  } catch {
    return null
  }
}

/** #visit-counter に件数を出す。対象外ホスト・失敗時は hidden のまま。 */
export async function showVisitCounter(
  doc: Document = document,
  hostname: string = location.hostname
): Promise<void> {
  if (!shouldCount(hostname)) return
  const count = await fetchVisitCount()
  if (count === null) return
  const countEl = doc.getElementById('visit-count')
  const wrapper = doc.getElementById('visit-counter')
  if (!countEl || !wrapper) return
  countEl.textContent = count
  wrapper.hidden = false
}
