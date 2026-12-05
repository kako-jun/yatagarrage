import { describe, expect, it } from 'vitest'
import type { Graphics } from 'pixi.js'
import { TrailLayer } from './Trail'

// TrailLayer の描き分けは Graphics の命令列で観測する: fill 命令の
// path に circle 命令 [x, y, radius, ...] が入っている
type FillInstruction = {
  action: string
  data?: { path?: { instructions?: { action: string; data?: unknown[] }[] } }
}
const circlesOf = (g: Graphics): [number, number][] => {
  const instructions = (g as unknown as { context: { instructions: FillInstruction[] } }).context
    .instructions
  const circles: [number, number][] = []
  for (const instruction of instructions) {
    for (const pathInstruction of instruction.data?.path?.instructions ?? []) {
      if (pathInstruction.action === 'circle' && pathInstruction.data) {
        circles.push([pathInstruction.data[0] as number, pathInstruction.data[1] as number])
      }
    }
  }
  return circles
}
type TrailInternals = { graphics: Graphics; splitGraphics: Graphics }
const internals = (layer: TrailLayer): TrailInternals =>
  layer as unknown as TrailInternals

describe('TrailLayer の split 表示 (プレイヤートレイルの分離: #32 / U-23〜U-26)', () => {
  it('U-23 splitId=0 では id 0 の点だけが splitGraphics 側に描かれ、他の id は通常側に描かれる', () => {
    const layer = new TrailLayer(0)
    layer.add(0, 10, 10, 0xff0000, 3)
    layer.add(5, 20, 20, 0x00ff00, 3)
    layer.update()
    const { graphics, splitGraphics } = internals(layer)
    expect(circlesOf(splitGraphics)).toEqual([[10, 10]])
    expect(circlesOf(graphics)).toEqual([[20, 20]])
    // 分離側コンテナにも Graphics がぶら下がっている (表示ツリー入り)
    expect(layer.splitContainer.children).toContain(splitGraphics)
    expect(layer.container.children).toContain(graphics)
  })

  it('U-24 splitId=null (DebugScene 等) では splitContainer は空で、全点が通常側に描かれる', () => {
    const layer = new TrailLayer()
    layer.add(0, 10, 10, 0xff0000, 3)
    layer.add(5, 20, 20, 0x00ff00, 3)
    layer.update()
    const { graphics, splitGraphics } = internals(layer)
    expect(layer.splitContainer.children).toHaveLength(0)
    expect(circlesOf(splitGraphics)).toEqual([])
    expect(circlesOf(graphics)).toEqual([
      [10, 10],
      [20, 20],
    ])
  })

  it('U-25 split 側の点も通常側と同じ減衰・除去を受ける (同じ update 回数で同時に消える)', () => {
    const layer = new TrailLayer(0)
    layer.add(0, 10, 10, 0xff0000, 3)
    layer.add(5, 20, 20, 0x00ff00, 3)
    const { graphics, splitGraphics } = internals(layer)
    let splitGoneAt = -1
    let normalGoneAt = -1
    for (let i = 1; i <= 20 && (splitGoneAt < 0 || normalGoneAt < 0); i++) {
      layer.update()
      if (splitGoneAt < 0 && circlesOf(splitGraphics).length === 0) splitGoneAt = i
      if (normalGoneAt < 0 && circlesOf(graphics).length === 0) normalGoneAt = i
    }
    expect(splitGoneAt).toBeGreaterThan(0)
    expect(normalGoneAt).toBe(splitGoneAt)
  })

  it('U-27 pointCounts() は id ごとの現在点数を返し、remove / clear が反映される', () => {
    const layer = new TrailLayer(0)
    layer.add(0, 10, 10, 0xff0000, 3)
    layer.add(0, 11, 11, 0xff0000, 3)
    layer.add(5, 20, 20, 0x00ff00, 3)
    expect(layer.pointCounts()).toEqual(
      new Map([
        [0, 2],
        [5, 1],
      ]),
    )
    layer.remove(5)
    expect(layer.pointCounts()).toEqual(new Map([[0, 2]]))
    layer.clear()
    expect(layer.pointCounts()).toEqual(new Map())
  })

  it('U-28 pointCounts() は点が全て減衰しきった id もキーとして残し 0 を返す (ids() と同じ意味論)', () => {
    const layer = new TrailLayer(0)
    layer.add(5, 20, 20, 0x00ff00, 3)
    for (let i = 0; i < 20; i++) layer.update()
    expect(layer.ids()).toEqual([5])
    expect(layer.pointCounts()).toEqual(new Map([[5, 0]]))
  })

  it('U-26 clear() で split 側の描画も通常側と一緒に消える', () => {
    const layer = new TrailLayer(0)
    layer.add(0, 10, 10, 0xff0000, 3)
    layer.add(5, 20, 20, 0x00ff00, 3)
    layer.update()
    const { graphics, splitGraphics } = internals(layer)
    expect(circlesOf(splitGraphics)).toHaveLength(1)
    layer.clear()
    expect(circlesOf(splitGraphics)).toEqual([])
    expect(circlesOf(graphics)).toEqual([])
    expect(layer.ids()).toEqual([])
  })
})
