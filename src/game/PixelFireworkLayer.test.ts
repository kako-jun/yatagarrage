import { describe, expect, it, vi } from 'vitest'
import type { Container, RenderTexture, Sprite } from 'pixi.js'
import { PixelFireworkLayer, type PixelRenderer } from './PixelFireworkLayer'
import { MOSAIC_K } from './AerialBackground'
import { LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'

// sprite / texture は private だが、表示ツリー (container の子) 経由で
// 公開側から観測できる: 子 0 番が RT 表示用 Sprite
const spriteOf = (layer: PixelFireworkLayer): Sprite =>
  layer.container.children[0] as unknown as Sprite
const textureOf = (layer: PixelFireworkLayer): RenderTexture =>
  spriteOf(layer).texture as unknown as RenderTexture

const fakeRenderer = () => {
  const render = vi.fn()
  const renderer: PixelRenderer = { render }
  return { renderer, render }
}

describe('PixelFireworkLayer (花火・弾レイヤーのドット化: #32 / U-14〜U-22)', () => {
  it('U-14 生成直後は content も sprite も container の子として表示ツリーにある (劣化表示)', () => {
    const layer = new PixelFireworkLayer()
    expect(layer.content.parent).toBe(layer.container)
    expect(spriteOf(layer).parent).toBe(layer.container)
    expect(layer.container.children).toContain(layer.content)
  })

  it('U-15 横向きの RT 実寸は 320x240 で scaleMode は nearest、resolution は AerialBackground の MOSAIC_K と同一値', () => {
    const layer = new PixelFireworkLayer()
    const texture = textureOf(layer)
    expect(MOSAIC_K).toBe(0.4)
    expect(texture.source.pixelWidth).toBe(320)
    expect(texture.source.pixelHeight).toBe(240)
    expect(texture.source.pixelWidth).toBe(Math.round(LANDSCAPE_LAYOUT.viewWidth * MOSAIC_K))
    expect(texture.source.pixelHeight).toBe(Math.round(LANDSCAPE_LAYOUT.viewHeight * MOSAIC_K))
    expect(texture.source.resolution).toBe(MOSAIC_K)
    expect(texture.source.scaleMode).toBe('nearest')
  })

  it('U-16 attachRenderer 後は content が表示ツリーから外れ、update() が現在の RT へ clear: true で 1 回描く', () => {
    const layer = new PixelFireworkLayer()
    const { renderer, render } = fakeRenderer()
    layer.attachRenderer(renderer)
    expect(layer.content.parent).toBeNull()
    expect(layer.container.children).not.toContain(layer.content as Container)
    layer.update()
    expect(render).toHaveBeenCalledTimes(1)
    expect(render).toHaveBeenCalledWith({
      container: layer.content,
      target: textureOf(layer),
      clear: true,
    })
  })

  it('U-17 renderer 未接続で update() を呼んでも例外なく、content は劣化表示のまま', () => {
    const layer = new PixelFireworkLayer()
    expect(() => layer.update()).not.toThrow()
    expect(layer.content.parent).toBe(layer.container)
  })

  it('U-18 setLayout(縦向き) で RT が 180x320 へ作り直され、sprite の texture が差し替わり旧 RT は破棄される', () => {
    const layer = new PixelFireworkLayer()
    const old = textureOf(layer)
    layer.setLayout(PORTRAIT_LAYOUT)
    const current = textureOf(layer)
    expect(current).not.toBe(old)
    expect(current.source.pixelWidth).toBe(180)
    expect(current.source.pixelHeight).toBe(320)
    expect(old.destroyed).toBe(true)
  })

  it('U-19 同一 id の setLayout では RT は再生成されない (texture の同一性が保たれる)', () => {
    const layer = new PixelFireworkLayer()
    const before = textureOf(layer)
    layer.setLayout(LANDSCAPE_LAYOUT)
    expect(textureOf(layer)).toBe(before)
    expect(before.destroyed).toBe(false)
  })

  it('U-20 横向き→縦向き→横向きの往復で RT 実寸が 320x240 に戻る', () => {
    const layer = new PixelFireworkLayer()
    layer.setLayout(PORTRAIT_LAYOUT)
    layer.setLayout(LANDSCAPE_LAYOUT)
    expect(textureOf(layer).source.pixelWidth).toBe(320)
    expect(textureOf(layer).source.pixelHeight).toBe(240)
  })

  it('U-21 attachRenderer を 2 回呼んでも例外なく、後から接続した renderer が使われる', () => {
    const layer = new PixelFireworkLayer()
    const first = fakeRenderer()
    const second = fakeRenderer()
    layer.attachRenderer(first.renderer)
    expect(() => layer.attachRenderer(second.renderer)).not.toThrow()
    layer.update()
    expect(first.render).not.toHaveBeenCalled()
    expect(second.render).toHaveBeenCalledTimes(1)
  })

  it('U-22 引数なし (既定 = 横向きレイアウト) で生成でき、RT は横向き寸法になる', () => {
    const layer = new PixelFireworkLayer()
    expect(textureOf(layer).source.pixelWidth).toBe(320)
    expect(textureOf(layer).source.pixelHeight).toBe(240)
  })

  it('U-27 横向きでは Sprite の表示寸法 (width/height) が論理ビュー寸法 800x600 になる', () => {
    const layer = new PixelFireworkLayer()
    const sprite = spriteOf(layer)
    expect(sprite.width).toBe(LANDSCAPE_LAYOUT.viewWidth)
    expect(sprite.height).toBe(LANDSCAPE_LAYOUT.viewHeight)
    expect(sprite.width).toBe(800)
    expect(sprite.height).toBe(600)
  })

  it('U-28 縦向きでは Sprite の表示寸法が 450x800 になり、setLayout の切替後も追随する', () => {
    const portrait = new PixelFireworkLayer(PORTRAIT_LAYOUT)
    expect(spriteOf(portrait).width).toBe(PORTRAIT_LAYOUT.viewWidth)
    expect(spriteOf(portrait).height).toBe(PORTRAIT_LAYOUT.viewHeight)
    expect(spriteOf(portrait).width).toBe(450)
    expect(spriteOf(portrait).height).toBe(800)
    const layer = new PixelFireworkLayer()
    layer.setLayout(PORTRAIT_LAYOUT)
    expect(spriteOf(layer).width).toBe(450)
    expect(spriteOf(layer).height).toBe(800)
    layer.setLayout(LANDSCAPE_LAYOUT)
    expect(spriteOf(layer).width).toBe(800)
    expect(spriteOf(layer).height).toBe(600)
  })

  it('DT-3-6 renderer 未接続のまま縦向きで生成しても content は container の子で、RT は 180x320', () => {
    const layer = new PixelFireworkLayer(PORTRAIT_LAYOUT)
    expect(layer.content.parent).toBe(layer.container)
    expect(textureOf(layer).source.pixelWidth).toBe(180)
    expect(textureOf(layer).source.pixelHeight).toBe(320)
  })
})
