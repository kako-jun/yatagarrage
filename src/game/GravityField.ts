import { Container, Graphics } from 'pixi.js'
import { VIEW_HEIGHT, VIEW_WIDTH } from '../types/GameState'

export type GravitySourceConfig = {
  id: string
  radius: number
  speed: number
  strength: number
  size: number
  color: number
  angle: number
}

type GravitySourceState = {
  config: GravitySourceConfig
  angle: number
  x: number
  y: number
  marker: Graphics
}

const defaultConfigs = (): GravitySourceConfig[] => [
  {
    id: 'alpha',
    radius: 170,
    speed: 0.4,
    strength: 1600000,
    size: 10,
    color: 0x66d9ff,
    angle: 0,
  },
  {
    id: 'beta',
    radius: 240,
    speed: -0.28,
    strength: 1200000,
    size: 12,
    color: 0xff8ad9,
    angle: Math.PI * 0.6,
  },
  {
    id: 'gamma',
    radius: 120,
    speed: 0.65,
    strength: 900000,
    size: 8,
    color: 0x86ffad,
    angle: Math.PI * 1.3,
  },
]

export type GravityFieldOptions = {
  center?: { x: number; y: number }
  /**
   * 公転半径のスケール (絶対値、横向き = 1)。レイアウト切替時に
   * プレイエリア幅の比率 (layout.gravityOrbitRadiusScale) を渡し、
   * 縦向きでも全源がプレイエリア内に収まるようにする (#28 Q1)
   */
  radiusScale?: number
  configs?: GravitySourceConfig[]
  /**
   * Whether the gravity-source orbs (markers) are drawn.
   * The orbs are a debug / danmaku-experiment visual: they must only be
   * shown in DebugScene. The normal game passes `false`. This affects
   * display only — gravity itself (update/applyTo) is unchanged.
   * Defaults to `true` so DebugScene keeps its current behaviour.
   */
  showMarkers?: boolean
}

export class GravityField {
  readonly container = new Container()
  private readonly sources: GravitySourceState[] = []
  private enabled = true
  private elapsed = 0
  private centerX: number
  private centerY: number
  private radiusScale: number
  private readonly showMarkers: boolean

  constructor(options: GravityFieldOptions = {}) {
    const configs = options.configs ?? defaultConfigs()
    this.centerX = options.center?.x ?? VIEW_WIDTH / 2
    this.centerY = options.center?.y ?? VIEW_HEIGHT / 2
    this.radiusScale = options.radiusScale ?? 1
    this.showMarkers = options.showMarkers ?? true
    for (const config of configs) {
      const marker = new Graphics()
      this.drawMarker(marker, config.color, config.size, 1)
      marker.x = this.centerX
      marker.y = this.centerY
      marker.visible = this.showMarkers
      this.container.addChild(marker)

      this.sources.push({
        config,
        angle: config.angle,
        x: this.centerX,
        y: this.centerY,
        marker,
      })
    }
  }

  /** 源の実効公転半径 (設定半径 × 現在のスケール) */
  private orbitRadius(source: GravitySourceState): number {
    return source.config.radius * this.radiusScale
  }

  /** 全源を現在の中心・角度・実効半径で即座に配置し直す */
  private placeSources(): void {
    for (const source of this.sources) {
      source.x = this.centerX + Math.cos(source.angle) * this.orbitRadius(source)
      source.y = this.centerY + Math.sin(source.angle) * this.orbitRadius(source)
      source.marker.x = source.x
      source.marker.y = source.y
    }
  }

  /**
   * 公転中心を移す (#28 のレイアウト切替用)。各源の角度・経過時間は
   * 保ったまま、位置だけを新しい中心の周りへ即座に引き直す。
   * 公転半径 (実効値 = 設定半径 × 現在のスケール) も保持する。
   * spawnGuard の先読みは中心をアクティブなレイアウトから作るため、
   * 切替時にこちらも同じ中心へ合わせないと予測と実軌道がずれる
   */
  setCenter(center: { x: number; y: number }): void {
    this.centerX = center.x
    this.centerY = center.y
    this.placeSources()
  }

  /**
   * 公転中心と公転半径スケールを一緒に移す (#28 Q1 のレイアウト切替用)。
   * setCenter と違い半径は保持しない: スケールをプレイエリア幅の比率
   * (layout.gravityOrbitRadiusScale) へ差し替え、縦向きでも全源が
   * プレイエリア内に収まるようにする。角度・経過時間は setCenter と
   * 同じく保持する。スケールは累積ではなく絶対値で指定するため、
   * 同じレイアウトへの再適用は冪等で、横向き (スケール 1) へ戻すと
   * 既定の半径に完全に戻る
   */
  setCenterAndOrbitScale(center: { x: number; y: number }, radiusScale: number): void {
    this.radiusScale = radiusScale
    this.setCenter(center)
  }

  setEnabled(value: boolean): void {
    this.enabled = value
    for (const source of this.sources) {
      // Toggling gravity must never reveal orbs that the scene opted out of.
      source.marker.visible = value && this.showMarkers
    }
  }

  update(deltaMs: number): void {
    if (!this.enabled) return
    this.elapsed += deltaMs
    const dt = deltaMs / 1000
    for (const source of this.sources) {
      source.angle += source.config.speed * dt
      source.x = this.centerX + Math.cos(source.angle) * this.orbitRadius(source)
      source.y = this.centerY + Math.sin(source.angle) * this.orbitRadius(source)
      source.marker.x = source.x
      source.marker.y = source.y
      const pulse = 1 + Math.sin(this.elapsed * 0.005 + source.angle) * 0.15
      source.marker.scale.set(pulse)
    }
  }

  applyTo(bullet: { x: number; y: number; vx: number; vy: number }, deltaMs: number): void {
    if (!this.enabled) return
    const dt = deltaMs / 1000
    for (const source of this.sources) {
      const dx = source.x - bullet.x
      const dy = source.y - bullet.y
      const distSq = dx * dx + dy * dy
      if (distSq < 64) continue
      const invDist = 1 / Math.sqrt(distSq)
      const acceleration = (source.config.strength / distSq) * dt
      bullet.vx += dx * invDist * acceleration
      bullet.vy += dy * invDist * acceleration
    }
  }

  private drawMarker(g: Graphics, color: number, size: number, alpha: number): void {
    g.circle(0, 0, size).fill({ color, alpha: 0.65 * alpha })
    g.circle(0, 0, size).stroke({ width: 1, color: 0xffffff, alpha: 0.4 })
  }
}
