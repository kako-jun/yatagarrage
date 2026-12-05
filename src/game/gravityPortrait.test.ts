import { afterEach, describe, expect, it } from 'vitest'
import { GravityField, type GravitySourceConfig } from './GravityField'
import {
  getActiveLayout,
  LANDSCAPE_LAYOUT,
  PORTRAIT_LAYOUT,
  setActiveLayout,
} from './layout'

// ---------------------------------------------------------------------------
// #28 縦向きでの GravityField.setCenter (TC-L-38〜TC-L-40)
//
// レイアウト切替時、GameScene は gravity.setCenter(layout.viewCenter) を
// 呼び、spawnGuard の先読みもアクティブレイアウトの viewCenter で
// GravityField を作る。中心がずれると予測軌道と実軌道がずれるため、
// setCenter の再配置 (角度・半径の保持) を守る。
// ---------------------------------------------------------------------------

const PORTRAIT_CENTER = PORTRAIT_LAYOUT.viewCenter // (225, 400)

const markers = (field: GravityField): Array<{ x: number; y: number }> =>
  field.container.children.map(child => child as unknown as { x: number; y: number })

const configs: GravitySourceConfig[] = [
  { id: 'a', radius: 170, speed: 0.4, strength: 1000, size: 10, color: 0xffffff, angle: 0 },
  { id: 'b', radius: 240, speed: -0.28, strength: 1000, size: 12, color: 0xffffff, angle: Math.PI * 0.6 },
  { id: 'c', radius: 120, speed: 0.65, strength: 1000, size: 8, color: 0xffffff, angle: Math.PI * 1.3 },
]

describe('GravityField.setCenter (TC-L-38 / TC-L-39)', () => {
  it('TC-L-38: setCenter 後は全源が新しい中心 (225, 400) の周りに角度・半径を保って再配置される', () => {
    const field = new GravityField({ center: { x: 400, y: 300 }, configs })
    field.setCenter(PORTRAIT_CENTER)
    const placed = markers(field)
    expect(placed).toHaveLength(configs.length)
    for (let i = 0; i < configs.length; i++) {
      const expected = {
        x: PORTRAIT_CENTER.x + Math.cos(configs[i].angle) * configs[i].radius,
        y: PORTRAIT_CENTER.y + Math.sin(configs[i].angle) * configs[i].radius,
      }
      expect(placed[i].x).toBeCloseTo(expected.x, 9)
      expect(placed[i].y).toBeCloseTo(expected.y, 9)
      // 中心からの距離 = 公転半径、角度も保持される
      expect(
        Math.hypot(placed[i].x - PORTRAIT_CENTER.x, placed[i].y - PORTRAIT_CENTER.y),
      ).toBeCloseTo(configs[i].radius, 9)
    }
    // 重力の向きも新しい中心基準になる: 中心の真下の弾は上向きに引かれる
    const below = { x: PORTRAIT_CENTER.x, y: PORTRAIT_CENTER.y + 300, vx: 0, vy: 0 }
    field.applyTo(below, 16)
    expect(below.vy).toBeLessThan(0)
  })

  it('TC-L-38: setCenter は公転の経過 (角度の進行) を保つ — update 後の切替でも角度が巻き戻らない', () => {
    const field = new GravityField({ center: { x: 400, y: 300 }, configs })
    field.update(1000) // 1 秒進める (源 a は angle 0 → 0.4 rad)
    field.setCenter(PORTRAIT_CENTER)
    const placed = markers(field)
    const expectedAngle = configs[0].angle + configs[0].speed * 1.0
    expect(placed[0].x).toBeCloseTo(PORTRAIT_CENTER.x + Math.cos(expectedAngle) * configs[0].radius, 6)
    expect(placed[0].y).toBeCloseTo(PORTRAIT_CENTER.y + Math.sin(expectedAngle) * configs[0].radius, 6)
  })

  it('TC-L-39: setCenter は冪等で、源ゼロ・無効化中でも例外を投げない', () => {
    const field = new GravityField({ center: { x: 400, y: 300 }, configs })
    field.setCenter(PORTRAIT_CENTER)
    const once = markers(field).map(m => ({ x: m.x, y: m.y }))
    field.setCenter(PORTRAIT_CENTER)
    expect(markers(field).map(m => ({ x: m.x, y: m.y }))).toEqual(once)
    field.setCenter({ x: 400, y: 300 })
    field.setCenter(PORTRAIT_CENTER)
    expect(markers(field).map(m => ({ x: m.x, y: m.y }))).toEqual(once)

    const empty = new GravityField({ configs: [] })
    expect(() => empty.setCenter(PORTRAIT_CENTER)).not.toThrow()
    expect(empty.container.children).toHaveLength(0)

    const disabled = new GravityField({ center: { x: 400, y: 300 }, configs })
    disabled.setEnabled(false)
    expect(() => disabled.setCenter(PORTRAIT_CENTER)).not.toThrow()
  })
})

describe('重力中心とアクティブレイアウトの一致 (TC-L-40)', () => {
  afterEach(() => {
    setActiveLayout(LANDSCAPE_LAYOUT)
  })

  it('TC-L-40: アクティブレイアウトの viewCenter で作った実 GravityField は縦向き中心 (225, 400) の周りを公転する', () => {
    // GameScene / spawnGuard はどちらも「アクティブなレイアウトの
    // viewCenter」を中心に GravityField を作る。縦向きアクティブ時に
    // その中心が (225, 400) であることと、実フィールドの源がその周りの
    // 公転半径上に来ることを確認する (spawnGuard 内蔵フィールドは
    // 非公開のため、同じ生成条件の実フィールドで中心一致を担保する)
    setActiveLayout(PORTRAIT_LAYOUT)
    expect(getActiveLayout().viewCenter).toEqual({ x: 225, y: 400 })
    const field = new GravityField({
      showMarkers: false,
      center: getActiveLayout().viewCenter,
      configs,
    })
    field.update(0) // 角度を進めずに公転位置へ配置する
    const placed = markers(field)
    for (let i = 0; i < configs.length; i++) {
      expect(
        Math.hypot(placed[i].x - PORTRAIT_CENTER.x, placed[i].y - PORTRAIT_CENTER.y),
      ).toBeCloseTo(configs[i].radius, 9)
    }
  })
})
