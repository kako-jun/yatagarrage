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

import { CAPTION_BAND_HORIZONTAL_PADDING_PX } from './newsCaption'

/** 表示先の 3 役割 */
export type DisplayTarget = 'telop' | 'ticker' | 'caption'

/**
 * 事象の振り分け先。字幕 (caption) は実況・解説の言葉専用であり、
 * 事象は字幕へ振り分けないため、DisplayTarget から caption を除いた
 * ものが振り分け先の型になる
 */
export type DisplayRoutingTarget = Exclude<DisplayTarget, 'caption'>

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
  | { target: Extract<DisplayRoutingTarget, 'telop'>; text: string; durationMs: number }
  | { target: Extract<DisplayRoutingTarget, 'ticker'>; text: string }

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
 * 字幕の書体 (#45 / #49): NHK の字幕放送に倣う丸ゴシック系。
 * 角ゴシック (テロップ) とは別系統にし、丸みで字幕らしさを出す。
 * 先頭の M PLUS Rounded 1c は Web フォントとして同梱しており
 * (src/assets/fonts/、読み込みは src/lib/captionFont.ts がシーン
 * 構築前に行う)、全 OS で同じ丸字が描かれる。同梱フォントが
 * 読めなかった場合に限り、端末の丸ゴシック→角ゴシックの順に
 * フォールバックする。
 */
export const CAPTION_FONT_FAMILY =
  "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Hiragino Maru Gothic Pro', " +
  "'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif"

/**
 * 字幕の文字サイズの上限 (px、#45)。従来の 19px では NHK の字幕より
 * 小さく見えたため、画面高 600 に対する比率で 26px (約 4.3%) へ拡大した。
 * テロップ (24px) とも異なる大きさにして役割の差を付ける。
 * 実際に使う大きさはレイアウトごとに captionFontSizePx が決める
 * (横向きではこの上限 26px、縦向きではビューに収まる大きさへ落とす)。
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

/**
 * 字幕の全角 1 字の送り幅の見積もり (em、#45 レビュー対応)。
 *
 * 全角文字の送り幅は通常 1em だが、端末フォントによっては 1em を
 * 超えることがある。収まる保証が「ちょうど 1em」という見積もりに
 * 依存しないよう、5% の安全マージンを乗せて 1.05em と見積もる。
 */
export const CAPTION_FULL_WIDTH_ADVANCE_EM = 1.05

/**
 * レイアウトごとの字幕の実効文字サイズ (px、純粋関数、#45 レビュー対応)。
 *
 * 字幕は全角文字主体で、1 字の送り幅は
 * CAPTION_FULL_WIDTH_ADVANCE_EM (1.05em、安全マージン込み) と見積もる。
 * 最も長い字幕文が「帯幅 (テキスト幅 + 左右余白) ごと」字幕中心の周りに
 * 収まる最大の大きさを返す:
 *
 * - 字幕はレイアウトの映像エリア中心 (centerX) を中心に置かれるため、
 *   使える幅はビュー幅そのものではなく、中心から近い方の端までの
 *   距離の 2 倍 (2 * min(centerX, viewWidth - centerX)) である。
 *   これを満たせば帯もテキストもビューの左右端からはみ出さない。
 * - 帯幅 = 最長文の字数 * サイズ * 1.05 +
 *   CAPTION_BAND_HORIZONTAL_PADDING_PX が使える幅以下になる最大の
 *   整数サイズを選び、上限 CAPTION_FONT_SIZE_PX (26) で頭打ちにする。
 *   横向き (800・中心 430) では ⌊(740 - 36) / (25 * 1.05)⌋ = 26 で
 *   上限の 26px がそのまま使え、縦向き (450・中心 242) では
 *   ⌊(416 - 36) / (25 * 1.05)⌋ = 14 で 14px になる。
 * - 退化した入力 (使える幅が余白以下など) でも Text に渡せるよう、
 *   戻り値は最低 1 に丸める。
 */
export function captionFontSizePx(viewWidth: number, centerX: number): number {
  const longestChars = Math.max(...CAPTION_LINES.map(line => line.text.length))
  const availableWidth = 2 * Math.min(centerX, viewWidth - centerX)
  const fit = Math.floor(
    (availableWidth - CAPTION_BAND_HORIZONTAL_PADDING_PX) /
      (longestChars * CAPTION_FULL_WIDTH_ADVANCE_EM),
  )
  return Math.max(1, Math.min(CAPTION_FONT_SIZE_PX, fit))
}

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

/**
 * ティッカー文字列の組み直し後もスクロール位置を連続させるための
 * 位相の付け替え (純粋関数、#45 レビュー対応)。
 *
 * スクロールオフセットは offset(経過) = (位相 + 経過スクロール量) %
 * 1 セット幅 で決まる。組み直しで 1 セット幅が変わると、同じ経過量でも
 * 剰余が跳んで表示位置が不連続になる。そこで組み直しの瞬間に
 * 「新しい幅でも同じオフセットになる位相」を保存し直す:
 * (位相' + 経過量) % 新幅 = 組み直し直前のオフセット % 新幅。
 * 旧幅が新しい幅より大きい場合、直前のオフセットは新幅で割った剰余に
 * 丸まる (1 セット内に同じ文字列は循環しているため、剰余が同じなら
 * 見た目の位置は同じになる)。
 *
 * - currentOffsetPx: 組み直し直前のオフセット (px、0 以上)
 * - elapsedScrollPx: これまでの経過スクロール量 (px、時刻 * 速度)
 * - newCopyWidthPx: 組み直し後の 1 セット幅 (px)。0 以下のときは
 *   循環できないため位相は 0 に戻す
 * 戻り値は [0, newCopyWidthPx) の範囲に収まる。
 */
export function tickerPhaseAfterRebuild(
  currentOffsetPx: number,
  elapsedScrollPx: number,
  newCopyWidthPx: number,
): number {
  if (!(newCopyWidthPx > 0)) return 0
  const phase = (currentOffsetPx - elapsedScrollPx) % newCopyWidthPx
  return phase < 0 ? phase + newCopyWidthPx : phase
}
