// @vitest-environment happy-dom
import { Text } from 'pixi.js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { gameOverSceneLayout, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from '../game/layout'
import { GameOverScene } from './GameOverScene'

// シーンの keydown リスナは匿名で解除 API が無いため、インスタンスは
// ファイル内で 1 個だけ生成し、テストごとに visible を切り替えて使う。
// テスト後に visible = false へ戻し、後続テストへの発火漏れを防ぐ
describe('GameOverScene keydown (#36)', () => {
  const onRestart = vi.fn()
  let scene: GameOverScene

  const fireKeydown = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', init)
    const preventDefault = vi.spyOn(event, 'preventDefault')
    window.dispatchEvent(event)
    return preventDefault
  }

  beforeAll(() => {
    scene = new GameOverScene(onRestart)
  })

  beforeEach(() => {
    onRestart.mockClear()
    scene.visible = true
  })

  afterEach(() => {
    scene.visible = false
  })

  afterAll(() => {
    scene.visible = false
  })

  it('G-01: visible=true で Enter (fresh) を押すと onRestart が 1 回呼ばれる', () => {
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-02: visible=true で NumpadEnter (fresh) を押すと onRestart が 1 回呼ばれる (#36 本体)', () => {
    fireKeydown({ code: 'NumpadEnter', repeat: false })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-03: visible=true で Space (fresh) を押すと onRestart が 1 回呼ばれる', () => {
    fireKeydown({ code: 'Space', repeat: false })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-04: visible=true で Enter repeat:true では onRestart は呼ばれない (#36 回帰の本丸)', () => {
    fireKeydown({ code: 'Enter', repeat: true })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-05: visible=true で NumpadEnter repeat:true では onRestart は呼ばれない', () => {
    fireKeydown({ code: 'NumpadEnter', repeat: true })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-06: visible=true で Space repeat:true では onRestart は呼ばれない', () => {
    fireKeydown({ code: 'Space', repeat: true })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-07: Enter repeat:true では preventDefault も呼ばれない (repeat ガードがコード判定より先)', () => {
    const preventDefault = fireKeydown({ code: 'Enter', repeat: true })
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('G-08: visible=false で Enter (fresh) を押しても onRestart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-09: visible=false で NumpadEnter (fresh) を押しても onRestart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'NumpadEnter', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-10: visible=false で Enter repeat:true を押しても onRestart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'Enter', repeat: true })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-11: visible=true で対象外コード (KeyA, fresh) を押しても onRestart は呼ばれない', () => {
    fireKeydown({ code: 'KeyA', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-12: visible=true で大小違いコード (enter, fresh) を押しても onRestart は呼ばれない', () => {
    fireKeydown({ code: 'enter', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-13: visible=true で code が空文字でも例外なく onRestart は呼ばれない', () => {
    expect(() => fireKeydown({ code: '', repeat: false })).not.toThrow()
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-14: repeat 未指定 (デフォルト false) で Enter を押すと onRestart が 1 回呼ばれる', () => {
    fireKeydown({ code: 'Enter' })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-15: Enter (fresh) では preventDefault が呼ばれる', () => {
    const preventDefault = fireKeydown({ code: 'Enter', repeat: false })
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })

  it('G-16: keydown 1 回で onRestart はちょうど 1 回だけ呼ばれる (リスナ多重登録の検出)', () => {
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-17: repeat:true を 3 回送った後に fresh な Enter を 1 回送ると、合計で onRestart は 1 回だけ呼ばれる', () => {
    fireKeydown({ code: 'Enter', repeat: true })
    fireKeydown({ code: 'Enter', repeat: true })
    fireKeydown({ code: 'Enter', repeat: true })
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('G-18: code が KeyA で key が Enter (fresh) でも onRestart は呼ばれない (key 判定への回帰検出)', () => {
    fireKeydown({ code: 'KeyA', key: 'Enter', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-19: visible=false で Space (fresh) を押しても onRestart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'Space', repeat: false })
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('G-20: visible=false で NumpadEnter repeat:true を押しても onRestart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'NumpadEnter', repeat: true })
    expect(onRestart).not.toHaveBeenCalled()
  })

  // ヒント文言の Text を子孫から探す (配置は content 層の中にある)
  const findHintText = (): Text => {
    const stack = [...scene.children]
    while (stack.length > 0) {
      const node = stack.pop()
      if (node instanceof Text && node.text.startsWith('クリック')) return node
      if (node && 'children' in node) stack.push(...node.children)
    }
    throw new Error('ヒント文言の Text が見つからない')
  }

  it('G-21: 横向きではヒントの fontSize がレイアウトの hintFontSize (22) と一致する (#36 nit)', () => {
    const hint = findHintText()
    expect(hint.style.fontSize).toBe(gameOverSceneLayout(LANDSCAPE_LAYOUT).hintFontSize)
    expect(hint.style.fontSize).toBe(22)
  })

  it('G-22: 縦向きではヒントの fontSize がレイアウトの hintFontSize (20) になり、横向きへ戻すと 22 に戻る (#36 nit)', () => {
    scene.setLayout(PORTRAIT_LAYOUT)
    try {
      const hint = findHintText()
      expect(hint.style.fontSize).toBe(gameOverSceneLayout(PORTRAIT_LAYOUT).hintFontSize)
      expect(hint.style.fontSize).toBe(20)
    } finally {
      scene.setLayout(LANDSCAPE_LAYOUT)
    }
    expect(findHintText().style.fontSize).toBe(22)
  })
})
