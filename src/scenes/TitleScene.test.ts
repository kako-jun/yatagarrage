// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TitleScene } from './TitleScene'

// TitleScene はコンストラクタで AerialBackground を生成するが、そちらは
// 実 Canvas の 2d context を要し happy-dom では生成できない
// (GameScene.test.ts 冒頭コメント参照)。keydown ハンドラの検証が目的なので
// AerialBackground だけを最小モックに差し替える
vi.mock('../game/AerialBackground', async () => {
  const { Container: PixiContainer } = await import('pixi.js')
  return {
    AerialBackground: class {
      readonly container = new PixiContainer()
      update(): void {}
      setLayout(): void {}
    },
  }
})

// シーンの keydown リスナは匿名で解除 API が無いため、インスタンスは
// ファイル内で 1 個だけ生成し、テストごとに visible を切り替えて使う。
// テスト後に visible = false へ戻し、後続テストへの発火漏れを防ぐ
describe('TitleScene keydown (#36)', () => {
  const onStart = vi.fn()
  let scene: TitleScene

  const fireKeydown = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', init)
    const preventDefault = vi.spyOn(event, 'preventDefault')
    window.dispatchEvent(event)
    return preventDefault
  }

  beforeAll(() => {
    scene = new TitleScene(onStart)
  })

  beforeEach(() => {
    onStart.mockClear()
    scene.visible = true
  })

  afterEach(() => {
    scene.visible = false
  })

  afterAll(() => {
    scene.visible = false
  })

  it('T-01: visible=true で Enter (fresh) を押すと onStart が 1 回呼ばれる', () => {
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-02: visible=true で NumpadEnter (fresh) を押すと onStart が 1 回呼ばれる (#36 本体)', () => {
    fireKeydown({ code: 'NumpadEnter', repeat: false })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-03: visible=true で Space (fresh) を押すと onStart が 1 回呼ばれる', () => {
    fireKeydown({ code: 'Space', repeat: false })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-04: visible=false で Enter を押しても onStart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-05: visible=false で NumpadEnter を押しても onStart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'NumpadEnter', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-06: visible=false で Space を押しても onStart は呼ばれない', () => {
    scene.visible = false
    fireKeydown({ code: 'Space', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-07: visible=true で対象外コード (KeyA) を押しても onStart は呼ばれない', () => {
    fireKeydown({ code: 'KeyA', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-08: visible=true で大小違いコード (enter) を押しても onStart は呼ばれない', () => {
    fireKeydown({ code: 'enter', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-09: visible=true で code が空文字でも例外なく onStart は呼ばれない', () => {
    expect(() => fireKeydown({ code: '', repeat: false })).not.toThrow()
    expect(onStart).not.toHaveBeenCalled()
  })

  it('T-10: Enter では preventDefault が呼ばれる', () => {
    const preventDefault = fireKeydown({ code: 'Enter', repeat: false })
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })

  it('T-11: 対象外コード (KeyA) では preventDefault は呼ばれない', () => {
    const preventDefault = fireKeydown({ code: 'KeyA', repeat: false })
    expect(preventDefault).not.toHaveBeenCalled()
  })

  // T-12 は意図的な非対称の仕様固定: TitleScene には repeat ガードが無い。
  // GameOverScene の repeat ガードは「被弾スキップのキー長押しが表示直後の
  // ゲームオーバー画面に届く」事故への対策 (#36) で、タイトル画面には
  // その前提が無いため、リピートでも開始してよい (architecture 明記)
  it('T-12: visible=true で Enter repeat:true でも onStart が 1 回呼ばれる (意図的に repeat ガード無し)', () => {
    fireKeydown({ code: 'Enter', repeat: true })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-13: keydown 1 回で onStart はちょうど 1 回だけ呼ばれる (リスナ多重登録の検出)', () => {
    fireKeydown({ code: 'Enter', repeat: false })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-14: code が NumpadEnter なら key が Unidentified でも onStart が呼ばれる (key 非依存)', () => {
    fireKeydown({ code: 'NumpadEnter', key: 'Unidentified', repeat: false })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('T-15: code が KeyA で key が Enter でも onStart は呼ばれない (key 判定への回帰検出)', () => {
    fireKeydown({ code: 'KeyA', key: 'Enter', repeat: false })
    expect(onStart).not.toHaveBeenCalled()
  })
})
