/**
 * 3 表示 (上部テロップ / 下部字幕 / L 字下端ティッカー) の役割分担 (#45)。
 *
 * 実在のニュース放送と同じく、3 つの表示はそれぞれ別の目的を持つ:
 *
 * - 上部テロップ (telop): ボス出現・攻撃レベルアップ級の「大きな事象」専用。
 *   字幕とは異なる見た目 (角ゴシック・白太字・黒縁取り・背景透過) で、
 *   事象が無い間は何も出さない。回数の多いボーナス告知はここへ出さない。
 * - 下部字幕 (caption): 実況・解説の「言葉」中心。NHK の字幕放送に倣い
 *   大きめの丸ゴシックで、黒帯の上に白文字 (話者が替われば黄色)。
 *   「神回避！」のようなテンプレ的感嘆の連呼はしない。
 * - L 字下端ティッカー (ticker): 神回避・長距離移動など回数の多い
 *   テンプレ的事象を、感嘆符なしの事実として淡々と左へ流す。
 *   会場情報などの定常項目と一緒に流れる。
 *
 * このファイルは表示先の振り分け (純粋関数) と、3 表示の不変の
 * 定義データ (字幕文・ティッカー定常項目・書体) を持つ。実行時状態
 * (直近のティッカー事象など) は持たない。
 */

/** 表示先の 3 役割 */
export type DisplayTarget = 'telop' | 'ticker' | 'caption'

/**
 * ゲーム内で起き、どこかの表示へ流れる事象。
 * 新しい事象を足すときは、まず「大きな事象か (telop)、回数の多い
 * テンプレ的事象か (ticker)、実況の言葉で語るべきか (caption)」を
 * 判断してからここへ追加すること。役割の重なりが #45 の問題だった。
 */
export type DisplayEvent =
  | { kind: 'crowAppeared' }
  | { kind: 'divineEscape'; bonus: number }
  | { kind: 'longMove'; bonus: number }

export type DisplayRouting =
  | { target: 'telop'; text: string; durationMs: number }
  | { target: 'ticker'; text: string }

/**
 * 事象 → 表示先の振り分け (純粋関数)。
 * telop は大きな事象のみ。ボーナス系は全て ticker へ事実として流す。
 */
export function routeDisplayEvent(event: DisplayEvent): DisplayRouting {
  switch (event.kind) {
    case 'crowAppeared':
      // ゲーム開始 = 八咫烏の出現という大きな事象。テロップで端的に記す
      return { target: 'telop', text: '八咫烏\n会場上空に出現', durationMs: 3500 }
    case 'divineEscape':
      return { target: 'ticker', text: `神回避 離脱ボーナス +${event.bonus}` }
    case 'longMove':
      return { target: 'ticker', text: `長距離移動 再配置ボーナス +${event.bonus}` }
  }
}

/**
 * テロップ・L 字枠の書体: 実在の放送テロップに倣う角ゴシック系。
 * 字幕とは意図的に別書体にして、見た目でも役割の違いが分かるようにする。
 */
export const TELOP_FONT_FAMILY =
  "'Hiragino Kaku Gothic ProN', 'Hiragino Sans', 'Noto Sans JP', sans-serif"

/**
 * 字幕の書体 (#45): NHK の字幕放送に倣う丸ゴシック系。
 * 角ゴシック (テロップ) とは別系統にし、丸みで字幕らしさを出す。
 * Web フォントは読み込まず、端末に在る丸ゴシックへ寄せる
 * (無ければ角ゴシックへフォールバックする)。
 */
export const CAPTION_FONT_FAMILY =
  "'Hiragino Maru Gothic ProN', 'Hiragino Maru Gothic Pro', 'M PLUS Rounded 1c', " +
  "'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif"

/**
 * 字幕の文字サイズ (px、#45)。従来の 19px では NHK の字幕より小さく
 * 見えたため、画面高 600 に対する比率で 26px (約 4.3%) へ拡大した。
 * テロップ (24px) とも異なる大きさにして役割の差を付ける。
 */
export const CAPTION_FONT_SIZE_PX = 26

/**
 * 実況・解説の発話 (音声字幕 / クローズドキャプション)。
 * テレビの字幕放送の流儀: 黒帯の上に白文字、話者が替わると黄色を使う。
 * speaker: 'play' = 実況 (白)、'kaisetsu' = 解説 (黄)。
 * 言葉中心に寄せ、ボーナスや事象の告知は入れない (それらは ticker /
 * telop の役割)。危険の告知 (どこが危険か) も文字では出さない。
 */
export const CAPTION_LINES = [
  { text: '八咫烏が花火の間隙を縫って飛行中です', speaker: 'play' },
  { text: '打ち上げの間隔が少しずつ短くなってまいりました', speaker: 'play' },
  { text: '大きな花火が開き、夜空を彩りました', speaker: 'play' },
  { text: '八咫烏の三本足は過去・現在・未来を掴むと言われます', speaker: 'kaisetsu' },
  { text: '打ち上げ玉は開花の瞬間に最も明るく輝きます', speaker: 'kaisetsu' },
] as const

/** L 字下帯ティッカーの定常項目: 会場情報の羅列 */
export const TICKER_ITEMS = [
  '会場 河川敷特設会場',
  '打ち上げ予定 1万発',
  '天候 晴れ',
  '気温 24度',
  '風速 北西の風 2メートル',
  '観客 約8万人',
  '交通 会場周辺は混雑',
  '主催 花火大会実行委員会',
] as const

export const TICKER_SEPARATOR = '　／　'

/** ティッカーに保持する直近の事象項目の上限。これを超えた古い事象は流れ終わる */
export const TICKER_EVENT_LIMIT = 3

/**
 * 事象項目を直近リストへ足した新しいリストを返す (純粋関数・不変)。
 * 新しい事象が先頭に来て、上限を超えた古いものから落ちる。
 */
export function pushTickerEvent(recent: readonly string[], text: string): string[] {
  return [text, ...recent].slice(0, TICKER_EVENT_LIMIT)
}

/**
 * ティッカー 1 セット分の項目列 (純粋関数)。
 * 直近の事象項目を先頭に置き、その後ろに定常項目が続く。
 */
export function buildTickerItems(recentEvents: readonly string[]): string[] {
  return [...recentEvents.slice(0, TICKER_EVENT_LIMIT), ...TICKER_ITEMS]
}

/** ティッカー 1 セット分の表示文字列 (末尾にも区切りを付けて循環させる) */
export function buildTickerSetText(recentEvents: readonly string[]): string {
  return buildTickerItems(recentEvents).join(TICKER_SEPARATOR) + TICKER_SEPARATOR
}
