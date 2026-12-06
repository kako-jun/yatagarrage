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

### シーン変更通知とフッター連動 (#41)

`SceneManager.onSceneChange(listener)` はシーン変更の汎用通知で、登録解除関数を返す。通知は現在のキーが実際に変わったときだけ発火する (同じシーンへの再表示では購読側の状態も変わらないため発火しない)。`SceneManager` 自体は通知の使い道 (DOM・フッター等) を知らない、というのが設計判断で、表示切替の都合を各シーンへ `show` / `hide` として散らさない。

現在の購読は `main.ts` の 1 件だけ: `sceneManager.onSceneChange(key => syncFooterMeta(key))`。フッターメタ (訪問カウンタとビルド日バージョン、`index.html` の `.footer-meta` 帯) はタイトル画面でのみ表示する (#41)。判定と切替は `src/lib/footer-meta.ts` に切り出してある: `shouldShowFooterMeta(key)` は `'title'` のときだけ true (シーン未選択の `null` でも false)、`syncFooterMeta(key)` は帯そのものの `hidden` だけを切り替える。`#visit-counter` span 自身の `hidden` (カウント取得の成否を表す) には触らないため、プレイ中にカウント取得が解決して span の `hidden` が外れても、帯が隠れていれば画面には漏れず、タイトル画面に戻ったときに表示される。訪問カウンタのカウント自体はシーン遷移と無関係で、従来通り `main.ts` が起動時に `showVisitCounter()` を 1 回呼ぶだけ (意味論は #41 でも不変)。

## GameState 契約

`src/types/GameState.ts` の `GameState` は**プレーンなオブジェクト**。PixiJS の表示オブジェクト、DOM ノード、タイマー、関数、クラスインスタンスを入れない。

- `GameScene.initWithState(state)` でゲーム開始時の状態を渡せる (デバッグ・テスト・将来のロード機能のため)
- `update()` は `state` を読み書きするだけ。描画は Graphics を `clear() → fill()` で毎フレーム描き直す (カラス専用と花火・弾専用に分離。後者はドット化レイヤー経由。下記「描画方針」参照)
- 敵・敵弾は `id` を持ち、`TrailLayer` での残像管理に使う (player は `TrailLayer` 上で id 0 として扱う)。自機弾は廃止されたため、現行のゲームプレイで発射されるのは敵弾のみ (`state.bullets` は型に残るのみで発射経路は無い)

## 描画方針

- ゲーム要素 (カラス・敵・弾・グリッド・UI) は `PIXI.Graphics` のプリミティブ (triangle, rect, circle) で毎フレーム描く。例外は背景で、`AerialBackground` が生成した写実航空写真プレート (正方形) と靄を `Sprite` / テクスチャで扱い、プレートはオフスクリーン Canvas 経由でドット化してから表示する
- 花火・弾のドット化 (#32、`src/game/PixelFireworkLayer.ts`): 花火の殻とその爆発 (敵弾)、敵・敵弾のトレイル、不発の火花 (fizzle) は、背景と同じ粒度 (MOSAIC_K = 0.4、ドット 2.5 論理 px 四方) でドット化する。方式は、対象を 1 つの Container にまとめ、毎フレーム 1 回、低解像度 RenderTexture (論理ビュー寸法 × resolution 0.4 = 横向き 320×240 / 縦向き 180×320、scaleMode 'nearest') へ描いて Sprite で拡大表示するもので、背景のモザイク Canvas と実効粒度が一致する。コストは追加パス 1 回 (小さい RT への描画は通常描画の約 16% のフィルレート) + Sprite 1 枚で、RT はレイアウト切替時にだけ作り直す。レイヤーは `worldLayer` の内側にあるため、被弾シネマティックのズームにも背景と同じく追従する。対象外はカラス・プレイヤーのトレイル (どちらも鮮明なまま)、危険度パネル/グリッド、ニュース/UI、背景 (処理済み)。これに伴い描画順が変わり、カラスは弾より前面に描かれる (従来は同一 Graphics 内でカラス→敵→弾の順)。不発の火花 (fizzle) も同様で、従来は entityGraphics の後 (= 最前面) に描かれていたが、本 PR でドット化対象に含めた結果、カラス・プレイヤーのトレイルより背面になった。これもドット化対象に含めた意図的な帰結として受け入れる。「カラスを絶対に見失わない」設計を優先した結果であり、弾の位置・速度・パターン・危険度計算・当たり判定 (描画専用値 `size × 0.55` を含む) には一切影響しない。renderer 未接続時 (単体テスト等) は対象 Container を直接表示して劣化させる。DebugScene は対象外 (従来通り鮮明に描く)
- 残像 (`Trail`) は単一 `Graphics` に全 ID の点をまとめて描画するのが基本だが、GameScene ではプレイヤー (id 0) のトレイルだけを分離 Graphics (`TrailLayer` の splitId) へ描き、ドット化の対象から外す
- 重力源 (`GravityField`) はそれぞれ独立した `Graphics` (周回しながら描画位置を更新)。ただしマーカー (重力源のたま) の表示は DebugScene のみで、GameScene は `showMarkers: false` を渡す (重力の効果自体は通常ゲームでも効く)
- UI 帯 (左の縦帯 + 下の横帯) は 1 度だけ `Graphics` で描いて配置

オブジェクトプールは持たず、配列 `filter()` で寿命管理。35 種類の弾幕でも数百〜千個程度なので軽量。

## 被弾判定 (9 エリア AoE)

現行の被弾判定は弾との直接接触ではなく、エリア単位の滞留で決まる (#25 で「赤セル確定時の所在」モデルに統一)。`GameScene.updateDanger()` が毎フレーム `src/game/danger.ts` の `computeAreaDanger(state.enemyBullets, state.enemies)` で各エリアの危険度 (実弾の位置・数・接近度 + 敵本体の寄与) を算出し、閾値 `DANGER_THRESHOLD` を超えたエリアを赤予告にする。プレイヤーの居るエリアが赤のまま `RED_GRACE_MS` (1000 ms) 経過すると被弾 (`player.alive = false`)。これが被弾の唯一の入口で、弾とカラスのスプライトの接触では絶対に被弾しない。滞留タイマーの基準は「エリアが赤くなった時刻」であってプレイヤーの入場時刻ではない (notes の仕様文「赤くなったエリアに 1 秒後もいると被弾」に一致する仕様として維持する)。ただしタイマーのエポックは「安全→赤」の遷移で開始する (#27): エリアが一旦安全になってから再び赤くなったら (再赤化)、猶予は再赤化フレームから仕切り直しになり、初回赤化の時計は安全区間を跨いで生き残らない (着座中のエリアが再赤化した場合も再赤化フレームから猶予が始まる)。エリア間移動中 (トランジット、`state.path` が残っている間) は `updateDangerTracking` に `inTransit` が渡り、被弾判定・`redSince` の蓄積・赤エピソードの進行は凍結する: 経路が赤セルや弾を横切っても被弾せず、通過したセルに滞留時間も残らない。ただし凍結中も「安全の観測」だけは反映され、そのフレームで危険でないエリアの `redSince` は null になってエポックが破棄されるため、トランジット中に一旦安全化→再赤化したエリアへ着地した場合は猶予が着地フレームから full に始まる。危険なままのエリアのタイムスタンプは凍結したまま保持される。判定はプレイヤーが目標エリアに落ち着いたフレームからそのエリアに基づいて再開し、再開時点で既に現在のエポックが始まってから `RED_GRACE_MS` を過ぎているエリアに落ち着いた場合はそのフレームで被弾しうる (従来の時刻基準の帰結)。逆にトランジット中に新しく赤くなったエリアは `redSince` がまだ null のため、落ち着いたフレームから猶予が始まる。無敵期間 (`state.invincibleUntilMs`) の間は滞留タイマー自体を進めない (無敵中もタイマーが進んで無敵明けに即被弾する、ということはない)。無敵が明けてから `RED_GRACE_MS` の猶予が始まる。なお `updateDangerTracking` は被弾後も `redSince` を消さないため、エリアが赤い間は `playerHit` を返し続けるが、GameScene 側は被弾で gameOver になり以後の更新が遮断される。ゲーム開始時は中央エリア (index 4) の中心 (430, 280) から開始し、初期選択エリアも中央に一致する。

被弾確定の瞬間の演出 (#25 ポイント6、`src/game/hitPresentation.ts`): 判定が立つ瞬間にカラスがどの弾にも触れていない絵だとゲームオーバーが理不尽に見えるため、赤グレースの終盤 (締切の `HIT_DART_LEAD_MS` = 350 ms 前) から、締切時点で所在セル内に来る弾の予測位置へカラスが加速するダート (ease-in 二次曲線) で自然に動き出し、締切ちょうどで目標 (締切時点の予測位置) へ到達し、接触が絵として成立する (予測は直線近似のため、ホーミング等で締切までに速度が変わる弾では実位置とわずかにずれうる。演出上の近似で判定には影響しない)。**瞬間移動・位置の不連続は一切ない** (位置は開始位置・目標・時刻だけから決まる連続関数 `hitDartPosition`)。演出は判定に乗るだけで、`playerHit` のタイミング・結果は演出の有無で変わらない。ダート目標は所在セルの内側 (16 px 内寄せ) にクランプされ、軌跡全体がセル内に収まるため、演出が論理的な所在セルを変えることもない。フォールバック: 締切時点でセル内に来る弾が無い場合は最寄り弾の予測位置の方向へセル内クランプで向かい (mode `clamped`)、画面上に弾が 1 発も無い場合はカラスは動かず (mode `burst`)、どちらの場合も被弾の瞬間にカラスの位置で小さな花火のパフ (`FizzleEffectLayer`) を出して接触の絵を補う。計画・目標選択・開始タイミングは純粋関数 `planHitDart` に切り出してある。

被弾後シネマティック (#25 ポイント6拡張): `playerHit` が初めて立ったフレームで、即時ゲームオーバーをやめ、約 5 秒 (`HIT_CINEMATIC_DURATION_MS`) の演出に入る。時系列: (1) 接触の瞬間に被弾音 (下記)、(2) その瞬間からゲーム内時間はスローモーション (倍率 `HIT_CINEMATIC_SLOWMO_FACTOR` = 0.12) になり、(3) カメラが接触点へ ease-out 四次でズーム (最大 `HIT_CINEMATIC_ZOOM_MAX` = 2.6 倍、最初に一気に寄って減速して収まる) して「どう当たったか」を見せ、(4) 5 秒経過後にゲームオーバー画面へ進む。ズームは背景+プレイ層を包む `worldLayer` への変換として適用し、UI 層には適用しない。判定は全て確定済みで、シネマティックは判定後の演出専用である。スキップ: 最初の `HIT_CINEMATIC_SKIP_MIN_MS` = 1000 ms は接触・音・ズームの入りを必ず見せ、それを過ぎたら任意入力 (タップ/キー) で即座にゲームオーバー画面へ進める (最も煩くない選択として採用)。被弾音は既存の音声の仕組みが無かったため、`src/game/hitSound.ts` が WebAudio 合成 (ノイズバースト + 鋸波のピッチドロップ、約 450 ms、アセットなし) で鳴らす。鳴らせない環境では無音になるだけで進行に影響しない。カメラ変換は純粋関数 `hitCinematicCamera` / `hitCinematicZoom` に切り出してある。`hitCinematicCamera` の寄せ先 (viewCenter / viewSize) は「実際に見えている窓」であり、#28 以降は両向きともアクティブなレイアウト全体である (`layout.layoutViewWindow` が中心 = ビュー中心・大きさ = ビュー全体を返す: 横向きでは中心 (400, 300)・大きさ 800×600、縦向きでは中心 (225, 400)・大きさ 450×800)。窓は `GameScene.update` 内でそのフレームのレイアウトから直接導くため、旧 viewportCamera 方式のような前フレームの窓を使う 1 フレーム遅れは無い。拡大対象のワールド全体の大きさは `hitCinematicCamera` の `worldSize` 引数で一般化され、アクティブなレイアウトのビュー寸法を渡す (省略時は横向きの 800×600 = 従来値)。窓基準で寄せることで、左列・右列・中央いずれの被弾でも落ち着いた拡大図でカラスと当たった弾が可視範囲内に収まる。クランプも窓基準 (拡大したワールド全体が窓を覆い続ける範囲) で、横向きでは従来の範囲と数値的に完全一致する。シネマティック中 (および被弾確定後) はカラスの論理位置・速度を凍結する (純粋関数 `hitPresentation.isPlayerFrozen` でゲーティングし、`GameScene.updatePlayerMovement` は冒頭で打ち切る): 経路が空のままマイクロ回避が働くとカラスが接触点 (ズームの focus) から離れてしまうため。弾・敵・背景はスローモーションで動き続ける。

カラスと「当てた弾」の完全凍結 (#32): シネマティック中、カラスと当てた弾はスローモーションですらなく完全に止まる (ヒットした瞬間の絵をそのまま固定して見せるため)。カラス側は論理位置・速度の凍結 (上記) に加えて、描画位相 (待機揺れ・羽ばたき・ハローの脈動・足元リング・無敵点滅) も被弾フレームの `state.elapsedMs` (= 凍結位相時刻) で固定し、描画位置が全シネマティックフレームで完全同一になる。凍結弾は純粋関数 `hitPresentation.isFrozenBullet` で判定し、更新ループでは重力・振る舞い (ホーミング等)・位置積分・寿命/カリング除去・トレイル新規追加の全てをスキップし、描画 (`drawFireworkBullet` の瞬き・回転・子火花の位相) も凍結位相時刻で固定する。既存トレイルの点は通常の減衰で自然に消える (カリングで消すことはしない)。凍結弾の定義は被弾経路ごとに決まる (純粋関数 `hitPresentation.hitCinematicFrozenBulletId`): ダート計画が intercept の場合は接触した弾そのもの (plan.bulletId)、clamped の場合はパフが参照する最寄り弾 (plan.bulletId)、burst の場合は画面上に弾が無いため凍結弾なし (bulletId = null、カラスのみ凍結)。ダート計画が立たないまま被弾が確定する経路 (plan = null。締切を跨いだフレームで落ち着いた場合などに実在する) では、被弾時点のカラスへの最寄りの敵弾を凍結弾とし、敵弾が無ければ null とする。凍結対象のリストは被弾経路が使う `state.enemyBullets` のみ (`state.bullets` は現行では発射経路が無く描画もされない。更新ループ側では念のため同じ凍結判定を適用している)。凍結情報は id と時刻スカラーだけで保持し座標スナップショットを持たないため、レイアウト切替 (#28) でも再配置は不要 (focus やダートのアンカーと同じ原則)。シネマティックの時間・ズーム・被弾音・スキップ規則・スローモーション倍率はいずれも従来通りで、凍結はこの pair にだけ適用される。終了挙動: シネマティック終了時は `finishHitCinematic` でそのままゲームオーバーへ進み GameScene の世界は破棄されるため、凍結した pair が再び動き出すことはない。同じゲーティングで生存スコアの加算も判定確定後に止める (`survivalScoreAccrues`)。シネマティックの進行判定 (経過加算と終了/スキップ判定) とゲーム内時間への換算も純粋関数 `advanceHitCinematic` / `cinematicGameDeltaMs` に切り出してある。

`src/game/bulletVisual.ts` の `bulletHitboxRadius(size)` = `size * 0.55` は弾の「見た目のコア半径」で、花火風描画の濃いコアを判定相当の大きさとして見せるための描画専用の値。実際の被弾判定は上記のエリア滞留方式のみで、`bullet.radius` は判定には使われない。

`src/game/collision.ts` の `overlapsCircle` (円距離、sum of radii 境界 inclusive) はユーティリティとして残っているが、現行の GameScene の被弾判定には使われていない。同ファイルの `clamp` はプレイヤー位置のプレイエリア内固定に使う。

## 安全エリア保証 (詰み防止)

危険度は実弾から算出されるため、弾幕が重なると 9 エリア全部が同時に赤くなり、どこへ逃げても被弾する「詰み」が起こりうる (実測: 対策なしでは開始 7〜9 秒で頻発)。少なくとも 1 エリアは常に安全に残すことを、`src/game/spawnGuard.ts` の `SpawnGuard` がスポーン側で担保する。危険度の算出・表示自体には一切手を入れない (実在する弾からのみ算出される)。

- **スポーン時ガード** (`wouldBlanketAllAreas`): 敵弾のスポーン (唯一の経路 `GameScene.spawnEnemyBullet`、遅延スポーンも含む) のたびに、候補弾を加えた状態で今後 3000 ms の弾道を先読みし (重力・弾ビヘイビア・敵の落下を本物と同じ規則で進める。ただし「同じ規則」は 60fps 固定刻みで進めた場合に限る。下記「先読みの前提」参照)、全 9 エリア同時危険になる瞬間があるならその弾はスポーンしない。判定閾値には安全マージン `SPAWN_GUARD_MARGIN` = 1.65 を引いて使う (先読みと実軌道のずれ対策)
- **敵スポーン位置の統制** (`enemySpawnOk`): 敵本体だけの危険度寄与が重なると弾では救えなくなるため、敵のスポーン位置は「敵だけの寄与が上限 `ENEMY_ONLY_DANGER_LIMIT` = 1.85 以上になるエリアが出ない」位置に限る (最大 8 回引き直し、全て不可ならその回のスポーンを見送る)。敵の落下は等速直線なのでこの予測は正確
- **不発フィードバック** (`src/game/fizzleEffect.ts`): セーフティネットが弾を不発として消すとき、無言で消えると描画バグに見えるため、`GameScene.applyFizzle()` が実際に除去した弾について、その位置にその弾の色で小さく短い火花のパフ (微粒子 5 個 + 縮む小さい輪、寿命 300 ms) を出す。描画専用で、危険度計算・スポーン判定・`planFizzle` の判定には一切影響しない。同時表示数には上限 24 を設け、超過分は描画だけを落とす。スポーン時ガードに拒否された候補弾は `applyFizzle` を通らないため、このフィードバックは出ない (不発とスポーン拒否は別物)。
- **セーフティネット** (`planFizzle`): スポーン時ガードをすり抜けて「既存弾だけで詰みが確定する」状態が迫った場合のみ (重力スリングショット等で 0.5 秒超の先読みがずれるケース)、`GameScene.updateSafetyNet()` が予測し、最も安全なエリアへ寄与している弾を「不発」として消す。実在する弾が減るので危険度表示は正直なまま。二段構成: 長期 (50 ms 間隔で 1200 ms 先まで) と短期 (毎フレーム 50 ms 先まで。数フレーム先なら予測がほぼ正確で、閾値ちょうどで 1 フレームだけ発生する詰みのフリッカーを完成直前に捉える)。なお `planFizzle` はステップ 0 (現状そのもの) を評価せず 1 ステップ先から見るため、「現時点ですでに全 9 エリアが危険」な状態自体は検出できない (1 フレーム分の死角。テスト PF-11 で特性化済み)。実害が小さい理由: ステップ 1 の判定はマージン `FIZZLE_MARGIN` 込みで行われるため詰みの完成前に発動でき、そもそも被弾には赤エリアへの `RED_GRACE_MS` (1000 ms) の滞留が必要で、検出が 1 フレーム遅れても猶予は十分に残る。なお `planFizzle` の先読みシミュレーション自体は被弾シネマティック中の凍結 (#32) をモデル化していないため、凍結弾が除去候補に含まれうるが、除去段 (`GameScene.applyFizzle`) で凍結弾 (`hitCinematic.frozenBulletId`) を除外するため実害は無い (シネマティック中もネット自体は止めない)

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
- **開始・リトライのキー (#36)**: `TitleScene` / `GameOverScene` もそれぞれ自身が `window` の `keydown` を聞き、`visible` のときだけ `Space` / `Enter` / `NumpadEnter` で開始・リトライする。テンキーの Enter は code が `NumpadEnter` になるため、エリア選択キーと揃えて両コードを受ける (以前は `Enter` のみで、テンキー側の Enter が効かなかった)。`GameOverScene` はさらに `event.repeat` の keydown を受けない: 被弾シネマティックのスキップは「1000 ms 経過後の任意の keydown」で成立し、シーン切替はその後の ticker で非同期に行われるため、スキップに使った keydown 自体は漏れないが、キーを押し続けるとオートリピートの keydown が表示直後に届いて意図せぬ即リトライになる。新鮮な押下でのみリトライさせることでこの漏れを断つ。`TitleScene` の前段にはシネマティックが無いため、この repeat ガードは付けていない
- **Pointer**: `src/game/Input.ts` の `Input.attachPointer(target, ...)` + `input.onAction(...)` を使う。`Input` 内部ではタップ位置が外周かどうかで action の `type` (`move` / `shoot`) を分けるが、GameScene は `type` を区別せず、タップ座標を `areaFromPoint(action.x, action.y)` でエリアに変換して `selectArea(...)` する。座標は必ず `event.getLocalPosition(target)` でゲーム座標 (アクティブなレイアウトの論理ビュー。横向き 800×600 / 縦向き 450×800) に変換してから使う。`event.global` はレンダラの画面座標 (表示ピクセル) であり、`main.ts` がステージを表示サイズに合わせてスケールしているため、そのまま使うと論理ビューと表示サイズが一致しない画面でタップしたエリアと違うエリアが選ばれる (Issue #16 で修正)

選択されたエリアへはカラスが自動移動する。経路は `areaControl.planPath` が返す目的地中心への直行のみ (#25 ポイント8): 旧実装の L 字経路・中央セル経由候補と移動中の再計画 (`replanTransit` の GameScene 配線) は、斜め移動で直角に迂回する原因であり、移動中無敵のモデルでは安全上の意味も無いため除去した (`replanTransit` / `routeClearance` / `scoreRoute` の純粋関数自体は areaControl に残置し、テストで特性を固定している)。移動中は `areaControl.pickTransitOffset` が、弾が迫ったとき (現在位置・追跡点のクリアランス 96 px 未満) に追跡点へ各軸 ±56 px 以内の横オフセットを付け (評価は現在位置と追跡点の両方、前回オフセットへのヒステリシス付き)、カラスが弾の間を縫うように進む。加えて `areaControl.transitWeaveOffset` が進行方向と直交する正弦波の横揺れ (振幅 18 px・周期 460 ms、ウェイポイント 140 px 手前からフェード) を追跡点へ常時加え、経路が鳥らしく蛇行する (#25)。移動中は被弾判定自体が無いため、この蛇行が弾へ近づいても実リスクは生まれない。移動速度は変えないため到達タイミングへの影響は数 % 以内に収まる。静止中もカラスは `areaControl.hoverSwayOffset` (X ±3 px / Y ±2.5 px) でわずかに揺らぐが、これは `drawCrow` の描画位置にだけ適用され、論理位置とエリア判定には影響しない。到着後はエリア内マイクロ回避に移る (`GameScene.selectArea` / `planPath` / `updatePlayerMovement`)。

選択フィードバックはタップした点ではなく選択したエリアに出す: `selectArea` が選択エリアの面と枠を 500 ms かけてフェードするフラッシュを立てるため、タップでもテンキーでも同じ見え方になる。

Pointer のタッチ対象は `GameScene` 自身 (`eventMode='static'` + 全画面 `hitArea`)。シーンを切り替えると Container の `visible=false` で自然に非アクティブ。

## 縦向きレイアウト (#28)

画面の向きごとに「論理ビュー + L 字フレームを除いたプレイエリア」の幾何を 1 つの値として持つレイアウト概念 (`src/game/layout.ts`) を導入した。プレイエリア幾何に依存するもの (エリア矩形・危険度・スポーンガード・重力・ニュース L・上部スーパー・字幕帯・シネマティック・背景) は全てアクティブなレイアウトから導出する。純粋関数群 (areas / danger 等) は `Layout` を引数で受け取れる (省略時はアクティブなレイアウト) ため、テストはグローバル状態に触れずに両レイアウトを検証できる。

- **横向き (landscape)**: 論理ビュー 800×600、左帯 60px / 下帯 40px を除いたプレイエリア {left: 60, top: 0, right: 800, bottom: 560}。数値は #28 以前と完全同一であり、横向きの挙動は一切変わらない
- **縦向き (portrait)**: L 字フレーム自体を縦向きに組み替え、残りの縦長い矩形を 3×3 に分割する。論理ビュー 450×800 (アスペクト 0.5625 = 実機 360×640 と一致)、左帯 34px (画面幅の 7.56%。横向きの 60/800 = 7.5% と同じ実測ベースの比率)、下帯 53px (画面高の 6.625%。横向きの下帯比率 40/600 ≒ 6.7% を縦向きの高さへ適用)、プレイエリア {left: 34, top: 0, right: 450, bottom: 747} で、1 セルは約 138.7×249 の縦長矩形になる (仕様通り)。左帯の縦書き見出しは、実測比率 (画面高の 5.8〜6.3% → 46〜50px) をそのまま適用すると 1 字の幅が帯幅 34px を超えて帯からはみ出すため、帯幅側の比率を優先して 24px / 字送り 26px とした。縦向きでも 9 エリア全部が常に全て見える (クロップ・カメラパンはしない)

旧来の「横向き画面を高さ基準で拡大・横クロップし、カラスを追ってカメラをパンする」方式 (PR #26 の `viewportCamera`、#25 ポイント9) は廃止した。背景プレートはレイアウト従属になり、縦長フィールドも同じ正方形プレートで覆う (`AerialBackground.setLayout`)。

切替は `main.ts` が担う: 利用可能領域のアスペクトから純粋関数 `layout.layoutForAspect` (縦長なら縦向き、それ以外は横向き) でレイアウトを選び、全シーン (タイトル・ゲーム・ゲームオーバー) へ適用する。レイアウトが切り替わったときと表示領域の大きさが変わったときだけ適用する (毎フレームの再描画・リサイズはしない)。適用は ticker でシーン更新より先に行われ、切替フレームから新幾何で描く。表示サイズは `layout.fitInsideDisplaySize` でアスペクトを保って fit-inside し、renderer リサイズとステージスケールに反映する。`GameScene.setLayout` はアクティブなレイアウト (`layout.setActiveLayout`) を差し替え、背景・重力 (中心と公転半径スケール)・UI (L 字フレーム含む) を新しい幾何で引き直す。タイトル画面とゲームオーバー画面もそれぞれ `setLayout` を持ち、配置は純粋関数 `layout.titleSceneLayout` / `layout.gameOverSceneLayout` から導く (横向きでは従来の固定座標と完全一致する。縦向きでは帯がフレームの幅・高さに追随し、要素はビュー高さの比率で縦に散る)。例外は DebugScene のみで、開発者向けツールのため横向き固定とする: DebugScene 表示中は `main.ts` の望ましいレイアウト自体を横向きに保ち、DebugScene 自体はレイアウトを持たないため適用処理で壊れることはない。ゲーム状態 (スコア・経過時間) は保持し、危険度は次フレームの `updateDanger` が新幾何で再計算する。プレイヤーは同じエリア index に留まり、セル内相対位置を保って再配置される (純粋関数 `areas.remapPointAcrossLayouts`)。移動中だった場合は選択エリアへの経路を新幾何で組み直す。弾の座標は移さず、プレイエリア外へ出たものは通常のカリングで消える。ただし座標を移さないものについては、切替の瞬間に `setLayout` 自身が後始末するものが 4 つある:

- **敵の切替時除去**: 敵の通常カリングは落下方向 (y) しか見ないため、横→縦切替で新プレイエリアの x 範囲の外に残った敵は画面外から撃ち続けてしまう。そこで `setLayout` は、新プレイエリアの x 範囲 ±80px (危険度計算が源として数える範囲) の外にいる敵を、トレイルごと切替時に除去する。±80px 以内の敵は危険度へ寄与するため残し、落下カリングに任せる
- **重力の公転半径スケール**: 重力源の公転半径は `layout.gravityOrbitRadiusScale` (プレイエリア幅の比率、横向き = 1) でスケールし直す (`GravityField.setCenterAndOrbitScale`)。横向き前提の既定半径 (最大 240px) のままだと縦向きでは源が周期的にプレイエリア外へ出てしまうが、このスケールにより縦向きでも全源が常時プレイエリア内に収まる (数値の根拠は game-balance.md)
- **被弾演出スナップショットの再配置**: 進行中の被弾演出が保持する座標スナップショット (ダートの開始位置アンカー・計画の目標、シネマティックのズーム焦点) は、純粋関数 `hitPresentation.remapHitPresentationAcrossLayouts` で新レイアウトへ再配置する。移さないと、ダート中は旧幾何の補間が再配置済みのプレイヤー位置を上書きし、シネマティック中は旧焦点でカメラを計算してズーム先からカラスが外れる
- **不発フィードバックの再配置**: アクティブな不発フィードバックが保持する座標は、`FizzleEffectLayer.remapAcrossLayouts` で新レイアウトへ再配置する。寿命は最大 300 ms と短いが、移さないと切替を跨いだ火花が旧座標に残る。色・大きさ・開始時刻はレイアウトに依らないため保持する

座標変換の単一出所は従来通り PixiJS のステージ変換ただ 1 つで、タップは `getLocalPosition` が同じ変換を逆算するため、レイアウトが切り替わってもタップマッピングはズレない。被弾シネマティックのズーム (`worldLayer`) の寄せ先は、両向きともレイアウト全体の窓 (`layout.layoutViewWindow`) である (詳細は「被弾後シネマティック」参照)。

## 重力場

`src/game/GravityField.ts`。中心から放射状に 3 つのソースが周回 (alpha / beta / gamma)。各ソースは `(strength / distSq) * dt` の加速度を弾の `vx/vy` に加算する。

## なぜ Phaser をやめたか

旧版は React + Phaser 3 の `MainScene.ts` モノリス (1660 行) で、Phaser の Group / Pool / Arcade Physics に密結合。PixiJS 化により:

- 状態をプレーンオブジェクトに切り出し、テスト・初期化注入が容易に
- 描画方針を「毎フレーム再描画」に統一して、Sprite / pool のライフサイクル管理から解放
- バンドルサイズ削減 (Phaser 1.2MB → PixiJS 288KB gzip 90KB)
