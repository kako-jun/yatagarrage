# 残作業 / 既知の限界

## デプロイ

- [ ] `yatagarrage.llll-ll.com` の Cloudflare Pages or GitHub Pages 配備
- [ ] `name-name` worker を `wrangler deploy` してランチャーに反映

## ゲーム機能

- [x] スマホ操作の再設計案 (9 エリア + FF14 風 AoE 予告) を実装 — テンキー 1〜9 / タップでエリア選択、カラスは弾を避ける経路で自動移動 (移動中も経路を継続再計画し、弾が迫れば追跡点を横へずらして回避) + エリア内マイクロ回避、危険度は実際の弾の位置・数・接近から算出 (`src/game/areas.ts` / `src/game/danger.ts`)、赤エリアに 1 秒滞留で被弾。自由移動 + 自機ショットは廃止 (弾幕パターン・重力場はそのまま再利用)
- [x] 演出: 生成した写実航空写真プレート (正方形) を使う背景 — ゆっくり 360° 回転 + 中心ドリフト、SFC 風ドット化 (背景専用ポスト処理) と半透明黒オーバーレイを重ね、疑似 3D 視点移動 (真上⇔斜め、背景レイヤーのみ) も併用、L 字ニュース枠 + 字幕 + テロップ (`src/game/AerialBackground.ts` / GameScene UI)
- [x] 旧 Phaser 版にあった Debug シーン (35 パターン個別発射 UI + 重力源 ON/OFF) を PixiJS で復元 — `src/scenes/DebugScene.ts`。タイトル右下「Debug Mode」から遷移
- [ ] Debug シーンに重力源強度スライダ追加 (旧版にはあったが未移植)
- [ ] BGM / 効果音 (`repos/private/notes/.agasteer/notes/dev/yatagarrage.md` に Udio プロンプト掲載)
- [ ] ステージシステム (現状は 1 ステージ永続スポーン)
- [ ] スコア永続化 (Nostalgic Counter or 専用ランキング)
- [ ] スマホ向けレスポンシブ (現状 800×600 固定)
- [x] フッターに訪問カウンタ (左) とビルド日 (右) — 詳細は README「フッター」。canvas は 24px のフッター帯を除いた領域に収める (高さ制約時は canvas が最大 24px 縮む)。現状 (#41 以降): フッター帯はタイトル画面でのみ表示し、game / gameover / debug では隠す。帯が隠れている間はその分だけ canvas の利用可能領域が広がるため、「帯を除いた領域に収める」が当てはまるのはタイトル画面だけ。訪問カウンタのカウント意味論 (ページ読込時に 1 回だけ数える) は不変

## 演出 / 世界観

- [ ] タイトル画面の墨絵風夜空 + 灰の羽根のハイバネ感
- [ ] ゲーム中の「夢の中」のような浮遊感 (BGM + 視覚)
- [ ] 名作弾幕シューを意識した派手な被弾エフェクト
- [ ] 最終面ボーカル曲

## 弾幕パターン拡張案

- パターン #34 (花弁状) は現状単純な放射、本物の花弁形状にしたい
- 「神回避」「サウザンクロウズ」モード (notes より) は別シーンとして実装余地あり

## コード品質

- [x] Vitest によるユニットテスト整備 — 306 件 green (`patterns/helpers`, `patterns/definitions`, `types/GameState`, `game/GravityField`, `game/Input`, `game/areas`, `game/areaControl`, `game/danger`, `game/spawnGuard`, `game/bulletBehaviors`, `game/bulletVisual`, `game/fizzleEffect`, `game/collision`, `game/inkMeasure`, `lib/visit-counter`)
- [x] `firePattern` の switch 分割 — `src/game/patterns/` に `types.ts` / `helpers.ts` / `definitions.ts` / `index.ts` で展開
- [ ] セーフティネット配線の統合テスト — `updateSafetyNet` を `updateDanger` より前に呼ぶ順序、`applyFizzle` のトレイル除去、`spawnEnemy` の再抽選配線はユニットテストで未カバー (GameScene は AerialBackground が実 Canvas を要するため happy-dom で生成不可)。Issue #22 で実ブラウザハーネス (本番ビルド + headless Chrome + CDP、`tools/integration/`、`npm run test:integration`) とテストフック (`?integration-test=1`) を整備し、上記配線 3 点を守る INT-01〜INT-15 のケース本実装まで完了 (`npm run test:integration` で 31/31 checks passed、スモーク 16 + INT 15)。残作業は PR 作成・マージのみ
- [ ] ゲームバランス定数を `src/constants/balance.ts` 等に集約
- [ ] `src/game/patterns/definitions.ts` の `Math.random` 6 箇所を注入可能な RNG に置換 — `Pattern.fire(ctx)` の API 変更を伴うため意図的に対象外とした。次回パターン側に触る際の宿題

## 参考

- 元構想: `repos/private/notes/.agasteer/notes/dev/yatagarrage.md`
- セッションログ: `repos/private/freeza/docs/operations/notes/20260516-session445-yatagarrage-pixijs-port.md`
