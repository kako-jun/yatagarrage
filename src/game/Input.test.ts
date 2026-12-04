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
