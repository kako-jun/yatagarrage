import { describe, expect, it } from 'vitest'
import { areaCenter, areaFromPoint, areaRect, remapPointAcrossLayouts } from './areas'
import { computeAreaDanger } from './danger'
import {
  fitInsideDisplaySize,
  gameOverSceneLayout,
  LANDSCAPE_LAYOUT,
  layoutForAspect,
  layoutViewWindow,
  PORTRAIT_LAYOUT,
  titleSceneLayout,
} from './layout'

describe('layout (レイアウト概念: #28)', () => {
  it('横向きレイアウトは従来値と完全同一 (800×600、左帯 60 / 下帯 40)', () => {
    expect(LANDSCAPE_LAYOUT.viewWidth).toBe(800)
    expect(LANDSCAPE_LAYOUT.viewHeight).toBe(600)
    expect(LANDSCAPE_LAYOUT.playArea).toEqual({ left: 60, right: 800, top: 0, bottom: 560 })
    expect(LANDSCAPE_LAYOUT.playAreaCenterX).toBe(430)
    expect(LANDSCAPE_LAYOUT.viewCenter).toEqual({ x: 400, y: 300 })
  })

  it('縦向きレイアウトは 450×800 (アスペクト 0.5625 = 360×640 実寸と一致)', () => {
    expect(PORTRAIT_LAYOUT.viewWidth).toBe(450)
    expect(PORTRAIT_LAYOUT.viewHeight).toBe(800)
    expect(PORTRAIT_LAYOUT.viewWidth / PORTRAIT_LAYOUT.viewHeight).toBeCloseTo(360 / 640, 12)
  })

  it('縦向きの左帯幅は画面幅の 7.5–7.8% (実測比率)、下帯高さは横向きの下帯比率 ≒6.7%', () => {
    const bandW = PORTRAIT_LAYOUT.playArea.left
    expect(bandW / PORTRAIT_LAYOUT.viewWidth).toBeGreaterThanOrEqual(0.075)
    expect(bandW / PORTRAIT_LAYOUT.viewWidth).toBeLessThanOrEqual(0.078)
    const bottomBandH = PORTRAIT_LAYOUT.viewHeight - PORTRAIT_LAYOUT.playArea.bottom
    expect(bottomBandH).toBe(53)
    expect(bottomBandH / PORTRAIT_LAYOUT.viewHeight).toBeCloseTo(40 / 600, 2)
  })

  it('縦向きのプレイエリアは左帯の右端〜右端・上端〜下帯の上端で、セルは縦長矩形', () => {
    expect(PORTRAIT_LAYOUT.playArea).toEqual({ left: 34, right: 450, top: 0, bottom: 747 })
    const cell = areaRect(0, PORTRAIT_LAYOUT)
    expect(cell.width).toBeCloseTo((450 - 34) / 3, 9)
    expect(cell.height).toBe(747 / 3)
    expect(cell.height).toBeGreaterThan(cell.width) // 縦長セルは仕様通り
  })

  it('layoutForAspect: 縦長 (360×640) は縦向き、横長・正方形は横向き', () => {
    expect(layoutForAspect(360, 640)).toBe(PORTRAIT_LAYOUT)
    expect(layoutForAspect(450, 800)).toBe(PORTRAIT_LAYOUT)
    expect(layoutForAspect(800, 600)).toBe(LANDSCAPE_LAYOUT)
    expect(layoutForAspect(1280, 800)).toBe(LANDSCAPE_LAYOUT)
    expect(layoutForAspect(600, 600)).toBe(LANDSCAPE_LAYOUT) // 正方形は横向き
    expect(layoutForAspect(0, 0)).toBe(LANDSCAPE_LAYOUT) // 退化値は横向き (安全側)
  })

  it('fitInsideDisplaySize: 横向きでは従来の fit-inside と一致する', () => {
    // 横長領域では高さ基準、縦長領域では幅基準
    expect(fitInsideDisplaySize(LANDSCAPE_LAYOUT, 1280, 800)).toEqual({ width: 1066, height: 800 })
    expect(fitInsideDisplaySize(LANDSCAPE_LAYOUT, 360, 640)).toEqual({ width: 360, height: 270 })
    expect(fitInsideDisplaySize(LANDSCAPE_LAYOUT, 800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('fitInsideDisplaySize: 縦向き 360×640 では実寸そのままに収まる', () => {
    expect(fitInsideDisplaySize(PORTRAIT_LAYOUT, 360, 640)).toEqual({ width: 360, height: 640 })
    expect(fitInsideDisplaySize(PORTRAIT_LAYOUT, 720, 1280)).toEqual({ width: 720, height: 1280 })
  })

  it('layoutViewWindow: 窓 = レイアウト全体 (横向きは従来の (400,300)・800×600 と一致)', () => {
    expect(layoutViewWindow(LANDSCAPE_LAYOUT)).toEqual({
      center: { x: 400, y: 300 },
      size: { x: 800, y: 600 },
    })
    expect(layoutViewWindow(PORTRAIT_LAYOUT)).toEqual({
      center: { x: 225, y: 400 },
      size: { x: 450, y: 800 },
    })
  })
})

describe('タイトル / ゲームオーバー画面の配置 (#28 追加ラウンド)', () => {
  it('titleSceneLayout: 横向きは従来の固定座標と完全一致する', () => {
    const geo = titleSceneLayout(LANDSCAPE_LAYOUT)
    expect(geo.centerX).toBe(400)
    expect(geo.topBandHeight).toBe(34)
    expect(geo.redSegmentWidth).toBe(64)
    expect(geo.frameLabelX).toBe(76)
    expect(geo.bottomBandY).toBe(570)
    expect(geo.bottomBandHeight).toBe(30)
    expect(geo.titleY).toBe(170)
    expect(geo.titleFontSize).toBe(64)
    expect(geo.subtitleY).toBe(232)
    expect(geo.subtitleFontSize).toBe(26)
    expect(geo.instructionsY).toBe(356)
    expect(geo.instructionsFontSize).toBe(18)
    expect(geo.instructionsLineHeight).toBe(30)
    expect(geo.startY).toBe(472)
    expect(geo.debugButtonX).toBe(670)
    expect(geo.debugButtonY).toBe(550)
  })

  it('titleSceneLayout: 縦向きは帯がフレーム全面に追随し、要素が縦に散って収まる', () => {
    const geo = titleSceneLayout(PORTRAIT_LAYOUT)
    expect(geo.centerX).toBe(225)
    // 帯は幅 = ビュー幅 (450) を前提に、高さはビュー高さ比率で追随する
    expect(geo.viewWidth).toBe(450)
    expect(geo.topBandHeight).toBe(Math.round(34 * (800 / 600)))
    expect(geo.bottomBandY + geo.bottomBandHeight).toBe(800)
    expect(geo.redSegmentWidth).toBe(Math.round((64 * 450) / 800))
    expect(geo.frameLabelX).toBe(geo.redSegmentWidth + 12)
    // 要素は上から順に並び、全てフレーム (0〜800) の内側にある
    expect(geo.titleY).toBeLessThan(geo.subtitleY)
    expect(geo.subtitleY).toBeLessThan(geo.instructionsY)
    expect(geo.instructionsY).toBeLessThan(geo.startY)
    expect(geo.startY).toBeLessThan(geo.bottomBandY)
    // Debug ボタン (110×32) がフレーム右下の内側に収まる
    expect(geo.debugButtonX + 110).toBeLessThanOrEqual(450)
    expect(geo.debugButtonY + 32).toBeLessThanOrEqual(800)
  })

  it('gameOverSceneLayout: 横向きは従来の固定座標と完全一致する', () => {
    const geo = gameOverSceneLayout(LANDSCAPE_LAYOUT)
    expect(geo.centerX).toBe(400)
    expect(geo.gameOverY).toBe(220)
    expect(geo.gameOverFontSize).toBe(72)
    expect(geo.scoreY).toBe(320)
    expect(geo.hintY).toBe(420)
    expect(geo.hintFontSize).toBe(22)
  })

  it('gameOverSceneLayout: 縦向きは要素が縦に散ってフレーム内に収まる', () => {
    const geo = gameOverSceneLayout(PORTRAIT_LAYOUT)
    expect(geo.centerX).toBe(225)
    expect(geo.gameOverY).toBeLessThan(geo.scoreY)
    expect(geo.scoreY).toBeLessThan(geo.hintY)
    expect(geo.hintY).toBeLessThan(800)
    expect(geo.gameOverFontSize).toBeLessThan(72)
    // ヒント文言 (#36 で長文化) は 22px 実測約 464px でビュー幅 450px を
    // 超えるため、縦向きでは 20px (実測約 422px) に落とす (#36 nit)
    expect(geo.hintFontSize).toBe(20)
  })
})

describe('縦向き幾何のタップ行列 (#28)', () => {
  it('縦向き: 全 9 エリアの中心をタップするとそのエリア自身が選ばれる (9/9)', () => {
    for (let i = 0; i < 9; i++) {
      const center = areaCenter(i, PORTRAIT_LAYOUT)
      expect(areaFromPoint(center.x, center.y, PORTRAIT_LAYOUT)).toBe(i)
    }
  })

  it('横向き: 全 9 エリアの中心をタップするとそのエリア自身が選ばれる (9/9)', () => {
    for (let i = 0; i < 9; i++) {
      const center = areaCenter(i, LANDSCAPE_LAYOUT)
      expect(areaFromPoint(center.x, center.y, LANDSCAPE_LAYOUT)).toBe(i)
    }
  })

  it('縦向き: 9 エリア全てがプレイエリア内に収まり、重ならない', () => {
    const area = PORTRAIT_LAYOUT.playArea
    for (let i = 0; i < 9; i++) {
      const rect = areaRect(i, PORTRAIT_LAYOUT)
      expect(rect.x).toBeGreaterThanOrEqual(area.left)
      expect(rect.y).toBeGreaterThanOrEqual(area.top)
      expect(rect.x + rect.width).toBeLessThanOrEqual(area.right + 1e-9)
      expect(rect.y + rect.height).toBeLessThanOrEqual(area.bottom + 1e-9)
    }
    // 右下セルの右下隅 = プレイエリアの右下隅
    const last = areaRect(8, PORTRAIT_LAYOUT)
    expect(last.x + last.width).toBeCloseTo(area.right, 9)
    expect(last.y + last.height).toBeCloseTo(area.bottom, 9)
  })

  it('縦向き: 中央エリア (index 4) の中心は映像エリアの左右中心に一致する', () => {
    const center = areaCenter(4, PORTRAIT_LAYOUT)
    expect(center.x).toBeCloseTo(PORTRAIT_LAYOUT.playAreaCenterX, 9)
    expect(center.x).toBeCloseTo(242, 9)
    expect(center.y).toBe(747 / 2)
  })
})

describe('remapPointAcrossLayouts (レイアウト切替時の再配置: #28)', () => {
  it('横向きの中央エリア中心は縦向きの中央エリア中心へ移る', () => {
    const pos = remapPointAcrossLayouts({ x: 430, y: 280 }, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    expect(pos.x).toBeCloseTo(242, 9)
    expect(pos.y).toBeCloseTo(373.5, 9)
  })

  it('エリア index とセル内相対位置を保つ (全エリアの中心で往復一致)', () => {
    for (let i = 0; i < 9; i++) {
      const from = areaCenter(i, LANDSCAPE_LAYOUT)
      const to = remapPointAcrossLayouts(from, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
      expect(areaFromPoint(to.x, to.y, PORTRAIT_LAYOUT)).toBe(i)
      const back = remapPointAcrossLayouts(to, PORTRAIT_LAYOUT, LANDSCAPE_LAYOUT)
      expect(back.x).toBeCloseTo(from.x, 9)
      expect(back.y).toBeCloseTo(from.y, 9)
    }
  })

  it('セル内の相対位置 (左上寄り) も保たれる', () => {
    const rect = areaRect(0, LANDSCAPE_LAYOUT)
    const point = { x: rect.x + rect.width * 0.25, y: rect.y + rect.height * 0.75 }
    const mapped = remapPointAcrossLayouts(point, LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    const target = areaRect(0, PORTRAIT_LAYOUT)
    expect((mapped.x - target.x) / target.width).toBeCloseTo(0.25, 9)
    expect((mapped.y - target.y) / target.height).toBeCloseTo(0.75, 9)
  })
})

describe('縦向き幾何での危険度 (#28)', () => {
  it('縦向き: エリア中心に静止した弾はそのエリアだけを +1.0 する', () => {
    const center = areaCenter(4, PORTRAIT_LAYOUT)
    const scores = computeAreaDanger([{ x: center.x, y: center.y, vx: 0, vy: 0 }], [], PORTRAIT_LAYOUT)
    expect(scores[4]).toBeGreaterThanOrEqual(1.0)
    // 隣接エリアへは接近分 (+0.35) のみで、内部寄与は入らない
    expect(scores[0]).toBeLessThan(1.0)
  })

  it('縦向き: 左帯の中 (左端から 80px 以内) の弾は左列エリアに home として数えられ、マージン外は全エリア 0', () => {
    // 左帯 (x < 34) はプレイエリア外だが、危険度計算の除外範囲は
    // プレイエリア ±80px のため、その内側の弾は areaFromPoint の
    // 端クランプで左列エリアが home になり +1.0 される (数えない
    // のではない)。(10, 400) の home は index 3 (左列・中段)。
    // 隣接エリアへの接近分 (+0.35) は、最も近い index 4 でも矩形まで
    // 162px 以上離れているため入らない
    const scores = computeAreaDanger([{ x: 10, y: 400, vx: 0, vy: 0 }], [], PORTRAIT_LAYOUT)
    expect(scores).toHaveLength(9)
    expect(scores[3]).toBeCloseTo(1.0, 9)
    for (const i of [0, 1, 2, 4, 5, 6, 7, 8]) {
      expect(scores[i]).toBe(0)
    }
    // マージンの外 (x < left - 80 = -46) の弾は源として除外され、
    // 全エリア 0 になる
    const outside = computeAreaDanger([{ x: -100, y: 400, vx: 0, vy: 0 }], [], PORTRAIT_LAYOUT)
    expect(outside.every(s => s === 0)).toBe(true)
  })
})
