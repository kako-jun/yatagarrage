import {
  Container,
  FederatedPointerEvent,
  Graphics,
  Rectangle,
  Text,
  Ticker,
} from 'pixi.js'
import { COLORS } from '../constants/colors'
import { applyBulletBehaviors } from '../game/bulletBehaviors'
import { GravityField } from '../game/GravityField'
import { bulletHitboxRadius, drawFireworkBullet } from '../game/bulletVisual'
import { TrailLayer } from '../game/Trail'
import {
  PATTERNS,
  PatternContext,
  SpawnBulletInput,
} from '../game/patterns'
import { Bullet, shellBaseAngle, VIEW_HEIGHT, VIEW_WIDTH } from '../types/GameState'

const PATTERN_BUTTON_SIZE = 36
const PATTERN_BUTTON_GAP = 2
const PATTERN_BUTTONS_PER_ROW = 12
const PATTERN_GRID_ROWS = 3
const TOOLBAR_PADDING = 6
// 3 rows of pattern buttons + 1 bottom row of tool buttons + paddings
const TOOLBAR_HEIGHT =
  TOOLBAR_PADDING +
  (PATTERN_GRID_ROWS + 1) * (PATTERN_BUTTON_SIZE + PATTERN_BUTTON_GAP) +
  TOOLBAR_PADDING
const PLAY_AREA_TOP = TOOLBAR_HEIGHT
const ORIGIN_INITIAL_Y = PLAY_AREA_TOP + 160

type ToolbarButton = {
  container: Container
  bg: Graphics
  label: Text
  width: number
  active: () => boolean
  labelText: () => string
  onClick: () => void
}

export class DebugScene extends Container {
  onBack: (() => void) | null = null

  private toolbar = new Container()
  private playLayer = new Container()
  private trailLayer = new TrailLayer()
  private gravity = new GravityField({
    center: { x: VIEW_WIDTH / 2, y: (PLAY_AREA_TOP + VIEW_HEIGHT) / 2 },
  })
  private entityGraphics = new Graphics()
  private originMarker = new Graphics()
  private statusText!: Text
  private originPoint = { x: VIEW_WIDTH / 2, y: ORIGIN_INITIAL_Y }
  private bullets: Bullet[] = []
  private scheduled: { fireAt: number; fn: () => void }[] = []
  private nextId = 1
  private elapsedMs = 0
  private spiralAngle = { value: 0 }
  private rotationAngle = { value: 0 }
  /** 発射回数の通算インデックス (0 始まり)。基準角を shellBaseAngle で進めるために使う */
  private fireCount = 0
  private activePatternLabel = '弾幕ボタンを押してプレビュー'
  private gravityEnabled = true
  private toolbarButtons: ToolbarButton[] = []

  constructor() {
    super()
    this.addChild(this.playLayer)
    this.playLayer.addChild(this.trailLayer.container)
    this.playLayer.addChild(this.gravity.container)
    this.playLayer.addChild(this.entityGraphics)
    this.playLayer.addChild(this.originMarker)

    this.addChild(this.toolbar)
    this.buildToolbar()

    this.eventMode = 'static'
    this.hitArea = { contains: () => true }
    this.on('pointerdown', this.handlePointer.bind(this))
  }

  reset(): void {
    this.bullets = []
    this.scheduled = []
    this.elapsedMs = 0
    this.spiralAngle.value = 0
    this.rotationAngle.value = 0
    this.fireCount = 0
    this.activePatternLabel = '弾幕ボタンを押してプレビュー'
    this.trailLayer.clear()
    this.entityGraphics.clear()
    this.updateStatusText()
  }

  update(ticker: Ticker): void {
    const dtMs = ticker.deltaMS
    this.elapsedMs += dtMs

    this.gravity.update(dtMs)
    this.processScheduled()
    this.updateBullets(dtMs)
    this.redrawBullets()
    this.drawOriginMarker()
  }

  private buildToolbar(): void {
    const bg = new Graphics()
    bg.rect(0, 0, VIEW_WIDTH, TOOLBAR_HEIGHT).fill({
      color: 0x111122,
      alpha: 0.95,
    })
    this.toolbar.addChild(bg)

    // Row 1: 35 pattern buttons (12 wide x 3 rows)
    for (let i = 0; i < PATTERNS.length; i += 1) {
      const pattern = PATTERNS[i]
      const col = i % PATTERN_BUTTONS_PER_ROW
      const row = Math.floor(i / PATTERN_BUTTONS_PER_ROW)
      const x = TOOLBAR_PADDING + col * (PATTERN_BUTTON_SIZE + PATTERN_BUTTON_GAP)
      const y = TOOLBAR_PADDING + row * (PATTERN_BUTTON_SIZE + PATTERN_BUTTON_GAP)
      this.addPatternButton(pattern.id, pattern.name, pattern.label, x, y)
    }

    // Row 4 (bottom): toolbar buttons
    const bottomY =
      TOOLBAR_PADDING + PATTERN_GRID_ROWS * (PATTERN_BUTTON_SIZE + PATTERN_BUTTON_GAP)
    let nextX = 8
    nextX = this.addToolbarButton({
      x: nextX,
      y: bottomY,
      width: 80,
      labelText: () => '弾クリア',
      active: () => false,
      onClick: () => this.clearBullets(),
    })
    nextX = this.addToolbarButton({
      x: nextX,
      y: bottomY,
      width: 100,
      labelText: () => (this.gravityEnabled ? '重力 ON' : '重力 OFF'),
      active: () => this.gravityEnabled,
      onClick: () => this.toggleGravity(),
    })
    nextX = this.addToolbarButton({
      x: nextX,
      y: bottomY,
      width: 70,
      labelText: () => '戻る',
      active: () => false,
      onClick: () => this.onBack?.(),
    })

    this.statusText = new Text({
      text: this.activePatternLabel,
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff },
    })
    this.statusText.x = nextX + 16
    this.statusText.y = bottomY + 8
    this.toolbar.addChild(this.statusText)
  }

  private addPatternButton(id: number, name: string, label: string, x: number, y: number): void {
    const container = new Container()
    container.x = x
    container.y = y
    container.eventMode = 'static'
    container.cursor = 'pointer'
    container.hitArea = new Rectangle(0, 0, PATTERN_BUTTON_SIZE, PATTERN_BUTTON_SIZE)

    const bg = new Graphics()
    bg.rect(0, 0, PATTERN_BUTTON_SIZE, PATTERN_BUTTON_SIZE).fill({ color: 0x223344 })
    bg.rect(0, 0, PATTERN_BUTTON_SIZE, PATTERN_BUTTON_SIZE).stroke({
      width: 1,
      color: 0x4488cc,
    })

    const text = new Text({
      text: String(id).padStart(2, '0'),
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff },
    })
    text.anchor.set(0.5)
    text.x = PATTERN_BUTTON_SIZE / 2
    text.y = PATTERN_BUTTON_SIZE / 2

    container.addChild(bg)
    container.addChild(text)
    container.on('pointerdown', (event: FederatedPointerEvent) => {
      event.stopPropagation()
      this.firePattern(id, name, label)
    })

    this.toolbar.addChild(container)
  }

  private addToolbarButton(spec: {
    x: number
    y: number
    width: number
    labelText: () => string
    active: () => boolean
    onClick: () => void
  }): number {
    const { x, y, width, labelText, active, onClick } = spec
    const container = new Container()
    container.x = x
    container.y = y
    container.eventMode = 'static'
    container.cursor = 'pointer'
    container.hitArea = new Rectangle(0, 0, width, PATTERN_BUTTON_SIZE)

    const bg = new Graphics()
    this.drawToolbarButtonBg(bg, width, active())

    const label = new Text({
      text: labelText(),
      style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xffffff },
    })
    label.anchor.set(0.5)
    label.x = width / 2
    label.y = PATTERN_BUTTON_SIZE / 2

    container.addChild(bg)
    container.addChild(label)
    container.on('pointerdown', (event: FederatedPointerEvent) => {
      event.stopPropagation()
      onClick()
    })

    this.toolbar.addChild(container)

    this.toolbarButtons.push({ container, bg, label, width, labelText, active, onClick })
    return x + width + 6
  }

  private drawToolbarButtonBg(g: Graphics, width: number, active: boolean): void {
    g.clear()
    g.rect(0, 0, width, PATTERN_BUTTON_SIZE).fill({
      color: active ? 0x4488cc : 0x223344,
    })
    g.rect(0, 0, width, PATTERN_BUTTON_SIZE).stroke({
      width: 1,
      color: 0x4488cc,
    })
  }

  private refreshToolbar(): void {
    for (const button of this.toolbarButtons) {
      this.drawToolbarButtonBg(button.bg, button.width, button.active())
      const newText = button.labelText()
      if (button.label.text !== newText) {
        button.label.text = newText
      }
    }
  }

  private handlePointer(event: FederatedPointerEvent): void {
    // event.global はレンダラの画面座標であり、ステージ座標 (ゲーム座標)
    // ではない。main.ts がステージをスケールしているため、Input.ts と
    // 同様に getLocalPosition でこのシーンのローカル座標 = ゲーム座標へ
    // 変換してから使う。ツールバー判定もゲーム座標で行う
    const local = event.getLocalPosition(this)
    if (local.y < TOOLBAR_HEIGHT) return
    this.originPoint = { x: local.x, y: local.y }
  }

  private firePattern(id: number, name: string, label: string): void {
    this.clearBullets()
    const pattern = PATTERNS.find(p => p.id === id)
    if (!pattern) return
    // 基準角は発射のたびに黄金角ステップで進める (本編の打ち上げ玉と
    // 同じ規則 shellBaseAngle)。以前は reset で 0 に戻るだけで発射では
    // 進まず、スパイラル/回転が毎回同じ向きだった (#37 レビュー should-1)
    this.spiralAngle.value = shellBaseAngle(this.fireCount)
    this.rotationAngle.value = shellBaseAngle(this.fireCount)
    this.fireCount++
    // ステータス表示は「Pattern 01: 〈名前〉（〈説明〉）」形式 (#37)
    this.activePatternLabel = `Pattern ${String(id).padStart(2, '0')}: ${name}（${label}）`
    this.updateStatusText()

    // Place a virtual "player" below the origin so direction-aimed patterns
    // (fan, baseAngle, homing, etc.) fire downward for inspection.
    const ctx: PatternContext = {
      enemy: { x: this.originPoint.x, y: this.originPoint.y },
      player: { x: this.originPoint.x, y: this.originPoint.y + 200 },
      now: this.elapsedMs,
      spawn: input => this.spawnBullet(input),
      scheduleDelay: (delayMs, fn) =>
        this.scheduled.push({ fireAt: this.elapsedMs + delayMs, fn }),
      spiralAngleRef: this.spiralAngle,
      rotationAngleRef: this.rotationAngle,
    }
    pattern.fire(ctx)
  }

  private clearBullets(): void {
    for (const bullet of this.bullets) {
      this.trailLayer.remove(bullet.id)
    }
    this.bullets = []
    this.scheduled = []
    this.entityGraphics.clear()
  }

  private toggleGravity(): void {
    this.gravityEnabled = !this.gravityEnabled
    this.gravity.setEnabled(this.gravityEnabled)
    this.refreshToolbar()
    this.updateStatusText()
  }

  private spawnBullet(input: SpawnBulletInput): Bullet | null {
    const bullet: Bullet = {
      id: this.nextId++,
      x: input.x,
      y: input.y,
      vx: input.vx,
      vy: input.vy,
      radius: bulletHitboxRadius(input.size ?? 4),
      alive: true,
      color: input.color ?? COLORS.enemyBullet,
      size: input.size ?? 4,
      spawnedAt: this.elapsedMs,
      lifespan: input.lifespan ?? 8000,
      flags: input.flags ?? {},
      data: {
        homingDelay: input.homingDelay,
        wavePhase: input.wavePhase,
      },
    }
    if (bullet.flags.twoStage) {
      bullet.data.stageSwitchAt = this.elapsedMs + 500
    }
    this.bullets.push(bullet)
    return bullet
  }

  private processScheduled(): void {
    if (this.scheduled.length === 0) return
    const remaining: { fireAt: number; fn: () => void }[] = []
    for (const item of this.scheduled) {
      if (item.fireAt <= this.elapsedMs) item.fn()
      else remaining.push(item)
    }
    this.scheduled = remaining
  }

  private updateBullets(dtMs: number): void {
    const dt = dtMs / 1000
    const virtualPlayer = { x: this.originPoint.x, y: this.originPoint.y + 200 }
    const convergePoint = { x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2 }
    this.bullets = this.bullets.filter(bullet => {
      this.gravity.applyTo(bullet, dtMs)
      applyBulletBehaviors(bullet, {
        nowMs: this.elapsedMs,
        dtMs,
        homingTarget: virtualPlayer,
        convergePoint,
        twoStageBehavior: 'reverse',
      })
      bullet.x += bullet.vx * dt
      bullet.y += bullet.vy * dt
      const age = this.elapsedMs - bullet.spawnedAt
      if (
        age > bullet.lifespan ||
        bullet.x < -40 ||
        bullet.x > VIEW_WIDTH + 40 ||
        bullet.y < PLAY_AREA_TOP - 40 ||
        bullet.y > VIEW_HEIGHT + 40
      ) {
        this.trailLayer.remove(bullet.id)
        return false
      }
      return true
    })
  }

  private redrawBullets(): void {
    for (const bullet of this.bullets) {
      this.trailLayer.add(bullet.id, bullet.x, bullet.y, bullet.color, bullet.size)
    }
    this.trailLayer.update()

    const g = this.entityGraphics
    g.clear()
    for (const bullet of this.bullets) {
      drawFireworkBullet(g, bullet, this.elapsedMs)
    }
  }

  private drawOriginMarker(): void {
    const g = this.originMarker
    g.clear()
    g.circle(this.originPoint.x, this.originPoint.y, 14).stroke({
      width: 1,
      color: 0x00ffff,
      alpha: 0.9,
    })
    g.moveTo(this.originPoint.x - 18, this.originPoint.y)
      .lineTo(this.originPoint.x + 18, this.originPoint.y)
      .moveTo(this.originPoint.x, this.originPoint.y - 18)
      .lineTo(this.originPoint.x, this.originPoint.y + 18)
      .stroke({ width: 1, color: 0x00ffff, alpha: 0.9 })
  }

  private updateStatusText(): void {
    const gravity = this.gravityEnabled ? '重力 ON' : '重力 OFF'
    const next = `${this.activePatternLabel}  /  ${gravity}  /  クリックで原点移動`
    if (this.statusText.text !== next) {
      this.statusText.text = next
    }
  }
}
