// 統合テストハーネス基盤 (Issue #22)
//
// 本番ビルド (dist/) を軽量な静的サーバーで配信し、chrome-headless-shell を
// CDP (素の WebSocket) で駆動して実ゲームを動かす。vite dev サーバーは
// 使わない。Playwright / Puppeteer 等の依存は追加しない。
// 先行事例: yatagarrage-visual-v11/taptest.mjs (素の Node + CDP) と同じ方式。
//
// テストケースの書き方は tools/integration/README.md を参照。

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const KNOWN_CHROME_PATHS = [
  '/home/hatch/tmp-browsers/chrome-headless-shell/linux-158.0.8127.107/chrome-headless-shell-linux64/chrome-headless-shell',
]

/** Chrome バイナリの解決: 環境変数 CHROME_PATH → 既知パスの順 */
export function resolveChromePath() {
  const candidates = [process.env.CHROME_PATH, ...KNOWN_CHROME_PATHS].filter(Boolean)
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error(
    'chrome-headless-shell が見つかりません。CHROME_PATH 環境変数でバイナリのパスを指定してください',
  )
}

/**
 * 空きポート番号を得る。確保 (listen → close) と実際の使用の間に
 * 他プロセスが同じポートを取る TOCTOU レースがあるが、このハーネスは
 * ローカル専用で同時実行も想定しないため、実害はほぼ無いとして許容する
 * (競合した場合の失敗の仕方は用途で異なる: 静的サーバー側は listen
 * エラーで即失敗するが、Chrome のデバッグポート側は CDP エンドポイントの
 * ポーリングがタイムアウト (約 30 秒) してから失敗する。いずれも
 * 誤動作にはならない)。
 */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
}

/** dist/ を配信する軽量静的サーバー。戻り値の close() で止める */
export async function startStaticServer(rootDir) {
  const port = await getFreePort()
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = url.pathname === '/' ? '/index.html' : url.pathname
      const filePath = normalize(join(rootDir, pathname))
      if (!filePath.startsWith(normalize(rootDir))) {
        res.writeHead(403).end('forbidden')
        return
      }
      const body = await readFile(filePath)
      res.writeHead(200, {
        'content-type': MIME_TYPES[extname(filePath)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      res.end(body)
    } catch {
      res.writeHead(404).end('not found')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}/`,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

/** CDP (ブラウザレベル WebSocket + Target.attachToTarget) の最小クライアント */
class CdpClient {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    ws.onmessage = event => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)(message)
        this.pending.delete(message.id)
      }
    }
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = reject
    })
    return new CdpClient(ws)
  }

  sendRaw(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP timeout: ${method}`))
      }, 30000)
      this.pending.set(id, message => {
        clearTimeout(timer)
        resolve(message)
      })
      this.ws.send(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }),
      )
    })
  }
}

/** 1 ページ分の操作窓口。evaluate はページ内 JS の実行 (戻り値は値渡し) */
export class CdpPage {
  constructor(client, sessionId) {
    this.client = client
    this.sessionId = sessionId
  }

  send(method, params = {}) {
    return this.client.sendRaw(method, params, this.sessionId)
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (res.result?.exceptionDetails) {
      throw new Error(
        `evaluate failed: ${JSON.stringify(res.result.exceptionDetails).slice(0, 400)}`,
      )
    }
    return res.result?.result?.value
  }

  async navigate(url) {
    await this.send('Page.navigate', { url })
  }

  /** 式が truthy になるまでポーリングする。タイムアウトで例外 */
  async waitFor(expression, { timeoutMs = 30000, pollMs = 200 } = {}) {
    const deadline = Date.now() + timeoutMs
    let lastError = null
    while (Date.now() < deadline) {
      try {
        const value = await this.evaluate(expression)
        if (value) return value
      } catch (error) {
        lastError = error
      }
      await sleep(pollMs)
    }
    throw new Error(
      `waitFor timeout (${timeoutMs}ms): ${expression}${lastError ? ` / last error: ${lastError.message}` : ''}`,
    )
  }
}

/**
 * chrome-headless-shell を起動してページを 1 つ返す。
 * 終了時は必ず close() を呼ぶこと (自分が起動した PID だけを kill する)。
 */
export async function launchChrome({ windowSize = '820,700' } = {}) {
  const chromePath = resolveChromePath()
  const port = await getFreePort()
  const userDataDir = mkdtempSync(join(tmpdir(), 'yatagarrage-it-'))
  const proc = spawn(
    chromePath,
    [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader',
      `--window-size=${windowSize}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  let client = null
  try {
    let wsUrl = null
    for (let i = 0; i < 60 && !wsUrl; i++) {
      try {
        const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
        wsUrl = version.webSocketDebuggerUrl ?? null
      } catch {
        await sleep(500)
      }
    }
    if (!wsUrl) throw new Error('chrome の CDP エンドポイントが起動しませんでした')
    client = await CdpClient.connect(wsUrl)
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const target = targets.find(t => t.type === 'page')
    if (!target) throw new Error('page ターゲットが見つかりません')
    const attach = await client.sendRaw('Target.attachToTarget', {
      targetId: target.id,
      flatten: true,
    })
    const page = new CdpPage(client, attach.result.sessionId)
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    return {
      page,
      pid: proc.pid,
      close: async () => {
        try {
          client?.ws.close()
        } catch {
          // 既に閉じている場合は何もしない
        }
        proc.kill('SIGKILL')
        rmSync(userDataDir, { recursive: true, force: true })
      },
    }
  } catch (error) {
    proc.kill('SIGKILL')
    rmSync(userDataDir, { recursive: true, force: true })
    throw error
  }
}

/**
 * テストフック (window.__yatagarrageTest) 経由でゲームを駆動する窓口。
 * ケース実装者は原則このクラスだけを使えばよい (生 CDP は触らない)。
 */
export class GameDriver {
  constructor(page) {
    this.page = page
  }

  /** フック付きでゲームを開き、フックと canvas の出現を待つ */
  async open(baseUrl) {
    await this.page.navigate(`${baseUrl}?integration-test=1`)
    await this.page.waitFor(
      `typeof window.__yatagarrageTest !== 'undefined' && !!document.querySelector('canvas')`,
    )
  }

  /** クエリパラメータ無しではフックが生えないことの確認用 */
  async openWithoutHook(baseUrl) {
    return this.openAndReadHookType(baseUrl)
  }

  /** 任意の URL で開き、フックの typeof を返す (フックが生える条件の確認用) */
  async openAndReadHookType(url) {
    await this.page.navigate(url)
    await this.page.waitFor(`!!document.querySelector('canvas')`)
    await sleep(300)
    return this.page.evaluate(`typeof window.__yatagarrageTest`)
  }

  /** ゲームを開始し、実 ticker を止める (以後は step で決定的に進める) */
  async start() {
    await this.page.evaluate(
      `window.__yatagarrageTest.startGame(); window.__yatagarrageTest.pauseTicker(); true`,
    )
  }

  async currentScene() {
    return this.page.evaluate(`window.__yatagarrageTest.currentScene()`)
  }

  async snapshot() {
    return this.page.evaluate(`window.__yatagarrageTest.getSnapshot()`)
  }

  /** 固定 deltaMs (既定 60fps 1 フレーム) で frames 回 update を進める */
  async step(frames, deltaMs) {
    const args = deltaMs === undefined ? `${frames}` : `${frames}, ${deltaMs}`
    await this.page.evaluate(`window.__yatagarrageTest.stepFrames(${args}); true`)
  }

  /** 本物のスポーン経路で弾を出す。ガードに拒否されたら null */
  async injectBullet(spec) {
    return this.page.evaluate(
      `window.__yatagarrageTest.injectBullet(${JSON.stringify(spec)})`,
    )
  }

  /** シナリオ構築専用: ガードを通さず直接弾を置く。弾の id を返す */
  async injectBulletDirect(spec) {
    return this.page.evaluate(
      `window.__yatagarrageTest.injectBulletDirect(${JSON.stringify(spec)})`,
    )
  }

  async clearEnemyBullets() {
    await this.page.evaluate(`window.__yatagarrageTest.clearEnemyBullets(); true`)
  }

  async setInvincible(invincible) {
    await this.page.evaluate(
      `window.__yatagarrageTest.setInvincible(${JSON.stringify(invincible)}); true`,
    )
  }

  async spawnEnemyNow() {
    return this.page.evaluate(`window.__yatagarrageTest.spawnEnemyNow()`)
  }

  /** レイアウト切替を駆動する (#28 の TC-L-32〜34 用) */
  async setLayout(id) {
    await this.page.evaluate(
      `window.__yatagarrageTest.setLayoutById(${JSON.stringify(id)}); true`,
    )
  }

  /** 現在の live state を本物の initWithState へ通し直す (#43 の INT-T4 用) */
  async reinitWithCurrentState() {
    await this.page.evaluate(`window.__yatagarrageTest.reinitWithCurrentState(); true`)
  }

  /** 本物の selectArea でエリアを選択する (#28 の TC-L-32 用) */
  async selectArea(index) {
    await this.page.evaluate(
      `window.__yatagarrageTest.selectAreaByIndex(${JSON.stringify(index)}); true`,
    )
  }

  async setRngSequence(values) {
    await this.page.evaluate(
      `window.__yatagarrageTest.setRngSequence(${JSON.stringify(values)}); true`,
    )
  }

  /** フック生成以降の rng 消費累計 (#33 の開幕抽選・ゲート再試行の観測用) */
  async rngCallCount() {
    return this.page.evaluate(`window.__yatagarrageTest.rngCallCount()`)
  }

  /** スナップショットが条件を満たすまで step とポーリングを繰り返す */
  async stepUntil(predicate, { maxFrames = 600, stepSize = 10, description = 'condition' } = {}) {
    let snapshot = await this.snapshot()
    let elapsed = 0
    while (!predicate(snapshot)) {
      if (elapsed >= maxFrames) {
        throw new Error(
          `stepUntil timeout: ${description} (${maxFrames} frames) / last snapshot: ${JSON.stringify(snapshot)}`,
        )
      }
      await this.step(stepSize)
      elapsed += stepSize
      snapshot = await this.snapshot()
    }
    return snapshot
  }
}
