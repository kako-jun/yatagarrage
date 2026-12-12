# Yatagarrage — 開発者向け index

PixiJS 8 + Vite + TypeScript で作るブラウザゲーム。
八咫烏 (カラス) が花火大会の上空を飛び、9 エリアの AoE 予告を読みながら安全エリアへ自動移動して花火 (敵) の弾幕をしのぐ。自機の射撃は無い。React / Phaser / Tailwind 等の依存は無し。

## ドキュメント

- [docs/architecture.md](./docs/architecture.md) — シーン構成・状態モデル・描画方針・設計判断
- [docs/danmaku-patterns.md](./docs/danmaku-patterns.md) — 35 種類の弾幕パターン一覧と追加方法
- [docs/game-balance.md](./docs/game-balance.md) — 速度・タイミング・無敵期間などのゲームバランス定数
- [docs/development.md](./docs/development.md) — セットアップ・コマンド・デプロイ手順
- [docs/todo.md](./docs/todo.md) — 既知の限界と残作業

## 技術スタック

- **PixiJS 8** — WebGL 描画 (Application + Container 階層)
- **Vite 6** — 開発サーバ + 本番ビルド
- **TypeScript 5** — strict
- **ESLint 9 / Prettier 3** — 品質管理
- **Vitest 2** — 864 件のユニットテスト (34 ファイル: `patterns/`, `GravityField`, `Input`, `GameState`, `GameScene`, `TitleScene`, `GameOverScene`, `SceneManager`, `areas`, `areaControl`, `danger`, `displayRouting`, `spawnGuard`, `bulletBehaviors`, `bulletVisual`, `fizzleEffect`, `collision`, `inkMeasure`, `layout`, `layoutPortrait`, `spawnGuardPortrait`, `hitPresentation`, `hitCinematicPortrait`, `hitSound`, `gravityPortrait`, `PixelFireworkLayer`, `Trail`, `newsCaption`, `fonts`, `lib/visit-counter`, `lib/footer-meta`, `lib/captionFont`, `lib/pwa`)

## ディレクトリ構成

```
src/
├── main.ts                 # PixiJS Application bootstrap + Scene wiring
├── constants/colors.ts     # カラーパレット
├── types/GameState.ts      # GameState 型 + createInitialGameState
├── lib/                    # visit-counter (訪問カウンタ) / footer-meta (フッター帯の表示切替、タイトル画面のみ) / captionFont (字幕用同梱フォントの先行読み込み)
├── scenes/                 # Title / Game / GameOver / Debug + SceneManager (onSceneChange 通知)
├── assets/                 # 生成した航空写真プレート等の画像素材 / fonts (字幕用同梱 Web フォント M PLUS Rounded 1c、SIL OFL 1.1)
└── game/                   # GravityField / Input / Trail / patterns/
                            # layout (レイアウト幾何: 向きごとの論理ビューとプレイエリア) / areas (9エリア幾何) / danger (危険度算出) / spawnGuard (安全エリア保証) / AerialBackground (背景プレート)
                            # bulletVisual (花火弾の描画) / fizzleEffect (不発フィードバック描画) / inkMeasure (スーパーのインク測定)
```

詳細は [docs/architecture.md](./docs/architecture.md) を参照。

## ライセンス

MIT License
