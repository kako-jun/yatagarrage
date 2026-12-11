# 統合テストハーネス (Issue #22)

GameScene の「配線」を守るための実ブラウザ統合テスト基盤。
GameScene はコンストラクタが実 Canvas を要する AerialBackground を生成するため
happy-dom (Vitest) ではインスタンス化できない。そこで本番ビルドを実ブラウザで
動かし、テストフック経由で内部状態を観測・駆動する。

## 実行

```bash
npm run test:integration              # ビルド → 配信 → Chrome 駆動 → 判定
node tools/integration/run.mjs --skip-build   # dist がある場合はビルド省略
```

- 前提: chrome-headless-shell のバイナリ。パスは環境変数 `CHROME_PATH` →
  既知パスの順で解決し、見つからなければその旨を出して失敗する
- 依存追加なし (素の Node + 組み込み WebSocket で CDP を叩く。
  先行事例: yatagarrage-visual-v11/taptest.mjs)
- vite dev サーバーは使わない。配信は `harness.mjs` の軽量静的サーバー
- 所要時間の目安: ビルド込みで数分 (この VM は遅い)。`--skip-build` 時は数十秒

## 仕組み

1. `npm run build` の成果物 `dist/` を静的配信する
2. headless Chrome を CDP で駆動し、`?integration-test=1` 付きで開く
3. そのときだけ `window.__yatagarrageTest` フックが生える
   (定義: `src/testing/integrationTestHook.ts`、生成: `GameScene.createTestHook()`、
   配線: `src/main.ts`)。クエリパラメータが無ければフックは存在せず、
   通常プレイの挙動は変わらない
4. `startGame()` でゲームを開始し、`pauseTicker()` で実 ticker を止め、
   以後は `stepFrames()` で固定 deltaMs のフレームを決定的に進める

## ケース構成

- `run.mjs`: ランナー本体。基盤の疎通確認 (スモーク 16 項目) の後に
  INT ケースを呼ぶ。スモークは回帰として保持し、改変しない
- `cases.mjs`: INT-01〜INT-35 + INT-N / INT-D / INT-S / INT-L /
  INT-G / INT-F のケース本実装。セーフティネットの順序・不発発動・トレイル
  除去・長期/短期ネットの射程・スポーン時ガード・launchShell の
  引き直し (rng 消費数の逆算) と、レイアウト切替 (#28) の状態保持・経路再計画・被弾演出進行中
  の切替と、被弾シネマティックの完全凍結 pair と凍結弾決定 (#32) と、
  開幕タイムラインのランダム化 (#33) の境界 (開始前に
  setRngSequence する必須順序と 1ms 刻みの遷移フレーム観測) と、
  打ち上げ玉の開花ライフサイクル (#37、INT-G) と、
  フッターメタ帯のシーン連動 (#41、INT-F: タイトルで表示 / game /
  gameover で hidden を DOM で直接観測し、debug 往復は実 UI の
  クリックで遷移して hidden → 再表示を観測) と、
  トランジット露出 (#43、INT-T: 中段の赤エリア上空を目的地の再選択で
  着座せず移動し続けると被弾すること、通常の 1 回の移動では被弾
  しないこと、新ゲームで露出開始時刻が持ち越されないこと、露出を
  蓄積した live state を initWithState へ通し直すと開始時刻が即
  null へ戻ること (INT-T4、スナップショットの transitDangerSince で
  直接観測する変異敏感な検証)) を、
  ページ再読込で隔離したセッション単位で検証する。ケース内のコメントに
  幾何の前提 (危険度寄与と先読みシミュレーション内の重力ドリフト) を
  残してある

## ケースの書き方 (GameDriver)

`harness.mjs` の `GameDriver` がケース実装者の窓口。生 CDP は触らない。

```js
const driver = new GameDriver(chrome.page)
await driver.open(server.baseUrl)   // フック付きで開く
await driver.start()                // 開始 + ticker 停止
let s = await driver.snapshot()     // 状態観測 (下記)
await driver.step(10)               // 10 フレーム進める (既定 1000/60 ms)
await driver.stepUntil(snap => snap.enemyBulletIds.length === 0, { description: '弾が消える' })
```

スナップショットの主な項目:

| 項目 | 意味 |
|---|---|
| `elapsedMs` / `steppedFrames` | ゲーム内経過時間 / step で進めた累計フレーム |
| `enemyBulletIds` | 実在する敵弾の id 一覧 |
| `dangerScores` | エリアごとの危険度 (本物の `updateDanger` の結果) |
| `trailIds` | 最後に add されてから remove/clear されていないエンティティ id 一覧 (点が全て減衰しきった後もキーは残る。自機は 0) |
| `fizzleSeeds` | 不発フィードバック表示中の弾 id 一覧 = 直近で不発になった弾 |
| `enemyCount` / `playerAlive` / `gameOver` / `selectedArea` | 敵数・生死・状態 |
| `enemyBulletPositions` | 敵弾の id と論理座標の一覧 (#32) |
| `hitCinematicFrozenBulletId` / `hitCinematicFrozenPhaseMs` / `hitCinematicElapsedRealMs` | シネマティックの凍結弾 id・凍結位相時刻・実時間経過 (#32) |
| `hitDartMode` / `trailPointCounts` | ダート計画の mode / エンティティごとのトレイル点数 (#32) |
| `transitDangerSince` | トランジット露出の開始時刻 (露出が無ければ null) (#43) |

シナリオ駆動:

| メソッド | 用途 |
|---|---|
| `injectBullet(spec)` | 本物のスポーン経路 (`spawnEnemyBullet`) で弾を出す。スポーン時ガードに拒否されると `null` |
| `injectBulletDirect(spec)` | ガードを通さず直接置く。**シナリオ構築専用** (詰み寸前のような、ガードがある限り作れない状態を作る)。検証対象のネット・危険度はこの後の `step` で本物を通る |
| `clearEnemyBullets()` | 実弾を全て除去 (トレイル含む)。シナリオ再構築用 |
| `setInvincible(true)` | 被弾でシナリオが中断しないようにする |
| `setRngSequence([...])` | スポーン抽選の乱数を数列で固定する (尽きたら最後の値を繰り返す) |
| `spawnEnemyNow()` | 本物の `launchShell` を 1 回呼ぶ。`{ spawned, rngCallsUsed }` を返す |
| `reinitWithCurrentState()` | 現在の live state そのものを本物の `initWithState` へ通し直す。復元 state のように途中状態を持ち込んだ state へのリセット検証用 (#43) |

打ち上げ試行回数の逆算: `rngCallsUsed = 1 (初速 vy0) + 試行回数
(候補 x の抽選) + (成功時 1: patternId)`。全試行失敗なら
`spawned = false` で消費は `1 + ENEMY_SPAWN_MAX_ATTEMPTS (8)` になる。
開花時の基準角は rng を消費しない (打ち上げ回数由来、
`shellBaseAngle`) ため、この逆算には現れない。

## 注意

- INT-G6 (長時間走行) の安全エリア確認は約 1.7 秒ごとの観測点
  (100 フレーム × 1000/60ms) でのみ行う。観測点の合間に一時的に
  全エリアが危険になっていても INT-G6 では検出できないため、
  「常時安全エリアが残る」ことの担保はスポーン時ガードと
  セーフティネットの単体テスト側が担い、INT-G6 は長時間走行で
  観測点ごとに安全エリアが残り続けることの確認に限る
- フック経由でもゲームルール (危険度計算・ガード判定・セーフティネット) は
  本物を通すこと。テストのためにロジックを迂回・複製しない
- `step` の前に必ず `start()` (ticker 停止) を済ませる。実 ticker と
  二重に進むと決定的でなくなる
- 不発の観測は「フレーム前後の `enemyBulletIds` の差分」と `fizzleSeeds` の
  両方で取れる。`fizzleSeeds` はフィードバック表示中 (300 ms) だけ残るので、
  不発が起きたフレームの直後に読むこと
- このディレクトリは Vitest の収集対象外 (対象は `src/**` の `*.test.ts`)。
  ESLint / Prettier の設定対象も `src/**/*.ts` 中心のため、ここの .mjs は
  対象外 (型検査 `tsc` の include も `src` のみ)
