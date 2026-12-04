import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js'
import { COLORS } from '../constants/colors'
import { AerialBackground } from '../game/AerialBackground'
import { VIEW_HEIGHT, VIEW_WIDTH } from '../types/GameState'

export class TitleScene extends Container {
  constructor(onStart: () => void, onDebug?: () => void) {
    super()
    this.eventMode = 'static'

    // 航空写真風の背景 (ゲーム中と同じ AerialBackground を流用)
    const aerial = new AerialBackground()
    this.addChild(aerial.container)

    const bg = new Graphics()
    bg.rect(0, 0, VIEW_WIDTH, VIEW_HEIGHT).fill({ color: 0x05060f, alpha: 0.52 })
    bg.eventMode = 'static'
    bg.on('pointerdown', () => onStart())
    this.addChild(bg)

    // ニュース番組風の帯 (タイトルでも世界観を出す)
    const frame = new Graphics()
    frame.rect(0, 0, VIEW_WIDTH, 34).fill({ color: COLORS.newsNavy, alpha: 0.92 })
    frame.rect(0, 0, 64, 34).fill({ color: COLORS.newsRed })
    frame.rect(0, VIEW_HEIGHT - 30, VIEW_WIDTH, 30).fill({ color: COLORS.newsNavy, alpha: 0.92 })
    this.addChild(frame)
    const liveLabel = new Text({
      text: 'LIVE',
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff, fontWeight: 'bold' },
    })
    liveLabel.anchor.set(0.5)
    liveLabel.x = 32
    liveLabel.y = 17
    this.addChild(liveLabel)
    const frameLabel = new Text({
      text: '花火大会 上空 ― 八咫烏フライト生中継',
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xcfe0ff },
    })
    frameLabel.anchor.set(0, 0.5)
    frameLabel.x = 76
    frameLabel.y = 17
    this.addChild(frameLabel)

    const title = new Text({
      text: 'Yatagarrage',
      style: {
        fontFamily: 'serif',
        fontSize: 64,
        fill: 0xff6600,
        fontWeight: 'bold',
        stroke: { color: 0x2a0e00, width: 2 },
        dropShadow: { color: 0x000000, blur: 6, distance: 3, angle: Math.PI / 2, alpha: 0.7 },
      },
    })
    title.anchor.set(0.5)
    title.x = VIEW_WIDTH / 2
    title.y = 170
    this.addChild(title)

    const subtitle = new Text({
      text: 'Hanabi Sparkout ― 9エリア回避 ―',
      style: {
        fontFamily: 'serif',
        fontSize: 26,
        fill: 0xffaa66,
        fontStyle: 'italic',
      },
    })
    subtitle.anchor.set(0.5)
    subtitle.x = VIEW_WIDTH / 2
    subtitle.y = 232
    this.addChild(subtitle)

    const instructions = new Text({
      text: 'テンキー 1〜9 / エリアをタップ: 安全エリアへ自動移動\n赤いエリアは危険！ 1秒以内に離れてください\nカラスは弾を避ける経路を自動で選びます',
      style: {
        fontFamily: 'sans-serif',
        fontSize: 18,
        fill: 0xe8ecf4,
        align: 'center',
        lineHeight: 30,
      },
    })
    instructions.anchor.set(0.5)
    instructions.x = VIEW_WIDTH / 2
    instructions.y = 356
    this.addChild(instructions)

    const start = new Text({
      text: 'クリック / Enter で開始',
      style: {
        fontFamily: 'sans-serif',
        fontSize: 24,
        fill: 0xffffff,
      },
    })
    start.anchor.set(0.5)
    start.x = VIEW_WIDTH / 2
    start.y = 472
    this.addChild(start)

    if (onDebug) {
      const debugButton = new Container()
      debugButton.x = VIEW_WIDTH - 130
      debugButton.y = VIEW_HEIGHT - 50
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
      this.addChild(debugButton)
    }

    // 点滅 + 背景の視点移動は app の寿命と同じ rAF ループ。visible 中だけ更新する。
    // 注意: TitleScene は main.ts で 1 個しか生成しない前提なので、cancelAnimationFrame
    // で停止する API は持たない。シーン破棄が必要になった場合は破棄フラグ用の boxed
    // bool を持たせて tick から早期 return する形に書き直す。
    let blinkPhase = 0
    const tick = () => {
      if (this.visible) {
        blinkPhase += 0.05
        start.alpha = 0.5 + Math.sin(blinkPhase) * 0.5
        aerial.update(performance.now())
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)

    window.addEventListener('keydown', event => {
      if (!this.visible) return
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault()
        onStart()
      }
    })
  }
}
