import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js'
import { COLORS } from '../constants/colors'
import { AerialBackground } from '../game/AerialBackground'
import { getActiveLayout, titleSceneLayout, type Layout } from '../game/layout'

export class TitleScene extends Container {
  private readonly onStart: () => void
  private readonly onDebug?: () => void
  /** このシーンが現在従っているレイアウト (#28)。幾何は全てここから導く */
  private layout: Layout = getActiveLayout()
  private aerial = new AerialBackground(getActiveLayout())
  /** 背景以外の全要素を入れる層。レイアウト切替時はここだけ作り直す */
  private content = new Container()
  private startText: Text | null = null

  constructor(onStart: () => void, onDebug?: () => void) {
    super()
    this.onStart = onStart
    this.onDebug = onDebug
    this.eventMode = 'static'

    // 航空写真風の背景 (ゲーム中と同じ AerialBackground を流用)
    this.addChild(this.aerial.container)
    this.addChild(this.content)
    this.buildContent()

    // 点滅 + 背景の視点移動は app の寿命と同じ rAF ループ。visible 中だけ更新する。
    // 注意: TitleScene は main.ts で 1 個しか生成しない前提なので、cancelAnimationFrame
    // で停止する API は持たない。シーン破棄が必要になった場合は破棄フラグ用の boxed
    // bool を持たせて tick から早期 return する形に書き直す。
    let blinkPhase = 0
    const tick = () => {
      if (this.visible) {
        blinkPhase += 0.05
        if (this.startText !== null) {
          this.startText.alpha = 0.5 + Math.sin(blinkPhase) * 0.5
        }
        this.aerial.update(performance.now())
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)

    window.addEventListener('keydown', event => {
      if (!this.visible) return
      // テンキーの Enter は code が 'NumpadEnter' になる。エリア選択キー
      // (Digit/Numpad 両対応) と同じく両コードを受ける (#36)
      if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault()
        this.onStart()
      }
    })
  }

  /**
   * レイアウト切替 (#28)。main.ts がアスペクトの変化に呼ぶ。
   * 同じレイアウトなら何もしない。背景は AerialBackground.setLayout で
   * 引き直し、それ以外の要素は titleSceneLayout の配置で作り直す。
   *
   * 契約 (N1): この setLayout は自シーンの再配置のみを行い、
   * グローバルなアクティブレイアウト (layout.setActiveLayout) の
   * 更新は行わない。activeLayout の更新責任は main.ts の applyLayout と
   * GameScene.setLayout にある (同名メソッドでも契約が異なる点に注意)
   */
  setLayout(layout: Layout): void {
    if (layout.id === this.layout.id) return
    this.layout = layout
    this.aerial.setLayout(layout)
    this.buildContent()
  }

  /** 現在のレイアウトで背景以外の全要素を構築する (横向きは従来配置と同一) */
  private buildContent(): void {
    for (const child of this.content.removeChildren()) {
      child.destroy({ children: true })
    }
    const geo = titleSceneLayout(this.layout)
    const onStart = this.onStart
    const onDebug = this.onDebug

    const bg = new Graphics()
    bg.rect(0, 0, geo.viewWidth, geo.viewHeight).fill({ color: 0x05060f, alpha: 0.52 })
    bg.eventMode = 'static'
    bg.on('pointerdown', () => onStart())
    this.content.addChild(bg)

    // ニュース番組風の帯 (タイトルでも世界観を出す)。
    // 上下の帯はレイアウトの幅・高さに追随させる
    const frame = new Graphics()
    frame.rect(0, 0, geo.viewWidth, geo.topBandHeight).fill({ color: COLORS.newsNavy, alpha: 0.92 })
    frame.rect(0, 0, geo.redSegmentWidth, geo.topBandHeight).fill({ color: COLORS.newsRed })
    frame
      .rect(0, geo.bottomBandY, geo.viewWidth, geo.bottomBandHeight)
      .fill({ color: COLORS.newsNavy, alpha: 0.92 })
    this.content.addChild(frame)
    const liveLabel = new Text({
      text: 'LIVE',
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff, fontWeight: 'bold' },
    })
    liveLabel.anchor.set(0.5)
    liveLabel.x = geo.redSegmentWidth / 2
    liveLabel.y = geo.topBandHeight / 2
    this.content.addChild(liveLabel)
    const frameLabel = new Text({
      text: '花火大会 上空 ― 八咫烏フライト生中継',
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xcfe0ff },
    })
    frameLabel.anchor.set(0, 0.5)
    frameLabel.x = geo.frameLabelX
    frameLabel.y = geo.topBandHeight / 2
    this.content.addChild(frameLabel)

    const title = new Text({
      text: 'Yatagarrage',
      style: {
        fontFamily: 'serif',
        fontSize: geo.titleFontSize,
        fill: 0xff6600,
        fontWeight: 'bold',
        stroke: { color: 0x2a0e00, width: 2 },
        dropShadow: { color: 0x000000, blur: 6, distance: 3, angle: Math.PI / 2, alpha: 0.7 },
      },
    })
    title.anchor.set(0.5)
    title.x = geo.centerX
    title.y = geo.titleY
    this.content.addChild(title)

    const subtitle = new Text({
      text: 'Hanabi Sparkout ― 9エリア回避 ―',
      style: {
        fontFamily: 'serif',
        fontSize: geo.subtitleFontSize,
        fill: 0xffaa66,
        fontStyle: 'italic',
      },
    })
    subtitle.anchor.set(0.5)
    subtitle.x = geo.centerX
    subtitle.y = geo.subtitleY
    this.content.addChild(subtitle)

    const instructions = new Text({
      text: 'テンキー 1〜9 / エリアをタップ: 安全エリアへ自動移動\n赤いエリアは危険！ 1秒以内に離れてください\nカラスは弾を避ける経路を自動で選びます',
      style: {
        fontFamily: 'sans-serif',
        fontSize: geo.instructionsFontSize,
        fill: 0xe8ecf4,
        align: 'center',
        lineHeight: geo.instructionsLineHeight,
      },
    })
    instructions.anchor.set(0.5)
    instructions.x = geo.centerX
    instructions.y = geo.instructionsY
    this.content.addChild(instructions)

    const start = new Text({
      text: 'クリック / タップ / Enter / Space で開始',
      style: {
        fontFamily: 'sans-serif',
        fontSize: 24,
        fill: 0xffffff,
      },
    })
    start.anchor.set(0.5)
    start.x = geo.centerX
    start.y = geo.startY
    this.content.addChild(start)
    this.startText = start

    if (onDebug) {
      const debugButton = new Container()
      debugButton.x = geo.debugButtonX
      debugButton.y = geo.debugButtonY
      debugButton.eventMode = 'static'
      debugButton.cursor = 'pointer'
      debugButton.hitArea = new Rectangle(0, 0, 110, 32)
      const debugBg = new Graphics()
      debugBg.rect(0, 0, 110, 32).fill({ color: 0x223344 })
      debugBg.rect(0, 0, 110, 32).stroke({ width: 1, color: 0x4488cc })
      const debugLabel = new Text({
        text: 'Debug Mode',
        style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff },
      })
      debugLabel.anchor.set(0.5)
      debugLabel.x = 55
      debugLabel.y = 16
      debugButton.addChild(debugBg)
      debugButton.addChild(debugLabel)
      debugButton.on('pointerdown', (event: FederatedPointerEvent) => {
        event.stopPropagation()
        onDebug()
      })
      this.content.addChild(debugButton)
    }
  }
}
