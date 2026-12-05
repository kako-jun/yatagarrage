# Architecture

## 全体像

PixiJS 8 の `Application` を 1 つ作り、`app.stage` 直下に `SceneManager.world` を置く。
シーン (Title / Game / GameOver / Debug) は全て `Container` で、`SceneManager` が `visible` を切り替えるだけ。
`app.ticker` は毎フレーム動き、`sceneManager.current` が `'game'` のとき `GameScene.update(ticker)`、`'debug'` のとき `DebugScene.update(ticker)` を呼ぶ。

```
Application
└── stage
    └── SceneManager.world
        ├── TitleScene      (visible 切替)
        ├── GameScene       (visible 切替)
        ├── GameOverScene   (visible 切替)
        └── DebugScene      (visible 切替、タイトル右下「Debug Mode」ボタンから遷移)
```

## 弾挙動の共通ロジック

`src/game/bulletBehaviors.ts` に `applyBulletBehaviors(bullet, ctx)` を集約。GameScene / DebugScene 両方から呼ばれる。`BulletFlags` (`homing / accelerating / decelerating / wave / converging / diverging / twoStage`) の挙動はここで一元管理されており、シーンごとの差は `BulletBehaviorContext` の以下フィールドで吸収:

- `homingTarget` — homing 弾が向かう座標 (GameScene = プレイヤー / DebugScene = 仮想プレイヤー)
- `convergePoint` — converging / diverging の参照点 (両方とも画面中央)
- `twoStageBehavior` — `'aim'` (GameScene / プレイヤー方向へ転換) または `'reverse'` (DebugScene / ベクトル反転)
- `twoStageTarget` — `'aim'` モードで使う `{ x, y, speed }`。`'reverse'` のときは不要

シーン遷移は `SceneManager.show(key)` 一本で完結。各シーンが自分の Pointer / Keyboard ハンドラを持つ。

## GameState 契約

`src/types/GameState.ts` の `GameState` は**プレーンなオブジェクト**。PixiJS の表示オブジェクト、DOM ノード、タイマー、関数、クラスインスタンスを入れない。

- `GameScene.initWithState(state)` でゲーム開始時の状態を渡せる (デバッグ・テスト・将来のロード機能のため)
- `update()` は `state` を読み書きするだけ。描画は `entityGraphics.clear() → fill()` で毎フレーム描き直す
- 敵・敵弾は `id` を持ち、`TrailLayer` での残像管理に使う (player は `TrailLayer` 上で id 0 として扱う)。自機弾は廃止されたため、現行のゲームプレイで発射されるのは敵弾のみ (`state.bullets` は型に残るのみで発射経路は無い)

## 描画方針

- ゲーム要素 (カラス・敵・弾・グリッド・UI) は `PIXI.Graphics` のプリミティブ (triangle, rect, circle) で毎フレーム描く。例外は背景で、`AerialBackground` が生成した写実航空写真プレート (正方形) と靄を `Sprite` / テクスチャで扱い、プレートはオフスクリーン Canvas 経由でドット化してから表示する
- 残像 (`Trail`) は単一 `Graphics` に全 ID の点をまとめて描画
- 重力源 (`GravityField`) はそれぞれ独立した `Graphics` (周回しながら描画位置を更新)。ただしマーカー (重力源のたま) の表示は DebugScene のみで、GameScene は `showMarkers: false` を渡す (重力の効果自体は通常ゲームでも効く)
- UI 帯 (左の縦帯 + 下の横帯) は 1 度だけ `Graphics` で描いて配置

オブジェクトプールは持たず、配列 `filter()` で寿命管理。35 種類の弾幕でも数百〜千個程度なので軽量。

## 被弾判定 (9 エリア AoE)

現行の被弾判定は弾との直接接触ではなく、エリア単位の滞留で決まる (#25 で「赤セル確定時の所在」モデルに統一)。`GameScene.updateDanger()` が毎フレーム `src/game/danger.ts` の `computeAreaDanger(state.enemyBullets, state.enemies)` で各エリアの危険度 (実弾の位置・数・接近度 + 敵本体の寄与) を算出し、閾値 `DANGER_THRESHOLD` を超えたエリアを赤予告にする。プレイヤーの居るエリアが赤のまま `RED_GRACE_MS` (1000 ms) 経過すると被弾 (`player.alive = false`)。これが被弾の唯一の入口で、弾とカラスのスプライトの接触では絶対に被弾しない。滞留タイマーの基準は「エリアが赤くなった時刻」であってプレイヤーの入場時刻ではない (notes の仕様文「赤くなったエリアに 1 秒後もいると被弾」に一致する仕様として維持する)。ただしタイマーのエポックは「安全→赤」の遷移で開始する (#27): エリアが一旦安全になってから再び赤くなったら (再赤化)、猶予は再赤化フレームから仕切り直しになり、初回赤化の時計は安全区間を跨いで生き残らない (着座中のエリアが再赤化した場合も再赤化フレームから猶予が始まる)。エリア間移動中 (トランジット、`state.path` が残っている間) は `updateDangerTracking` に `inTransit` が渡り、被弾判定・`redSince` の蓄積・赤エピソードの進行は凍結する: 経路が赤セルや弾を横切っても被弾せず、通過したセルに滞留時間も残らない。ただし凍結中も「安全の観測」だけは反映され、そのフレームで危険でないエリアの `redSince` は null になってエポックが破棄されるため、トランジット中に一旦安全化→再赤化したエリアへ着地した場合は猶予が着地フレームから full に始まる。危険なままのエリアのタイムスタンプは凍結したまま保持される。判定はプレイヤーが目標エリアに落ち着いたフレームからそのエリアに基づいて再開し、再開時点で既に現在のエポックが始まってから `RED_GRACE_MS` を過ぎているエリアに落ち着いた場合はそのフレームで被弾しうる (従来の時刻基準の帰結)。逆にトランジット中に新しく赤くなったエリアは `redSince` がまだ null のため、落ち着いたフレームから猶予が始まる。無敵期間 (`state.invincibleUntilMs`) の間は滞留タイマー自体を進めない (無敵中もタイマーが進んで無敵明けに即被弾する、ということはない)。無敵が明けてから `RED_GRACE_MS` の猶予が始まる。なお `updateDangerTracking` は被弾後も `redSince` を消さないため、エリアが赤い間は `playerHit` を返し続けるが、GameScene 側は被弾で gameOver になり以後の更新が遮断される。ゲーム開始時は中央エリア (index 4) の中心 (430, 280) から開始し、初期選択エリアも中央に一致する。

被弾確定の瞬間の演出 (#25 ポイント6、`src/game/hitPresentation.ts`): 判定が立つ瞬間にカラスがどの弾にも触れていない絵だとゲームオーバーが理不尽に見えるため、赤グレースの終盤 (締切の `HIT_DART_LEAD_MS` = 350 ms 前) から、締切時点で所在セル内に来る弾の予測位置へカラスが加速するダート (ease-in 二次曲線) で自然に動き出し、締切ちょうどで目標 (締切時点の予測位置) へ到達し、接触が絵として成立する (予測は直線近似のため、ホーミング等で締切までに速度が変わる弾では実位置とわずかにずれうる。演出上の近似で判定には影響しない)。**瞬間移動・位置の不連続は一切ない** (位置は開始位置・目標・時刻だけから決まる連続関数 `hitDartPosition`)。演出は判定に乗るだけで、`playerHit` のタイミング・結果は演出の有無で変わらない。ダート目標は所在セルの内側 (16 px 内寄せ) にクランプされ、軌跡全体がセル内に収まるため、演出が論理的な所在セルを変えることもない。フォールバック: 締切時点でセル内に来る弾が無い場合は最寄り弾の予測位置の方向へセル内クランプで向かい (mode `clamped`)、画面上に弾が 1 発も無い場合はカラスは動かず (mode `burst`)、どちらの場合も被弾の瞬間にカラスの位置で小さな花火のパフ (`FizzleEffectLayer`) を出して接触の絵を補う。計画・目標選択・開始タイミングは純粋関数 `planHitDart` に切り出してある。

被弾後シネマティック (#25 ポイント6拡張): `playerHit` が初めて立ったフレームで、即時ゲームオーバーをやめ、約 5 秒 (`HIT_CINEMATIC_DURATION_MS`) の演出に入る。時系列: (1) 接触の瞬間に被弾音 (下記)、(2) その瞬間からゲーム内時間はスローモーション (倍率 `HIT_CINEMATIC_SLOWMO_FACTOR` = 0.12) になり、(3) カメラが接触点へ ease-out 四次でズーム (最大 `HIT_CINEMATIC_ZOOM_MAX` = 2.6 倍、最初に一気に寄って減速して収まる) して「どう当たったか」を見せ、(4) 5 秒経過後にゲームオーバー画面へ進む。ズームは背景+プレイ層を包む `worldLayer` への変換として適用し、UI 層には適用しない。判定は全て確定済みで、シネマティックは判定後の演出専用である。スキップ: 最初の `HIT_CINEMATIC_SKIP_MIN_MS` = 1000 ms は接触・音・ズームの入りを必ず見せ、それを過ぎたら任意入力 (タップ/キー) で即座にゲームオーバー画面へ進める (最も煩くない選択として採用)。被弾音は既存の音声の仕組みが無かったため、`src/game/hitSound.ts` が WebAudio 合成 (ノイズバースト + 鋸波のピッチドロップ、約 450 ms、アセットなし) で鳴らす。鳴らせない環境では無音になるだけで進行に影響しない。カメラ変換は純粋関数 `hitCinematicCamera` / `hitCinematicZoom` に切り出してある。`hitCinematicCamera` の寄せ先 (viewCenter / viewSize) は「実際に見えている窓」であり、横向きでは画面全体、縦向きではビューポートカメラの可視矩形 (`viewportCamera.cinematicViewFromViewport` が `setViewportCamera` で受けた可視窓から導出する) を渡す。ただし `main.ts` の ticker は `GameScene.update()` を先に実行し `setViewportCamera` はその後に呼ぶため、シネマティックが実際に使うのは前フレームに受け取った窓である (被弾後はカメラ目標が静止しパンが収束するため、この 1 フレーム遅れに実害はない)。ズームはステージ変換の内側で合成されるため、画面全体基準で寄せると縦向きでは合成後に接触点が可視窓の外/端へ押し出される (左列・右列の端エリア被弾で実証された不具合)。可視窓基準にすることで、左列・右列・中央いずれの被弾でも落ち着いた拡大図でカラスと当たった弾が可視範囲内に収まる。クランプも可視窓基準 (拡大したワールド全体が窓を覆い続ける範囲) で、横向きでは従来の範囲と数値的に完全一致する。シネマティック中 (および被弾確定後) はカラスの論理位置・速度を凍結する (純粋関数 `hitPresentation.isPlayerFrozen` でゲーティングし、`GameScene.updatePlayerMovement` は冒頭で打ち切る): 経路が空のままマイクロ回避が働くとカラスが接触点 (ズームの focus) から離れてしまい、縦向きではビューポートカメラの追従基準 (player.x) もずれるため。弾・敵・背景はスローモーションで動き続ける。同じゲーティングで生存スコアの加算も判定確定後に止める (`survivalScoreAccrues`)。シネマティックの進行判定 (経過加算と終了/スキップ判定) とゲーム内時間への換算も純粋関数 `advanceHitCinematic` / `cinematicGameDeltaMs` に切り出してある。

`src/game/bulletVisual.ts` の `bulletHitboxRadius(size)` = `size * 0.55` は弾の「見た目のコア半径」で、花火風描画の濃いコアを判定相当の大きさとして見せるための描画専用の値。実際の被弾判定は上記のエリア滞留方式のみで、`bullet.radius` は判定には使われない。

`src/game/collision.ts` の `overlapsCircle` (円距離、sum of radii 境界 inclusive) はユーティリティとして残っているが、現行の GameScene の被弾判定には使われていない。同ファイルの `clamp` はプレイヤー位置のプレイエリア内固定に使う。

## 安全エリア保証 (詰み防止)

危険度は実弾から算出されるため、弾幕が重なると 9 エリア全部が同時に赤くなり、どこへ逃げても被弾する「詰み」が起こりうる (実測: 対策なしでは開始 7〜9 秒で頻発)。少なくとも 1 エリアは常に安全に残すことを、`src/game/spawnGuard.ts` の `SpawnGuard` がスポーン側で担保する。危険度の算出・表示自体には一切手を入れない (実在する弾からのみ算出される)。

- **スポーン時ガード** (`wouldBlanketAllAreas`): 敵弾のスポーン (唯一の経路 `GameScene.spawnEnemyBullet`、遅延スポーンも含む) のたびに、候補弾を加えた状態で今後 3000 ms の弾道を先読みし (重力・弾ビヘイビア・敵の落下を本物と同じ規則で進める。ただし「同じ規則」は 60fps 固定刻みで進めた場合に限る。下記「先読みの前提」参照)、全 9 エリア同時危険になる瞬間があるならその弾はスポーンしない。判定閾値には安全マージン `SPAWN_GUARD_MARGIN` = 1.65 を引いて使う (先読みと実軌道のずれ対策)
- **敵スポーン位置の統制** (`enemySpawnOk`): 敵本体だけの危険度寄与が重なると弾では救えなくなるため、敵のスポーン位置は「敵だけの寄与が上限 `ENEMY_ONLY_DANGER_LIMIT` = 1.85 以上になるエリアが出ない」位置に限る (最大 8 回引き直し、全て不可ならその回のスポーンを見送る)。敵の落下は等速直線なのでこの予測は正確
- **不発フィードバック** (`src/game/fizzleEffect.ts`): セーフティネットが弾を不発として消すとき、無言で消えると描画バグに見えるため、`GameScene.applyFizzle()` が実際に除去した弾について、その位置にその弾の色で小さく短い火花のパフ (微粒子 5 個 + 縮む小さい輪、寿命 300 ms) を出す。描画専用で、危険度計算・スポーン判定・`planFizzle` の判定には一切影響しない。同時表示数には上限 24 を設け、超過分は描画だけを落とす。スポーン時ガードに拒否された候補弾は `applyFizzle` を通らないため、このフィードバックは出ない (不発とスポーン拒否は別物)。
- **セーフティネット** (`planFizzle`): スポーン時ガードをすり抜けて「既存弾だけで詰みが確定する」状態が迫った場合のみ (重力スリングショット等で 0.5 秒超の先読みがずれるケース)、`GameScene.updateSafetyNet()` が予測し、最も安全なエリアへ寄与している弾を「不発」として消す。実在する弾が減るので危険度表示は正直なまま。二段構成: 長期 (50 ms 間隔で 1200 ms 先まで) と短期 (毎フレーム 50 ms 先まで。数フレーム先なら予測がほぼ正確で、閾値ちょうどで 1 フレームだけ発生する詰みのフリッカーを完成直前に捉える)。なお `planFizzle` はステップ 0 (現状そのもの) を評価せず 1 ステップ先から見るため、「現時点ですでに全 9 エリアが危険」な状態自体は検出できない (1 フレーム分の死角。テスト PF-11 で特性化済み)。実害が小さい理由: ステップ 1 の判定はマージン `FIZZLE_MARGIN` 込みで行われるため詰みの完成前に発動でき、そもそも被弾には赤エリアへの `RED_GRACE_MS` (1000 ms) の滞留が必要で、検出が 1 フレーム遅れても猶予は十分に残る

先読みの刻みは 60fps の 1 フレームに合わせる。`bulletBehaviors` の旋回が「1 呼び出しあたり」の角度で設計されているためで、刻みを変えると予測軌道が実軌道からずれる。

### 先読みの前提 (固定 60fps 刻みと実フレームレートのずれ)

先読みは固定刻み (60fps) を前提にするが、実際の `GameScene.update` は `ticker.deltaMS` の可変刻みで進む。120Hz 端末では 1 秒あたりの実フレーム数が約 2 倍になるため、「1 呼び出しあたりの角度」で旋回する homing / wave / converging 弾は、実軌道の方が 1 秒あたり約 2 倍多く旋回し、予測軌道と系統的にずれうる。現状の緩和策は、判定マージン 1.65 (`SPAWN_GUARD_MARGIN` / `FIZZLE_MARGIN`) でずれを吸収することと、毎フレーム実行する短期セーフティネット (50 ms 先まで) が最終防衛線として完成直前の詰みを捉えることの 2 点。120Hz 実機での再検証は未実施であり、フォローアップ事項とする。

### ガードのコスト (未検証のリスク)

先読みは安くない。`wouldBlanketAllAreas` は候補弾 1 発ごとに 180 ステップ (3000 ms ÷ 60fps 刻み) の全シミュレーションを回し、`createSimulation` は呼び出しごとに新しい `GravityField` (Pixi `Graphics` を含む) を確保する。`planFizzle` は長期判定 1 回で最大 4 ラウンド × 72 ステップ (1200 ms 分) を回し、これが 50 ms 間隔で走るうえ、短期判定 (3 ステップ) が毎フレーム走る。実測では、負荷の高い共有 VM 上でガード 1 回あたり 16〜40 ms かかった。飽和シナリオとして、複数の敵が同じティックに 20 発リング等を一斉発射すると、候補ごとに直列の先読みが数十回走って 1 フレームに集中し、フレーム落ちを招きうる。モバイル実機でのフレーム影響は未検証であり、実機確認が必要。

## 弾幕パターン

`src/game/patterns/` ディレクトリ構成:

- `types.ts` — `PatternContext`, `SpawnBulletInput`, `Pattern` 型
- `helpers.ts` — `angleTo`, `baseAngle`, `fan`, `ring`, `spiral`, `rotating`
- `definitions.ts` — `PATTERNS: readonly Pattern[]` (35 件の `{ id, label, fire }`)
- `index.ts` — `firePattern(id, ctx)` dispatcher + `PATTERN_COUNT` + `PATTERN_DESCRIPTIONS`

各 `Pattern.fire(ctx)` は `ctx.spawn({ x, y, vx, vy, ... })` を呼ぶ純関数的な実装。
レジストリを Array で持つことで、テストから直接 `PATTERNS.find(p => p.id === N).fire(ctx)` を呼べる。

挙動フラグ (`BulletFlags`):

| flag | 効果 |
|---|---|
| `homing` | 一定時間後にプレイヤーへ徐々に旋回 |
| `accelerating` | 速度を毎フレーム加算 |
| `decelerating` | 速度を毎フレーム減衰 |
| `wave` | 進行角度をサイン波で揺らす |
| `converging` | 画面中央へ徐々に旋回 |
| `diverging` | 画面中央から離れる方向へ徐々に旋回 |
| `twoStage` | 一定時間後にプレイヤー方向へ方向転換 |

これらは `applyBulletBehaviors()` が毎フレーム適用する。

## 時間差弾幕

パターン #20 (時間差) / #27 (バースト) / #28 (ストリーム) は `setTimeout` を使わず、`state.elapsedMs` 基準の予約キュー (`scheduled`) に積む。`processScheduled()` が毎フレーム到来分を実行する。シーン遷移してもタイマー暴発しない。

## 入力

入力は「安全エリアの選択」だけに一本化されている。自機の自由移動と射撃はない。

- **キーボード**: `GameScene` 自身が `window` の `keydown` を聞き、`src/game/areas.ts` の `areaIndexFromKeyCode(code)` で `Digit1`〜`Digit9` / `Numpad1`〜`Numpad9` をエリア表示番号 (テンキー配置) として解釈して `selectArea(index)` を呼ぶ。`Input.attachKeyboard()` (矢印 + Space) は現行の GameScene では使われていない
- **Pointer**: `src/game/Input.ts` の `Input.attachPointer(target, ...)` + `input.onAction(...)` を使う。`Input` 内部ではタップ位置が外周かどうかで action の `type` (`move` / `shoot`) を分けるが、GameScene は `type` を区別せず、タップ座標を `areaFromPoint(action.x, action.y)` でエリアに変換して `selectArea(...)` する。座標は必ず `event.getLocalPosition(target)` でゲーム座標 (800×600) に変換してから使う。`event.global` はレンダラの画面座標 (表示ピクセル) であり、`main.ts` がステージを表示サイズに合わせてスケールしているため、そのまま使うと 800×600 以外の画面でタップしたエリアと違うエリアが選ばれる (Issue #16 で修正)

選択されたエリアへはカラスが自動移動する。経路は `areaControl.planPath` が返す目的地中心への直行のみ (#25 ポイント8): 旧実装の L 字経路・中央セル経由候補と移動中の再計画 (`replanTransit` の GameScene 配線) は、斜め移動で直角に迂回する原因であり、移動中無敵のモデルでは安全上の意味も無いため除去した (`replanTransit` / `routeClearance` / `scoreRoute` の純粋関数自体は areaControl に残置し、テストで特性を固定している)。移動中は `areaControl.pickTransitOffset` が、弾が迫ったとき (現在位置・追跡点のクリアランス 96 px 未満) に追跡点へ各軸 ±56 px 以内の横オフセットを付け (評価は現在位置と追跡点の両方、前回オフセットへのヒステリシス付き)、カラスが弾の間を縫うように進む。加えて `areaControl.transitWeaveOffset` が進行方向と直交する正弦波の横揺れ (振幅 18 px・周期 460 ms、ウェイポイント 140 px 手前からフェード) を追跡点へ常時加え、経路が鳥らしく蛇行する (#25)。移動中は被弾判定自体が無いため、この蛇行が弾へ近づいても実リスクは生まれない。移動速度は変えないため到達タイミングへの影響は数 % 以内に収まる。静止中もカラスは `areaControl.hoverSwayOffset` (X ±3 px / Y ±2.5 px) でわずかに揺らぐが、これは `drawCrow` の描画位置にだけ適用され、論理位置とエリア判定には影響しない。到着後はエリア内マイクロ回避に移る (`GameScene.selectArea` / `planPath` / `updatePlayerMovement`)。

選択フィードバックはタップした点ではなく選択したエリアに出す: `selectArea` が選択エリアの面と枠を 500 ms かけてフェードするフラッシュを立てるため、タップでもテンキーでも同じ見え方になる。

Pointer のタッチ対象は `GameScene` 自身 (`eventMode='static'` + 全画面 `hitArea`)。シーンを切り替えると Container の `visible=false` で自然に非アクティブ。

## 縦向きビューポートカメラ (#25 ポイント9)

横向き (画面アスペクト >= 800:600) は従来の fit-inside のみで、挙動は従来と完全同一。縦向きでは `src/game/viewportCamera.ts` の純粋関数で導くステージ変換を使う: 高さ基準フィット (scale = 画面高 / 600) + 横クロップとし、カメラ中心はカラスの x へ時定数 `CAMERA_PAN_TAU_MS` = 180 ms の指数減衰で滑らかに追従する (ジャンプなし)。全 9 セルはカメラの移動に伴って順に画面内へ入るため到達可能で、カラスとその周辺の危険は常に画面内にある。変換の適用は `main.ts` の ticker が行い、モード切替時のみ renderer をリサイズする (毎フレームの再描画・リサイズはしない)。ニュース UI は `GameScene.setViewportCamera` で可視領域へ寄せ、L 字フレームと上部スーパーがクロップ下でも画面内に残る。字幕帯は中心が変わった時点で即座に引き直し (幾何は純粋関数 `newsCaption.captionBandRect`)、右上の LIVE バッジはワールド右端ではなく可視領域の右端基準で置くため、横クロップでも画面内に残る。UI 層の原点は可視領域の左端 (ワールド座標) へ寄るため、スーパー・字幕帯の中心は UI 層のローカル座標 (原点 = 可視左端) で渡す: `main.ts` が `viewportCamera.uiLocalCenterX` でワールド中心から変換し、全カメラ位置でローカル中心は可視幅 / 2 に一致する (ワールド中心をそのまま渡すと左端分だけ二重にオフセットされる)。座標変換の単一出所: 描画もタップも PixiJS のステージ変換ただ 1 つから導出され、タップは `getLocalPosition` が同じ変換を逆算するため、パンしてもタップマッピングはズレない。被弾シネマティックのズーム (`worldLayer`、ワールド内側の変換) とは別レイヤーで、優先関係は「外側 = ビューポートカメラ (可視領域の決定)、内側 = シネマティックズーム (接触点の拡大)」。両層は協調させる: シネマティック側は画面全体ではなく外側カメラの可視窓 (`cinematicViewFromViewport` が導出する中心・大きさ) を寄せ先として受け取り、その窓の中心へ接触点を寄せるため、外側カメラが追従の途中でも、クランプが効かない範囲では合成後の接触点は可視窓の中心に来る (クランプが効く端 focus では中心からずれるが、可視窓の外へ出ることはない)。なお ticker の実行順序上、シネマティックが使う窓は前フレームに `setViewportCamera` で受け取ったものである (上記「被弾後シネマティック」参照)。シネマティック終了時は `worldLayer` を無変換へ戻すのと同時にゲームオーバー画面へ遷移するため、通常カメラへの復帰ジャンプは見えない。

## 重力場

`src/game/GravityField.ts`。中心から放射状に 3 つのソースが周回 (alpha / beta / gamma)。各ソースは `(strength / distSq) * dt` の加速度を弾の `vx/vy` に加算する。

## なぜ Phaser をやめたか

旧版は React + Phaser 3 の `MainScene.ts` モノリス (1660 行) で、Phaser の Group / Pool / Arcade Physics に密結合。PixiJS 化により:

- 状態をプレーンオブジェクトに切り出し、テスト・初期化注入が容易に
- 描画方針を「毎フレーム再描画」に統一して、Sprite / pool のライフサイクル管理から解放
- バンドルサイズ削減 (Phaser 1.2MB → PixiJS 288KB gzip 90KB)
