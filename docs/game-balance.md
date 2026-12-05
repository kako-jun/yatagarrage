# ゲームバランス定数

実装場所: `src/scenes/GameScene.ts` 冒頭の定数 + `src/types/GameState.ts` の初期状態。

## プレイヤー

| 定数 | 値 | 説明 |
|---|---|---|
| `CROW_MOVE_SPEED` | 560 px/s | カラスのエリア間自動移動速度 (`src/scenes/GameScene.ts`) |
| `CROW_MICRO_SPEED` | 320 px/s | エリア内マイクロ回避の移動速度 |
| `REPLAN_*` | — | 移動中の経路再計画は #25 ポイント8 で GameScene から配線除去 (経路は直行のみ)。定数と純粋関数は `areaControl.ts` に残置 |
| `TRANSIT_THREAT_CLEARANCE_PX` | 96 px | 現在位置・追跡点のクリアランスがこれ未満のときだけ移動中の横オフセットを付ける (`pickTransitOffset`) |
| `TRANSIT_OFFSET_MAX_PX` | 56 px | 移動中マイクロ回避の横オフセット上限 (各軸)。候補格子もこの定数から導出する |
| `TRANSIT_OFFSET_HYSTERESIS` | 12 | 移動中オフセットの差し替えに必要なスコア改善幅 (微差では前回オフセットを維持) |
| `TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX` | 72 px | ウェイポイントまでこの距離を切ったら横オフセットを付けず直進する (`effectiveTransitOffset`) |
| `WEAVE_AMPLITUDE_PX` | 18 px | 蛇行移動の横揺れの最大振幅 (進行方向と直交する向きのみ、`transitWeaveOffset`) |
| `WEAVE_PERIOD_MS` | 460 ms | 蛇行の周期 (移動速度 560px/s では波長約 258px) |
| `WEAVE_FADE_DISTANCE_PX` | 140 px | ウェイポイントまでこの距離から蛇行を線形に弱めて 0 にする |
| `HOVER_SWAY_X_PX` / `HOVER_SWAY_Y_PX` | 3 px / 2.5 px | 待機揺れ (ホバリング) の振幅。描画専用で論理位置・エリア判定には影響しない (`hoverSwayOffset`) |
| `HOVER_SWAY_X_PERIOD_MS` / `HOVER_SWAY_Y_PERIOD_MS` | 3900 ms / 2700 ms | 待機揺れの周期 (X と Y でずらして単調な楕円運動にしない) |
| `SELECTION_FLASH_MS` | 500 ms | エリア選択フィードバック (選択エリアの面 + 枠フラッシュ) の表示時間 (`src/scenes/GameScene.ts`) |
| `player.radius` | 12 px | カラスの半径 (プレイエリア端のクランプに使う) |
| `HIT_DART_LEAD_MS` | 350 ms | 被弾演出ダートの開始リードタイム (赤グレース終盤、`src/game/hitPresentation.ts`) |
| `HIT_DART_CELL_INSET_PX` | 16 px | ダート目標の所在セル内クランプの内寄せ量 |
| `HIT_CINEMATIC_DURATION_MS` | 5000 ms | 被弾シネマティックの長さ (実時間) |
| `HIT_CINEMATIC_SLOWMO_FACTOR` | 0.12 | シネマティック中のゲーム内時間の倍率 |
| `HIT_CINEMATIC_ZOOM_MAX` | 2.6 倍 | シネマティックのズーム最大倍率 (ease-out 四次) |
| `HIT_CINEMATIC_SKIP_MIN_MS` | 1000 ms | シネマティックのスキップが可能になる最小経過 (実時間)。過ぎれば任意入力で即ゲームオーバー画面へ |
| `HIT_SOUND_DURATION_MS` | 450 ms | WebAudio 合成の被弾音の長さ (`src/game/hitSound.ts`、アセットなし) |
| `LONG_MOVE_BONUS` | +30 | 長距離移動ボーナス (`src/game/areaControl.ts`)。下記スコア参照 |
| `LONG_MOVE_MIN_CHEBYSHEV` | 2 マス | 長距離移動の距離定義 (チェビシェフ距離) |

自機の射撃は廃止されたため、連射間隔・自機弾速度・自機弾半径の定数は存在しない。移動はプレイヤーが直接操作せず、選択したエリアへの自動移動のみ。

### スコア

生存 +10/秒、神回避 (赤エピソードを移動で離脱) +50 に加え、長距離移動ボーナス (#25 ポイント7) +30: 出発エリアが選択時点で赤 (危険) で、目的地までチェビシェフ距離 2 マス以上の移動を、目的地へ到達した時点で付与する。チェビシェフ採用の理由: 斜め 2 マスは実距離約 2.8 マスで正当に長距離だが、斜め 1 マス (実距離約 1.4 マス) をマンハッタン距離 >= 2 と誤認しないため。稼ぎ対策は「出発地が赤のときだけ」「到達時のみ」の 2 点で、危険の無い長距離往復・選択の連打・途中引き返しでは一切付かない。起点は移動開始時点で固定する: 移動中の再選択では目的地だけが変わり、起点とその危険度は最初の移動のものを引き継ぐ (通過中のセルを起点にすると「滞在していた出発エリアが赤」の意味が崩れるため)。保留状態の生成・到達評価は純粋関数 `beginPendingLongMove` / `evaluateLongMoveArrival` (`src/game/areaControl.ts`) が担う。クールダウンは設けない (赤エリア滞在自体が被弾リスクのため)。値は神回避 +50 未満に抑え、長距離移動単独が神回避を超えないようにした。表示は神回避と同じ上部ニュースのポップアップ様式。判定は目的地ベースの純粋関数 `evaluateLongMoveBonus` で、経路の形には依存しない (ポイント8の直行化で判定はぶれない)。

### 被弾判定について

現行の被弾は弾との円判定ではなく、エリア単位で決まる (#25 でモデルを統一)。被弾は「赤テレグラフが確定する瞬間 (エリアが赤くなってから `RED_GRACE_MS` = 1000 ms 経過) に、そのセル内にプレイヤーがいたか」だけで決まり、弾とカラスのスプライトの接触では絶対に被弾しない。エリア間移動中 (トランジット) は当たり判定を一切行わず、`redSince` の蓄積・判定も止まる (通過したセルに滞留時間は残らない)。ただし安全になったエリアのエポックは破棄される (#27): 滞留タイマーは「安全→赤」の遷移で開始するエポック単位で数え、一旦安全になってから再び赤くなったエリア (再赤化) では猶予が仕切り直しになるため、トランジット中に安全化→再赤化したエリアへ着地した場合は着地フレームから full の猶予が始まる。判定はプレイヤーが目標エリアに落ち着いたフレームから、そのエリアに基づいて再開する。`player.radius` は被弾判定には使わない。

## 敵

| 定数 | 値 | 説明 |
|---|---|---|
| `ENEMY_SPAWN_INTERVAL_MS` | 1000 ms | 敵スポーン間隔 |
| `FIRST_ENEMY_SPAWN_TIME_MIN/MAX` | 2000-3000 ms | 初回敵スポーン時刻のランダム範囲 (ゲーム開始からの絶対時刻、#33) |
| `ENEMY_FALL_SPEED_MIN/MAX` | 100-200 px/s | 落下速度のランダム範囲 |
| `ENEMY_FIRE_INTERVAL_MIN/MAX` | 800-1500 ms | 射撃間隔のランダム範囲 |
| `ENEMY_RADIUS` | 15 px | 花火玉の描画半径 (被弾判定には使わない) |
| `FIRST_SHOT_DELAY_MIN/MAX` | 1000-2000 ms | 初弾遅延のランダム範囲 (スポーン後、初発までの猶予、#33) |

## 弾

| 定数 | 値 | 説明 |
|---|---|---|
| `BULLET_DEFAULT_LIFESPAN_MS` | 6000 ms | 弾が消えるまでの最大時間 |
| `BULLET_DEFAULT_RADIUS` | 4 | デフォルト描画サイズ (`size`) |
| 見た目のコア半径 | `size * 0.55` | `bulletVisual.bulletHitboxRadius(size)`。見た目の本体半径 (`size`) より小さく、花火風描画の濃いコアの半径。判定相当として見せる大きさで、実際の被弾判定には使われない (被弾はエリア滞留方式) |
| 弾基本速度 | 200 px/s | パターン側で乗数調整可 |
| `TWO_STAGE_AIM_SPEED` | 250 px/s | 二段階弾 (Pattern #19) が後半でプレイヤー狙いに切替えるときの速度 |

## 安全エリア保証 (詰み防止、`src/game/spawnGuard.ts`)

全 9 エリア同時危険 (詰み) を防ぐための定数。詳細な仕組みは `docs/architecture.md` の「安全エリア保証」を参照。

| 定数 | 値 | 説明 |
|---|---|---|
| `SPAWN_GUARD_HORIZON_MS` | 3000 ms | スポーン時ガードの先読み時間幅 |
| `SPAWN_GUARD_STEP_MS` | 1000/60 ms | 先読みの刻み (60fps の 1 フレーム。弾ビヘイビアの旋回が呼び出し単位のため) |
| `SPAWN_GUARD_MARGIN` | 1.65 | ガード判定の安全マージン (危険閾値 2.2 から引く。投影 0.55 × 3) |
| `ENEMY_ONLY_DANGER_LIMIT` | 1.85 | 敵本体だけの危険度寄与の上限 (危険閾値 − 0.35)。上限 1.85 は単独の敵の最大寄与 1.7 より大きいため、単独の敵だけではこの上限に達せず常に対象位置へスポーンできる (弾かれるのは 2 体以上の寄与が重なる場合のみ) |
| `ENEMY_SPAWN_MAX_ATTEMPTS` | 8 回 | 敵スポーン位置の引き直し回数 |
| `ENEMY_SPAWN_CHECK_STEP_MS` | 50 ms | `enemySpawnOk` のシミュレーション刻み。敵の落下は等速直線なので細かい刻みは不要 |
| `ENEMY_SPAWN_HORIZON_MS` | 8200 ms | `enemySpawnOk` の先読み上限。候補が画面を抜けるまでを覆う: 横向きでは最大で (560+50)/100 ≈ 6.1 秒、縦向き (#28、プレイエリア下端 747) では (747+50)/100 ≈ 8.0 秒。横向きでは全敵が 6.1 秒までに抜けてループが早期終了するため、上限を伸ばしても横向きの判定結果は変わらない |
| `FIZZLE_HORIZON_MS` | 1200 ms | セーフティネット (長期) の先読み時間幅 |
| `FIZZLE_CHECK_INTERVAL_MS` | 50 ms | セーフティネット (長期) の判定間隔 |
| `FIZZLE_SHORT_HORIZON_MS` | 50 ms | セーフティネット (短期) の先読み時間幅。こちらは毎フレーム実行し、閾値ちょうどで 1 フレームだけ発生する詰みを完成直前に防ぐ |
| `FIZZLE_MARGIN` | 1.65 | セーフティネットの発動マージン (投影 0.55 × 3) |
| `FIZZLE_MAX_ROUNDS` | 4 回 | セーフティネットの除去→再先読みの反復上限 |
| `FIZZLE_LIFETIME_MS` | 300 ms | 不発フィードバックの寿命 (描画専用、`src/game/fizzleEffect.ts`) |
| `FIZZLE_MAX_ACTIVE` | 24 個 | 不発フィードバックの同時表示上限。超過分は描画のみ落とす (描画専用) |
| `FIZZLE_SPARK_COUNT` | 5 個 | 不発フィードバック 1 件あたりの火花の微粒子の数 (描画専用) |

## 開始直後の安全マージン

開幕の時間軸は #33 で仕様変更した (kako の「最初の出現場所・最初に赤くなるエリアが毎回同じでは」という報告を受けた調査に基づく)。調査で、出現位置・パターン・最初に赤くなるエリアは元々毎回ばらついていた (シードなし `Math.random`) 一方、時間軸だけが完全固定だったことが判明したため、固定だった 2 点 (初回スポーン時刻・初弾遅延) をランダム化した。

```
elapsedMs   |  事象
------------|---------------------------------
   0        |  ゲーム開始、プレイヤー (430, 280) = 中央エリア中心に静止 (#25)
0-2500      |  無敵期間 (player が点滅描画、衝突無視。変更なし)
2000-3000   |  初回敵スポーン (毎回抽選、#33。上端 y=-20)
3000-5000   |  初発敵弾 (初回スポーン時刻 + 初弾遅延 1000-2000ms の合算範囲)
```

→ 最初の敵が画面下端へ到達する時刻や、固定プレイヤーで死亡までの時間も、この抽選に連れて毎回変わる (従来は初回スポーン 2500ms・初発 4000ms 固定で、死亡まで約 6.15 秒に固定されていた)。

安全マージンが崩れない理由:
- 初回スポーンの下限 2000ms は無敵終了 (2500ms) より前だが、敵 1 体だけの危険度寄与 (最大 1.7) では閾値 2.2 に届かずエリアは赤くならない。加えて無敵中は滞留タイマー自体が進まない
- 最初の赤化は構造的に初発敵弾以降でしか起きない (敵単体では赤化しない) ため、その時刻も初発の窓 (3000-5000ms) に連れて毎回変わる

実装ポイント:
- `state.invincibleUntilMs = 2500` (`createInitialGameState`、変更なし)
- `state.enemySpawnAt = 1500` 初期値は仮の値。`GameScene.initWithState` が rng で初回スポーン時刻 (2000-3000ms) を抽選し、`enemySpawnAt = elapsedMs + (初回スポーン時刻 - ENEMY_SPAWN_INTERVAL_MS)` を入れることで、ゲート (`elapsedMs - enemySpawnAt >= 1000`) の発火が窓の中の時刻になる。起点は `state.elapsedMs` で、復元 state ではその経過時刻が起点になる (実装の `state.elapsedMs + (MIN - INTERVAL) + rng() * (MAX - MIN)` と同じ)。rng は `createInitialGameState` ではなく GameScene 側にあるため、抽選はここで行う
- `enemy.nextShootAt = elapsedMs + 初弾遅延` (`spawnEnemy`)。初弾遅延は新しい rng 抽選を足さず、射撃間隔の抽選値の割合を `FIRST_SHOT_DELAY_MIN/MAX` (1000-2000ms) の窓へ写して決めるため (割合から遅延への線形写像は純粋関数 `firstShotDelayFromRatio` が担い、rng は消費しない)、`spawnEnemy` の rng 消費回数・順序は従来通り
- 無敵中はプレイヤー三角形を `alpha = 0.5 + 0.5 * sin(elapsedMs * 0.02)` で点滅

## 重力場

| ソース | radius (px) | speed (rad/s) | strength | color |
|---|---|---|---|---|
| alpha | 170 | +0.4 | 1,600,000 | 0x66d9ff |
| beta | 240 | -0.28 | 1,200,000 | 0xff8ad9 |
| gamma | 120 | +0.65 | 900,000 | 0x86ffad |

弾に対する加速度 = `(strength / distSq) * dt`。距離が近いほど強く曲がる。距離 < 8px は除外 (発散防止)。

縦向きレイアウト (#28) では、公転半径をプレイエリア幅の比率 (416 / 740 ≒ 0.562、`layout.gravityOrbitRadiusScale`) でスケールする (角度・速度・strength は不変)。既定の最大半径 240px (beta) は縦向き中心 x=225 に対して源がプレイエリア外へ出てしまうためで、スケール後は実効半径が alpha 約 96px / beta 約 135px / gamma 約 67px になり、全源が常時プレイエリア内に収まる。横向きでは比率が 1 で上表の値と完全一致する。レイアウト切替時の適用は `GravityField.setCenterAndOrbitScale` が担い、spawnGuard の先読みも同じスケールでシミュレーションする。

## 描画レイアウト

以下は横向きレイアウトの値。縦向き (#28) は論理ビュー 450×800・左帯 34px・下帯 53px・プレイエリア {left: 34, top: 0, right: 450, bottom: 747} で、詳細は `docs/architecture.md` の「縦向きレイアウト」参照。

| 領域 | 値 |
|---|---|
| 画面サイズ | 800 × 600 |
| `PLAY_AREA_LEFT` | 60 (左 UI 帯の右端) |
| `PLAY_AREA_RIGHT` | 800 |
| `PLAY_AREA_TOP` | 0 |
| `PLAY_AREA_BOTTOM` | 560 (下 UI 帯の上端) |
| 左 UI 帯 | 0-60 px (L 字ニュース枠: 紺 alpha 0.94、上部に赤帯 + "LIVE"、縦書き見出し「花火大会打ち上げ実施中」36px) |
| 下 UI 帯 | y 560-600 (L 字ニュース枠: 紺 alpha 0.96、左端に赤い「速報」ブロック、その右は情報ティッカーが左へスクロール) |
| 上部スーパー | 白文字・複数行。行ごとのインク中心が映像エリア中心 `PLAY_AREA_CENTER_X` = 430 に来るよう光学センタリング (`inkMeasure` で実測補正)。エリア左上に数字ラベルは表示しない |

## 残像

- `TrailLayer.maxLength = 10` (各エンティティの履歴上限)
- `TrailLayer.decay = 0.1` (毎フレーム alpha 減衰)
- 描画 alpha = `point.alpha * 0.5`

## 時間管理

- `state.elapsedMs += ticker.deltaMS` を毎フレーム加算する単調増加カウンタ
- 16 ms/フレームで 60fps なら 1 時間で約 360 万、24 時間で約 8600 万。Number (double 64bit) の整数精度限界 2^53 までは余裕で持つので実用上の精度問題なし
- ただしリプレイ等で別マシンに再生する将来想定がある場合は、`Δ(fireAt - elapsedMs)` ベースの差分計算へ移行する余地あり
