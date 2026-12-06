import type { SceneKey } from '../scenes/SceneManager'

/**
 * フッターメタ (訪問カウンタとビルド日バージョン) を出すシーンかどうか。
 * カウンタとバージョンはタイトル画面でだけ出ればいい (#41)。
 * シーン未選択 (null) の間も出さない。
 */
export function shouldShowFooterMeta(key: SceneKey | null): boolean {
  return key === 'title'
}

/**
 * 現在のシーンに合わせて <footer class="footer-meta"> の hidden を切り替える。
 * 切り替えるのはフッター帯そのものの hidden だけ (#visit-counter span 自身の
 * hidden はカウント取得の成否を表すもので、ここでは触らない)。帯が隠れて
 * いれば、プレイ中にカウント取得が解決して span の hidden が外れても
 * 画面には漏れない。
 */
export function syncFooterMeta(
  key: SceneKey | null,
  doc: Document = document
): void {
  const footer = doc.querySelector('.footer-meta')
  if (footer === null) return
  ;(footer as HTMLElement).hidden = !shouldShowFooterMeta(key)
}
