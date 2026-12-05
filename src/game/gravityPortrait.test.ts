import { afterEach, describe, expect, it } from 'vitest'
import { GravityField, type GravitySourceConfig } from './GravityField'
import {
  getActiveLayout,
  gravityOrbitRadiusScale,
  LANDSCAPE_LAYOUT,
  PORTRAIT_LAYOUT,
  setActiveLayout,
} from './layout'

// ---------------------------------------------------------------------------
// #28 縦向きでの GravityField.setCenter (TC-L-38〜TC-L-40) と
// 公転半径スケール (TC-L-44〜TC-L-46、#28 Q1)
//
// レイアウト切替時、GameScene は gravity.setCenterAndOrbitScale
// (layout.viewCenter, gravityOrbitRadiusScale(layout)) を呼び、
// spawnGuard の先読みも同じ中心・スケールで GravityField を作る。
// 中心や半径がずれると予測軌道と実軌道がずれるため、setCenter の
// 再配置 (角度・半径の保持) とスケールの意味論を守る。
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

describe('公転半径スケール (TC-L-44〜TC-L-46、#28 Q1)', () => {
  it('TC-L-44: スケールはプレイエリア幅の比率で、横向きはちょうど 1 (従来値と完全不変)、縦向きは 416/740', () => {
    expect(gravityOrbitRadiusScale(LANDSCAPE_LAYOUT)).toBe(1)
    expect(gravityOrbitRadiusScale(PORTRAIT_LAYOUT)).toBeCloseTo(416 / 740, 12)
  })

  it('TC-L-45: 縦向きへ切り替えると既定の全源が公転の全位相でプレイエリア内に収まる (角度は保持)', () => {
    // 既定 configs (alpha 170 / beta 240 / gamma 120) を横向き中心で作り、
    // GameScene.setLayout と同じ呼び出しで縦向きへ移す
    const field = new GravityField({ showMarkers: false, center: { x: 400, y: 300 } })
    field.setCenterAndOrbitScale(PORTRAIT_CENTER, gravityOrbitRadiusScale(PORTRAIT_LAYOUT))
    const area = PORTRAIT_LAYOUT.playArea
    // 最も遅い源 (beta: |speed| 0.28 rad/s → 周期 約 22.4 秒) の
    // 1 周分以上を刻んで、全位相で範囲内にあることを確認する
    for (let step = 0; step < 300; step++) {
      field.update(100)
      for (const m of markers(field)) {
        expect(m.x).toBeGreaterThanOrEqual(area.left)
        expect(m.x).toBeLessThanOrEqual(area.right)
        expect(m.y).toBeGreaterThanOrEqual(area.top)
        expect(m.y).toBeLessThanOrEqual(area.bottom)
      }
    }
    // 実効半径はスケール倍になっている (中心からの距離で確認)
    const scaled = new GravityField({ showMarkers: false, center: { x: 400, y: 300 }, configs })
    scaled.setCenterAndOrbitScale(PORTRAIT_CENTER, gravityOrbitRadiusScale(PORTRAIT_LAYOUT))
    const placed = markers(scaled)
    for (let i = 0; i < configs.length; i++) {
      expect(
        Math.hypot(placed[i].x - PORTRAIT_CENTER.x, placed[i].y - PORTRAIT_CENTER.y),
      ).toBeCloseTo(configs[i].radius * (416 / 740), 9)
      // 角度は保持される: 方向の単位ベクトルが切替前と一致する
      // (atan2 の主値域の折り返しを避けるため cos / sin で比べる)
      const dx = placed[i].x - PORTRAIT_CENTER.x
      const dy = placed[i].y - PORTRAIT_CENTER.y
      const dist = Math.hypot(dx, dy)
      expect(dx / dist).toBeCloseTo(Math.cos(configs[i].angle), 9)
      expect(dy / dist).toBeCloseTo(Math.sin(configs[i].angle), 9)
    }
  })

  it('TC-L-46: スケールは絶対値指定で冪等、かつ横向きへ戻すと既定の半径に完全に戻る', () => {
    const field = new GravityField({ center: { x: 400, y: 300 }, configs })
    const scale = gravityOrbitRadiusScale(PORTRAIT_LAYOUT)
    field.setCenterAndOrbitScale(PORTRAIT_CENTER, scale)
    const once = markers(field).map(m => ({ x: m.x, y: m.y }))
    field.setCenterAndOrbitScale(PORTRAIT_CENTER, scale)
    expect(markers(field).map(m => ({ x: m.x, y: m.y }))).toEqual(once)
    // 横向きへ戻す (中心 (400, 300)・スケール 1) と元の配置と一致する
    field.setCenterAndOrbitScale({ x: 400, y: 300 }, gravityOrbitRadiusScale(LANDSCAPE_LAYOUT))
    const restored = markers(field)
    for (let i = 0; i < configs.length; i++) {
      expect(restored[i].x).toBeCloseTo(400 + Math.cos(configs[i].angle) * configs[i].radius, 9)
      expect(restored[i].y).toBeCloseTo(300 + Math.sin(configs[i].angle) * configs[i].radius, 9)
    }
  })
})
