import { Container, Graphics } from 'pixi.js'

export type TrailPoint = {
  x: number
  y: number
  alpha: number
  color: number
  radius: number
}

export class TrailLayer {
  readonly container = new Container()
  /**
   * 分離表示用コンテナ (#32)。splitId で指定した id のトレイルだけを
   * こちらへ描く。GameScene ではプレイヤー (id 0) のトレイルを分離し、
   * 敵・敵弾のトレイル (ドット化レイヤー入り) と別に鮮明なまま表示する。
   * splitId 未指定 (DebugScene 等) では常に空で、従来挙動と同一
   */
  readonly splitContainer = new Container()
  private graphics = new Graphics()
  private splitGraphics = new Graphics()
  private readonly splitId: number | null
  private readonly trails = new Map<number, TrailPoint[]>()
  private readonly maxLength = 10
  private readonly decay = 0.1

  constructor(splitId: number | null = null) {
    this.splitId = splitId
    this.container.addChild(this.graphics)
    if (splitId !== null) {
      this.splitContainer.addChild(this.splitGraphics)
    }
  }

  add(id: number, x: number, y: number, color: number, radius = 3): void {
    let trail = this.trails.get(id)
    if (!trail) {
      trail = []
      this.trails.set(id, trail)
    }
    trail.push({ x, y, alpha: 1, color, radius })
    while (trail.length > this.maxLength) trail.shift()
  }

  remove(id: number): void {
    this.trails.delete(id)
  }

  /**
   * 最後に add されてから remove / clear されていないエンティティ id の一覧
   * (統合テストの観測用)。点が全て減衰しきった後もキーは残るため、
   * 「現在点を持つ id」とは限らない
   */
  ids(): number[] {
    return [...this.trails.keys()]
  }

  /**
   * id ごとの現在のトレイル点数 (統合テストの観測用、読み取り専用)。
   * ids() と同じく、点が全て減衰しきった後もキーは残り、その場合は
   * 0 を返す
   */
  pointCounts(): Map<number, number> {
    const counts = new Map<number, number>()
    for (const [id, trail] of this.trails) counts.set(id, trail.length)
    return counts
  }

  clear(): void {
    this.trails.clear()
    this.graphics.clear()
    this.splitGraphics.clear()
  }

  update(): void {
    this.graphics.clear()
    this.splitGraphics.clear()
    for (const [id, trail] of this.trails) {
      const target = id === this.splitId ? this.splitGraphics : this.graphics
      for (let i = trail.length - 1; i >= 0; i--) {
        const point = trail[i]
        point.alpha -= this.decay
        if (point.alpha <= 0) {
          trail.splice(i, 1)
          continue
        }
        target.circle(point.x, point.y, point.radius).fill({
          color: point.color,
          alpha: point.alpha * 0.5,
        })
      }
    }
  }
}
