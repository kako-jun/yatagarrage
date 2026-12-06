import { Container, Graphics, Text, FederatedPointerEvent } from 'pixi.js'
import { COLORS } from '../constants/colors'
import { gameOverSceneLayout, getActiveLayout, type Layout } from '../game/layout'

export class GameOverScene extends Container {
  private scoreText!: Text
  private score = 0
  /** このシーンが現在従っているレイアウト (#28)。幾何は全てここから導く */
  private layout: Layout = getActiveLayout()
  /** 背景を含む全要素を入れる層。レイアウト切替時はここだけ作り直す */
  private content = new Container()

  constructor(onRestart: () => void) {
    super()
    this.eventMode = 'static'
    this.hitArea = { contains: () => true }

    this.addChild(this.content)
    this.buildContent()

    this.on('pointerdown', (_event: FederatedPointerEvent) => onRestart())

    window.addEventListener('keydown', event => {
      if (!this.visible) return
      // 新鮮な押下でのみリトライする (#36): 被弾シネマティックのスキップは
      // 「1000ms 経過後の任意の keydown」で成立し、シーン切替はその後の
      // ticker で非同期に行われる。スキップに使ったキーを押し続けると
      // オートリピートの keydown が表示直後のこの画面に届き、意図せぬ
      // 即リトライになるため、repeat の keydown は受けない
      if (event.repeat) return
      // テンキーの Enter は code が 'NumpadEnter' になる。エリア選択キー
      // (Digit/Numpad 両対応) と同じく両コードを受ける (#36)
      if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault()
        onRestart()
      }
    })
  }

  /**
   * レイアウト切替 (#28)。main.ts がアスペクトの変化に呼ぶ。
   * 同じレイアウトなら何もしない。スコア表示は保持したまま
   * gameOverSceneLayout の配置で作り直す。
   *
   * 契約 (N1): この setLayout は自シーンの再配置のみを行い、
   * グローバルなアクティブレイアウト (layout.setActiveLayout) の
   * 更新は行わない。activeLayout の更新責任は main.ts の applyLayout と
   * GameScene.setLayout にある (同名メソッドでも契約が異なる点に注意)
   */
  setLayout(layout: Layout): void {
    if (layout.id === this.layout.id) return
    this.layout = layout
    this.buildContent()
  }

  /** 現在のレイアウトで全要素を構築する (横向きは従来配置と同一) */
  private buildContent(): void {
    for (const child of this.content.removeChildren()) {
      child.destroy({ children: true })
    }
    const geo = gameOverSceneLayout(this.layout)

    const bg = new Graphics()
    bg.rect(0, 0, geo.viewWidth, geo.viewHeight).fill({
      color: COLORS.background,
      alpha: 0.95,
    })
    this.content.addChild(bg)

    const gameOver = new Text({
      text: 'GAME OVER',
      style: {
        fontFamily: 'serif',
        fontSize: geo.gameOverFontSize,
        fill: 0xff3344,
        fontWeight: 'bold',
      },
    })
    gameOver.anchor.set(0.5)
    gameOver.x = geo.centerX
    gameOver.y = geo.gameOverY
    this.content.addChild(gameOver)

    this.scoreText = new Text({
      text: `スコア: ${this.score}`,
      style: { fontFamily: 'sans-serif', fontSize: 32, fill: 0xffffff },
    })
    this.scoreText.anchor.set(0.5)
    this.scoreText.x = geo.centerX
    this.scoreText.y = geo.scoreY
    this.content.addChild(this.scoreText)

    const hint = new Text({
      text: 'クリック / タップ / Enter / Space で再スタート',
      style: { fontFamily: 'sans-serif', fontSize: geo.hintFontSize, fill: 0xcccccc },
    })
    hint.anchor.set(0.5)
    hint.x = geo.centerX
    hint.y = geo.hintY
    this.content.addChild(hint)
  }

  setScore(score: number): void {
    this.score = score
    this.scoreText.text = `スコア: ${score}`
  }
}
