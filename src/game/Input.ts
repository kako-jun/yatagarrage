import { Container, FederatedPointerEvent } from 'pixi.js'

export type InputState = {
  left: boolean
  right: boolean
  up: boolean
  down: boolean
  shoot: boolean
}

export type PointerAction =
  | { type: 'move'; x: number; y: number }
  | { type: 'shoot'; x: number; y: number }

export class Input {
  readonly state: InputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    shoot: false,
  }

  private readonly onActionCallbacks: ((action: PointerAction) => void)[] = []
  private removeKeyboardListeners: (() => void) | null = null
  // エッジ判定に使うビューの寸法。attachPointer で初期化し、レイアウト
  // 切替時は setViewSize で更新する (#28)。isEdge はクロージャに寸法を
  // 捕捉せずこのフィールドを参照するため、切替後も判定が追随する
  private viewWidth = 0
  private viewHeight = 0
  private edgeThreshold = 100

  /** エッジ判定に使うビューの寸法を差し替える (レイアウト切替用、#28) */
  setViewSize(viewWidth: number, viewHeight: number): void {
    this.viewWidth = viewWidth
    this.viewHeight = viewHeight
  }

  attachKeyboard(): void {
    if (this.removeKeyboardListeners) return
    const onDown = (event: KeyboardEvent) => {
      switch (event.code) {
        case 'ArrowLeft':
          this.state.left = true
          break
        case 'ArrowRight':
          this.state.right = true
          break
        case 'ArrowUp':
          this.state.up = true
          break
        case 'ArrowDown':
          this.state.down = true
          break
        case 'Space':
          event.preventDefault()
          this.state.shoot = true
          break
      }
    }
    const onUp = (event: KeyboardEvent) => {
      switch (event.code) {
        case 'ArrowLeft':
          this.state.left = false
          break
        case 'ArrowRight':
          this.state.right = false
          break
        case 'ArrowUp':
          this.state.up = false
          break
        case 'ArrowDown':
          this.state.down = false
          break
        case 'Space':
          this.state.shoot = false
          break
      }
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    this.removeKeyboardListeners = () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }

  resetState(): void {
    this.state.left = false
    this.state.right = false
    this.state.up = false
    this.state.down = false
    this.state.shoot = false
  }

  detachKeyboard(): void {
    this.removeKeyboardListeners?.()
    this.removeKeyboardListeners = null
    this.resetState()
  }

  attachPointer(target: Container, viewWidth: number, viewHeight: number, edgeThreshold = 100): void {
    target.eventMode = 'static'
    target.hitArea = { contains: () => true }
    this.setViewSize(viewWidth, viewHeight)
    this.edgeThreshold = edgeThreshold

    // 寸法はフィールド経由で読む: レイアウト切替で setViewSize されれば
    // 次のタップから新しい寸法で判定する。attachPointer の再呼び出し
    // (pointerdown リスナーの重複登録) はしない
    const isEdge = (x: number, y: number) =>
      x < this.edgeThreshold ||
      x > this.viewWidth - this.edgeThreshold ||
      y < this.edgeThreshold ||
      y > this.viewHeight - this.edgeThreshold

    const onDown = (event: FederatedPointerEvent) => {
      // event.global はレンダラの画面座標 (canvas の表示ピクセル) であり、
      // ステージ座標 (800×600 のゲーム座標) ではない。main.ts がステージを
      // displayW / VIEW_WIDTH 倍にスケールしているため、表示サイズが
      // 800×600 と異なる環境では global をそのまま使うとタップ位置が
      // ずれる (スマホ等で別のエリアが選ばれる不具合の原因)。
      // getLocalPosition で target (GameScene) のローカル座標 = ゲーム
      // 座標へ変換してから使う。エッジ判定もゲーム座標で行う
      const local = event.getLocalPosition(target)
      const x = local.x
      const y = local.y
      const type = isEdge(x, y) ? 'shoot' : 'move'
      this.emit({ type, x, y })
    }
    target.on('pointerdown', onDown)
  }

  onAction(callback: (action: PointerAction) => void): void {
    this.onActionCallbacks.push(callback)
  }

  private emit(action: PointerAction): void {
    for (const cb of this.onActionCallbacks) cb(action)
  }
}
