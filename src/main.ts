import { Application } from 'pixi.js'
import { COLORS } from './constants/colors'
import { DebugScene } from './scenes/DebugScene'
import { GameScene } from './scenes/GameScene'
import { GameOverScene } from './scenes/GameOverScene'
import { SceneManager } from './scenes/SceneManager'
import { TitleScene } from './scenes/TitleScene'
import { showVisitCounter } from './lib/visit-counter'
import type { IntegrationTestHook } from './testing/integrationTestHook'
import { createInitialGameState, VIEW_HEIGHT, VIEW_WIDTH } from './types/GameState'

const VIEW_ASPECT = VIEW_WIDTH / VIEW_HEIGHT

async function bootstrap(): Promise<void> {
  const root = document.getElementById('root')
  if (root === null) {
    throw new Error('#root が見つからない')
  }

  const app = new Application()
  await app.init({
    width: VIEW_WIDTH,
    height: VIEW_HEIGHT,
    background: COLORS.background,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    antialias: true,
  })
  root.appendChild(app.canvas)
  const resizeCanvas = (): void => {
    // フッター帯を除いた #root の領域に、アスペクト比を保って収める
    const availW = root.clientWidth
    const availH = root.clientHeight
    const availAspect = availW / availH
    const displayH =
      availAspect > VIEW_ASPECT ? Math.floor(availH) : Math.floor(availW / VIEW_ASPECT)
    const displayW = Math.floor(displayH * VIEW_ASPECT)
    app.renderer.resize(displayW, displayH)
    app.stage.scale.set(displayW / VIEW_WIDTH)
    app.canvas.style.width = `${displayW}px`
    app.canvas.style.height = `${displayH}px`
  }
  resizeCanvas()
  window.addEventListener('resize', resizeCanvas)

  const buildVersion = document.getElementById('build-version')
  if (buildVersion !== null) buildVersion.textContent = `v${__BUILD_DATE__}`
  void showVisitCounter()

  const sceneManager = new SceneManager()
  app.stage.addChild(sceneManager.world)

  const gameScene = new GameScene()
  const debugScene = new DebugScene()

  const gameOverScene = new GameOverScene(() => {
    gameScene.initWithState(createInitialGameState())
    sceneManager.show('game')
  })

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

  app.ticker.add(ticker => {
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
    }
    window.__yatagarrageTest = hook
  }
}

void bootstrap()
