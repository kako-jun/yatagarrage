// 統合テストケース INT-01〜INT-21 (Issue #22、INT-16〜19 は #28、
// INT-20〜21 は #28 のレビュー指摘 N2: 被弾演出中のレイアウト切替配線、
// INT-N / INT-D / INT-S / INT-L は #33: 開幕タイムラインのランダム化)
//
// GameScene の「配線」を守るケース群。判定・境界・純粋性はユニット
// (src/game/spawnGuard.test.ts 等) が担保済みなので、ここでは
// 「GameScene がそれらを正しい順序・引数・タイミングで呼ぶか」だけを見る。
// 実行は run.mjs から呼ばれる (npm run test:integration でスモーク + 全 INT)。
//
// セッション (ページ再読込) 単位で状態を隔離する。理由:
// - 敵の自動スポーンは開始 1000ms から始まる (ENEMY_SPAWN_INTERVAL_MS)。
//   セッション内の累計 step を 1000ms 未満に抑えれば、自動スポーンの敵が
//   危険度へ混入しない
// - 敵を消すフックは無いので、スポーン系ケースは専用セッションに寄せる
//
// 幾何の前提 (src/game/danger.ts / areas.ts):
// - エリア中心の静止弾は自エリアに 1.0 + 投影 0.55×3 = 2.65 を寄与し、
//   他エリアへの接近寄与は無い (中心間距離は最小でも 93px > 46px)
// - セーフティネットの詰み判定は閾値 2.2 − マージン 1.65 = 0.55 で見るため、
//   「全エリア ≥ 0.55」が先読みで成立した時点で不発が発動する

const PLAY = { left: 60, right: 800, top: 0, bottom: 560 }
function areaCenter(index) {
  const col = index % 3
  const row = Math.floor(index / 3)
  return {
    x: PLAY.left + ((col + 0.5) * (PLAY.right - PLAY.left)) / 3,
    y: PLAY.top + ((row + 0.5) * (PLAY.bottom - PLAY.top)) / 3,
  }
}

const STATIC = { vx: 0, vy: 0, lifespan: 60000 }
const sameSet = (a, b) =>
  JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify([...b].sort((x, y) => x - y))

export async function runIntegrationCases({ driver, server, check }) {
  // ページを読み直してまっさらなゲームを開始する (無敵化込み)
  const freshGame = async () => {
    await driver.open(server.baseUrl)
    await driver.start()
    await driver.setInvincible(true)
  }
  // 指定エリアの中心へ静止弾を直接注入し、エリア番号→弾 id の対応を返す
  const injectStaticAreas = async areas => {
    const ids = new Map()
    for (const area of areas) {
      const center = areaCenter(area)
      ids.set(area, await driver.injectBulletDirect({ x: center.x, y: center.y, ...STATIC }))
    }
    return ids
  }
  const ALL_AREAS = [0, 1, 2, 3, 4, 5, 6, 7, 8]
  const EIGHT_AREAS = [0, 1, 2, 3, 4, 5, 6, 7]

  // ============================================================ セッション A
  // INT-15 (空状態) / INT-01・02 (順序と不発発動) / INT-14 (seed 寿命) /
  // INT-03 (安全保証の持続) / INT-13 (決定性・再実行)
  await freshGame()

  await driver.step(10)
  let snapshot = await driver.snapshot()
  check(
    'INT-15 弾0発・空状態: step しても例外なく弾0・不発なし・危険度全0',
    snapshot.hasState &&
      snapshot.enemyBulletIds.length === 0 &&
      snapshot.fizzleSeeds.length === 0 &&
      snapshot.dangerScores.every(score => score === 0) &&
      !snapshot.gameOver,
    `dangerScores = ${JSON.stringify(snapshot.dangerScores)}`,
  )

  // 全 9 エリア中心に静止弾 (各エリア 2.65 で全エリア危険な詰み状態)
  const idsA = await injectStaticAreas(ALL_AREAS)
  await driver.step(1)
  snapshot = await driver.snapshot()
  const fizzledAreasA = ALL_AREAS.filter(area => snapshot.fizzleSeeds.includes(idsA.get(area)))
  check(
    'INT-01 順序: 不発と同一フレームで最小危険度が閾値 2.2 未満になる (updateSafetyNet → updateDanger の順)',
    Math.min(...snapshot.dangerScores) < 2.2,
    `dangerScores = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
  )
  check(
    'INT-02 不発発動: step(1) で注入弾が不発になり実弾から消えている',
    fizzledAreasA.length > 0 &&
      fizzledAreasA.every(area => !snapshot.enemyBulletIds.includes(idsA.get(area))),
    `fizzledAreas = ${JSON.stringify(fizzledAreasA)}`,
  )
  const firstRun = {
    fizzledAreas: fizzledAreasA,
    dangerScores: snapshot.dangerScores,
  }

  // INT-03: その後 30 フレーム (500ms) 安全が持続するか毎フレーム見る。
  // INT-14: その途中の累計 19 フレーム (約 317ms > FIZZLE_LIFETIME_MS 300ms)
  // 時点で、不発直後に見えていた seed が消えているかも同時に観測する
  let minStaysSafe = true
  let seedsGoneAfterLifetime = false
  let seedsAtLifetimeFrame = null
  for (let frame = 1; frame <= 30; frame++) {
    await driver.step(1)
    snapshot = await driver.snapshot()
    if (Math.min(...snapshot.dangerScores) >= 2.2) minStaysSafe = false
    if (frame === 19) {
      seedsGoneAfterLifetime = snapshot.fizzleSeeds.length === 0
      seedsAtLifetimeFrame = snapshot.fizzleSeeds
    }
  }
  check(
    'INT-14 fizzleSeeds の寿命: 不発直後は見え、300ms 超で消える',
    firstRun.fizzledAreas.length > 0 && seedsGoneAfterLifetime,
    `seeds after ~317ms = ${JSON.stringify(seedsAtLifetimeFrame)}`,
  )
  check(
    'INT-03 安全保証の持続: 不発後 30 フレーム毎フレーム安全なエリアが残る',
    minStaysSafe,
    `dangerScores = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
  )

  // INT-13: 同じシナリオを clearEnemyBullets 後に再構築し、結果が一致する。
  // 弾 id 自体は通し番号で進むため、不発した「エリアの集合」と危険度で比べる
  await driver.clearEnemyBullets()
  const idsA2 = await injectStaticAreas(ALL_AREAS)
  await driver.step(1)
  snapshot = await driver.snapshot()
  const fizzledAreasA2 = ALL_AREAS.filter(area => snapshot.fizzleSeeds.includes(idsA2.get(area)))
  check(
    'INT-13 決定性・再実行: 再構築した同シナリオで不発エリア集合と危険度が 1 回目と一致する',
    JSON.stringify(fizzledAreasA2) === JSON.stringify(firstRun.fizzledAreas) &&
      JSON.stringify(snapshot.dangerScores) === JSON.stringify(firstRun.dangerScores),
    `1st = ${JSON.stringify(firstRun.fizzledAreas)}, 2nd = ${JSON.stringify(fizzledAreasA2)}`,
  )

  // ============================================================ セッション B
  // INT-04 (誤発動なし) / INT-05 (トレイル除去) / INT-12 (スポーン時ガード)
  await freshGame()

  const idsB = await injectStaticAreas(EIGHT_AREAS)
  await driver.step(10)
  snapshot = await driver.snapshot()
  check(
    'INT-04 誤発動なし: 8 エリアのみ危険では不発せず弾が全て残る',
    sameSet(snapshot.enemyBulletIds, [...idsB.values()]) && snapshot.fizzleSeeds.length === 0,
    `bullets = ${snapshot.enemyBulletIds.length}, fizzleSeeds = ${JSON.stringify(snapshot.fizzleSeeds)}`,
  )

  // INT-05: まず詰みでない配置を数フレーム進め、対象弾にトレイルが
  // 付いたことを確認してから最後の 1 発で詰み化する。トレイルは
  // update() 後段で初めて付くため、注入直後の不発では除去を守れない
  await driver.clearEnemyBullets()
  const idsB2 = await injectStaticAreas(EIGHT_AREAS)
  await driver.step(3)
  const preTrail = await driver.snapshot()
  const targetId = idsB2.get(0)
  const targetHadTrail = preTrail.trailIds.includes(targetId)
  const lastCenter = areaCenter(8)
  await driver.injectBulletDirect({ x: lastCenter.x, y: lastCenter.y, ...STATIC })
  await driver.step(1)
  snapshot = await driver.snapshot()
  check(
    'INT-05 トレイル除去: トレイル取得済みの不発弾はトレイルごと消え、対象外の弾と自機のトレイルは残る',
    targetHadTrail &&
      !snapshot.enemyBulletIds.includes(targetId) &&
      !snapshot.trailIds.includes(targetId) &&
      snapshot.enemyBulletIds.includes(idsB2.get(5)) &&
      snapshot.trailIds.includes(idsB2.get(5)) &&
      snapshot.trailIds.includes(0),
    `targetHadTrail = ${targetHadTrail}, trailIds = ${JSON.stringify(snapshot.trailIds)}`,
  )

  // INT-12: 対照として疎な状態では本経路スポーンが通ることを先に確認し、
  // 次に 8 エリア占有状態で被覆候補を本経路へ入れると拒否されること、
  // かつ拒否は不発ではない (seed もトレイルも出ない) ことを見る
  await driver.clearEnemyBullets()
  const loneId = await driver.injectBullet({ x: 430, y: 100, vx: 0, vy: 50 })
  await driver.clearEnemyBullets()
  const idsB3 = await injectStaticAreas(EIGHT_AREAS)
  await driver.step(1)
  // INT-05 の不発 seed が寿命 (300ms) 内で残っていることがあるため、
  // 「新規の不発が出ていないこと」を候補投入前との比較で見る
  const seedsBefore = (await driver.snapshot()).fizzleSeeds
  const rejected = await driver.injectBullet({
    x: lastCenter.x,
    y: lastCenter.y,
    vx: 0,
    vy: 0,
    lifespan: 60000,
  })
  await driver.step(1)
  snapshot = await driver.snapshot()
  check(
    'INT-12 スポーン時ガード配線: 被覆候補は injectBullet が null を返して拒否し、不発にもトレイルにも現れない',
    loneId !== null &&
      rejected === null &&
      sameSet(snapshot.enemyBulletIds, [...idsB3.values()]) &&
      snapshot.fizzleSeeds.every(id => seedsBefore.includes(id)) &&
      sameSet(
        snapshot.trailIds.filter(id => id !== 0),
        [...idsB3.values()],
      ),
    `lone = ${loneId}, rejected = ${rejected}, bullets = ${snapshot.enemyBulletIds.length}`,
  )

  // ============================================================ セッション C
  // INT-06 (長期ネット) / INT-07 (どちらのネットも撃たない範囲)
  await freshGame()

  // INT-06: 移動弾はエリア 8 の真上 (エリア 5 内, y=200) から vy=140 で
  // 落ちる。到達は約 1.24 秒先だが、先読みでは投影 (最大 1.0 秒先) が
  // エリア 8 に届いた時点で詰み (マージン込み) が成立する。
  // 短期ネット (50ms) が撃てないことの根拠: 実時間 +50ms までの間、
  // 弾の投影はエリア 5 の中にとどまる (投影がエリア 8 に届くのは
  // 実時間で約 240ms 先の位置から)。よって注入後 6 フレーム以内に
  // 不発したら、それは長期ネット (1200ms) が撃った証拠になる。
  // なお長期ネットの判定は 50ms 間隔のため、発動フレームは位相で
  // ずれる。step(1) ちょうどには固定せず 6 フレーム以内で見る
  await injectStaticAreas(EIGHT_AREAS)
  const movingId = await driver.injectBulletDirect({
    x: areaCenter(8).x,
    y: 200,
    vx: 0,
    vy: 140,
    lifespan: 60000,
  })
  const preMove = await driver.snapshot()
  let fizzledAtFrame = -1
  for (let frame = 1; frame <= 6; frame++) {
    await driver.step(1)
    snapshot = await driver.snapshot()
    if (snapshot.fizzleSeeds.includes(movingId)) {
      fizzledAtFrame = frame
      break
    }
  }
  check(
    'INT-06 長期ネット: 詰みが約1.2秒先の移動弾を、短期ネットでは撃てない注入直後に不発にする',
    preMove.enemyBulletIds.includes(movingId) && fizzledAtFrame > 0,
    `fizzledAtFrame = ${fizzledAtFrame}`,
  )

  // INT-07: 詰み完成が 1200ms 超先なら、どちらのネットも撃たない。
  // 配置は「7 エリア静止弾 + エリア 5 の低速移動弾 (vy=30、エリア 8 への
  // 到達は約 3.1 秒先で、先読み 1200ms では投影もエリア 8 に届かない)」。
  // 8 エリア静止 + 追加の 9 発目という形にしないのは実測上の理由がある:
  // 先読みシミュレーション内では静止弾も重力で流れるため、9 発あると
  // エリア同士の寄与が肩代わりし合って詰み判定が成立してしまう
  // (8 発構成の INT-04 では成立しない)。よって総数を 8 発に保ち、
  // 移動弾自体をエリア 5 の占有役として数える形で「射程外」を見る。
  // なお INT-06 の不発 seed が寿命内で残るため、不発なしの判定は
  // 「このシナリオの弾 id が seed に新規に現れないこと」で行う
  await driver.clearEnemyBullets()
  const idsC = await injectStaticAreas([0, 1, 2, 3, 4, 6, 7])
  const slowCenter = areaCenter(5)
  const slowId = await driver.injectBulletDirect({
    x: slowCenter.x,
    y: slowCenter.y,
    vx: 0,
    vy: 30,
    lifespan: 60000,
  })
  await driver.step(10)
  snapshot = await driver.snapshot()
  const scenarioIds = [...idsC.values(), slowId]
  check(
    'INT-07 射程外: 詰み完成が 1200ms 超先の配置では不発せず弾が不変',
    snapshot.fizzleSeeds.every(id => !scenarioIds.includes(id)) &&
      sameSet(snapshot.enemyBulletIds, scenarioIds),
    `fizzleSeeds = ${JSON.stringify(snapshot.fizzleSeeds)}, bullets = ${snapshot.enemyBulletIds.length}`,
  )

  // ============================================================ セッション D
  // INT-08〜11 (spawnEnemy 引き直し)。step を挟まないので既存敵は
  // スポーン位置 (y = ENEMY_SPAWN_Y) に留まり、候補 x = 110 + rng()*640、
  // 候補 vy は先頭の rng で決まる。既存敵と同列・同 vy の候補は
  // 敵同士の寄与が重なって enemySpawnOk=false、別列は true になる
  await freshGame()

  // INT-08: 既存敵なし、1 回目で OK (x=430, vy=150)
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.5])
  const before08 = (await driver.snapshot()).enemyCount
  const spawn08 = await driver.spawnEnemyNow()
  const after08 = (await driver.snapshot()).enemyCount
  check(
    'INT-08 spawnEnemy 1回目OK: スポーン成功し rng 消費は 4 (vy + 候補x + patternId + 射撃間隔)',
    spawn08.spawned === true && spawn08.rngCallsUsed === 4 && after08 === before08 + 1,
    JSON.stringify(spawn08),
  )

  // INT-09: 既存敵 (x=430, vy=150) に対し候補列 [NG(430), NG(430), OK(110)]
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.0, 0.5, 0.5])
  const spawn09 = await driver.spawnEnemyNow()
  const after09 = (await driver.snapshot()).enemyCount
  check(
    'INT-09 spawnEnemy 途中3回目OK: 引き直しが働き rng 消費は 6 (vy + 候補x×3 + 2)',
    spawn09.spawned === true && spawn09.rngCallsUsed === 6 && after09 === after08 + 1,
    JSON.stringify(spawn09),
  )

  // INT-10: 候補列 [NG(430)×7, OK(749)] で上限ちょうど 8 回目に成功
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.999, 0.5, 0.5])
  const spawn10 = await driver.spawnEnemyNow()
  const after10 = (await driver.snapshot()).enemyCount
  check(
    'INT-10 spawnEnemy 上限8回目OK: rng 消費は 11 (vy + 候補x×8 + 2)',
    spawn10.spawned === true && spawn10.rngCallsUsed === 11 && after10 === after09 + 1,
    JSON.stringify(spawn10),
  )

  // INT-11: 候補が全て NG (数列が尽きたら末尾反復で 0.5 = x=430 が続く)
  await driver.setRngSequence([0.5])
  const spawn11 = await driver.spawnEnemyNow()
  const after11 = (await driver.snapshot()).enemyCount
  check(
    'INT-11 spawnEnemy 全滅で見送り: スポーンせず rng 消費は 9 (vy + 候補x×8)、敵数は不変',
    spawn11.spawned === false && spawn11.rngCallsUsed === 9 && after11 === after10,
    JSON.stringify(spawn11),
  )

  // ============================================================ セッション E
  // INT-16〜18 (#28 の TC-L-33 / TC-L-34 / TC-L-32): レイアウト切替の配線。
  // 切替はフックの setLayoutById (main.ts の applyLayout と同じ順序で
  // setLayout を呼ぶが applied 状態は更新しないため ticker 再開で戻る)
  // で駆動する
  const approx = (a, b) => Math.abs(a - b) < 1e-9

  // INT-16 (TC-L-33): state が無い (タイトル画面) 状態での setLayout は
  // 例外なく、UI/背景/重力だけが切り替わる
  await driver.open(server.baseUrl)
  const setResult = await driver.page.evaluate(
    `(() => { try { window.__yatagarrageTest.setLayoutById('portrait'); return 'ok' } catch (e) { return 'error: ' + e.message } })()`,
  )
  snapshot = await driver.snapshot()
  check(
    'INT-16 state無し setLayout: 例外なく縦向きへ切り替わり、state は無いまま',
    setResult === 'ok' && snapshot.hasState === false && snapshot.layoutId === 'portrait',
    `result = ${setResult}, layoutId = ${snapshot.layoutId}`,
  )

  // INT-17 (TC-L-34 / 状態保持): 同一 id の setLayout は冪等で、切替では
  // プレイヤーが同エリア・同相対位置へ remap され、往復で一致する
  await freshGame()
  snapshot = await driver.snapshot()
  const startPos = { x: snapshot.playerX, y: snapshot.playerY }
  await driver.setLayout('landscape')
  snapshot = await driver.snapshot()
  check(
    'INT-17a 同一 id setLayout の冪等性: 横向き→横向きでプレイヤー座標は不変',
    snapshot.layoutId === 'landscape' &&
      approx(snapshot.playerX, startPos.x) &&
      approx(snapshot.playerY, startPos.y),
    `player = (${snapshot.playerX}, ${snapshot.playerY})`,
  )
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  const portraitPos = { x: snapshot.playerX, y: snapshot.playerY }
  check(
    'INT-17b 切替で状態保持: 中央エリア中心 (430,280) は縦向きの中央 (242,373.5) へ remap され selectedArea/score は不変',
    snapshot.layoutId === 'portrait' &&
      approx(snapshot.playerX, 242) &&
      approx(snapshot.playerY, 373.5) &&
      snapshot.selectedArea === 4 &&
      snapshot.score === 0,
    `player = (${snapshot.playerX}, ${snapshot.playerY}), selectedArea = ${snapshot.selectedArea}`,
  )
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-17c 同一 id setLayout の冪等性: 縦向き→縦向きでも座標は不変',
    approx(snapshot.playerX, portraitPos.x) && approx(snapshot.playerY, portraitPos.y),
    `player = (${snapshot.playerX}, ${snapshot.playerY})`,
  )
  await driver.setLayout('landscape')
  snapshot = await driver.snapshot()
  check(
    'INT-17d 往復一致: 縦向き→横向きでプレイヤー座標が往復前の値に戻る (誤差 1e-9 以内)',
    snapshot.layoutId === 'landscape' &&
      approx(snapshot.playerX, startPos.x) &&
      approx(snapshot.playerY, startPos.y) &&
      snapshot.selectedArea === 4,
    `player = (${snapshot.playerX}, ${snapshot.playerY})`,
  )

  // INT-18 (TC-L-32): 移動中の切替では経路が新幾何で再計画され、
  // 目的地は selectedArea のエリア中心 (新レイアウト) と一致する
  await driver.selectArea(0)
  snapshot = await driver.snapshot()
  const movingBefore = snapshot.pathLength > 0 && snapshot.selectedArea === 0
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-18 移動中切替の経路再計画: 目的地が縦向きエリア 0 の中心 (103.33, 124.5) へ組み直される',
    movingBefore &&
      snapshot.selectedArea === 0 &&
      snapshot.pathLength > 0 &&
      snapshot.pathDestination !== null &&
      approx(snapshot.pathDestination.x, 34 + (416 / 3) / 2) &&
      approx(snapshot.pathDestination.y, 747 / 6),
    `destination = ${JSON.stringify(snapshot.pathDestination)}, pathLength = ${snapshot.pathLength}`,
  )

  // INT-19 (#28 S1): 横→縦切替で新プレイエリアの x 範囲外 (±80px の
  // 危険度マージンの外) に残った敵は切替時に除去され、範囲内の敵は残る。
  // 敵の通常カリングは落下方向 (y) しか見ないため、除去は setLayout の
  // 責務。スポーン位置は rng 数列で決める (候補 x = 110 + rng × 640)
  await freshGame()
  await driver.setRngSequence([0.5, 0.921875]) // 候補 x = 700 (横向き右寄り)
  const spawnFar = await driver.spawnEnemyNow()
  const beforeFar = (await driver.snapshot()).enemyCount
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19a 切替時の敵除去: 横向き x=700 の敵は縦向き (右端 450 + マージン 80 = 530 の外) で除去される',
    spawnFar.spawned === true && beforeFar === 1 && snapshot.enemyCount === 0,
    `spawned = ${spawnFar.spawned}, before = ${beforeFar}, after = ${snapshot.enemyCount}`,
  )
  await driver.setLayout('landscape')
  await driver.setRngSequence([0.5, 0.296875]) // 候補 x = 300 (縦向きでも範囲内)
  const spawnNear = await driver.spawnEnemyNow()
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19b 切替時の敵保持: x=300 の敵は縦向きの範囲内のため除去されず残る',
    spawnNear.spawned === true && snapshot.enemyCount === 1,
    `spawned = ${spawnNear.spawned}, enemyCount = ${snapshot.enemyCount}`,
  )

  // ============================================================ セッション F/G
  // INT-20〜21 (#28 N2): 被弾演出 (シネマティック / ダート) の進行中に
  // setLayout を呼ぶと、GameScene.setLayout の配線がスナップショット
  // (焦点 / アンカー / 目標) を新幾何へ移すことを観測する。純粋関数
  // remapHitPresentationAcrossLayouts 自体は TC-L-41〜43 が担保済みで、
  // ここでは配線だけを見る。シナリオは無敵化せず、プレイヤーの居る
  // 中央エリアに静止弾を直接置いて本物の被弾 (赤エリア滞留) を通す。
  // 時間の前提: 初期無敵 2500ms が明けてから滞留 1000ms で被弾するため
  // 被弾は約 3500ms 時点。弾は重力で流れてエリア外へ出るため、観測
  // ループの中で定期的に中央へ静止弾を足し、赤を切らさない
  const PORTRAIT_PLAY = { left: 34, right: 450, top: 0, bottom: 747 }
  // areas.remapPointAcrossLayouts の再実装 (所在エリアとセル内相対位置を保つ)
  const remapPoint = (point, from, to) => {
    const cellW = g => (g.right - g.left) / 3
    const cellH = g => (g.bottom - g.top) / 3
    const col = Math.min(2, Math.max(0, Math.floor((point.x - from.left) / cellW(from))))
    const row = Math.min(2, Math.max(0, Math.floor((point.y - from.top) / cellH(from))))
    const relX = (point.x - (from.left + col * cellW(from))) / cellW(from)
    const relY = (point.y - (from.top + row * cellH(from))) / cellH(from)
    return { x: to.left + (col + relX) * cellW(to), y: to.top + (row + relY) * cellH(to) }
  }
  const startHitScenario = async () => {
    await driver.open(server.baseUrl)
    await driver.start()
    for (const pos of [
      { x: 380, y: 240 },
      { x: 430, y: 280 },
      { x: 480, y: 320 },
    ]) {
      await driver.injectBulletDirect({ ...pos, ...STATIC })
    }
  }
  const refillCenterBullet = () => driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })

  // INT-20: シネマティック進行中の切替でズーム焦点が新幾何へ移る
  await startHitScenario()
  snapshot = null
  for (let i = 0; i < 160 && snapshot === null; i++) {
    await driver.step(5)
    const s = await driver.snapshot()
    if (!s.playerAlive) snapshot = s
    else if (i % 6 === 5) await refillCenterBullet()
  }
  const focusAtHit = snapshot?.hitCinematicFocus ?? null
  await driver.step(5) // シネマティックを少し進めてから切り替える
  const focusBefore = (await driver.snapshot()).hitCinematicFocus
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  const expectedFocus = focusBefore ? remapPoint(focusBefore, PLAY, PORTRAIT_PLAY) : null
  check(
    'INT-20 シネマティック中の切替: ズーム焦点が縦向きの新幾何へ remap され、シネマティックは継続する (gameOver にならない)',
    focusAtHit !== null &&
      focusBefore !== null &&
      expectedFocus !== null &&
      snapshot.hitCinematicFocus !== null &&
      approx(snapshot.hitCinematicFocus.x, expectedFocus.x) &&
      approx(snapshot.hitCinematicFocus.y, expectedFocus.y) &&
      !snapshot.gameOver,
    `focusBefore = ${JSON.stringify(focusBefore)}, after = ${JSON.stringify(snapshot.hitCinematicFocus)}, expected = ${JSON.stringify(expectedFocus)}`,
  )

  // INT-21: ダート進行中 (締切前 350ms の窓) の切替でアンカーと目標が
  // 新幾何へ移る。窓は約 21 フレームあるため 2 フレーム刻みの観測で捕まえる
  await startHitScenario()
  let dartBefore = null
  for (let i = 0; i < 300 && dartBefore === null; i++) {
    await driver.step(2)
    const s = await driver.snapshot()
    if (s.playerAlive && s.hitDartAnchor !== null && s.hitDartTarget !== null) dartBefore = s
    else if (i % 15 === 14) await refillCenterBullet()
  }
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  const expectedAnchor = dartBefore ? remapPoint(dartBefore.hitDartAnchor, PLAY, PORTRAIT_PLAY) : null
  const expectedTarget = dartBefore ? remapPoint(dartBefore.hitDartTarget, PLAY, PORTRAIT_PLAY) : null
  check(
    'INT-21 ダート中の切替: アンカーと目標が縦向きの新幾何へ remap される',
    dartBefore !== null &&
      expectedAnchor !== null &&
      expectedTarget !== null &&
      snapshot.hitDartAnchor !== null &&
      snapshot.hitDartTarget !== null &&
      approx(snapshot.hitDartAnchor.x, expectedAnchor.x) &&
      approx(snapshot.hitDartAnchor.y, expectedAnchor.y) &&
      approx(snapshot.hitDartTarget.x, expectedTarget.x) &&
      approx(snapshot.hitDartTarget.y, expectedTarget.y),
    `anchorBefore = ${JSON.stringify(dartBefore?.hitDartAnchor)}, after = ${JSON.stringify(snapshot.hitDartAnchor)}, targetBefore = ${JSON.stringify(dartBefore?.hitDartTarget)}, after = ${JSON.stringify(snapshot.hitDartTarget)}`,
  )

  // ============================================================ セッション H〜U
  // INT-N / INT-D / INT-S / INT-L (#33): 開幕タイムラインのランダム化。
  //
  // 前提条件 (開始手順の必須順序): 新規セッションでは open() →
  // setRngSequence() → start() の順で始める。開始後に数列を差しても
  // initWithState の開幕抽選 (rng 1 回) は終わっているため、開幕を
  // 決定論化できない (現行 freshGame の順序では守れないので、以下の
  // セッションでは freshGame を使わず startWithSequence を使う)。
  //
  // 検証済みの数式:
  // - 初回スポーン絶対時刻 T = 2000 + 1000·r (r = 開始時に消費する rng)。
  //   スポーンゲートは elapsedMs - enemySpawnAt >= 1000 の等号含みで発火
  // - 初弾遅延 D = 1000 + 1000·s (s = 射撃間隔の抽選値。間隔 I = 800 + 700·s)。
  //   発射判定は elapsedMs >= nextShootAt の等号含み。新規抽選は無く、
  //   spawnEnemy の rng 消費は従来通り (成功時 4、引き直し成功時 6/11、
  //   全滅時 9)
  // - 観測シームの限界: スナップショットは enemySpawnAt / nextShootAt を
  //   公開していないため、観測できるのは enemyCount の遷移フレームと
  //   enemyBulletIds の出現フレームのみ。deltaMs=1 の 1ms 刻みで境界を詰める
  // - gate 経由スポーンの数列は [r, vy, 候補x, patternId, s] の順、
  //   spawnEnemyNow の数列は [vy, 候補x…, patternId, s] の順 (s は最後)。
  //   patternId 位置は 0 (パターン 1: 扇状 5-way、即時発射で初弾を
  //   観測できる) に固定する。1 を入れると patternId が範囲外になる
  //   ハザードがあるため使わない
  // - 担保外: 復元 state (elapsedMs > 0) での起点相対スポーンは、現行
  //   フックに任意 state 注入の窓口が無く検証不能なため対象外とする
  const startWithSequence = async (sequence, { invincible = true } = {}) => {
    await driver.open(server.baseUrl)
    await driver.setRngSequence(sequence)
    await driver.start()
    if (invincible) await driver.setInvincible(true)
  }

  // ---- セッション H: INT-N1 (r=0 のスポーン境界) + INT-D1 (s=0 の初弾
  // 境界) + INT-S3 (合算境界)。数列 [r, vy, x, patternId, s] = [0, .5, .5, 0, 0]
  await startWithSequence([0, 0.5, 0.5, 0, 0])
  await driver.step(1999, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt1999 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N1 初回スポーン下限: r=0 で 1999ms は敵0、2000ms で敵1 (窓の下限が閉区間)',
    noEnemyAt1999 && snapshot.enemyCount === 1,
    `enemyCount at 2000ms = ${snapshot.enemyCount}`,
  )
  await driver.step(999, 1)
  snapshot = await driver.snapshot()
  const noBulletAt2999 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D1 初弾遅延下限: s=0 でスポーン (2000ms) の +999ms は弾なし、+1000ms で初弾',
    noBulletAt2999 && snapshot.enemyBulletIds.length > 0,
    `bullets at 3000ms = ${snapshot.enemyBulletIds.length}`,
  )
  check(
    'INT-S3 合算境界: r=0 かつ s=0 で初発は絶対時刻 3000ms (2999ms では弾なし)',
    noBulletAt2999 && snapshot.elapsedMs === 3000 && snapshot.enemyBulletIds.length > 0,
    `elapsedMs = ${snapshot.elapsedMs}, bullets = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション I: INT-N2 (r=0.5)
  await startWithSequence([0.5, 0.5, 0.5, 0, 0])
  await driver.step(2499, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2499 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N2 初回スポーン中点: r=0.5 で 2499ms は敵0、2500ms で敵1',
    noEnemyAt2499 && snapshot.enemyCount === 1,
    `enemyCount at 2500ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション J: INT-N3 (r=0.999)
  await startWithSequence([0.999, 0.5, 0.5, 0, 0])
  await driver.step(2998, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2998 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N3 初回スポーン上限手前: r=0.999 で 2998ms は敵0、2999ms で敵1',
    noEnemyAt2998 && snapshot.enemyCount === 1,
    `enemyCount at 2999ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション K: INT-N4 (r=1 で上限が閉区間)
  await startWithSequence([1, 0.5, 0.5, 0, 0])
  await driver.step(2999, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2999 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N4 初回スポーン上限: r=1 で 2999ms は敵0、3000ms で敵1 (窓の上限が閉区間)',
    noEnemyAt2999 && snapshot.enemyCount === 1,
    `enemyCount at 3000ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション L: INT-N5 (リスタート再抽選)。単一数列で通す:
  // [開始1回目 r=0, 敵1の vy/x/pattern/s, 開始2回目 r=0.5, 敵2の vy/x/pattern/s]
  await startWithSequence([0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0.5, 0, 0])
  await driver.step(2000, 1)
  const firstRunCount = (await driver.snapshot()).enemyCount
  await driver.start()
  await driver.setInvincible(true)
  snapshot = await driver.snapshot()
  const clearedOnRestart = snapshot.enemyCount === 0 && snapshot.elapsedMs === 0
  await driver.step(2499, 1)
  const beforeSecondSpawn = (await driver.snapshot()).enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N5 リスタート再抽選: 2 回目の開始で旧敵は残らず、スポーンは開始抽選の 2 回目 (r=0.5) に従い 2500ms',
    firstRunCount === 1 &&
      clearedOnRestart &&
      beforeSecondSpawn === 0 &&
      snapshot.enemyCount === 1,
    `first = ${firstRunCount}, cleared = ${clearedOnRestart}, at 2499ms = ${beforeSecondSpawn}, at 2500ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション M: INT-N6 (二重開始)。rngCallCount は絶対値でなく
  // 開始前後の差分で見る (開始抽選が 2 回で +2 になることだけを守る)
  await driver.open(server.baseUrl)
  const countBeforeStarts = await driver.rngCallCount()
  await driver.setRngSequence([0.5, 0.25, 0.5, 0.5, 0, 0])
  await driver.start()
  await driver.start()
  await driver.setInvincible(true)
  const countAfterStarts = await driver.rngCallCount()
  await driver.step(2249, 1)
  const beforeDoubleSpawn = (await driver.snapshot()).enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N6 二重開始: フレームを進めず startGame 連続 2 回でも例外なく rng 消費は +2、スポーンは 2 回目の抽選 (r=0.25 → 2250ms) に従う',
    countAfterStarts - countBeforeStarts === 2 &&
      beforeDoubleSpawn === 0 &&
      snapshot.enemyCount === 1,
    `rngDiff = ${countAfterStarts - countBeforeStarts}, enemyCount at 2250ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション N: INT-D2 (gate 経由、s=0.5)。スポーン S = 2000ms
  await startWithSequence([0, 0.5, 0.5, 0, 0.5])
  await driver.step(2000, 1)
  const spawnedD2 = (await driver.snapshot()).enemyCount === 1
  await driver.step(1499, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3499 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D2 初弾遅延中点: s=0.5 でスポーン +1499ms は弾なし、+1500ms で初弾',
    spawnedD2 && noBulletAt3499 && snapshot.enemyBulletIds.length > 0,
    `bullets at S+1500ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション O: INT-D3 (gate 経由、s=0.999)。スポーン S = 2000ms。
  // D1 (1000) → D2 (1500) → D3 (1999) の横並びで写像の単調性も担保する
  await startWithSequence([0, 0.5, 0.5, 0, 0.999])
  await driver.step(2000, 1)
  const spawnedD3 = (await driver.snapshot()).enemyCount === 1
  await driver.step(1998, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3998 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D3 初弾遅延上限手前: s=0.999 でスポーン +1998ms は弾なし、+1999ms で初弾',
    spawnedD3 && noBulletAt3998 && snapshot.enemyBulletIds.length > 0,
    `bullets at S+1999ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション P: INT-D4 (spawnEnemyNow の敵の初弾) + INT-D7 (2 発目
  // は射撃間隔 I)。開始抽選 r=0.999 で gate は 2999ms まで来ないため、
  // 観測窓 (〜1800ms) は spawnEnemyNow の敵だけで決まる
  await startWithSequence([0.999])
  await driver.setRngSequence([0.5, 0.5, 0, 0])
  const spawnD4 = await driver.spawnEnemyNow()
  await driver.step(999, 1)
  snapshot = await driver.snapshot()
  const noBulletAt999 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const firstShotIds = snapshot.enemyBulletIds
  check(
    'INT-D4 2体目以降も同じ写像: spawnEnemyNow の敵も s=0 でスポーン +999ms は弾なし、+1000ms で初弾 (rng 消費 4)',
    spawnD4.spawned === true &&
      spawnD4.rngCallsUsed === 4 &&
      noBulletAt999 &&
      firstShotIds.length > 0,
    `spawn = ${JSON.stringify(spawnD4)}, bullets at +1000ms = ${firstShotIds.length}`,
  )
  // 2 発目の観測は id の差分で取る (1 発目の弾がカリングで消えても、
  // 「新しい id が出ていない」こと自体は壊れないため)
  await driver.step(799, 1)
  snapshot = await driver.snapshot()
  const noNewBulletAt1799 = snapshot.enemyBulletIds.every(id => firstShotIds.includes(id))
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D7 2発目は射撃間隔 I で来る: s=0 では初弾 (+1000ms) の +799ms まで新弾なし、+800ms (I=800) で新弾が出る',
    noNewBulletAt1799 && snapshot.enemyBulletIds.some(id => !firstShotIds.includes(id)),
    `bullets at +1800ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション Q: INT-D5 (引き直し成功時も遅延は s のみで決まる)。
  // 既存敵 A は s=0.999 で初弾が 1999ms のため、1000ms 時点の弾は
  // 引き直し敵 B (s=0) の初弾だと特定できる
  await startWithSequence([0.999])
  await driver.setRngSequence([0.5, 0.5, 0, 0.999])
  const spawnD5A = await driver.spawnEnemyNow()
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.0, 0, 0])
  const spawnD5B = await driver.spawnEnemyNow()
  await driver.step(999, 1)
  snapshot = await driver.snapshot()
  const noBulletAt999D5 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D5 引き直し成功時も遅延は s のみ: 消費 6 (候補x×3) の敵も s=0 でスポーン +1000ms に初弾',
    spawnD5A.spawned === true &&
      spawnD5B.spawned === true &&
      spawnD5B.rngCallsUsed === 6 &&
      noBulletAt999D5 &&
      snapshot.enemyBulletIds.length > 0,
    `spawnB = ${JSON.stringify(spawnD5B)}, bullets at +1000ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション R: INT-D6 (gate の全試行失敗と次回試行)。
  // gate (2000ms) の直前に x=430・vy=150 の敵を置き、gate の候補を
  // 全て x=430 (数列の末尾反復) にすると既存敵と寄与が重なり全滅する
  await startWithSequence([0])
  await driver.step(1999, 1)
  await driver.setRngSequence([0.5, 0.5, 0, 0.999])
  const spawnD6A = await driver.spawnEnemyNow()
  await driver.setRngSequence([0.5])
  const countBeforeGate = await driver.rngCallCount()
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const countAfterGate = await driver.rngCallCount()
  check(
    'INT-D6a gate 全試行失敗: 全候補が弾かれると敵は増えず、rng 消費は 9 (vy + 候補x×8)',
    spawnD6A.spawned === true &&
      snapshot.enemyCount === 1 &&
      countAfterGate - countBeforeGate === 9,
    `enemyCount = ${snapshot.enemyCount}, rngDiff = ${countAfterGate - countBeforeGate}`,
  )
  await driver.step(999, 1)
  snapshot = await driver.snapshot()
  const countAt2999 = snapshot.enemyCount
  const rngAt2999 = await driver.rngCallCount()
  await driver.step(1, 1)
  const rngAt3000 = await driver.rngCallCount()
  check(
    'INT-D6b 次回試行は +1000ms 後: 2999ms までは再試行せず (敵数・消費不変)、3000ms で gate が再試行する (消費が増える)',
    countAt2999 === 1 && rngAt2999 === countAfterGate && rngAt3000 > rngAt2999,
    `rng 2999ms = ${rngAt2999}, 3000ms = ${rngAt3000}`,
  )

  // ---- セッション S: INT-S1 (安全マージン)。無敵化はしない (本物の
  // 無敵期間 2500ms で見る)。s=0.999 で初弾は 3999ms のため、無敵期間中は
  // 敵本体だけの寄与 (最大でも 1 体 1.7 程度) しか危険度に乗らない
  await startWithSequence([0, 0.5, 0.5, 0, 0.999], { invincible: false })
  let allSafeDuringInvincibility = true
  let spawnedDuringInvincibility = false
  let aliveThroughInvincibility = false
  for (let t = 0; t < 2500; t += 25) {
    await driver.step(25, 1)
    snapshot = await driver.snapshot()
    if (!snapshot.dangerScores.every(score => score < 2.2)) {
      allSafeDuringInvincibility = false
    }
    if (snapshot.enemyCount === 1) spawnedDuringInvincibility = true
    aliveThroughInvincibility = snapshot.playerAlive && !snapshot.gameOver
  }
  check(
    'INT-S1 安全マージン: r=0 のスポーン (2000ms) が無敵期間内でも、無敵終了 (2500ms) まで全エリア dangerScores < 2.2 かつプレイヤー生存',
    allSafeDuringInvincibility && spawnedDuringInvincibility && aliveThroughInvincibility,
    `dangerScores at 2500ms = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
  )

  // ---- セッション T: INT-S2 (2 体目は gate 間隔であって再抽選ではない)。
  // 数列: [r=0, 敵1の vy/x/pattern/s=0.999, 敵2の vy/x=110/pattern/s]
  await startWithSequence([0, 0.5, 0.5, 0, 0.999, 0.5, 0.0, 0, 0.999])
  await driver.step(2999, 1)
  snapshot = await driver.snapshot()
  const countAt2999S2 = snapshot.enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-S2 2体目は gate 間隔: 初回スポーン (2000ms) から 1000ms 後の 3000ms に 2 体目が出る',
    countAt2999S2 === 1 && snapshot.enemyCount === 2,
    `enemyCount at 2999ms = ${countAt2999S2}, at 3000ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション U: INT-L1 (縦向きでも開幕抽選は同じ)。
  // setLayoutById は ticker を止めたまま step で進める (再開すると
  // refreshLayout が本番レイアウトへ戻すため)
  await driver.open(server.baseUrl)
  await driver.setRngSequence([0.5, 0.5, 0.5, 0, 0])
  await driver.setLayout('portrait')
  await driver.start()
  await driver.setInvincible(true)
  await driver.step(2499, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2499Portrait = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-L1 縦向きでも開幕抽選は同じ: portrait で r=0.5 のスポーンは 2500ms (2499ms では敵0)',
    noEnemyAt2499Portrait && snapshot.enemyCount === 1 && snapshot.layoutId === 'portrait',
    `layoutId = ${snapshot.layoutId}, enemyCount at 2500ms = ${snapshot.enemyCount}`,
  )
}
