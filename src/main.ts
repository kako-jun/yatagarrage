import { Application } from 'pixi.js'
import { COLORS } from './constants/colors'
import { DebugScene } from './scenes/DebugScene'
import { GameScene } from './scenes/GameScene'
import { GameOverScene } from './scenes/GameOverScene'
import { SceneManager } from './scenes/SceneManager'
import { TitleScene } from './scenes/TitleScene'
import './assets/fonts/m-plus-rounded-1c.css'
import { loadCaptionFont } from './lib/captionFont'
import { showVisitCounter } from './lib/visit-counter'
import { syncFooterMeta } from './lib/footer-meta'
import type { IntegrationTestHook } from './testing/integrationTestHook'
import { createInitialGameState } from './types/GameState'
import {
  fitInsideDisplaySize,
  LANDSCAPE_LAYOUT,
  layoutForAspect,
  PORTRAIT_LAYOUT,
  setActiveLayout,
  type Layout,
} from './game/layout'

async function bootstrap(): Promise<void> {
  const root = document.getElementById('root')
  if (root === null) {
    throw new Error('#root が見つからない')
  }

  // 字幕用丸ゴシック (同梱 Web フォント) の先行読み込み (#49)。
  // PixiJS Text は生成・計測時にフォント未読み込みだとフォールバック
  // 字形をテクスチャへ焼き込むため、シーン構築より前に待ち合わせる。
  // 失敗・タイムアウト時は false が返るだけで、フォールバック書体の
  // まま起動を続ける (loadCaptionFont は例外を出さない)
  await loadCaptionFont()

  const app = new Application()
  await app.init({
    width: LANDSCAPE_LAYOUT.viewWidth,
    height: LANDSCAPE_LAYOUT.viewHeight,
    background: COLORS.background,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    antialias: true,
  })
  root.appendChild(app.canvas)

  // レイアウト (#28): 画面アスペクトで選んだレイアウト (縦長なら
  // 縦向き、それ以外は横向き) を全シーン (タイトル・ゲーム・
  // ゲームオーバー) へ適用する。例外は DebugScene だけで、開発者向け
  // ツールのため横向き固定とし、表示中はレイアウトも横向きに保つ
  // (DebugScene 自体はレイアウトを持たないので、適用で壊れることはない)。
  // どちらのレイアウトも fit-inside で丸ごと収める (クロップ・
  // カメラパンはしない)。適用はレイアウトが切り替わったときと
  // 表示領域の大きさが変わったときだけで、毎フレームの再描画・
  // リサイズはしない
  let gameSceneRef: GameScene | null = null
  let titleSceneRef: TitleScene | null = null
  let gameOverSceneRef: GameOverScene | null = null
  let sceneManagerRef: SceneManager | null = null
  let appliedLayout: Layout | null = null
  let appliedAvailW = -1
  let appliedAvailH = -1
  const desiredLayout = (): Layout =>
    sceneManagerRef?.current === 'debug'
      ? LANDSCAPE_LAYOUT
      : layoutForAspect(root.clientWidth, root.clientHeight)
  const applyLayout = (layout: Layout): void => {
    setActiveLayout(layout)
    gameSceneRef?.setLayout(layout)
    titleSceneRef?.setLayout(layout)
    gameOverSceneRef?.setLayout(layout)
    const { width, height } = fitInsideDisplaySize(layout, root.clientWidth, root.clientHeight)
    app.renderer.resize(width, height)
    app.stage.scale.set(width / layout.viewWidth)
    app.stage.position.set(0, 0)
    app.canvas.style.width = `${width}px`
    app.canvas.style.height = `${height}px`
    appliedLayout = layout
    appliedAvailW = root.clientWidth
    appliedAvailH = root.clientHeight
  }
  const refreshLayout = (): void => {
    const layout = desiredLayout()
    if (
      layout !== appliedLayout ||
      root.clientWidth !== appliedAvailW ||
      root.clientHeight !== appliedAvailH
    ) {
      applyLayout(layout)
    }
  }
  window.addEventListener('resize', refreshLayout)

  const buildVersion = document.getElementById('build-version')
  if (buildVersion !== null) buildVersion.textContent = `v${__BUILD_DATE__}`
  void showVisitCounter()

  const sceneManager = new SceneManager()
  sceneManagerRef = sceneManager
  // フッターメタ (訪問カウンタ・ビルド日) はタイトル画面でのみ表示する
  // (#41)。表示切替はシーン変更通知の単一の仕組みに寄せ、各シーンへは
  // show/hide を散らさない。初期表示の show('title') でも通知が発火し、
  // フッターは表示状態になる
  sceneManager.onSceneChange(key => syncFooterMeta(key))
  app.stage.addChild(sceneManager.world)

  const gameScene = new GameScene()
  // 花火・弾のドット化 (#32): 低解像度 RenderTexture への描画に使う
  gameScene.attachRenderer(app.renderer)
  gameSceneRef = gameScene
  const debugScene = new DebugScene()

  const gameOverScene = new GameOverScene(() => {
    gameScene.initWithState(createInitialGameState())
    sceneManager.show('game')
  })
  gameOverSceneRef = gameOverScene

  const titleScene = new TitleScene(
    () => {
      gameScene.initWithState(createInitialGameState())
      sceneManager.show('game')
    },
    () => {
      debugScene.reset()
      sceneManager.show('debug')
    }
  )
  titleSceneRef = titleScene

  debugScene.onBack = () => sceneManager.show('title')

  gameScene.onGameOver = score => {
    gameOverScene.setScore(score)
    sceneManager.show('gameover')
  }

  sceneManager.registerScene('title', titleScene)
  sceneManager.registerScene('game', gameScene)
  sceneManager.registerScene('gameover', gameOverScene)
  sceneManager.registerScene('debug', debugScene)
  sceneManager.show('title')
  refreshLayout()

  app.ticker.add(ticker => {
    // シーン遷移・回転・リサイズによるレイアウト切替は、シーンの
    // 更新より先に適用する (切替フレームから新幾何で描くため)。
    // 描画変換はステージ変換ただ 1 つで、タップの getLocalPosition も
    // 同じ変換から逆算されるため、レイアウトが切り替わっても
    // タップ判定は自動で一致する
    refreshLayout()
    if (sceneManager.current === 'game') {
      gameScene.update(ticker)
    } else if (sceneManager.current === 'debug') {
      debugScene.update(ticker)
    }
  })

  // 統合テスト用フック (Issue #22): ?integration-test=1 のときだけ
  // window に生やす。通常プレイ・通常ビルドの挙動には一切影響しない。
  // ハーネスは tools/integration/ (本番ビルド + headless Chrome + CDP)
  if (new URLSearchParams(window.location.search).get('integration-test') === '1') {
    const hook: IntegrationTestHook = {
      version: 1,
      ...gameScene.createTestHook(),
      currentScene: () => sceneManager.current,
      startGame: () => {
        gameScene.initWithState(createInitialGameState())
        sceneManager.show('game')
      },
      pauseTicker: () => app.ticker.stop(),
      resumeTicker: () => app.ticker.start(),
      // レイアウト切替の駆動 (#28 の TC-L-32〜34 用): 本番の applyLayout と
      // 同じ順序 (setActiveLayout → 各シーンの setLayout) で setLayout を
      // 呼ぶ。ただし本番と完全には等価ではない: appliedLayout /
      // appliedAvailW/H は更新しないため、フック後に ticker を再開すると
      // refreshLayout が本番の望ましいレイアウトへ戻す。描画リサイズも
      // 伴わない (観測対象はゲーム状態と幾何のみ)
      setLayoutById: id => {
        const layout = id === 'portrait' ? PORTRAIT_LAYOUT : LANDSCAPE_LAYOUT
        setActiveLayout(layout)
        gameScene.setLayout(layout)
        titleScene.setLayout(layout)
        gameOverScene.setLayout(layout)
      },
    }
    window.__yatagarrageTest = hook
  }
}

void bootstrap()
