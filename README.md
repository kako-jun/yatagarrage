# Yatagarrage: Hanabi Sparkout

[![License: All rights reserved](https://img.shields.io/badge/License-All%20rights%20reserved-lightgrey.svg)](LICENSE)

<p>
  <a href="https://nostalgic.llll-ll.com"><img src="https://api.nostalgic.llll-ll.com/visit?action=increment&id=github-d5030226&format=image&theme=github" alt="Visitors" align="middle"></a>
  <a href="https://nostalgic.llll-ll.com/yokoso"><img src="https://api.nostalgic.llll-ll.com/yokoso?action=get&id=github-d5030226&format=image" alt="Welcome" align="middle"></a>
</p>

花火大会の上空を飛ぶ八咫烏を、安全なエリアへ誘導して花火弾幕をしのぐブラウザゲーム。画面を 3×3 の 9 エリアに分け、実際の弾の分布から危険なエリアを赤く予告する (FF14 風 AoE)。

## プレイ

ブラウザで直接プレイできます (インストール不要)。
PWA 対応のため、対応ブラウザではホーム画面などにアプリとしてインストールもできます。
[ゲームをプレイする](https://yatagarrage.llll-ll.com)

## 特徴

- 9 エリア + AoE 予告: 危険度は実際の弾の位置・数・接近から算出し、閾値を超えたエリアを赤く予告
- 35 種類の弾幕パターン (円形・螺旋・波状・ホーミング・重力場応用 ほか)
- 弾道を曲げる 3 つの周回重力源 (重力源のマーカー表示はデバッグモードのみ)
- 弾は花火風の描画で、濃いコアは判定相当として見せる大きさ (見た目より小さい)。被弾は弾との接触ではなくエリア滞留方式で決まる
- 生成した写実航空写真プレートの背景 (回転・ドット化) と L 字ニュース画面の演出
- カラス・敵・敵弾に残像エフェクト
- PC・スマホ両対応

## 操作方法

| デバイス           | 安全エリアの選択                                                                    |
| ------------------ | ----------------------------------------------------------------------------------- |
| PC                 | テンキー / 数字キー 1〜9 (配置はテンキー準拠: 上段 7 8 9 / 中段 4 5 6 / 下段 1 2 3) |
| スマホ・タブレット | 移動先のエリアをタップ                                                              |

タイトル画面では Enter (テンキーの Enter も可) / Space またはクリック・タップで開始し、ゲームオーバー画面では Enter (テンキーの Enter も可) / Space またはクリック・タップでリトライできる。

自機の射撃はない。選んだエリアへカラスが自動で移動する (経路は移動中も現在の弾に合わせて組み直され、弾が迫れば進路を横へずらして縫うように進む + エリア内マイクロ回避)。エリアを選ぶと、タップでもテンキーでも、選択したエリアの面と枠が一瞬光って知らせる。赤いエリアに 1 秒居続けると被弾する。

## システム要件

モダンなウェブブラウザ (Chrome / Firefox / Safari / Edge) + JavaScript 有効。

## 表示サイズ

論理解像度は横向き 800×600 / 縦向き 450×800 (#28 のレイアウト方式: 縦向きでは L 字フレーム自体を縦向きに組み替え、残りの領域を 3×3 に分割する)。canvas は CSS で拡大せず、`src/main.ts` の `renderer.resize()` と `stage.scale` で viewport に収まる実 canvas サイズへ合わせる。

## フッター（訪問カウンタ・バージョン）

ページ最下部の細い帯（canvas の外、`index.html` の `.footer-meta`）に、左に訪問数（`N views`）、右に日本時間のビルド日 `vYYYY-MM-DD` を控えめ（12px・opacity .6・tabular-nums）に表示します。表示するのは**タイトル画面だけ**です（#41）。game / gameover / debug の各シーンでは帯自体を隠します（`src/lib/footer-meta.ts` の `shouldShowFooterMeta` / `syncFooterMeta` が、`SceneManager.onSceneChange` 経由でシーンに応じて帯の `hidden` を切り替える。配線は `src/main.ts`）。タイトル画面では canvas はこの帯を除いた領域にアスペクト比を保って収まるため、ゲーム画面・タッチ入力とは重なりません。帯が隠れている間はその分だけ canvas の利用可能領域が広がり、canvas は帯を除かない領域に収まります（従来の「canvas は帯を除いた領域に収まる」という説明が当てはまるのはタイトル画面だけになりました）。

- 訪問カウンタ: Nostalgic Counter（ID `yatagarrage-1565d26c`、URL `https://yatagarrage.llll-ll.com`）。ページ読込ごとに `https://api.nostalgic.llll-ll.com/visit?action=increment&id=yatagarrage-1565d26c&format=text` を呼ぶ。取得失敗・非数字なら表示しない。本番ホスト名 `yatagarrage.llll-ll.com` でだけ数える（dev / localhost では呼ばない）。ID とホスト名は `src/lib/visit-counter.ts` に集約。カウントの意味論は #41 でも不変で、呼び出しはページ読込時の 1 回だけ（タイトル画面に戻っても再カウントしない）。取得がタイトル以外のシーンで解決しても、帯が隠れているため画面には出ず、タイトル画面に戻ったときに表示される。
- バージョン: `vite.config.ts` の `define`（`__BUILD_DATE__`）でビルド時に決まる JST（UTC+9）の日付。手動更新は不要で、同日の複数ビルドは同じ表記。
- CSP / `_headers` は未使用のため connect-src の設定は不要（導入する場合は `https://api.nostalgic.llll-ll.com` を許可すること）。

## ドキュメント

技術ドキュメントは [CLAUDE.md](./CLAUDE.md) と [docs/](./docs/) を参照してください。

## コントリビュート

不具合の報告と、不具合を直す Pull Request を歓迎します。Pull Request を送った場合、kako-jun がその内容を利用・改変・再配布できることに同意したものとみなします。

## 作者

kako-jun — https://llll-ll.com / https://github.com/kako-jun

## ライセンス

Copyright (c) 2025 kako-jun. All rights reserved.

サードパーティの素材（コード、フォント、画像、データ）は、それぞれのライセンスに従います。
以前に別のライセンスで公開した版は、そのライセンスで引き続き利用できます。

PixiJS 8 (WebGL レンダラ) を使用しています。同梱フォントは SIL Open Font License 1.1 です（[OFL.txt](src/assets/fonts/OFL.txt)）。
