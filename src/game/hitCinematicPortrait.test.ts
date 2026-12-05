import { describe, expect, it } from 'vitest'
import { areaCenter } from './areas'
import { hitCinematicCamera, HIT_CINEMATIC_ZOOM_MAX } from './hitPresentation'
import { layoutViewWindow, PORTRAIT_LAYOUT } from './layout'

// ---------------------------------------------------------------------------
// #28 縦向きでの hitCinematicCamera (TC-L-26〜TC-L-30)
//
// 縦向きの窓は layoutViewWindow(PORTRAIT_LAYOUT) = 中心 (225, 400)・
// 大きさ 450×800 で、worldSize もレイアウトのビュー寸法 450×800 を渡す。
// zoom 2.6 でのクランプ区間は x ∈ [450×(1-2.6), 0] = [-720, 0]、
// y ∈ [800×(1-2.6), 0] = [-1280, 0] (B11)。
// ---------------------------------------------------------------------------

const WIN = layoutViewWindow(PORTRAIT_LAYOUT)
const WORLD = { x: PORTRAIT_LAYOUT.viewWidth, y: PORTRAIT_LAYOUT.viewHeight }

describe('hitCinematicCamera 縦向き窓 (TC-L-26〜TC-L-30)', () => {
  it('TC-L-26: 全 9 エリア中心の focus は progress=1 で窓内に残り、position はクランプ区間内にある', () => {
    for (let i = 0; i < 9; i++) {
      const focus = areaCenter(i, PORTRAIT_LAYOUT)
      const cam = hitCinematicCamera(focus, 1, WIN.center, WIN.size, WORLD)
      expect(cam.zoom).toBeCloseTo(HIT_CINEMATIC_ZOOM_MAX, 10)
      expect(cam.x).toBeGreaterThanOrEqual(-720)
      expect(cam.x).toBeLessThanOrEqual(0)
      expect(cam.y).toBeGreaterThanOrEqual(-1280)
      expect(cam.y).toBeLessThanOrEqual(0)
      // focus は窓 (0..450 × 0..800) の中に残る
      const screenX = focus.x * cam.zoom + cam.x
      const screenY = focus.y * cam.zoom + cam.y
      expect(screenX).toBeGreaterThanOrEqual(0)
      expect(screenX).toBeLessThanOrEqual(WIN.size.x)
      expect(screenY).toBeGreaterThanOrEqual(0)
      expect(screenY).toBeLessThanOrEqual(WIN.size.y)
    }
  })

  it('TC-L-27: 四隅の focus ではクランプが下限/上限ちょうどに張り付く', () => {
    const topLeft = hitCinematicCamera({ x: 0, y: 0 }, 1, WIN.center, WIN.size, WORLD)
    expect(topLeft.x).toBe(0)
    expect(topLeft.y).toBe(0)
    const bottomRight = hitCinematicCamera({ x: 450, y: 800 }, 1, WIN.center, WIN.size, WORLD)
    expect(bottomRight.x).toBeCloseTo(-720, 9)
    expect(bottomRight.y).toBeCloseTo(-1280, 9)
    const topRight = hitCinematicCamera({ x: 450, y: 0 }, 1, WIN.center, WIN.size, WORLD)
    expect(topRight.x).toBeCloseTo(-720, 9)
    expect(topRight.y).toBe(0)
    const bottomLeft = hitCinematicCamera({ x: 0, y: 800 }, 1, WIN.center, WIN.size, WORLD)
    expect(bottomLeft.x).toBe(0)
    expect(bottomLeft.y).toBeCloseTo(-1280, 9)
  })

  it('TC-L-28: 中央 focus (242, 373.5) はクランプなしで窓中心 (225, 400) へ一致する', () => {
    const focus = { x: 242, y: 373.5 }
    const cam = hitCinematicCamera(focus, 1, WIN.center, WIN.size, WORLD)
    expect(focus.x * cam.zoom + cam.x).toBeCloseTo(WIN.center.x, 9)
    expect(focus.y * cam.zoom + cam.y).toBeCloseTo(WIN.center.y, 9)
    // クランプ区間の内側にある (端に張り付いていない) ことの確認
    expect(cam.x).toBeGreaterThan(-720)
    expect(cam.x).toBeLessThan(0)
    expect(cam.y).toBeGreaterThan(-1280)
    expect(cam.y).toBeLessThan(0)
  })

  it('TC-L-29: progress=0 では縦向きでもズーム 1・position (0,0) の無変換になる', () => {
    const cam = hitCinematicCamera({ x: 242, y: 373.5 }, 0, WIN.center, WIN.size, WORLD)
    expect(cam).toEqual({ zoom: 1, x: 0, y: 0 })
  })

  it('TC-L-30: worldSize 省略時は 800×600 が既定になる (後方互換の明示)', () => {
    // worldSize を渡さない呼び出しでは、クランプ下限が 800×600 基準になる:
    // 右下隅 focus で position = (800×(1-2.6), 600×(1-2.6)) = (-1280, -960)
    const cam = hitCinematicCamera({ x: 800, y: 600 }, 1, { x: 400, y: 300 }, { x: 800, y: 600 })
    expect(cam.x).toBeCloseTo(-1280, 6)
    expect(cam.y).toBeCloseTo(-960, 6)
  })
})
