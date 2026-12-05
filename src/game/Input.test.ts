// @vitest-environment happy-dom
import { Container, Point } from 'pixi.js'
import { afterEach, describe, expect, it } from 'vitest'
import { Input, PointerAction } from './Input'

const fire = (type: 'keydown' | 'keyup', code: string) => {
  window.dispatchEvent(new KeyboardEvent(type, { code }))
}

describe('Input keyboard', () => {
  let activeInput: Input | null = null

  afterEach(() => {
    activeInput?.detachKeyboard()
    activeInput = null
  })

  it('starts with all keys released', () => {
    const input = new Input()
    activeInput = input
    expect(input.state).toEqual({
      left: false,
      right: false,
      up: false,
      down: false,
      shoot: false,
    })
  })

  it('updates state on arrow key down/up', () => {
    const input = new Input()
    activeInput = input
    input.attachKeyboard()

    fire('keydown', 'ArrowLeft')
    expect(input.state.left).toBe(true)

    fire('keyup', 'ArrowLeft')
    expect(input.state.left).toBe(false)

    fire('keydown', 'ArrowRight')
    fire('keydown', 'ArrowUp')
    fire('keydown', 'ArrowDown')
    expect(input.state.right).toBe(true)
    expect(input.state.up).toBe(true)
    expect(input.state.down).toBe(true)
  })

  it('sets shoot on Space and clears on key up', () => {
    const input = new Input()
    activeInput = input
    input.attachKeyboard()
    fire('keydown', 'Space')
    expect(input.state.shoot).toBe(true)
    fire('keyup', 'Space')
    expect(input.state.shoot).toBe(false)
  })

  it('ignores unrelated keys', () => {
    const input = new Input()
    activeInput = input
    input.attachKeyboard()
    fire('keydown', 'KeyA')
    expect(input.state).toEqual({
      left: false,
      right: false,
      up: false,
      down: false,
      shoot: false,
    })
  })

  it('detachKeyboard stops handling events and clears state', () => {
    const input = new Input()
    activeInput = input
    input.attachKeyboard()
    fire('keydown', 'ArrowLeft')
    fire('keydown', 'Space')
    input.detachKeyboard()
    expect(input.state).toEqual({
      left: false,
      right: false,
      up: false,
      down: false,
      shoot: false,
    })
    // After detach, new events do not flip state back on
    fire('keydown', 'ArrowLeft')
    expect(input.state.left).toBe(false)
  })
})

describe('Input pointer', () => {
  it('emits game (local) coordinates via getLocalPosition, not event.global', () => {
    // 回帰テスト (Issue #16): event.global はレンダラの画面座標
    // (表示ピクセル) で、ステージがスケールされる環境ではゲーム
    // 座標とずれる。attachPointer は getLocalPosition で変換した
    // 座標を emit しなければならない
    const input = new Input()
    const target = new Container()
    input.attachPointer(target, 800, 600)
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    // 表示スケール 0.45 の端末でパネル 0 中心をタップした状況:
    // global (画面座標) = (82.5, 42)、ゲーム座標 = (183.3, 93.3)
    const fakeEvent = {
      global: new Point(82.5, 42),
      getLocalPosition: () => new Point(183.333, 93.333),
    }
    target.emit('pointerdown', fakeEvent as never)
    expect(actions).toHaveLength(1)
    expect(actions[0].x).toBeCloseTo(183.333)
    expect(actions[0].y).toBeCloseTo(93.333)
  })

  it('classifies edge taps as shoot using game coordinates', () => {
    const input = new Input()
    const target = new Container()
    input.attachPointer(target, 800, 600)
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    const centreEvent = {
      global: new Point(0, 0),
      getLocalPosition: () => new Point(430, 280),
    }
    target.emit('pointerdown', centreEvent as never)
    expect(actions[0].type).toBe('move')
    const edgeEvent = {
      global: new Point(0, 0),
      getLocalPosition: () => new Point(430, 30),
    }
    target.emit('pointerdown', edgeEvent as never)
    expect(actions[1].type).toBe('shoot')
  })
})

describe('Input.setViewSize (レイアウト切替への追随: #28 Q1)', () => {
  const setup = () => {
    const input = new Input()
    const target = new Container()
    input.attachPointer(target, 800, 600)
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    return { input, target, actions }
  }
  const fireAt = (target: Container, x: number, y: number) => {
    target.emit('pointerdown', {
      global: new Point(0, 0),
      getLocalPosition: () => new Point(x, y),
    } as never)
  }

  it('setViewSize で寸法を更新すると、エッジ分類が新しい寸法基準になる', () => {
    const { input, target, actions } = setup()
    // 横向き 800×600 では (500, 400) は内側 (move)
    fireAt(target, 500, 400)
    expect(actions[0].type).toBe('move')
    // 縦向き 450×800 へ切り替えると、同じ点は右エッジ (x > 450-100) で shoot
    input.setViewSize(450, 800)
    fireAt(target, 500, 400)
    expect(actions[1].type).toBe('shoot')
    // 縦向きでは下部 (y=750) は下エッジ (y > 800-100) で shoot、
    // 中央 (225, 400) は move になる
    fireAt(target, 225, 750)
    expect(actions[2].type).toBe('shoot')
    fireAt(target, 225, 400)
    expect(actions[3].type).toBe('move')
  })

  it('setViewSize を何度呼んでもリスナーは重複せず、1 タップ = 1 アクションのまま', () => {
    const { input, target, actions } = setup()
    input.setViewSize(450, 800)
    input.setViewSize(800, 600)
    input.setViewSize(450, 800)
    fireAt(target, 225, 400)
    expect(actions).toHaveLength(1)
    fireAt(target, 225, 400)
    expect(actions).toHaveLength(2)
  })
})

describe('Input pointer 追加観点 (IN-02..IN-07)', () => {
  const setup = (viewWidth = 800, viewHeight = 600, edgeThreshold?: number) => {
    const input = new Input()
    const target = new Container()
    if (edgeThreshold === undefined) {
      input.attachPointer(target, viewWidth, viewHeight)
    } else {
      input.attachPointer(target, viewWidth, viewHeight, edgeThreshold)
    }
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    return { input, target, actions }
  }
  const fireAt = (target: Container, x: number, y: number) => {
    target.emit('pointerdown', {
      global: new Point(0, 0),
      getLocalPosition: () => new Point(x, y),
    } as never)
  }

  it('IN-02: getLocalPosition には attachPointer に渡した target そのものが渡される', () => {
    const input = new Input()
    const target = new Container()
    const other = new Container()
    input.attachPointer(target, 800, 600)
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    const seen: unknown[] = []
    target.emit('pointerdown', {
      global: new Point(0, 0),
      getLocalPosition: (t: unknown) => {
        seen.push(t)
        return new Point(430, 280)
      },
    } as never)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBe(target)
    expect(seen[0]).not.toBe(other)
    expect(actions).toHaveLength(1)
  })

  it('IN-03: 変換は target の実変換 (toLocal) を通る — スケール・平行移動されたステージでも正しいゲーム座標になる', () => {
    const input = new Input()
    const target = new Container()
    target.position.set(100, 50)
    target.scale.set(2, 2)
    input.attachPointer(target, 800, 600)
    const actions: PointerAction[] = []
    input.onAction(a => actions.push(a))
    // 画面座標 (300, 250) はステージ変換を通すとゲーム座標 (100, 100) になる
    const globalPoint = new Point(300, 250)
    target.emit('pointerdown', {
      global: globalPoint,
      getLocalPosition: (t: Container) => t.toLocal(globalPoint),
    } as never)
    expect(actions).toHaveLength(1)
    expect(actions[0].x).toBeCloseTo(100)
    expect(actions[0].y).toBeCloseTo(100)
  })

  it('IN-04/IN-05: エッジ境界ちょうど (x=100/700, y=100/500) は move、僅かに外側と画面の四隅は shoot、中央は move', () => {
    const { target, actions } = setup()
    const cases: { x: number; y: number; type: 'move' | 'shoot' }[] = [
      // 境界ちょうどは厳密不等号により内側 (move)
      { x: 100, y: 300, type: 'move' },
      { x: 700, y: 300, type: 'move' },
      { x: 300, y: 100, type: 'move' },
      { x: 300, y: 500, type: 'move' },
      // 僅かに外側は shoot
      { x: 99.9, y: 300, type: 'shoot' },
      { x: 700.1, y: 300, type: 'shoot' },
      { x: 300, y: 99.9, type: 'shoot' },
      { x: 300, y: 500.1, type: 'shoot' },
      // 画面の四隅は shoot
      { x: 0, y: 0, type: 'shoot' },
      { x: 800, y: 0, type: 'shoot' },
      { x: 0, y: 600, type: 'shoot' },
      { x: 800, y: 600, type: 'shoot' },
      // 中央は move
      { x: 430, y: 300, type: 'move' },
    ]
    for (const c of cases) fireAt(target, c.x, c.y)
    expect(actions.map(a => a.type)).toEqual(cases.map(c => c.type))
    expect(actions.map(a => [a.x, a.y])).toEqual(cases.map(c => [c.x, c.y]))
  })

  it('IN-06: カスタムの viewWidth/viewHeight/edgeThreshold で分類される', () => {
    const { target, actions } = setup(400, 300, 50)
    fireAt(target, 75, 150) // 既定閾値 100 なら shoot だが、カスタム閾値 50 では内側
    fireAt(target, 40, 150) // x < 50 で shoot
    fireAt(target, 360, 150) // x > 400-50 で shoot
    fireAt(target, 200, 260) // y > 300-50 で shoot
    expect(actions.map(a => a.type)).toEqual(['move', 'shoot', 'shoot', 'shoot'])
  })

  it('IN-07: プレイエリア外のローカル座標 (負値・画面超過) でも Input は shoot をそのまま emit する (拒否は GameScene の責務)', () => {
    const { target, actions } = setup()
    fireAt(target, -50, 300)
    fireAt(target, 900, 300)
    fireAt(target, 430, -5)
    fireAt(target, 430, 650)
    expect(actions.map(a => a.type)).toEqual(['shoot', 'shoot', 'shoot', 'shoot'])
    expect(actions.map(a => [a.x, a.y])).toEqual([
      [-50, 300],
      [900, 300],
      [430, -5],
      [430, 650],
    ])
  })
})
