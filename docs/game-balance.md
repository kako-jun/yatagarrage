# ゲームバランス定数

実装場所: `src/scenes/GameScene.ts` 冒頭の定数 + `src/types/GameState.ts` の初期状態。

## プレイヤー

| 定数 | 値 | 説明 |
|---|---|---|
| `CROW_MOVE_SPEED` | 560 px/s | カラスのエリア間自動移動速度 (`src/scenes/GameScene.ts`) |
| `CROW_MICRO_SPEED` | 320 px/s | エリア内マイクロ回避の移動速度 |
| `REPLAN_INTERVAL_MS` | 150 ms | 移動中の経路再評価の間隔 (`src/game/areaControl.ts` の `replanTransit`) |
| `REPLAN_DANGER_CLEARANCE_PX` | 48 px | 残り経路のクリアランスがこれを下回ると、間隔を待たず即座に再計画する (採用は候補が現在経路より良い場合だけ) |
| `REPLAN_DANGER_MIN_INTERVAL_MS` | 100 ms | 連続する危険時再計画の最小間隔 (危険の初回検知は即時) |
| `REPLAN_SCORE_MARGIN` | 24 | 定期再計画で経路を差し替えるために必要なスコア改善幅 (微差では差し替えない) |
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

自機の射撃は廃止されたため、連射間隔・自機弾速度・自機弾半径の定数は存在しない。移動はプレイヤーが直接操作せず、選択したエリアへの自動移動のみ。

### 被弾判定について

現行の被弾は弾との円判定ではなく、エリア単位で決まる (#25 でモデルを統一)。被弾は「赤テレグラフが確定する瞬間 (エリアが赤くなってから `RED_GRACE_MS` = 1000 ms 経過) に、そのセル内にプレイヤーがいたか」だけで決まり、弾とカラスのスプライトの接触では絶対に被弾しない。エリア間移動中 (トランジット) は当たり判定を一切行わず、`redSince` の蓄積・判定も完全に止まる (通過したセルに滞留時間は残らない)。判定はプレイヤーが目標エリアに落ち着いたフレームから、そのエリアに基づいて再開する。`player.radius` は被弾判定には使わない。

## 敵

| 定数 | 値 | 説明 |
|---|---|---|
| `ENEMY_SPAWN_INTERVAL_MS` | 1000 ms | 敵スポーン間隔 |
| `ENEMY_FALL_SPEED_MIN/MAX` | 100-200 px/s | 落下速度のランダム範囲 |
| `ENEMY_FIRE_INTERVAL_MIN/MAX` | 800-1500 ms | 射撃間隔のランダム範囲 |
| `ENEMY_RADIUS` | 15 px | 花火玉の描画半径 (被弾判定には使わない) |
| 初回射撃遅延 | 1500 ms | スポーン後、初発までの猶予 |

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
| `ENEMY_SPAWN_HORIZON_MS` | 7000 ms | `enemySpawnOk` の先読み上限。候補が画面を抜けるまで (最大で (560+50)/100 ≈ 6.1 秒) を覆う |
| `FIZZLE_HORIZON_MS` | 1200 ms | セーフティネット (長期) の先読み時間幅 |
| `FIZZLE_CHECK_INTERVAL_MS` | 50 ms | セーフティネット (長期) の判定間隔 |
| `FIZZLE_SHORT_HORIZON_MS` | 50 ms | セーフティネット (短期) の先読み時間幅。こちらは毎フレーム実行し、閾値ちょうどで 1 フレームだけ発生する詰みを完成直前に防ぐ |
| `FIZZLE_MARGIN` | 1.65 | セーフティネットの発動マージン (投影 0.55 × 3) |
| `FIZZLE_MAX_ROUNDS` | 4 回 | セーフティネットの除去→再先読みの反復上限 |
| `FIZZLE_LIFETIME_MS` | 300 ms | 不発フィードバックの寿命 (描画専用、`src/game/fizzleEffect.ts`) |
| `FIZZLE_MAX_ACTIVE` | 24 個 | 不発フィードバックの同時表示上限。超過分は描画のみ落とす (描画専用) |
| `FIZZLE_SPARK_COUNT` | 5 個 | 不発フィードバック 1 件あたりの火花の微粒子の数 (描画専用) |

## 開始直後の安全マージン

```
elapsedMs |  事象
----------|---------------------------------
   0      |  ゲーム開始、プレイヤー (430, 280) = 中央エリア中心に静止 (#25)
0-2500    |  無敵期間 (player が点滅描画、衝突無視)
   2500   |  初回敵スポーン (上端 y=-20)
   4000   |  初発敵弾 (スポーン後 1500ms 遅延)
  ~6000   |  最初の敵が画面下端到達
```

→ 固定プレイヤーで死亡まで **約 6.15 秒**。プレイヤーが動けばさらに長く生存可能。

実装ポイント:
- `state.invincibleUntilMs = 2500` (`createInitialGameState`)
- `state.enemySpawnAt = 1500` 初期値 → `elapsedMs - enemySpawnAt >= 1000` で発火 → 2500ms で初回
- `enemy.nextShootAt = elapsedMs + 1500` (`spawnEnemy`)
- 無敵中はプレイヤー三角形を `alpha = 0.5 + 0.5 * sin(elapsedMs * 0.02)` で点滅

## 重力場

| ソース | radius (px) | speed (rad/s) | strength | color |
|---|---|---|---|---|
| alpha | 170 | +0.4 | 1,600,000 | 0x66d9ff |
| beta | 240 | -0.28 | 1,200,000 | 0xff8ad9 |
| gamma | 120 | +0.65 | 900,000 | 0x86ffad |

弾に対する加速度 = `(strength / distSq) * dt`。距離が近いほど強く曲がる。距離 < 8px は除外 (発散防止)。

## 描画レイアウト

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
