// 統合テストケース INT-01〜INT-35 + INT-N / INT-D / INT-S / INT-L (Issue #22、
// INT-16〜19 は #28、
// INT-20〜21 は #28 のレビュー指摘 N2: 被弾演出中のレイアウト切替配線、
// INT-22〜33 は #32: 被弾シネマティックの完全凍結 pair と凍結弾決定の配線、
// INT-34〜35 は #32 のレビュー指摘 M-1 / N-1: シネマティック中の
// セーフティネットによる凍結弾の除去防止とカラスのトレイル追加停止、
// INT-N / INT-D / INT-S / INT-L は #33: 開幕タイムラインのランダム化、
// INT-G は #37: 打ち上げ玉モデルの開花ライフサイクル。
// INT-08〜11 / INT-19 / INT-N / INT-D / INT-S / INT-L は #37 で
// 玉モデル (打ち上げ→開花の一発完結) の前提に追随済み)
// INT-F1〜F4 は #41: フッターメタ帯のシーン連動 (main.ts の実配線)、
// INT-T1〜T4 は #43: トランジット露出の GameScene 配線)
//
// GameScene の「配線」を守るケース群。判定・境界・純粋性はユニット
// (src/game/spawnGuard.test.ts 等) が担保済みなので、ここでは
// 「GameScene がそれらを正しい順序・引数・タイミングで呼ぶか」だけを見る。
// 実行は run.mjs から呼ばれる (npm run test:integration でスモーク + 全 INT)。
//
// セッション (ページ再読込) 単位で状態を隔離する。理由:
// - 敵の自動打ち上げは初回が開始 2000〜3000ms (gate 間隔 1000ms)。
//   セッション内の累計 step を初回窓より手前に抑えれば、自動打ち上げの
//   玉が危険度へ混入しない
// - 敵を消すフックは無いので、打ち上げ系ケースは専用セッションに寄せる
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
  // INT-31 (#32) 用: 以後の全セッションで console error / warn と
  // window error を収集する (ページ遷移を跨いで残るよう
  // addScriptToEvaluateOnNewDocument で仕込む)
  await driver.page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__consoleIssues = [];
      const origError = console.error.bind(console);
      const origWarn = console.warn.bind(console);
      console.error = (...args) => { window.__consoleIssues.push('error: ' + args.map(String).join(' ')); origError(...args); };
      console.warn = (...args) => { window.__consoleIssues.push('warn: ' + args.map(String).join(' ')); origWarn(...args); };
      window.addEventListener('error', event => window.__consoleIssues.push('window error: ' + event.message));`,
  })
  // #32 用ヘルパー: 敵弾 id から論理座標を引く / キー入力でスキップを
  // 駆動する / 無敵化なしで開始して本物の被弾 (赤エリア滞留) を通す
  const posOf = (snap, id) => snap.enemyBulletPositions.find(p => p.id === id) ?? null
  const dispatchKey = () =>
    driver.page.evaluate(
      `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1' })); true`,
    )
  const startHitGame = async () => {
    await driver.open(server.baseUrl)
    await driver.start()
    await driver.setInvincible(false)
  }
  const stepUntilHit = async (maxFrames = 600) => {
    let s = await driver.snapshot()
    let frames = 0
    while (s.playerAlive && frames < maxFrames) {
      await driver.step(2)
      frames += 2
      s = await driver.snapshot()
    }
    return s
  }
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
  // INT-08〜11 (launchShell 引き直し、#37 で玉モデルに追随)。step を
  // 挟まないので既存玉は打ち上げ位置 (y = プレイエリア下端 + 20) に
  // 留まり、候補 x = 110 + rng()*640、候補 vy0 は先頭の rng で決まる。
  // 既存玉と同列・同 vy0 の候補は玉同士の寄与が重なって
  // enemySpawnOk=false、別列は true になる。
  // launchShell の rng 消費は 1 (vy0) + 試行回数 (候補 x) +
  // (成功時 1: patternId)。導火時間は vy0 から決定論的に導かれ、
  // 追加の消費は無い
  await freshGame()

  // INT-08: 既存玉なし、1 回目で OK (x=430, vy0=-450)
  await driver.setRngSequence([0.5, 0.5, 0.5])
  const before08 = (await driver.snapshot()).enemyCount
  const spawn08 = await driver.spawnEnemyNow()
  const after08 = (await driver.snapshot()).enemyCount
  check(
    'INT-08 launchShell 1回目OK: 打ち上げ成功し rng 消費は 3 (vy0 + 候補x + patternId)',
    spawn08.spawned === true && spawn08.rngCallsUsed === 3 && after08 === before08 + 1,
    JSON.stringify(spawn08),
  )

  // INT-09: 既存玉 (x=430, vy0=-450) に対し候補列 [NG(430), NG(430), OK(110)]
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.0, 0.5])
  const spawn09 = await driver.spawnEnemyNow()
  const after09 = (await driver.snapshot()).enemyCount
  check(
    'INT-09 launchShell 途中3回目OK: 引き直しが働き rng 消費は 5 (vy0 + 候補x×3 + patternId)',
    spawn09.spawned === true && spawn09.rngCallsUsed === 5 && after09 === after08 + 1,
    JSON.stringify(spawn09),
  )

  // INT-10: 候補列 [NG(430)×7, OK(749)] で上限ちょうど 8 回目に成功
  await driver.setRngSequence([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.9984375, 0.5])
  const spawn10 = await driver.spawnEnemyNow()
  const after10 = (await driver.snapshot()).enemyCount
  check(
    'INT-10 launchShell 上限8回目OK: rng 消費は 10 (vy0 + 候補x×8 + patternId)',
    spawn10.spawned === true && spawn10.rngCallsUsed === 10 && after10 === after09 + 1,
    JSON.stringify(spawn10),
  )

  // INT-11: 候補が全て NG (数列が尽きたら末尾反復で 0.5 = x=430 が続く)。
  // 全滅時は patternId を引かないため消費は 9 (vy0 + 候補x×8) で、
  // 成功時 (INT-08 の 3) と内訳が違うことが消費数の意味になる
  await driver.setRngSequence([0.5])
  const spawn11 = await driver.spawnEnemyNow()
  const after11 = (await driver.snapshot()).enemyCount
  check(
    'INT-11 launchShell 全滅で見送り: 打ち上げず rng 消費は 9 (vy0 + 候補x×8、patternId は引かない)、敵数は不変',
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

  // INT-19 (#28 S1、#37 で玉モデルに追随): 横→縦切替で新プレイエリアの
  // x 範囲外 (±80px の危険度マージンの外) に残った玉は切替時に除去され、
  // 範囲内の玉は残る。玉の通常の消滅は開花 (burstAt) でしか起きない
  // ため、除去は setLayout の責務。打ち上げ位置は rng 数列で決める
  // (数列は [vy0, 候補 x, patternId] の順で、候補 x = 110 + rng × 640。
  // patternId は末尾反復の値から引かれるが観測には使わない)
  await freshGame()
  await driver.setRngSequence([0.5, 0.921875]) // 候補 x = 700 (横向き右寄り)
  const spawnFar = await driver.spawnEnemyNow()
  const beforeFar = (await driver.snapshot()).enemyCount
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19a 切替時の玉除去: 横向き x=700 の玉は縦向き (右端 450 + マージン 80 = 530 の外) で除去される',
    spawnFar.spawned === true && beforeFar === 1 && snapshot.enemyCount === 0,
    `spawned = ${spawnFar.spawned}, before = ${beforeFar}, after = ${snapshot.enemyCount}`,
  )
  await driver.setLayout('landscape')
  await driver.setRngSequence([0.5, 0.296875]) // 候補 x = 300 (縦向きでも範囲内)
  const spawnNear = await driver.spawnEnemyNow()
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19b 切替時の玉保持: x=300 の玉は縦向きの範囲内のため除去されず残る',
    spawnNear.spawned === true && snapshot.enemyCount === 1,
    `spawned = ${spawnNear.spawned}, enemyCount = ${snapshot.enemyCount}`,
  )

  // INT-19c/d (#37): 除去判定は厳密な > (x > right + 80) のため、
  // 境界ちょうど x=530 (= 450 + 80) の玉は保持され、x=531 で除去される
  await freshGame()
  await driver.setRngSequence([0.5, 0.65625, 0]) // 候補 x = 530 (境界ちょうど)
  const spawnEdge = await driver.spawnEnemyNow()
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19c 切替除去の境界 (保持): x=530 の玉は right+80 ちょうどのため除去されず残る',
    spawnEdge.spawned === true && snapshot.enemyCount === 1,
    `spawned = ${spawnEdge.spawned}, enemyCount = ${snapshot.enemyCount}`,
  )
  await freshGame()
  await driver.setRngSequence([0.5, 0.6578125, 0]) // 候補 x = 531 (境界の 1px 外)
  const spawnOutside = await driver.spawnEnemyNow()
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  check(
    'INT-19d 切替除去の境界 (除去): x=531 の玉は right+80 を超えるため除去される',
    spawnOutside.spawned === true && snapshot.enemyCount === 0,
    `spawned = ${spawnOutside.spawned}, enemyCount = ${snapshot.enemyCount}`,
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

  // ============================================================ セッション H
  // INT-22〜24・26〜30・32〜33 (#32): 被弾シネマティックの完全凍結 pair と
  // 凍結弾決定の配線。シナリオは無敵化せず (setInvincible(false) で初期
  // 無敵 2500ms を解除し)、中央エリアの滞留で本物の被弾を通す。
  // 被弾は開始から約 1 秒 (赤グレース) で起き、敵の初回射撃
  // (スポーン +1500ms) より前に収まるため、自動スポーンの干渉は小さい

  // INT-22 (I-01/I-02): intercept で当たった移動弾とカラスが完全凍結する。
  // 中央を横切る同速の移動弾 2 発 (M1 が先行) だけで赤を保つ: 1 発の
  // 寄与は最大 2.65 で、締切 (赤化から 1000ms) までは先行弾の投影が
  // セル内に残り続ける。締切予測位置がカラスに最も近いのは先行弾
  await startHitGame()
  const dartMovingId = await driver.injectBulletDirect({
    x: 340,
    y: 280,
    vx: 60,
    vy: 0,
    lifespan: 60000,
  })
  await driver.injectBulletDirect({ x: 270, y: 280, vx: 60, vy: 0, lifespan: 60000 })
  const farMovingId = await driver.injectBulletDirect({
    x: 150,
    y: 80,
    vx: 150,
    vy: 0,
    lifespan: 60000,
  })
  snapshot = await stepUntilHit()
  const frozenId = snapshot.hitCinematicFrozenBulletId
  const frozenAtHit = posOf(snapshot, frozenId)
  const farAtHit = posOf(snapshot, farMovingId)
  const playerAtHit = { x: snapshot.playerX, y: snapshot.playerY }
  const frozenTrailAtHit = snapshot.trailPointCounts[String(frozenId)] ?? -1
  await driver.step(5)
  const midSnapshot = await driver.snapshot()
  const frozenTrailMid = midSnapshot.trailPointCounts[String(frozenId)] ?? -1
  await driver.step(15)
  snapshot = await driver.snapshot()
  const frozenAfter = posOf(snapshot, frozenId)
  const farAfter = posOf(snapshot, farMovingId)
  check(
    'INT-22 完全凍結 pair: intercept の移動弾が凍結弾になり、カラスと共にシネマティック中の座標が完全不変',
    frozenId === dartMovingId &&
      frozenAtHit !== null &&
      frozenAfter !== null &&
      frozenAfter.x === frozenAtHit.x &&
      frozenAfter.y === frozenAtHit.y &&
      snapshot.playerX === playerAtHit.x &&
      snapshot.playerY === playerAtHit.y,
    `frozenId = ${frozenId} (moving = ${dartMovingId}), frozenAtHit = ${JSON.stringify(frozenAtHit)}, after = ${JSON.stringify(frozenAfter)}`,
  )

  // INT-23 (I-03): 非凍結の移動弾はシネマティック中もスローモーション
  // (x0.12) 分だけ進む。上のセッションの継続で、20 フレーム
  // (実時間 333ms → ゲーム内 40ms) の前後差を見る
  check(
    'INT-23 非凍結弾のスローモーション: 20 フレームで vx x 0.12 相当 (約 6px) だけ進み、凍結弾との差が出る',
    farAtHit !== null &&
      farAfter !== null &&
      Math.abs(farAfter.x - farAtHit.x - 6) < 2.5 &&
      Math.abs(farAfter.y - farAtHit.y) < 3,
    `dx = ${farAfter && farAtHit ? farAfter.x - farAtHit.x : 'n/a'}, dy = ${farAfter && farAtHit ? farAfter.y - farAtHit.y : 'n/a'}`,
  )

  // INT-32 (I-08): 凍結弾のトレイルには新規点が追加されない (既存点は
  // 通常の減衰で消えていく)。非凍結の移動弾のトレイルは上限付近を保つ
  check(
    'INT-32 凍結弾トレイル: シネマティック中に凍結弾のトレイル点は増えず減衰で消え、非凍結弾の点は保たれる',
    frozenTrailAtHit > 0 &&
      frozenTrailMid <= frozenTrailAtHit &&
      (snapshot.trailPointCounts[String(frozenId)] ?? -1) === 0 &&
      (snapshot.trailPointCounts[String(farMovingId)] ?? 0) >= 8,
    `frozen trail: hit = ${frozenTrailAtHit}, mid = ${frozenTrailMid}, after = ${snapshot.trailPointCounts[String(frozenId)]}, far = ${snapshot.trailPointCounts[String(farMovingId)]}`,
  )

  // INT-24 (I-04): clamped 経路。セル内に来る弾が無い配置は、中央エリアを
  // 高速で落下し抜ける弾 (vy=+6000、1 フレームで 100px 進む) を毎フレーム
  // 補充して作る: 実在弾はセル内に居て赤を保つ (実在 3 発 + 直下の接近で
  // 3.35) が、締切時点の予測位置は最小の先読み (1 フレーム分) でも全て
  // セル外 (下方) になるため計画は clamped になり、最寄り弾が凍結して
  // パフも出る。vy を大きく取るのは、重力源の近傍通過で速度が揺れても
  // 予測位置がセル内へ戻らないマージンを確保するため。
  // step の delta は 24ms にする: 既定の 1000/60ms では猶予 1000ms が
  // ちょうど 60 フレームに一致し、浮動小数の残差で締切直前の計画の
  // 先読みがほぼ 0 になって「現在位置がセル内 = intercept」に化ける
  // 退化が起きるため、締切がフレーム間に落ち、最後の計画フレームでも
  // 先読みが 16ms 分 (落下 96px) 残る刻みを選ぶ
  await startHitGame()
  const streamIds = []
  let dartSnapshot = null
  let hitSnapshot = null
  for (let i = 0; i < 400 && hitSnapshot === null; i++) {
    for (const y of [160, 185, 210, 260, 310]) {
      streamIds.push(
        await driver.injectBulletDirect({ x: 430, y, vx: 0, vy: 6000, lifespan: 60000 }),
      )
    }
    await driver.step(1, 24)
    const s = await driver.snapshot()
    if (dartSnapshot === null && s.hitDartTarget !== null) dartSnapshot = s
    if (!s.playerAlive) hitSnapshot = s
  }
  const streamFrozenId = hitSnapshot?.hitCinematicFrozenBulletId ?? null
  const streamFrozenAtHit = hitSnapshot ? posOf(hitSnapshot, streamFrozenId) : null
  await driver.step(10)
  snapshot = await driver.snapshot()
  const streamFrozenAfter = posOf(snapshot, streamFrozenId)
  check(
    'INT-24 clamped の凍結: 計画は clamped で目標がセル下端の inset へ張り付き、被弾で最寄り弾が凍結してパフ (fizzle seed) が出る',
    dartSnapshot !== null &&
      dartSnapshot.hitDartMode === 'clamped' &&
      Math.abs(dartSnapshot.hitDartTarget.y - ((560 * 2) / 3 - 16)) < 1e-6 &&
      Math.abs(dartSnapshot.hitDartTarget.x - 430) < 25 &&
      streamFrozenId !== null &&
      streamIds.includes(streamFrozenId) &&
      (hitSnapshot?.fizzleSeeds ?? []).includes(streamFrozenId) &&
      streamFrozenAtHit !== null &&
      streamFrozenAfter !== null &&
      streamFrozenAfter.x === streamFrozenAtHit.x &&
      streamFrozenAfter.y === streamFrozenAtHit.y,
    `mode = ${dartSnapshot?.hitDartMode}, target = ${JSON.stringify(dartSnapshot?.hitDartTarget)}, frozen = ${streamFrozenId}, seeds = ${JSON.stringify(hitSnapshot?.fizzleSeeds)}`,
  )

  // INT-25 (I-06): plan = null 経路。計画窓 (締切前 350ms) の手前から
  // 1 フレームで締切を跨ぐと、ダート計画が無いまま被弾が確定する。
  // その場合の凍結弾は最寄り弾 (ここでは唯一の弾) で、凍結位相時刻は
  // 被弾フレームの elapsedMs と一致する
  await startHitGame()
  const onlyBulletId = await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  await driver.step(25)
  const beforeJump = await driver.snapshot()
  await driver.step(1, 700)
  snapshot = await driver.snapshot()
  check(
    'INT-25 plan なし被弾: 計画が無いまま締切を跨いだ被弾では最寄り (唯一) の弾が凍結し、凍結位相は被弾フレームの elapsedMs と一致する',
    beforeJump.hitDartTarget === null &&
      !snapshot.playerAlive &&
      snapshot.hitCinematicFrozenBulletId === onlyBulletId &&
      snapshot.hitCinematicFrozenPhaseMs === snapshot.elapsedMs,
    `before = target ${JSON.stringify(beforeJump.hitDartTarget)}, frozen = ${snapshot.hitCinematicFrozenBulletId} (only = ${onlyBulletId}), phase = ${snapshot.hitCinematicFrozenPhaseMs}, elapsed = ${snapshot.elapsedMs}`,
  )

  // INT-26 (I-07): 凍結弾は寿命を超過してもシネマティック中は除去されない。
  // 寿命 1030ms の静止弾で被弾させ (被弾は約 1010ms)、その後ゲーム内
  // 時間が寿命を過ぎても実弾に残ることを見る
  await startHitGame()
  const shortLifeId = await driver.injectBulletDirect({
    x: 430,
    y: 280,
    vx: 0,
    vy: 0,
    lifespan: 1030,
  })
  for (let i = 0; i < 40; i++) {
    await driver.step(5, 10)
    snapshot = await driver.snapshot()
    if (!snapshot.playerAlive) break
  }
  await driver.step(15)
  await driver.step(15)
  snapshot = await driver.snapshot()
  check(
    'INT-26 凍結弾の寿命超過: 寿命 1030ms を過ぎたゲーム内時間でも凍結弾は除去されず残る',
    snapshot.hitCinematicFrozenBulletId === shortLifeId &&
      snapshot.elapsedMs > 1030 &&
      snapshot.enemyBulletIds.includes(shortLifeId),
    `elapsed = ${snapshot.elapsedMs}, frozen = ${snapshot.hitCinematicFrozenBulletId}, bullets = ${JSON.stringify(snapshot.enemyBulletIds)}`,
  )

  // INT-27 (I-09): スキップは 1000ms 未満の入力では効かず、1000ms 経過後の
  // 入力で即ゲームオーバーになる
  await startHitGame()
  await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  snapshot = await stepUntilHit()
  while ((snapshot.hitCinematicElapsedRealMs ?? 9999) < 500) {
    await driver.step(5)
    snapshot = await driver.snapshot()
  }
  await dispatchKey()
  await driver.step(3)
  snapshot = await driver.snapshot()
  const notSkippedEarly =
    !snapshot.gameOver && snapshot.hitCinematicFrozenPhaseMs !== null
  while ((snapshot.hitCinematicElapsedRealMs ?? 0) < 1050 && !snapshot.gameOver) {
    await driver.step(5)
    snapshot = await driver.snapshot()
  }
  await dispatchKey()
  await driver.step(3)
  snapshot = await driver.snapshot()
  check(
    'INT-27 スキップ境界: 1000ms 未満の入力ではシネマティックが続き、経過後の入力で即ゲームオーバーになる',
    notSkippedEarly && snapshot.gameOver,
    `notSkippedEarly = ${notSkippedEarly}, gameOver = ${snapshot.gameOver}`,
  )

  // INT-28 (I-10): 通常終了。5000ms 到達でゲームオーバーになり、その間
  // 凍結 pair (カラス + 凍結弾) が再び動くフレームは無い。終了後は
  // ゲーム内時間も止まる
  await startHitGame()
  const centerBulletId = await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  snapshot = await stepUntilHit()
  const endFrozenId = snapshot.hitCinematicFrozenBulletId
  const endFrozenPos = posOf(snapshot, endFrozenId)
  const endPlayerPos = { x: snapshot.playerX, y: snapshot.playerY }
  let pairStayedFrozen = endFrozenId === centerBulletId && endFrozenPos !== null
  let framesToGameOver = 0
  while (!snapshot.gameOver && framesToGameOver < 400) {
    await driver.step(25)
    framesToGameOver += 25
    snapshot = await driver.snapshot()
    const p = posOf(snapshot, endFrozenId)
    if (
      p === null ||
      endFrozenPos === null ||
      p.x !== endFrozenPos.x ||
      p.y !== endFrozenPos.y ||
      snapshot.playerX !== endPlayerPos.x ||
      snapshot.playerY !== endPlayerPos.y
    ) {
      // ゲームオーバー確定フレームでは hitCinematic が解け snapshot の
      // 座標が残るだけなので、pair の不動は「確定前」のサンプルで見る。
      // 確定後に弾が消えている場合は不動の破れとは扱わない
      if (!snapshot.gameOver) pairStayedFrozen = false
    }
  }
  const elapsedAtGameOver = snapshot.elapsedMs
  await driver.step(5)
  snapshot = await driver.snapshot()
  check(
    'INT-28 通常終了: 約 300 フレーム (5000ms) でゲームオーバーになり、凍結 pair は最後まで動かず、終了後は時間も止まる',
    pairStayedFrozen &&
      framesToGameOver >= 275 &&
      framesToGameOver <= 325 &&
      snapshot.gameOver &&
      snapshot.elapsedMs === elapsedAtGameOver,
    `frames = ${framesToGameOver}, pairStayedFrozen = ${pairStayedFrozen}, elapsed = ${snapshot.elapsedMs} (at over: ${elapsedAtGameOver})`,
  )

  // INT-29 (I-13): シネマティック中のレイアウト切替でも凍結 id と凍結位相は
  // 不変で、ズーム焦点は新幾何へ remap され、切替後は pair が静止し続ける
  await startHitGame()
  const switchBulletId = await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  snapshot = await stepUntilHit()
  await driver.step(5)
  const beforeSwitch = await driver.snapshot()
  await driver.setLayout('portrait')
  snapshot = await driver.snapshot()
  const expectedFocusAfter = beforeSwitch.hitCinematicFocus
    ? remapPoint(beforeSwitch.hitCinematicFocus, PLAY, PORTRAIT_PLAY)
    : null
  const playerAfterSwitch = { x: snapshot.playerX, y: snapshot.playerY }
  const frozenPosBeforeSwitch = posOf(beforeSwitch, switchBulletId)
  await driver.step(10)
  snapshot = await driver.snapshot()
  const switchFrozenPos = posOf(snapshot, switchBulletId)
  check(
    'INT-29 シネマティック中の切替: 凍結 id・位相は不変、焦点は縦向きへ remap され、凍結弾 (旧座標のまま) とカラスは切替後も静止する',
    beforeSwitch.hitCinematicFrozenBulletId === switchBulletId &&
      snapshot.hitCinematicFrozenBulletId === switchBulletId &&
      snapshot.hitCinematicFrozenPhaseMs === beforeSwitch.hitCinematicFrozenPhaseMs &&
      expectedFocusAfter !== null &&
      snapshot.hitCinematicFocus !== null &&
      approx(snapshot.hitCinematicFocus.x, expectedFocusAfter.x) &&
      approx(snapshot.hitCinematicFocus.y, expectedFocusAfter.y) &&
      frozenPosBeforeSwitch !== null &&
      switchFrozenPos !== null &&
      switchFrozenPos.x === frozenPosBeforeSwitch.x &&
      switchFrozenPos.y === frozenPosBeforeSwitch.y &&
      snapshot.playerX === playerAfterSwitch.x &&
      snapshot.playerY === playerAfterSwitch.y &&
      !snapshot.gameOver,
    `frozen = ${snapshot.hitCinematicFrozenBulletId}, phase = ${snapshot.hitCinematicFrozenPhaseMs} (before ${beforeSwitch.hitCinematicFrozenPhaseMs}), focus = ${JSON.stringify(snapshot.hitCinematicFocus)}, expectedFocus = ${JSON.stringify(expectedFocusAfter)}, frozenPos = ${JSON.stringify(switchFrozenPos)} (before ${JSON.stringify(frozenPosBeforeSwitch)}), player = (${snapshot.playerX}, ${snapshot.playerY}) (after switch ${playerAfterSwitch.x}, ${playerAfterSwitch.y})`,
  )

  // INT-33 (I-14 の切替→被弾の順序): 先に縦向きへ切り替えてから被弾して
  // も、縦向き幾何のまま凍結が成立する (被弾→切替は INT-29)
  await driver.open(server.baseUrl)
  await driver.start()
  await driver.setInvincible(false)
  await driver.setLayout('portrait')
  // 縦向きのセルは細く、静止弾が重力でセル外へ流れると赤が切れるため、
  // 中央への静止弾を定期的に補充して赤を切らさない (凍結対象は補充した
  // 弾のいずれかになる)
  const portraitBulletIds = []
  let portraitHit = null
  for (let i = 0; i < 200 && portraitHit === null; i++) {
    if (i % 10 === 0) {
      portraitBulletIds.push(
        await driver.injectBulletDirect({ x: 242, y: 373.5, ...STATIC }),
      )
    }
    await driver.step(2)
    const s = await driver.snapshot()
    if (!s.playerAlive) portraitHit = s
  }
  snapshot = portraitHit ?? (await driver.snapshot())
  check(
    'INT-33 切替後の被弾: 縦向きへ切り替えてから中央エリアで被弾すると、その弾が凍結する',
    snapshot.layoutId === 'portrait' &&
      !snapshot.playerAlive &&
      portraitBulletIds.includes(snapshot.hitCinematicFrozenBulletId),
    `layout = ${snapshot.layoutId}, frozen = ${snapshot.hitCinematicFrozenBulletId} (bullets = ${JSON.stringify(portraitBulletIds)})`,
  )

  // INT-34 (#32 レビュー M-1): シネマティック中にセーフティネットの
  // 詰み予測が成立しても、凍結弾は除去されない (ネット自体は止まらず、
  // 非凍結の候補弾は通常通り不発になる)。plan なし経路の静止弾で被弾
  // させて凍結弾を中央エリア (寄与 2.65) に置き、他の 8 エリアには
  // 静止弾 2 発ずつ (寄与 5.3) を置くと、全エリアが詰み判定 (≥0.55) を
  // 満たし、救済エリアは最も安全な中央が先頭になるため、凍結弾は
  // planFizzle の除去候補に必ず含まれる配置になる
  await startHitGame()
  const m1FrozenId = await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  await driver.step(25)
  await driver.step(1, 700)
  snapshot = await driver.snapshot()
  const m1FrozenConfirmed = snapshot.hitCinematicFrozenBulletId === m1FrozenId
  const m1OtherIds = new Map()
  for (const area of [0, 1, 2, 3, 5, 6, 7, 8]) {
    const center = areaCenter(area)
    const pair = []
    pair.push(await driver.injectBulletDirect({ x: center.x, y: center.y, ...STATIC }))
    pair.push(await driver.injectBulletDirect({ x: center.x, y: center.y, ...STATIC }))
    m1OtherIds.set(area, pair)
  }
  await driver.step(2)
  snapshot = await driver.snapshot()
  const m1Area0Ids = m1OtherIds.get(0) ?? []
  check(
    'INT-34 凍結弾の不発除外: シネマティック中の詰み予測で凍結弾が候補に含まれても除去されず、非凍結の候補弾は不発になる',
    m1FrozenConfirmed &&
      snapshot.enemyBulletIds.includes(m1FrozenId) &&
      !snapshot.fizzleSeeds.includes(m1FrozenId) &&
      m1Area0Ids.length === 2 &&
      m1Area0Ids.every(id => !snapshot.enemyBulletIds.includes(id)) &&
      m1Area0Ids.some(id => snapshot.fizzleSeeds.includes(id)),
    `frozen = ${snapshot.hitCinematicFrozenBulletId} (expected ${m1FrozenId}), bullets = ${JSON.stringify(snapshot.enemyBulletIds)}, seeds = ${JSON.stringify(snapshot.fizzleSeeds)}, area0 = ${JSON.stringify(m1Area0Ids)}`,
  )

  // INT-35 (#32 レビュー N-1): シネマティック中はカラス (トレイル
  // id 0) へ新規点を追加しない。既存点は通常の減衰で消えるため、
  // 被弾直後の点数を上限として増えず、十分なフレームで 0 になる
  // (凍結弾側の INT-32 と対称の観測)
  await startHitGame()
  await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  snapshot = await stepUntilHit()
  const crowTrailAtHit = snapshot.trailPointCounts['0'] ?? -1
  await driver.step(5)
  const crowTrailMid = (await driver.snapshot()).trailPointCounts['0'] ?? -1
  await driver.step(10)
  snapshot = await driver.snapshot()
  check(
    'INT-35 カラスのトレイル追加停止: シネマティック中にカラスのトレイル点は増えず減衰で消える',
    crowTrailAtHit > 0 &&
      crowTrailMid <= crowTrailAtHit &&
      (snapshot.trailPointCounts['0'] ?? -1) === 0,
    `crow trail: hit = ${crowTrailAtHit}, mid = ${crowTrailMid}, after = ${snapshot.trailPointCounts['0']}`,
  )

  // INT-30 (I-17): 通常プレイ (ドット化経由) でも弾の軌道・危険度は不変。
  // 静止弾 1 発の危険度は従来値 2.65、移動弾は vx x dt 通りに進む
  await freshGame()
  const area0 = areaCenter(0)
  await driver.injectBulletDirect({ x: area0.x, y: area0.y, ...STATIC })
  await driver.step(1)
  snapshot = await driver.snapshot()
  const dangerAtCenter = snapshot.dangerScores[0]
  await driver.clearEnemyBullets()
  const trajId = await driver.injectBulletDirect({
    x: 200,
    y: 100,
    vx: 100,
    vy: 0,
    lifespan: 60000,
  })
  await driver.step(10)
  snapshot = await driver.snapshot()
  const trajPos = posOf(snapshot, trajId)
  check(
    'INT-30a 危険度の不変: エリア中心の静止弾 1 発の危険度は従来通り 2.65',
    Math.abs(dangerAtCenter - 2.65) < 0.01,
    `dangerScores[0] = ${dangerAtCenter}`,
  )
  check(
    'INT-30b 軌道の不変: 通常プレイの移動弾は 10 フレームで vx x dt (約 16.7px) 通りに進む',
    trajPos !== null && Math.abs(trajPos.x - 200 - 50 / 3) < 2.5 && Math.abs(trajPos.y - 100) < 2.5,
    `pos = ${JSON.stringify(trajPos)}`,
  )

  // INT-31 (I-15): ここまでの全セッション (スモークは対象外) で
  // console error / warn / window error が 1 件も出ていない
  const consoleIssues =
    (await driver.page.evaluate(`window.__consoleIssues ?? ['collector missing']`)) ?? []
  check(
    'INT-31 統合実行中の console error / warn と未捕捉例外が 0 件',
    Array.isArray(consoleIssues) && consoleIssues.length === 0,
    `issues = ${JSON.stringify(consoleIssues).slice(0, 400)}`,
  )

  // ============================================================ セッション H〜U
  // INT-N / INT-D / INT-S / INT-L (#33 の開幕タイムラインを #37 の
  // 打ち上げ玉モデルへ追随): 初回打ち上げ窓と開花境界。
  //
  // 前提条件 (開始手順の必須順序): 新規セッションでは open() →
  // setRngSequence() → start() の順で始める。開始後に数列を差しても
  // initWithState の開幕抽選 (rng 1 回) は終わっているため、開幕を
  // 決定論化できない (現行 freshGame の順序では守れないので、以下の
  // セッションでは freshGame を使わず startWithSequence を使う)。
  //
  // 検証済みの数式:
  // - 初回打ち上げ絶対時刻 T = 2000 + 1000·r (r = 開始時に消費する rng)。
  //   打ち上げゲートは elapsedMs - enemySpawnAt >= 1000 の等号含みで発火
  // - 導火時間は初速 vy0 のみで決まる (shellBurstDurationMs):
  //   |vy0| / 300 × 0.88 × 1000 ms。vy0 = -(400 + 100·q) (q = vy0 の rng)
  //   で、q=0 → 1173.33ms、q=0.5 → 1320ms、q=1 → 1466.67ms。
  //   開花判定は elapsedMs >= burstAt の等号含み。開花境界のケースは
  //   浮動小数誤差を避けるため q=0 (導火 1173.33ms → 打ち上げ +1174ms の
  //   フレームで初弾) を正とし、q=1 は +1467ms フレームで見る
  // - launchShell の rng 消費: 成功時 3 (vy0 + 候補 x + patternId)、
  //   引き直し成功時は試行回数分だけ増え、全滅時は 9 (vy0 + 候補 x×8、
  //   patternId は引かない)
  // - 観測シームの限界: スナップショットは enemySpawnAt / burstAt を
  //   公開していないため、観測できるのは enemyCount の遷移フレームと
  //   enemyBulletIds の出現フレームのみ。deltaMs=1 の 1ms 刻みで境界を詰める
  // - gate 経由打ち上げの数列は [r, vy0, 候補x, patternId] の順、
  //   spawnEnemyNow の数列は [vy0, 候補x…, patternId] の順。
  //   patternId = 1 + floor(rng × 35) で、位置は 0 (パターン 1: 扇状
  //   5-way、即時発射で開花弾を観測できる) に固定する。patternId の
  //   rng に 1 を入れると patternId = 36 になり firePattern の
  //   フォールバックで無発射になるため、境界ケースでは使わない
  //   (vy0 の rng の 1 は q=1 として使う)
  // - 担保外: 復元 state (elapsedMs > 0) での起点相対打ち上げは、現行
  //   フックに任意 state 注入の窓口が無く検証不能なため対象外とする
  const startWithSequence = async (sequence, { invincible = true } = {}) => {
    await driver.open(server.baseUrl)
    await driver.setRngSequence(sequence)
    await driver.start()
    if (invincible) await driver.setInvincible(true)
  }

  // ---- セッション H: INT-N1 (r=0 の打ち上げ境界) + INT-D1 (q=0 の
  // 初回開花境界) + INT-S3 (合算境界)。数列 [r, vy0, x, patternId] =
  // [0, 0, .5, 0]。vy0 の rng q=0 で vy0=-400、導火は 1173.33ms。
  // 2 発目の玉は gate 間隔で 3000ms に打ち上がる (末尾反復 0 で
  // vy0=-400 / x=110 / パターン 1、開花は 4173ms で観測窓の外)
  await startWithSequence([0, 0, 0.5, 0])
  await driver.step(1999, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt1999 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N1 初回打ち上げ下限: r=0 で 1999ms は敵0、2000ms で敵1 (窓の下限が閉区間)',
    noEnemyAt1999 && snapshot.enemyCount === 1,
    `enemyCount at 2000ms = ${snapshot.enemyCount}`,
  )
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3173 = snapshot.enemyBulletIds.length === 0
  const countAt3173 = snapshot.enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D1 初回開花境界: q=0 で打ち上げ (2000ms) の +1173ms は弾なし、+1174ms で開花弾が出て玉が消える',
    noBulletAt3173 && countAt3173 === 2 && snapshot.enemyBulletIds.length > 0 && snapshot.enemyCount === 1,
    `bullets at 3174ms = ${snapshot.enemyBulletIds.length}, enemyCount = ${snapshot.enemyCount} (at 3173ms: ${countAt3173})`,
  )
  check(
    'INT-S3 合算境界: r=0 かつ q=0 で初回開花は絶対時刻 3174ms のフレーム (3173ms では弾なし)',
    noBulletAt3173 && snapshot.elapsedMs === 3174 && snapshot.enemyBulletIds.length > 0,
    `elapsedMs = ${snapshot.elapsedMs}, bullets = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション I: INT-N2 (r=0.5)
  await startWithSequence([0.5, 0.5, 0.5, 0])
  await driver.step(2499, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2499 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N2 初回打ち上げ中点: r=0.5 で 2499ms は敵0、2500ms で敵1',
    noEnemyAt2499 && snapshot.enemyCount === 1,
    `enemyCount at 2500ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション J: INT-N3 (r=0.999)
  await startWithSequence([0.999, 0.5, 0.5, 0])
  await driver.step(2998, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2998 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N3 初回打ち上げ上限手前: r=0.999 で 2998ms は敵0、2999ms で敵1',
    noEnemyAt2998 && snapshot.enemyCount === 1,
    `enemyCount at 2999ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション K: INT-N4 (r=1 で上限が閉区間)
  await startWithSequence([1, 0.5, 0.5, 0])
  await driver.step(2999, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2999 = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N4 初回打ち上げ上限: r=1 で 2999ms は敵0、3000ms で敵1 (窓の上限が閉区間)',
    noEnemyAt2999 && snapshot.enemyCount === 1,
    `enemyCount at 3000ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション L: INT-N5 (リスタート再抽選)。単一数列で通す:
  // [開始1回目 r=0, 玉1の vy0/x/pattern, 開始2回目 r=0.5, 玉2の vy0/x/pattern]
  await startWithSequence([0, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0])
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
    'INT-N5 リスタート再抽選: 2 回目の開始で旧玉は残らず、打ち上げは開始抽選の 2 回目 (r=0.5) に従い 2500ms',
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
  await driver.setRngSequence([0.5, 0.25, 0.5, 0.5, 0])
  await driver.start()
  await driver.start()
  await driver.setInvincible(true)
  const countAfterStarts = await driver.rngCallCount()
  await driver.step(2249, 1)
  const beforeDoubleSpawn = (await driver.snapshot()).enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-N6 二重開始: フレームを進めず startGame 連続 2 回でも例外なく rng 消費は +2、打ち上げは 2 回目の抽選 (r=0.25 → 2250ms) に従う',
    countAfterStarts - countBeforeStarts === 2 &&
      beforeDoubleSpawn === 0 &&
      snapshot.enemyCount === 1,
    `rngDiff = ${countAfterStarts - countBeforeStarts}, enemyCount at 2250ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション N: INT-D2 (gate 経由、q=1)。打ち上げ S = 2000ms。
  // vy0=-500 の導火は 1466.67ms で、開花は S + 1467ms のフレーム。
  // D1 (q=0 → +1174) と並べて導火が vy0 のみで決まることも担保する
  await startWithSequence([0, 1, 0.5, 0])
  await driver.step(2000, 1)
  const spawnedD2 = (await driver.snapshot()).enemyCount === 1
  await driver.step(1466, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3466 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D2 開花境界は打ち上げ起点: q=1 で打ち上げ +1466ms は弾なし、+1467ms で開花弾',
    spawnedD2 && noBulletAt3466 && snapshot.enemyBulletIds.length > 0,
    `bullets at S+1467ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション O: INT-D3 (gate 経由、r=0.999 で打ち上げが遅い)。
  // 打ち上げ S = 2999ms、q=0 の導火 1173.33ms で開花は S + 1174ms。
  // D1 (S=2000) と並べ、開花境界が打ち上げ時刻に追随することを見る
  await startWithSequence([0.999, 0, 0.5, 0])
  await driver.step(2999, 1)
  const spawnedD3 = (await driver.snapshot()).enemyCount === 1
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt4172 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D3 開花境界は打ち上げ時刻に追随: r=0.999 の打ち上げ (2999ms) でも導火は q=0 の 1173.33ms で、+1173ms は弾なし、+1174ms で開花弾',
    spawnedD3 && noBulletAt4172 && snapshot.enemyBulletIds.length > 0,
    `bullets at S+1174ms = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション P: INT-D4 (spawnEnemyNow の玉の開花) + INT-D7
  // (開花後に二度目の発射は来ない、の反転ケース)。開始抽選 r=0.999 で
  // gate は 2999ms まで来ないため、観測窓は spawnEnemyNow の玉だけで決まる
  await startWithSequence([0.999])
  await driver.setRngSequence([0, 0.5, 0])
  const spawnD4 = await driver.spawnEnemyNow()
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt1173 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const firstShotIds = snapshot.enemyBulletIds
  check(
    'INT-D4 spawnEnemyNow の玉も同じ導火: q=0 で打ち上げ +1173ms は弾なし、+1174ms で開花弾 (rng 消費 3)',
    spawnD4.spawned === true &&
      spawnD4.rngCallsUsed === 3 &&
      noBulletAt1173 &&
      firstShotIds.length > 0,
    `spawn = ${JSON.stringify(spawnD4)}, bullets at +1174ms = ${firstShotIds.length}`,
  )
  // INT-D7 (反転): 玉は一発完結で、開花後の玉は存在しないため二度目の
  // 発射は永遠に来ない。新弾の観測は id の差分で取る (開花弾がカリングで
  // 消えても「新しい id が出ていない」こと自体は壊れないため)。
  // 観測窓の終端 (約 2841ms) は gate (2999ms) より手前に取る
  await driver.step(100)
  snapshot = await driver.snapshot()
  check(
    'INT-D7 開花後に二度目の発射は来ない: 開花から約 1.7 秒後も新しい弾 id は出ず、玉も残っていない',
    snapshot.enemyCount === 0 &&
      snapshot.enemyBulletIds.every(id => firstShotIds.includes(id)),
    `bullets at +1174ms+100f = ${snapshot.enemyBulletIds.length}, enemyCount = ${snapshot.enemyCount}`,
  )

  // ---- セッション Q: INT-D5 (引き直し玉でも導火は vy0 のみで決まる)。
  // 玉 A・B とも vy0 の rng は 0 (vy0=-400) で、B だけ候補 x を 2 回
  // 引き直す。両玉とも開花は打ち上げ +1173.33ms で同時に来るため、
  // +1173ms で弾が無く +1174ms で両玉とも消えていれば、引き直し回数が
  // 導火に影響しないことが分かる
  await startWithSequence([0.999])
  await driver.setRngSequence([0, 0.5, 0])
  const spawnD5A = await driver.spawnEnemyNow()
  await driver.setRngSequence([0, 0.5, 0.5, 0.0, 0])
  const spawnD5B = await driver.spawnEnemyNow()
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt1173D5 = snapshot.enemyBulletIds.length === 0
  const countAt1173D5 = snapshot.enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-D5 引き直し玉でも導火は vy0 のみ: 消費 5 (候補x×3) の玉も q=0 で打ち上げ +1174ms に開花し、両玉とも消える',
    spawnD5A.spawned === true &&
      spawnD5B.spawned === true &&
      spawnD5B.rngCallsUsed === 5 &&
      noBulletAt1173D5 &&
      countAt1173D5 === 2 &&
      snapshot.enemyBulletIds.length > 0 &&
      snapshot.enemyCount === 0,
    `spawnB = ${JSON.stringify(spawnD5B)}, bullets at +1174ms = ${snapshot.enemyBulletIds.length}, enemyCount = ${snapshot.enemyCount}`,
  )

  // ---- セッション R: INT-D6 (gate の全試行失敗と次回試行)。
  // gate (2000ms) の直前に x=430・vy0=-450 の玉を置き、gate の候補を
  // 全て x=430 (数列の末尾反復) にすると既存玉と寄与が重なり全滅する
  await startWithSequence([0])
  await driver.step(1999, 1)
  await driver.setRngSequence([0.5, 0.5, 0])
  const spawnD6A = await driver.spawnEnemyNow()
  await driver.setRngSequence([0.5])
  const countBeforeGate = await driver.rngCallCount()
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const countAfterGate = await driver.rngCallCount()
  check(
    'INT-D6a gate 全試行失敗: 全候補が弾かれると敵は増えず、rng 消費は 9 (vy0 + 候補x×8、patternId は引かない)',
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
  // 無敵期間 2500ms で見る)。根拠は玉モデルで変わった: 最速の開花でも
  // 初回打ち上げ (2000ms) + 導火 1173ms = 3173ms で無敵終了より後に
  // なるため、無敵期間中の危険度は玉本体だけの寄与 (最大でも 1 体
  // 1.7 程度) しか乗らない
  await startWithSequence([0, 0, 0.5, 0], { invincible: false })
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
    'INT-S1 安全マージン: r=0 の打ち上げ (2000ms) が無敵期間内でも、無敵終了 (2500ms) まで全エリア dangerScores < 2.2 かつプレイヤー生存 (開花は最速でも 3173ms で期間外)',
    allSafeDuringInvincibility && spawnedDuringInvincibility && aliveThroughInvincibility,
    `dangerScores at 2500ms = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
  )

  // ---- セッション T: INT-S2 (2 発目は gate 間隔であって再抽選ではない)。
  // 数列は玉ごとに 3 要素 (vy0 / 候補 x / patternId) × 2 + 開始 1 = 7 要素:
  // [r=0, 玉1 (q=0, x=430, pattern=0), 玉2 (q=0, x=110, pattern=0)]。
  // vy0 は両玉とも遅い側 (q=0 → vy0=-400) に固定し、玉 1 の開花
  // (3173ms) より前に 2 発目の打ち上げ (3000ms) が来る配置で敵数 2 を観測する
  await startWithSequence([0, 0, 0.5, 0, 0, 0.0, 0])
  await driver.step(2999, 1)
  snapshot = await driver.snapshot()
  const countAt2999S2 = snapshot.enemyCount
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-S2 2発目は gate 間隔: 初回打ち上げ (2000ms) から 1000ms 後の 3000ms に 2 発目が出て敵数 2 になる',
    countAt2999S2 === 1 && snapshot.enemyCount === 2,
    `enemyCount at 2999ms = ${countAt2999S2}, at 3000ms = ${snapshot.enemyCount}`,
  )

  // ---- セッション U: INT-L1 (縦向きでも開幕抽選は同じ)。
  // setLayoutById は ticker を止めたまま step で進める (再開すると
  // refreshLayout が本番レイアウトへ戻すため)
  await driver.open(server.baseUrl)
  await driver.setRngSequence([0.5, 0.5, 0.5, 0])
  await driver.setLayout('portrait')
  await driver.start()
  await driver.setInvincible(true)
  await driver.step(2499, 1)
  snapshot = await driver.snapshot()
  const noEnemyAt2499Portrait = snapshot.enemyCount === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-L1 縦向きでも開幕抽選は同じ: portrait で r=0.5 の打ち上げは 2500ms (2499ms では敵0)',
    noEnemyAt2499Portrait && snapshot.enemyCount === 1 && snapshot.layoutId === 'portrait',
    `layoutId = ${snapshot.layoutId}, enemyCount at 2500ms = ${snapshot.enemyCount}`,
  )

  // ============================================================ セッション V〜AB
  // INT-G1〜G8 (#37 新規): 開花ライフサイクルの通し。観測シームは
  // 拡張しない (司令塔判断) ため、開花は「玉が消えるフレームで弾が
  // 出る」ことと、出現直後の弾の位置 (開花点の間接確認) で見る

  // ---- セッション V: INT-G1 (開花ライフサイクル通し) + INT-G5
  // (開花後に trail が残らない)。数列 [r=0, q=0, x=430, pattern=0]:
  // 打ち上げ 2000ms、導火 1173.33ms、開花点は (430, 約 317)
  await startWithSequence([0, 0, 0.5, 0])
  await driver.step(2000, 1)
  snapshot = await driver.snapshot()
  const launchedG1 = snapshot.enemyCount === 1 && snapshot.enemyBulletIds.length === 0
  const shellTrailId = snapshot.trailIds.find(id => id !== 0) ?? null
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3173G1 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const burstPositions = snapshot.enemyBulletPositions
  check(
    'INT-G1 開花ライフサイクル通し: 打ち上げ (2000ms) では弾 0、開花フレーム (3174ms) で弾が出現し、出現位置は開花点 (430, 約317) の近傍 (上部〜中部) に収まる',
    launchedG1 &&
      noBulletAt3173G1 &&
      burstPositions.length > 0 &&
      burstPositions.every(p => p.y >= 250 && p.y <= 390 && Math.abs(p.x - 430) <= 60),
    `positions = ${JSON.stringify(burstPositions)}`,
  )
  check(
    'INT-G5 開花後に trail が残らない: 開花した玉の trail id は開花フレームで消えている',
    shellTrailId !== null && !snapshot.trailIds.includes(shellTrailId),
    `shellTrailId = ${shellTrailId}, trailIds = ${JSON.stringify(snapshot.trailIds)}`,
  )

  // ---- セッション W: INT-G2 (開花弾が全てスポーン時ガードに拒否されて
  // も玉は消滅する)。開花直前に全エリアへ静止弾を直接注入して詰み状態を
  // 作ると、開花弾は全て wouldBlanketAllAreas に弾かれる
  await freshGame()
  await driver.setRngSequence([0, 0.5, 0])
  const spawnG2 = await driver.spawnEnemyNow()
  await driver.step(1173, 1)
  const idsG2 = await injectStaticAreas(ALL_AREAS)
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-G2 開花弾全拒否でも玉消滅: 開花フレームで玉は消え、弾は注入した 9 発以外に増えていない',
    spawnG2.spawned === true &&
      snapshot.enemyCount === 0 &&
      snapshot.enemyBulletIds.every(id => [...idsG2.values()].includes(id)),
    `enemyCount = ${snapshot.enemyCount}, bullets = ${JSON.stringify(snapshot.enemyBulletIds)}`,
  )

  // ---- セッション X: INT-G3 (遅延型 #27 は玉消滅後に開花点から遅延弾が
  // 出る)。patternId の rng 0.75 → 1 + floor(0.75 × 35) = 27
  await freshGame()
  await driver.setRngSequence([0, 0.5, 0.75])
  const spawnG3 = await driver.spawnEnemyNow()
  await driver.step(1174, 1)
  snapshot = await driver.snapshot()
  const burstDoneG3 =
    snapshot.enemyCount === 0 && snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const delayedPositions = snapshot.enemyBulletPositions
  check(
    'INT-G3 遅延型の開花: #27 は開花フレーム (1174ms) では玉だけが消えて弾 0、その次のフレームで開花点 (430, 約317) から遅延弾が出る',
    spawnG3.spawned === true &&
      burstDoneG3 &&
      delayedPositions.length > 0 &&
      delayedPositions.every(p => p.y >= 250 && p.y <= 390),
    `positions = ${JSON.stringify(delayedPositions)}`,
  )

  // ---- セッション Y: INT-G4 (開花と gate の同フレーム共存)。
  // 玉 A を elapsed 680ms で打ち上げると burstAt = 680 + 1320 = 2000ms
  // ちょうど (vy0=-450 の導火は 1320ms) で、開花判定 (elapsedMs >=
  // burstAt の等号含み) により gate の初回打ち上げ (2000ms) と同じ
  // フレームに開花する
  await startWithSequence([0])
  await driver.step(680, 1)
  await driver.setRngSequence([0.5, 0.5, 0])
  const spawnG4 = await driver.spawnEnemyNow()
  await driver.setRngSequence([0, 0.5, 0])
  await driver.step(1319, 1)
  snapshot = await driver.snapshot()
  const beforeCoexist = snapshot.enemyCount === 1 && snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-G4 開花と gate の同フレーム共存: 2000ms のフレームで玉 A が開花して弾が出ると同時に、gate が次の玉を打ち上げる (敵数は 1 のまま)',
    spawnG4.spawned === true &&
      beforeCoexist &&
      snapshot.enemyBulletIds.length > 0 &&
      snapshot.enemyCount === 1,
    `spawn = ${JSON.stringify(spawnG4)}, beforeCoexist = ${beforeCoexist}, bullets = ${snapshot.enemyBulletIds.length}, enemyCount = ${snapshot.enemyCount}`,
  )

  // ---- セッション Z: INT-G7 (縦向きの打ち上げ→開花通し)。
  // 縦向きの打ち上げは (242, 767)。初速・減速はプレイエリア高さ比
  // (747/560) でスケールされるため、vy0 の rng q=0 でも実効初速は
  // 約 -534、導火時間は横向きと同じ 1173.33ms で、開花点は
  // y ≈ 416 (相対位置 56% = 横向きの開花帯と同じ上部〜中部。
  // #37 レビュー question で y ≈ 504 (下段寄り) から調整した)
  await driver.open(server.baseUrl)
  await driver.setRngSequence([0, 0, 0.5, 0])
  await driver.setLayout('portrait')
  await driver.start()
  await driver.setInvincible(true)
  await driver.step(2000, 1)
  const launchedG7 = (await driver.snapshot()).enemyCount === 1
  await driver.step(1173, 1)
  snapshot = await driver.snapshot()
  const noBulletAt3173G7 = snapshot.enemyBulletIds.length === 0
  await driver.step(1, 1)
  snapshot = await driver.snapshot()
  const portraitPositions = snapshot.enemyBulletPositions
  check(
    'INT-G7 縦向きの開花通し: portrait でも打ち上げ (2000ms) → 開花 (3174ms) が通り、弾の出現位置は開花点 (242, 約416 = 相対帯は横向きと同じ上部〜中部) の近傍に収まる',
    launchedG7 &&
      noBulletAt3173G7 &&
      snapshot.layoutId === 'portrait' &&
      portraitPositions.length > 0 &&
      portraitPositions.every(p => p.y >= 330 && p.y <= 500 && Math.abs(p.x - 242) <= 60),
    `positions = ${JSON.stringify(portraitPositions)}`,
  )

  // ---- セッション Z2: INT-G9 (開花の基準角が玉ごとに変わる、
  // #37 レビュー should-1)。パターン #6 (シングルスパイラル) を
  // 2 玉連続で開花させ、最初期の 2 発の位置差ベクトルから各玉の
  // 基準角を逆算し、差が黄金角 (約 2.39996 rad) になることを見る。
  // スパイラルの発射角は offset + step × 0.36 (step=0,1,...) で、
  // 弾は出現順に並ぶため、p1 - p0 の向き = offset + 0.18 + π/2
  // (1 フレーム 1ms の移動量は 0.2px 級で、重力の摂動は無視できる)
  const spiralOffsetOf = positions => {
    const [p0, p1] = positions
    const raw = Math.atan2(p1.y - p0.y, p1.x - p0.x) - 0.18 - Math.PI / 2
    return ((raw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  }
  await freshGame()
  await driver.setRngSequence([0, 0.5, 0.15])
  const spawnG9A = await driver.spawnEnemyNow()
  await driver.step(1174, 1)
  snapshot = await driver.snapshot()
  const positionsG9A = snapshot.enemyBulletPositions
  // 1 玉目の弾を消してから 2 玉目を開花させる: 残弾が 2 玉目の
  // 開花弾と混ざったり、スポーン時ガード/不発の相互作用で開花弾が
  // 欠けたりすると、出現順の先頭 2 発が step 0/1 でなくなり
  // 基準角を逆算できないため
  await driver.clearEnemyBullets()
  await driver.setRngSequence([0, 0.5, 0.15])
  const spawnG9B = await driver.spawnEnemyNow()
  await driver.step(1174, 1)
  snapshot = await driver.snapshot()
  const positionsG9B = snapshot.enemyBulletPositions
  const offsetG9A = positionsG9A.length >= 2 ? spiralOffsetOf(positionsG9A) : null
  const offsetG9B = positionsG9B.length >= 2 ? spiralOffsetOf(positionsG9B) : null
  const diffG9 =
    offsetG9A !== null && offsetG9B !== null
      ? ((offsetG9B - offsetG9A) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
      : null
  // 発射数そのものは 14 にはならない: スパイラルの後段の弾は、
  // 先行弾との合算でスポーン時ガード (3000ms 先読み) に拒否される
  // ことがある (実測 12〜13 発)。先頭 2 発 (step 0/1) は単独では
  // ブランケットを作れないため常に出るので、逆算はそちらで固定する
  check(
    'INT-G9 基準角の玉ごとの変化: 連続する 2 玉のスパイラル開花の基準角の差が黄金角 (約 2.40 rad) になり、毎回同じ向きでは開花しない',
    spawnG9A.spawned === true &&
      spawnG9B.spawned === true &&
      positionsG9A.length >= 2 &&
      positionsG9B.length >= 2 &&
      diffG9 !== null &&
      Math.abs(diffG9 - 2.39996) < 0.1,
    `offsetA = ${offsetG9A}, offsetB = ${offsetG9B}, diff = ${diffG9}, counts = ${positionsG9A.length}/${positionsG9B.length}`,
  )

  // ---- セッション AA: INT-G8 (リスタートで旧玉・旧遅延予約が残らない)。
  // #27 の玉を開花させ、遅延の残り (150ms / 300ms) が未発の時点で
  // リスタートすると、予約は破棄され旧玉も残らない
  await startWithSequence([0.999])
  await driver.setRngSequence([0, 0.5, 0.75])
  const spawnG8 = await driver.spawnEnemyNow()
  await driver.step(1175, 1)
  snapshot = await driver.snapshot()
  const delayedFiredG8 = snapshot.enemyCount === 0 && snapshot.enemyBulletIds.length > 0
  await driver.start()
  await driver.setInvincible(true)
  snapshot = await driver.snapshot()
  const clearedG8 =
    snapshot.enemyCount === 0 && snapshot.enemyBulletIds.length === 0 && snapshot.elapsedMs === 0
  await driver.step(400, 1)
  snapshot = await driver.snapshot()
  const quietAt400G8 = snapshot.enemyCount === 0 && snapshot.enemyBulletIds.length === 0
  await driver.step(1600, 1)
  snapshot = await driver.snapshot()
  check(
    'INT-G8 リスタートで旧玉・旧遅延予約が残らない: 再開始後は旧 #27 の遅延弾 (150/300ms) も旧玉も現れず、2000ms 時点でも弾 0・敵 0',
    spawnG8.spawned === true &&
      delayedFiredG8 &&
      clearedG8 &&
      quietAt400G8 &&
      snapshot.enemyCount === 0 &&
      snapshot.enemyBulletIds.length === 0,
    `enemyCount = ${snapshot.enemyCount}, bullets = ${snapshot.enemyBulletIds.length}`,
  )

  // ---- セッション AB: INT-G6 (長時間走行)。無敵化 + 実 rng で
  // 150 秒相当 (9000 フレーム) を走らせ、観測点ごとに安全エリア
  // (dangerScores < 2.2) が 1 つ以上残り続けることを見る
  await freshGame()
  let alwaysSafeArea = true
  let aliveLongRun = true
  for (let chunk = 0; chunk < 90; chunk++) {
    await driver.step(100)
    snapshot = await driver.snapshot()
    if (!snapshot.dangerScores.some(score => score < 2.2)) alwaysSafeArea = false
    if (!snapshot.playerAlive || snapshot.gameOver) aliveLongRun = false
  }
  check(
    'INT-G6 長時間走行: 無敵化 + 実 rng で 150 秒相当を走らせても、各観測点で安全エリアが 1 つ以上残り、ゲームは続いている',
    alwaysSafeArea && aliveLongRun && snapshot.elapsedMs > 140000,
    `elapsedMs = ${snapshot.elapsedMs}, dangerScores = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
  )

  // ---- セッション AC: INT-F1〜F4 (#41): フッターメタ帯が main.ts の実配線
  // (SceneManager.onSceneChange → syncFooterMeta) でタイトル画面でのみ
  // 表示されること。帯は DOM なので snapshot ではなくページ側で直接読む。
  // ゲームオーバー到達は INT-28 と同じ経路 (中央エリアの静止弾で本物の
  // 被弾 → シネマティック通常終了) を使う。INT-F4 のデバッグ往復は
  // フックに遷移の窓口が無いため、実 UI (canvas へのマウスクリック) で
  // 駆動する: タイトルの Debug Mode ボタン (横向き幾何で (670,550) の
  // 110x32、中心 (725,566)) と、デバッグ画面ツールバーの「戻る」ボタン
  // (x=200 の幅 70、ツールバー下段 y=120 の高さ 36、中心 (235,138)) を
  // 論理座標 (800x600) → canvas の表示矩形へ換算してクリックする
  const footerHidden = () =>
    driver.page.evaluate(`document.querySelector('.footer-meta')?.hidden ?? null`)
  const clickLogical = async (x, y) => {
    const rect = await driver.page.evaluate(
      `(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height } })()`,
    )
    const clientX = rect.left + (x / 800) * rect.width
    const clientY = rect.top + (y / 600) * rect.height
    await driver.page.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: clientX,
      y: clientY,
      button: 'left',
      clickCount: 1,
    })
    await driver.page.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: clientX,
      y: clientY,
      button: 'left',
      clickCount: 1,
    })
  }

  await driver.open(server.baseUrl)
  const titleSceneF = await driver.currentScene()
  const titleFooterHidden = await footerHidden()
  check(
    "INT-F1 ロード直後 (タイトル): シーンは title でフッター帯は表示状態 (初期 hidden が show('title') の通知で外れる)",
    titleSceneF === 'title' && titleFooterHidden === false,
    `scene = ${titleSceneF}, footerHidden = ${titleFooterHidden}`,
  )

  await driver.start()
  const gameSceneF = await driver.currentScene()
  const gameFooterHidden = await footerHidden()
  check(
    'INT-F2 ゲーム開始後: シーンは game でフッター帯は hidden',
    gameSceneF === 'game' && gameFooterHidden === true,
    `scene = ${gameSceneF}, footerHidden = ${gameFooterHidden}`,
  )

  await driver.setInvincible(false)
  await driver.injectBulletDirect({ x: 430, y: 280, ...STATIC })
  snapshot = await stepUntilHit()
  let framesToGameOverF = 0
  while (!snapshot.gameOver && framesToGameOverF < 400) {
    await driver.step(25)
    framesToGameOverF += 25
    snapshot = await driver.snapshot()
  }
  const gameoverSceneF = await driver.currentScene()
  const gameoverFooterHidden = await footerHidden()
  check(
    'INT-F3 ゲームオーバー到達後: シーンは gameover でフッター帯は hidden',
    snapshot.gameOver && gameoverSceneF === 'gameover' && gameoverFooterHidden === true,
    `gameOver = ${snapshot.gameOver}, scene = ${gameoverSceneF}, footerHidden = ${gameoverFooterHidden}`,
  )

  // INT-F4: デバッグ往復。ページを読み直してタイトルへ戻し、実 UI の
  // クリックでデバッグへ遷移すると hidden になり、「戻る」でタイトルへ
  // 戻ると再表示されることを 1 件で往復まとめて観測する
  await driver.open(server.baseUrl)
  await clickLogical(725, 566)
  await driver.page.waitFor(`window.__yatagarrageTest.currentScene() === 'debug'`)
  const debugSceneF = await driver.currentScene()
  const debugFooterHidden = await footerHidden()
  await clickLogical(235, 138)
  await driver.page.waitFor(`window.__yatagarrageTest.currentScene() === 'title'`)
  const backTitleSceneF = await driver.currentScene()
  const backTitleFooterHidden = await footerHidden()
  check(
    'INT-F4 デバッグ往復: タイトルからデバッグへ遷移するとフッター帯は hidden になり、タイトルへ戻ると再表示される',
    debugSceneF === 'debug' &&
      debugFooterHidden === true &&
      backTitleSceneF === 'title' &&
      backTitleFooterHidden === false,
    `debug: scene = ${debugSceneF}, footerHidden = ${debugFooterHidden} / back: scene = ${backTitleSceneF}, footerHidden = ${backTitleFooterHidden}`,
  )

  // ============================================================ セッション AD
  // INT-T1〜T4 (#43): トランジット露出の GameScene 配線。
  // updateDangerTracking への入力スレッディング・結果の state への
  // 書き戻し・initWithState でのリセットは GameScene 内の 3 行でしか
  // なく、単体テスト (danger.test.ts) では守れないため、実ゲームで
  // 「移動し続けても赤エリア上空に居続けると被弾する」ことを通す。
  // リセットの検証は 2 段構え: INT-T3 は新ゲーム経由の振る舞い
  // (前ゲームの露出開始時刻が残っていたら即被弾する配置で、新ゲーム
  // では被弾しない) を見て、INT-T4 はスナップショットの
  // transitDangerSince で開始時刻そのものを直接観測し、蓄積済みの
  // live state を initWithState へ通し直した直後に null へ戻ることを
  // 見る。INT-T3 だけでは守れない: startGame は createInitialGameState
  // (初期値 null) で state を作り直すため持ち越し自体が起きず、待ち
  // 時間の settled フレームでも settled 側が無条件に null を返すため、
  // initWithState のリセット行を消しても INT-T3 は緑のままになる
  //
  // 幾何: 中段の 3 エリア (3/4/5) の中心へ静止弾を直接置くと各エリア
  // 2.65 で赤になる。他エリアは安全なままなのでセーフティネットは
  // 発動しない。カラスは中段を左右に往復させ、15 フレームごとに
  // 目的地を 3 ⇄ 5 へ切り替えるため path は絶えず残り、着座しない。
  // 静止弾は重力で流れてエリア外へ出ると赤が切れるため、切替の
  // タイミングで弾を入れ直す (step を挟まない入れ直しなので
  // 危険度の連続性は保たれる)。移動オフセット・蛇行の振幅を
  // 合わせてもカラスは中段 (y = 187〜373) の外へ出ない
  const areaIndexAt = (x, y) => {
    const col = Math.min(
      2,
      Math.max(0, Math.floor((x - PLAY.left) / ((PLAY.right - PLAY.left) / 3))),
    )
    const row = Math.min(
      2,
      Math.max(0, Math.floor((y - PLAY.top) / ((PLAY.bottom - PLAY.top) / 3))),
    )
    return row * 3 + col
  }
  const refillMiddleRowDanger = async () => {
    await driver.clearEnemyBullets()
    await injectStaticAreas([3, 4, 5])
  }
  // 中段 (全エリア赤) の上空を、目的地を再選択し続けて着座せずに
  // maxFrames フレームまで移動し続ける。被弾したらその時点で止める。
  // 戻り値は被弾までの全観測サンプルについての集計
  const transitOverMiddleRow = async maxFrames => {
    await refillMiddleRowDanger()
    let target = 3
    await driver.selectArea(target)
    let snap = await driver.snapshot()
    const pathAtStart = snap.pathLength
    let allInTransit = true
    let allOverDanger = true
    let movedSamples = 0
    let prev = { x: snap.playerX, y: snap.playerY }
    let hit = null
    for (let elapsedFrames = 5; elapsedFrames <= maxFrames; elapsedFrames += 5) {
      await driver.step(5)
      snap = await driver.snapshot()
      if (!snap.playerAlive) {
        hit = snap
        break
      }
      if (snap.pathLength === 0) allInTransit = false
      if (!(snap.dangerScores[areaIndexAt(snap.playerX, snap.playerY)] >= 2.2)) {
        allOverDanger = false
      }
      if (snap.playerX !== prev.x || snap.playerY !== prev.y) movedSamples++
      prev = { x: snap.playerX, y: snap.playerY }
      if (elapsedFrames % 15 === 0 && elapsedFrames < maxFrames) {
        target = target === 3 ? 5 : 3
        await driver.selectArea(target)
        await refillMiddleRowDanger()
      }
    }
    return { hit, snap, pathAtStart, allInTransit, allOverDanger, movedSamples }
  }

  // INT-T1: 連続トランジット露出で被弾する。被弾までの全サンプルで
  // path が残り (着座していない)、カラスは赤エリアの上空に居て、
  // 位置も変わり続けているため、被弾の原因は着座側の滞留ではなく
  // トランジット露出の蓄積だけに帰属できる。被弾は露出開始
  // (最初のフレーム) から RED_GRACE_MS = 1000ms 経過後で、敵の初回
  // 打ち上げ (2000ms〜) より前に収まる
  await startHitGame()
  const transitT1 = await transitOverMiddleRow(240)
  check(
    'INT-T1 トランジット露出の配線: 着座せず赤エリア上空を移動し続けると RED_GRACE_MS 経過で被弾する (書き戻しが無ければ露出は蓄積しない)',
    transitT1.hit !== null &&
      transitT1.hit.elapsedMs >= 1000 &&
      transitT1.hit.elapsedMs < 2000 &&
      transitT1.pathAtStart > 0 &&
      transitT1.allInTransit &&
      transitT1.allOverDanger &&
      transitT1.movedSamples >= 10,
    `hit elapsed = ${transitT1.hit?.elapsedMs}, pathAtStart = ${transitT1.pathAtStart}, allInTransit = ${transitT1.allInTransit}, allOverDanger = ${transitT1.allOverDanger}, movedSamples = ${transitT1.movedSamples}`,
  )

  // INT-T3: リセット (initWithState) の検証。T1 のゲームは露出開始
  // 時刻が開始直後 (~17ms) に立っている。同じシーンで新ゲームを
  // 始め、安全なまま 1500ms 経過させてから短い (500ms) トランジット
  // をすると、開始時刻が前ゲームから残っていた場合は経過時刻との
  // 差が猶予を超えて最初のトランジットフレームで即被弾するはずで、
  // リセットされていれば被弾しない。1500ms 時点では初回打ち上げ
  // (2000ms〜) はまだ来ないため、待ち時間は安全が保証される
  await driver.start()
  await driver.setInvincible(false)
  await driver.step(90)
  const waitedT3 = await driver.snapshot()
  const shortTransitT3 = await transitOverMiddleRow(30)
  check(
    'INT-T3 新ゲームで露出がリセットされる: 前ゲームで被弾した後に再開始し、安全に 1500ms 待ってから 500ms のトランジットをしても被弾しない (開始時刻の持ち越しなし)',
    waitedT3.playerAlive &&
      waitedT3.elapsedMs >= 1500 &&
      waitedT3.enemyCount === 0 &&
      shortTransitT3.hit === null &&
      shortTransitT3.snap.playerAlive &&
      shortTransitT3.allInTransit &&
      shortTransitT3.allOverDanger,
    `waited elapsed = ${waitedT3.elapsedMs}, enemyCount = ${waitedT3.enemyCount}, short hit = ${shortTransitT3.hit?.elapsedMs ?? null}, alive = ${shortTransitT3.snap.playerAlive}`,
  )

  // INT-T4: initWithState のリセット行そのものを守る変異敏感な検証。
  // 新規ゲームで中段の赤上空を約 500ms (30 フレーム) 移動し続け、
  // 露出開始時刻が実際に立っている (数値で、被弾はまだ) ことを
  // スナップショットで確認してから、その live state のまま
  // reinitWithCurrentState で本物の initWithState へ通し直す。
  // step を挟まず直後のスナップショットで null へ戻っていることを
  // 見るため、GameScene のリセット行を消すと蓄積済みの開始時刻が
  // そのまま残り、この検証は落ちる (settled フレームによる
  // 上書きにも、新規 state の初期値 null にも依存しない)
  await startHitGame()
  const transitT4 = await transitOverMiddleRow(30)
  const accruedT4 = transitT4.snap
  await driver.reinitWithCurrentState()
  const reinitedT4 = await driver.snapshot()
  check(
    'INT-T4 initWithState のリセット (直接観測): 露出を蓄積した live state を initWithState へ通し直すと transitDangerSince が即 null へ戻り、プレイヤーは生存したまま',
    typeof accruedT4.transitDangerSince === 'number' &&
      accruedT4.playerAlive &&
      reinitedT4.transitDangerSince === null &&
      reinitedT4.playerAlive,
    `accrued transitDangerSince = ${accruedT4.transitDangerSince}, alive = ${accruedT4.playerAlive} / after reinit transitDangerSince = ${reinitedT4.transitDangerSince}, alive = ${reinitedT4.playerAlive}`,
  )

  // INT-T2 (対照): 通常の 1 回のトランジットは被弾しない。中段の赤を
  // 横切って目的地エリア 5 へ着座するまで進め、露出が猶予未満
  // (到達は約 450ms) で終わることと、着座したエリアが実際に赤い
  // ことを確認する (T1 の被弾が無関係な理由で起きていない担保)
  await startHitGame()
  await refillMiddleRowDanger()
  await driver.selectArea(5)
  let settledT2 = null
  for (let frames = 0; frames < 120 && settledT2 === null; frames += 5) {
    await driver.step(5)
    const s = await driver.snapshot()
    if (!s.playerAlive || s.pathLength === 0) settledT2 = s
  }
  check(
    'INT-T2 対照 (通常トランジット): 赤エリアを横切る 1 回の移動では着座しても被弾せず、着座エリアは赤い',
    settledT2 !== null &&
      settledT2.playerAlive &&
      settledT2.pathLength === 0 &&
      settledT2.elapsedMs < 1000 &&
      areaIndexAt(settledT2.playerX, settledT2.playerY) === 5 &&
      settledT2.dangerScores[5] >= 2.2,
    `elapsed = ${settledT2?.elapsedMs}, alive = ${settledT2?.playerAlive}, pathLength = ${settledT2?.pathLength}, danger[5] = ${settledT2?.dangerScores[5]}`,
  )
}
