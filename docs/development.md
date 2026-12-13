# 開発手順

## セットアップ

```bash
npm install
```

Node.js 22 以降推奨 (CI と揃える)。

## コマンド

| コマンド | 用途 |
|---|---|
| `npm run dev` | 開発サーバ起動 ([http://localhost:3000/yatagarrage/](http://localhost:3000/yatagarrage/)) |
| `npm run build` | `tsc` + `vite build` → `dist/` |
| `npm run preview` | 本番ビルドを 4173 ポートで配信 |
| `npm run typecheck` | TypeScript 型チェックのみ |
| `npm run lint` | ESLint |
| `npm run lint:fix` | ESLint 自動修正 |
| `npm run format` | Prettier フォーマット |
| `npm run format:check` | Prettier チェックのみ |
| `npm run test` | Vitest（ユニットテスト 694 件） |
| `npm run test:integration` | 統合テスト（実ブラウザ + テストフック、詳細は下記） |

## 統合テスト (実ブラウザ)

GameScene の配線 (セーフティネットの呼び出し順序、不発時のトレイル除去、
敵スポーンの再抽選など) は、GameScene が実 Canvas を要するため Vitest
(happy-dom) では検証できない。代わりに本番ビルドを headless Chrome で
実際に動かし、`?integration-test=1` のときだけ生えるテストフック
(`window.__yatagarrageTest`) 経由で内部状態を観測・駆動する (Issue #22)。

```bash
npm run test:integration   # ビルド → dist 配信 → Chrome 駆動 → 判定を一括実行
```

- 前提: chrome-headless-shell のバイナリ。パスは環境変数 `CHROME_PATH` →
  既知パスの順で解決し、見つからなければその旨を出して失敗する
- 依存追加なし (素の Node + CDP)。vite dev サーバーは使わず、`dist/` を
  ハーネス内の軽量静的サーバーで配信する
- 検査は全 89 項目: 基盤の疎通確認 (スモーク 16 項目) + セーフティネットの
  順序・不発発動・トレイル除去・長期/短期ネットの射程・スポーン時ガード・
  `launchShell` の打ち上げ位置の引き直しを検証する INT-01〜INT-15 と、レイアウト切替
  (#28) の状態保持・経路再計画・切替時の範囲外の敵の除去を検証する
  INT-16〜INT-19 と、被弾演出 (シネマティック / ダート) 進行中の切替で
  焦点・アンカー・目標が新幾何へ移ることを検証する INT-20〜INT-21 と、
  被弾シネマティックの完全凍結 pair・凍結弾決定 (intercept / clamped /
  plan なし)・スキップと通常終了・シネマティック中の切替・console
  エラー 0 件を検証する INT-22〜INT-33 (#32) と、シネマティック中の
  不発による凍結弾除去の防止とカラスのトレイル追加停止を検証する
  INT-34〜INT-35 (#32 レビュー指摘) と、
  開幕タイムラインのランダム化 (#33) の初回打ち上げ窓・導火時間
  (初速から決定論的に導かれる開花時刻) の
  境界 (1ms 刻み)・リスタート再抽選・安全マージンを検証する
  INT-N / INT-D / INT-S / INT-L と、打ち上げ玉の開花ライフサイクル・
  縦向きの開花帯・玉ごとに変わる開花基準角を検証する
  INT-G と、フッターメタ帯のシーン連動 (#41) の
  タイトルでの表示 / game・gameover・debug での hidden / デバッグ往復での
  再表示を検証する INT-F1〜INT-F4 (`tools/integration/cases.mjs`)
- 所要時間の目安: ビルド込みで約 1〜2 分。
  `node tools/integration/run.mjs --skip-build` でビルドを省略すると数十秒
- ハーネスの基盤 API とケースの書き方は `tools/integration/README.md` を参照

## 完了判定

CLAUDE.md (freeza) のルールに従い、Issue close 前に必ず:

1. `npm run typecheck` 通過
2. `npm run lint` 通過
3. `npm run build` 通過
4. **`npm run preview` + ブラウザでタイトル → ゲーム → ゲームオーバーまで実機確認**
5. ブラウザコンソールにエラーが出ていないこと

特に UI / ゲーム挙動は型と build だけでは検出できないので、実機確認を省略しない。

## PWA

姉妹アプリ esuna と同じ方式で PWA 化している (Issue #51)。

- マニフェスト: `public/manifest.webmanifest` (`display: standalone`、テーマ色 `#080010`)
- Service Worker: `public/sw.js`。network-first で、成功した GET レスポンスをキャッシュし、オフライン時はキャッシュ (なければ 503) を返す。インストール時に `/` とマニフェストをプリキャッシュする
- キャッシュ名は `yatagarrage-<ビルド日 (JST)>`。`npm run build` の最後に `dist/sw.js` の `__BUILD_DATE__` プレースホルダをその日の日付で置換する。無効化はビルド日単位であり、同じ JST 日付内の再デプロイではキャッシュ名が変わらないため旧キャッシュは破棄されない (オンライン時は network-first なので古いレスポンスが返ることはない)
- アイコン: マスターは 2 枚構成 (amanuma の PR #233 と同じ方式)。精細マスター `tools/pwa-icon-master.webp` から `public/pwa-icon-512.png` を、小サイズ用マスター `tools/pwa-icon-master-small.webp` から `public/pwa-icon-192.png` と専用の maskable `public/pwa-icon-maskable-512.png` (小サイズ用マスターを 77% に縮小し、小サイズ用マスター自身からサンプリングした夜空の紫の上に中央配置したもの。80% では烏の翼端が中心からキャンバス幅の 0.411 の距離に達し maskable の安全圏 r ≤ 0.40 をわずかに出るため、77% では最大 0.397 に収まる) を生成する。精細マスターは角丸アイコン風で四隅が白いため、スクリプトが隅につながった白を夜空の紫で flood fill してから縮小する。小サイズ用マスターはフルブリード (四隅まで夜空の紫) なので flood fill はせず、そのまま縮小する
- 小サイズ用マスターは画像生成で作った太く簡略な原画で、烏を画面いっぱいに大きくし、花火は太い光条のみに減らし、細かい火花は入れていない。精細な原画は小さいサイズでは細い光条と火花が潰れてノイズになるため (2026-12-13 ユーザー指摘、Issue #53)、サイズ帯ごとにマスターを分けた
- アイコンの再生成は `python3 tools/make-pwa-icons.py` (要 Python 3 + Pillow)
- 登録は `index.html` 末尾のインラインスクリプトで行う

なお Cloudflare Pages へのデプロイ自体はこの仕組みとは別作業。

## デプロイ

`vite.config.ts` の `base: '/yatagarrage/'` でサブパス配信を前提に設定済み。
GitHub Pages もしくは Cloudflare Pages で `dist/` を配信する。

想定 URL: `https://yatagarrage.llll-ll.com/` (`name-name` ランチャーの `worker/src/projects.ts` に登録済み)。

## ブラウザ検証メモ

- Chromium / Playwright で実機検証する場合、`?v=<n>` クエリで強制リロードできる (キャッシュ回避)
- 開始直後 2.5 秒は無敵。初回打ち上げは 2.0〜3.0 秒の窓で毎回変わる (#33) ため、無敵中に玉が打ち上がることもあるが正常
- 固定プレイヤーで死亡までの時間も、開幕の抽選 (初回打ち上げ時刻・初速から決まる導火時間) で毎回変わる
- `[gameover]` ログを仕込みたい場合は `src/scenes/GameScene.ts` の onGameOver 直前に `console.log` を入れる
