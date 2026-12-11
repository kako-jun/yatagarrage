// 統合テストランナー (Issue #22)
//
// 使い方: npm run test:integration [-- --skip-build]
//   1. 本番ビルド (npm run build) — --skip-build で省略 (dist が前提)
//   2. dist/ を静的配信し、headless Chrome で実ゲームを起動
//   3. テストフック経由の疎通確認 (スモーク) を実行し、結果で終了コードを返す
//   4. 続けて INT ケース (cases.mjs の INT-01〜INT-35 + INT-N/D/S/L + INT-F1〜F4 + INT-T1〜T4) を実行する
//
// スモークは基盤の疎通確認として回帰保持し、INT ケースは別ファイル
// (cases.mjs) に分けてこのランナーから呼ぶ。
// 基盤 API の使い方は tools/integration/README.md を参照。

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runIntegrationCases } from './cases.mjs'
import { GameDriver, launchChrome, startStaticServer } from './harness.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const skipBuild = process.argv.includes('--skip-build')

const results = []
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail })
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

// 9 エリアの中心座標 (src/game/areas.ts / types/GameState.ts の幾何と一致させる)
const PLAY = { left: 60, right: 800, top: 0, bottom: 560 }
function areaCenter(index) {
  const col = index % 3
  const row = Math.floor(index / 3)
  return {
    x: PLAY.left + ((col + 0.5) * (PLAY.right - PLAY.left)) / 3,
    y: PLAY.top + ((row + 0.5) * (PLAY.bottom - PLAY.top)) / 3,
  }
}

async function main() {
  if (!skipBuild) {
    console.log('== npm run build ==')
    const build = spawnSync('npm', ['run', 'build'], { cwd: repoRoot, stdio: 'inherit' })
    if (build.status !== 0) throw new Error(`build failed (exit ${build.status})`)
  }

  // サーバー生成・Chrome 起動も try の内側に置く: どの失敗経路でも
  // finally で server.close() と Chrome 終了が必ず走り、listen 中の
  // サーバーがイベントループを保持してプロセスがハングしないようにする
  let server = null
  let chrome = null
  try {
    server = await startStaticServer(join(repoRoot, 'dist'))
    console.log(`== serving dist at ${server.baseUrl} ==`)
    chrome = await launchChrome()
    console.log(`== chrome launched (pid ${chrome.pid}) ==`)
    const driver = new GameDriver(chrome.page)

    // 1. クエリパラメータ無しではフックが生えない (通常プレイへの非干渉)
    const hookType = await driver.openWithoutHook(server.baseUrl)
    check('フックは ?integration-test=1 無しでは生えない', hookType === 'undefined', `typeof = ${hookType}`)

    // 1b. 値なし・値違いでも生えない (=1 の完全一致だけが有効。
    //     .has() への退行で「パラメータさえあれば生える」状態に戻らないこと)
    const bareHookType = await driver.openAndReadHookType(`${server.baseUrl}?integration-test`)
    check('フックは ?integration-test (値なし) では生えない', bareHookType === 'undefined', `typeof = ${bareHookType}`)
    const zeroHookType = await driver.openAndReadHookType(`${server.baseUrl}?integration-test=0`)
    check('フックは ?integration-test=0 では生えない', zeroHookType === 'undefined', `typeof = ${zeroHookType}`)

    // 2. フック付きで開くとタイトル画面でフックが読める
    await driver.open(server.baseUrl)
    check('フックが有効 (version 1)', (await chrome.page.evaluate(`window.__yatagarrageTest.version`)) === 1)
    check('開始前はタイトル画面', (await driver.currentScene()) === 'title')

    // 3. ゲーム開始 + ticker 停止で決定的に進められる
    await driver.start()
    check('ゲーム開始でシーンが game になる', (await driver.currentScene()) === 'game')
    let snapshot = await driver.snapshot()
    check('スナップショットが読める (state あり・弾 0)', snapshot.hasState && snapshot.enemyBulletIds.length === 0)
    await driver.step(5)
    snapshot = await driver.snapshot()
    check(
      'stepFrames でフレームが進む',
      snapshot.steppedFrames === 5 && snapshot.elapsedMs > 80 && snapshot.elapsedMs < 90,
      `elapsedMs = ${snapshot.elapsedMs}`,
    )

    // 4. 本物のスポーン経路の疎通: 孤立した 1 発はガードを通り、実弾になる
    const bulletId = await driver.injectBullet({ x: 430, y: 100, vx: 0, vy: 50 })
    snapshot = await driver.snapshot()
    check(
      'injectBullet (本経路) で弾がスポーンする',
      bulletId !== null && snapshot.enemyBulletIds.includes(bulletId),
      `id = ${bulletId}`,
    )
    await driver.clearEnemyBullets()
    snapshot = await driver.snapshot()
    check('clearEnemyBullets で実弾が空になる', snapshot.enemyBulletIds.length === 0)

    // 5. 一気通貫: 全エリアに静止弾を直接置いて「詰み寸前」を作ると、
    //    セーフティネットが不発を発動し、不発弾はトレイルごと消える
    //    (観点別のケースは cases.mjs の INT 群。ここでは配線の疎通まで)
    await driver.setInvincible(true)
    const injectedIds = []
    for (let area = 0; area < 9; area++) {
      const center = areaCenter(area)
      injectedIds.push(
        await driver.injectBulletDirect({ x: center.x, y: center.y, vx: 0, vy: 0, lifespan: 60000 }),
      )
    }
    snapshot = await driver.snapshot()
    check('直接注入で 9 発が実在する', snapshot.enemyBulletIds.length === 9)
    await driver.step(1)
    snapshot = await driver.snapshot()
    const fizzled = snapshot.fizzleSeeds.filter(id => injectedIds.includes(id))
    check('セーフティネットが不発を発動する', fizzled.length > 0, `fizzled = ${JSON.stringify(fizzled)}`)
    check(
      '不発弾は実弾から消えている',
      fizzled.every(id => !snapshot.enemyBulletIds.includes(id)),
    )
    check(
      '不発弾のトレイルも一緒に消えている',
      fizzled.every(id => !snapshot.trailIds.includes(id)),
      `trailIds = ${JSON.stringify(snapshot.trailIds)}`,
    )
    check(
      '不発後に安全なエリアが残る (最小危険度 < 閾値 2.2)',
      Math.min(...snapshot.dangerScores) < 2.2,
      `dangerScores = ${JSON.stringify(snapshot.dangerScores.map(s => Math.round(s * 100) / 100))}`,
    )

    // 6. 打ち上げ配線の疎通: 乱数を固定すると決定論的に打ち上がる
    // (#37 で玉モデルに追随: launchShell の消費は vy0 + 候補 x + patternId)
    await driver.setRngSequence(new Array(16).fill(0.5))
    const spawnResult = await driver.spawnEnemyNow()
    check(
      'spawnEnemyNow が rng 固定で打ち上げる (試行 1 回 = 消費 3)',
      spawnResult.spawned === true && spawnResult.rngCallsUsed === 3,
      JSON.stringify(spawnResult),
    )

    // 7. INT ケース本実装 (INT-01〜INT-35 + INT-N/D/S/L + INT-F1〜F4 + INT-T1〜T4)。スモークとは別ファイルに分け、
    //    結果は同じ results へ合算して終了コードに反映する
    console.log('== INT cases ==')
    await runIntegrationCases({ driver, server, check })
  } finally {
    // Chrome の終了で例外が出てもサーバーの close は必ず実行する
    try {
      await chrome?.close()
    } finally {
      await server?.close()
    }
  }

  const failed = results.filter(r => !r.ok)
  console.log(`\n== ${results.length - failed.length}/${results.length} checks passed ==`)
  if (failed.length > 0) process.exitCode = 1
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
