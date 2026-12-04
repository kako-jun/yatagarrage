import { Container, Sprite, Texture } from 'pixi.js'
import { PLAY_AREA_BOTTOM, PLAY_AREA_LEFT, VIEW_WIDTH } from '../types/GameState'

/**
 * 航空写真風の背景を Canvas 2D で手続き生成するレイヤー。
 *
 * - 実写・外部画像は使わない (ライセンス不明確な素材を避けるため全てコード生成)
 * - 地面テクスチャ (川・道路・田畑・市街地の明かり・花火会場) と
 *   明かりだけを抜いた視差レイヤー、雲の影レイヤーを別々に持ち、
 *   時間経過で「真上 → 斜め見下ろし」にゆっくり傾ける (SFC 風疑似 3D)
 * - 傾くのはこのコンテナの中だけ。弾やグリッドやニュース枠は傾けない
 */

const GROUND_SIZE = 1024
const WORLD_W = 1180
const WORLD_H = 880
const CENTER_X = (PLAY_AREA_LEFT + VIEW_WIDTH) / 2
const CENTER_Y = PLAY_AREA_BOTTOM / 2

/** 決定的な乱数 (テクスチャ生成を毎回同じにする) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context を取得できない')
  return [canvas, ctx]
}

/** 夜の航空写真風・地面テクスチャ */
function drawGround(ctx: CanvasRenderingContext2D): void {
  const rand = mulberry32(0x9a7a)
  const s = GROUND_SIZE

  // 地面の基調 (夜の市街地郊外: 暗い青緑)
  ctx.fillStyle = '#131a16'
  ctx.fillRect(0, 0, s, s)

  // 田畑・空き地のパッチワーク
  const patchColors = ['#16241a', '#1a2a1c', '#14201f', '#201f16', '#182233', '#1d1a24', '#12241f']
  for (let i = 0; i < 90; i++) {
    const w = 60 + rand() * 200
    const h = 50 + rand() * 160
    ctx.fillStyle = patchColors[Math.floor(rand() * patchColors.length)]
    ctx.globalAlpha = 0.5 + rand() * 0.5
    ctx.fillRect(rand() * (s - w), rand() * (s - h), w, h)
  }
  ctx.globalAlpha = 1

  // 森の塊
  for (let i = 0; i < 260; i++) {
    const x = rand() * s
    const y = rand() * s
    const r = 8 + rand() * 26
    ctx.fillStyle = rand() > 0.5 ? '#0d1f13' : '#10261a'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 川 (左上から右下へ蛇行)
  ctx.lineCap = 'round'
  const river = (width: number, color: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(-40, 180)
    ctx.bezierCurveTo(280, 260, 340, 420, 560, 470)
    ctx.bezierCurveTo(760, 515, 880, 640, 1080, 700)
    ctx.stroke()
  }
  river(74, '#0a2438')
  river(58, '#0e324e')
  // 川面の月明かり
  ctx.fillStyle = 'rgba(160,210,255,0.5)'
  for (let i = 0; i < 130; i++) {
    const t = rand()
    const x = -20 + t * 1080 + (rand() - 0.5) * 34
    const y = 190 + t * 500 + Math.sin(t * 5) * 26 + (rand() - 0.5) * 30
    ctx.fillRect(x, y, 2 + rand() * 5, 1.4)
  }

  // 道路網
  const road = (pts: [number, number][], width: number) => {
    ctx.strokeStyle = '#2b2f36'
    ctx.lineWidth = width
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
    ctx.stroke()
    ctx.strokeStyle = 'rgba(230,230,210,0.35)'
    ctx.lineWidth = 1.4
    ctx.setLineDash([14, 18])
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
    ctx.stroke()
    ctx.setLineDash([])
  }
  road(
    [
      [0, 830],
      [300, 790],
      [620, 800],
      [1024, 760],
    ],
    15,
  )
  road(
    [
      [180, 0],
      [230, 340],
      [210, 700],
      [260, 1024],
    ],
    12,
  )
  road(
    [
      [700, 0],
      [660, 300],
      [700, 640],
      [660, 1024],
    ],
    12,
  )
  road(
    [
      [0, 120],
      [420, 170],
      [1024, 130],
    ],
    10,
  )

  // 市街地ブロック (右上と左下): 建物の屋根 + 窓明かりの土台
  const cityBlock = (ox: number, oy: number, cols: number, rows: number) => {
    for (let cx = 0; cx < cols; cx++) {
      for (let cy = 0; cy < rows; cy++) {
        const w = 26 + rand() * 22
        const h = 20 + rand() * 18
        const x = ox + cx * 52 + (rand() - 0.5) * 8
        const y = oy + cy * 44 + (rand() - 0.5) * 8
        ctx.fillStyle = ['#232830', '#262b33', '#20242c', '#2a2d33'][Math.floor(rand() * 4)]
        ctx.fillRect(x, y, w, h)
      }
    }
  }
  cityBlock(600, 40, 7, 5)
  cityBlock(40, 560, 5, 4)

  // 花火会場 (中央やや下): 河川敷の広場 + 屋台の明かりの輪 + 打ち上げ筒
  const vx = 512
  const vy = 620
  ctx.fillStyle = '#2a2b22'
  ctx.beginPath()
  ctx.ellipse(vx, vy, 250, 128, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#33342a'
  ctx.beginPath()
  ctx.ellipse(vx, vy, 205, 100, 0, 0, Math.PI * 2)
  ctx.fill()
  // 観客の提灯・屋台明かり
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2
    const rr = 0.82 + rand() * 0.2
    const x = vx + Math.cos(a) * 205 * rr
    const y = vy + Math.sin(a) * 100 * rr
    ctx.fillStyle = ['#ffb347', '#ff7b54', '#ffe9a3', '#7be0ff'][Math.floor(rand() * 4)]
    ctx.beginPath()
    ctx.arc(x, y, 2.4 + rand() * 1.8, 0, Math.PI * 2)
    ctx.fill()
  }
  // 打ち上げ地点
  for (let i = 0; i < 9; i++) {
    const x = vx - 140 + i * 35
    ctx.fillStyle = '#0c0d10'
    ctx.beginPath()
    ctx.arc(x, vy + 52, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,180,90,0.7)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  // 粒子ノイズ (航空写真のざらつき)
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.16)'
    ctx.fillRect(rand() * s, rand() * s, 1.6, 1.6)
  }

  // 周辺減光
  const grad = ctx.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s * 0.74)
  grad.addColorStop(0, 'rgba(0,0,0,0)')
  grad.addColorStop(1, 'rgba(2,4,10,0.55)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, s, s)
}

/** 明かりだけの視差レイヤー (街灯・窓明かり・橋のライト) */
function drawLights(ctx: CanvasRenderingContext2D): void {
  const rand = mulberry32(0x11fe)
  const s = GROUND_SIZE
  ctx.clearRect(0, 0, s, s)
  ctx.shadowColor = 'rgba(255,190,100,0.9)'
  ctx.shadowBlur = 6
  const dot = (x: number, y: number, color: string, r: number) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // 道路沿いの街灯
  const along = (x0: number, y0: number, x1: number, y1: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n
      dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, '#ffc978', 1.8)
    }
  }
  along(0, 830, 1024, 760, 26)
  along(180, 0, 260, 1024, 24)
  along(700, 0, 660, 1024, 24)
  along(0, 120, 1024, 130, 22)
  // 窓明かり
  for (let i = 0; i < 420; i++) {
    const inCity = rand() > 0.35
    const x = inCity ? 590 + rand() * 400 : 30 + rand() * 260
    const y = inCity ? 30 + rand() * 230 : 550 + rand() * 200
    dot(x, y, rand() > 0.25 ? '#ffd9a0' : '#bfe3ff', 1 + rand() * 1.4)
  }
  // 川にかかる橋のライト列
  for (let i = 0; i < 9; i++) {
    dot(196 + i * 4, 250 + i * 9, '#ffe9b0', 2)
    dot(700 + i * 4, 512 + i * 7, '#ffe9b0', 2)
  }
  ctx.shadowBlur = 0
}

/** 雲の影レイヤー (柔らかい暗い塊) */
function drawCloudShadow(ctx: CanvasRenderingContext2D, size: number): void {
  const rand = mulberry32(0xc10d)
  ctx.clearRect(0, 0, size, size)
  for (let i = 0; i < 14; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 60 + rand() * 150
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, 'rgba(3,5,12,0.5)')
    grad.addColorStop(1, 'rgba(3,5,12,0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

export class AerialBackground {
  readonly container = new Container()
  private tiltGroup = new Container()
  private ground = new Sprite()
  private lights = new Sprite()
  private clouds = new Sprite()
  private elapsed = 0

  constructor() {
    const [groundCanvas, groundCtx] = makeCanvas(GROUND_SIZE, GROUND_SIZE)
    drawGround(groundCtx)
    const [lightsCanvas, lightsCtx] = makeCanvas(GROUND_SIZE, GROUND_SIZE)
    drawLights(lightsCtx)
    const [cloudCanvas, cloudCtx] = makeCanvas(512, 512)
    drawCloudShadow(cloudCtx, 512)

    this.ground.texture = Texture.from(groundCanvas)
    this.lights.texture = Texture.from(lightsCanvas)
    this.clouds.texture = Texture.from(cloudCanvas)

    for (const sprite of [this.ground, this.lights]) {
      sprite.width = WORLD_W
      sprite.height = WORLD_H
      sprite.anchor.set(0.5)
    }
    this.clouds.width = WORLD_W * 1.5
    this.clouds.height = WORLD_H * 1.5
    this.clouds.anchor.set(0.5)
    this.clouds.alpha = 0.55

    this.tiltGroup.addChild(this.ground)
    this.tiltGroup.addChild(this.lights)
    this.tiltGroup.position.set(CENTER_X, CENTER_Y)
    this.clouds.position.set(CENTER_X, CENTER_Y)
    this.container.addChild(this.tiltGroup)
    this.container.addChild(this.clouds)
  }

  /**
   * elapsedMs を受けて視点を更新する。
   * tilt: 0 = 真上, 1 = 最大の斜め見下ろし。約 26 秒周期でゆっくり往復する。
   */
  update(elapsedMs: number): void {
    this.elapsed = elapsedMs
    const phase = (elapsedMs / 26000) * Math.PI * 2
    const tilt = 0.5 + 0.5 * Math.sin(phase)
    const driftX = Math.sin(elapsedMs / 17000) * 16
    const driftY = Math.cos(elapsedMs / 21000) * 10

    // 疑似 3D: 縦圧縮 (cos) + せん断 + わずかな拡大で斜め見下ろしを偽装する
    const scaleY = 1 - 0.2 * tilt
    const scaleX = 1 + 0.05 * tilt
    this.tiltGroup.scale.set(scaleX, scaleY)
    this.tiltGroup.skew.set(0.14 * tilt, 0)
    this.tiltGroup.rotation = 0.02 * Math.sin(elapsedMs / 31000)
    this.tiltGroup.position.set(CENTER_X + driftX, CENTER_Y + driftY)

    // 視差: 明かりレイヤーは地面より少し大きく動き、雲の影は独立に流れる
    this.lights.position.set(driftX * 0.6, driftY * 0.6 - tilt * 14)
    this.clouds.position.set(
      CENTER_X + Math.sin(elapsedMs / 26000 + 1.3) * 130,
      CENTER_Y + Math.cos(elapsedMs / 34000) * 60 - tilt * 30,
    )
    this.clouds.alpha = 0.4 + 0.2 * Math.sin(elapsedMs / 19000)
  }

  /** 現在の傾き (0..1)。演出の同期用 */
  get tiltAmount(): number {
    return 0.5 + 0.5 * Math.sin((this.elapsed / 26000) * Math.PI * 2)
  }
}
