import { describe, expect, it } from 'vitest'
import { PLAY_AREA_CENTER_X, VIEW_HEIGHT, VIEW_WIDTH } from '../types/GameState'
import {
  cinematicViewFromViewport,
  clampCameraCenterX,
  isPortraitViewport,
  portraitStageScale,
  smoothCameraCenterX,
  stageOffsetX,
  uiLocalCenterX,
  visibleWorldWidth,
  CAMERA_PAN_TAU_MS,
} from './viewportCamera'

describe('viewportCamera (縦向きカメラ: #25 ポイント9)', () => {
  it('縦向き判定: 360x640 は縦向き、800x600 (ワールドと同アスペクト) は縦向きではない', () => {
    expect(isPortraitViewport(360, 640)).toBe(true)
    expect(isPortraitViewport(800, 600)).toBe(false)
    expect(isPortraitViewport(1024, 768)).toBe(false) // ちょうど 4:3 は境界外 (横向き扱い)
    expect(isPortraitViewport(799, 600)).toBe(true) // 境界の内側
    expect(isPortraitViewport(801, 600)).toBe(false)
    expect(isPortraitViewport(360, 0)).toBe(false) // 高さ 0 は縦向きにしない
  })

  it('横向き (800x600 / 1280x800) では縦向き判定が立たず、従来 fit-inside 経路が使われる前提を守る', () => {
    expect(isPortraitViewport(800, 600)).toBe(false)
    expect(isPortraitViewport(1280, 800)).toBe(false)
    expect(isPortraitViewport(1920, 1080)).toBe(false)
    // 従来 fit-inside の scale は min(availW/800, availH/600): 横向きでは
    // 本モジュールの高さ基準 scale と一致しないケースでも、判定が false で
    // ある限り描画変換は従来と同一になる (main.ts 側の分岐の前提)
    const fitInside = Math.min(1280 / VIEW_WIDTH, 800 / VIEW_HEIGHT)
    expect(fitInside).toBeCloseTo(800 / VIEW_HEIGHT, 10)
  })

  it('縦向き 360x640: 高さ基準スケール = 画面高 / 600 で、可視ワールド幅が正しく導出される', () => {
    const scale = portraitStageScale(360, 640)
    expect(scale).toBeCloseTo(640 / VIEW_HEIGHT, 12)
    expect(scale).toBeCloseTo(640 / 600, 12)
    // スケールは画面幅に依存しない (高さ基準)
    expect(portraitStageScale(100, 640)).toBe(scale)
    expect(portraitStageScale(500, 640)).toBe(scale)

    const visibleW = visibleWorldWidth(360, scale)
    expect(visibleW).toBeCloseTo(360 / scale, 9)
    expect(visibleW).toBeCloseTo(337.5, 9)
    expect(visibleW).toBeLessThan(VIEW_WIDTH) // 横はクロップされる
  })

  it('visibleWorldWidth: scale 0 以下ではワールド幅全体を返す (退化ガード)', () => {
    expect(visibleWorldWidth(360, 0)).toBe(VIEW_WIDTH)
    expect(visibleWorldWidth(360, -1)).toBe(VIEW_WIDTH)
  })

  it('clampCameraCenterX: 可視幅がワールド未満なら中心は [visibleW/2, 800-visibleW/2] に収まる', () => {
    const visibleW = 337.5
    expect(clampCameraCenterX(0, visibleW)).toBe(visibleW / 2)
    expect(clampCameraCenterX(10_000, visibleW)).toBe(VIEW_WIDTH - visibleW / 2)
    expect(clampCameraCenterX(430, visibleW)).toBe(430)
    // 可視幅がワールド以上なら中心はプレイエリア中央に固定
    expect(clampCameraCenterX(100, VIEW_WIDTH)).toBe(PLAY_AREA_CENTER_X)
    expect(clampCameraCenterX(700, 1200)).toBe(PLAY_AREA_CENTER_X)
  })

  it('カメラ追従: 目標へ単調に近づき、フレーム間の移動は連続でジャンプしない (時定数 180ms)', () => {
    expect(CAMERA_PAN_TAU_MS).toBe(180)
    const visibleW = 337.5
    const target = 600
    const dtMs = 16
    const maxRatio = 1 - Math.exp(-dtMs / CAMERA_PAN_TAU_MS)
    let prev = PLAY_AREA_CENTER_X
    let prevGap = target - prev
    for (let i = 0; i < 200; i++) {
      const next = smoothCameraCenterX(prev, target, dtMs, visibleW)
      const gap = target - next
      expect(next).toBeGreaterThan(prev) // 単調に近づく
      expect(gap).toBeLessThan(prevGap)
      // 1 フレームの移動量は指数減衰の割合以内 (残り距離を一気に飛ばない)
      expect(next - prev).toBeLessThanOrEqual(prevGap * maxRatio + 1e-9)
      prev = next
      prevGap = gap
    }
    expect(target - prev).toBeLessThan(0.01) // 十分な時間で目標へ収束する
  })

  it('カメラ追従: dt=0 や負の dt では中心は動かない', () => {
    expect(smoothCameraCenterX(430, 600, 0, 337.5)).toBe(430)
    expect(smoothCameraCenterX(430, 600, -16, 337.5)).toBe(430)
  })

  it('カメラ追従: 目標が可視範囲外でもクランプされた範囲までしか寄らない', () => {
    const visibleW = 337.5
    let center = PLAY_AREA_CENTER_X
    for (let i = 0; i < 500; i++) {
      center = smoothCameraCenterX(center, 10_000, 16, visibleW)
    }
    expect(center).toBeCloseTo(VIEW_WIDTH - visibleW / 2, 6)
  })

  it('uiLocalCenterX: 全カメラ位置 (左端・中央・右端) で UI ローカル中心は可視幅 / 2 に一致する', () => {
    // 360x640: 可視幅 337.5。UI 層の原点は可視左端 camLeftX へ寄るため、
    // ワールド中心をそのままローカル中心に使うと camLeftX 分だけずれる。
    // ローカル中心 = centerX - camLeftX はカメラ位置によらず可視幅 / 2
    const visibleW = 337.5
    for (const centerX of [visibleW / 2, 430, VIEW_WIDTH - visibleW / 2]) {
      const camLeftX = centerX - visibleW / 2
      const localCenterX = uiLocalCenterX(centerX, camLeftX)
      expect(localCenterX).toBeCloseTo(visibleW / 2, 9)
      // ローカル中心 + UI 層の寄せ量 = ワールド中心 (二重オフセットなし)
      expect(camLeftX + localCenterX).toBeCloseTo(centerX, 9)
    }
    // 原点が寄らない場合 (横向き相当) はワールド中心と一致する
    expect(uiLocalCenterX(PLAY_AREA_CENTER_X, 0)).toBe(PLAY_AREA_CENTER_X)
  })

  it('cinematicViewFromViewport: 横向き (camLeftX = null) では窓は画面全体 (中心 (400, 300)・大きさ 800x600)', () => {
    const view = cinematicViewFromViewport(null, 168.75)
    expect(view.center).toEqual({ x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2 })
    expect(view.center).toEqual({ x: 400, y: 300 })
    expect(view.size).toEqual({ x: VIEW_WIDTH, y: VIEW_HEIGHT })
    expect(view.size).toEqual({ x: 800, y: 600 })
  })

  it('cinematicViewFromViewport: 横向きでは localCenterX の値に依らず窓は画面全体のまま', () => {
    const expected = cinematicViewFromViewport(null, 0)
    for (const localCenterX of [0, 168.75, 400, 631.25, -100]) {
      expect(cinematicViewFromViewport(null, localCenterX)).toEqual(expected)
      expect(cinematicViewFromViewport(null, localCenterX)).toEqual({
        center: { x: 400, y: 300 },
        size: { x: 800, y: 600 },
      })
    }
  })

  it('cinematicViewFromViewport: 縦向き 360x640 (カメラ中心 260) では可視幅 337.5 の窓が返る', () => {
    // 実ジオメトリからの裏取り: scale = 640/600、可視幅 = 360/scale = 337.5、
    // カメラ中心 260 のとき camLeftX = 260 - 337.5/2 = 91.25、
    // ローカル中心 = uiLocalCenterX(260, 91.25) = 168.75 (= 可視幅 / 2)
    const scale = portraitStageScale(360, 640)
    const visibleW = visibleWorldWidth(360, scale)
    expect(visibleW).toBeCloseTo(337.5, 9)
    const camLeftX = 260 - visibleW / 2
    expect(camLeftX).toBeCloseTo(91.25, 9)
    const localCenterX = uiLocalCenterX(260, camLeftX)
    expect(localCenterX).toBeCloseTo(168.75, 9)

    const view = cinematicViewFromViewport(91.25, 168.75)
    expect(view.size).toEqual({ x: 337.5, y: 600 })
    expect(view.center).toEqual({ x: 260, y: 300 })
    // 窓の左端は camLeftX、右端は camLeftX + 可視幅に一致する
    expect(view.center.x - view.size.x / 2).toBeCloseTo(91.25, 9)
    expect(view.center.x + view.size.x / 2).toBeCloseTo(91.25 + 337.5, 9)
    // 高さはクロップされない (ワールド高そのもの)
    expect(view.size.y).toBe(VIEW_HEIGHT)
    expect(view.center.y).toBe(VIEW_HEIGHT / 2)
  })

  it('cinematicViewFromViewport: 左端クランプ時 (camLeftX = 0) は窓中心が可視幅 / 2 になる', () => {
    // カメラ中心が左端に張り付いた状態: centerX = 可視幅 / 2 = 168.75
    const view = cinematicViewFromViewport(0, 168.75)
    expect(view.center).toEqual({ x: 168.75, y: 300 })
    expect(view.size).toEqual({ x: 337.5, y: 600 })
    expect(view.center.x - view.size.x / 2).toBe(0)
  })

  it('cinematicViewFromViewport: 右端クランプ時 (camLeftX = 800 - 可視幅) は窓の右端がワールド右端に一致する', () => {
    const view = cinematicViewFromViewport(800 - 337.5, 168.75)
    expect(view.center).toEqual({ x: 631.25, y: 300 })
    expect(view.size).toEqual({ x: 337.5, y: 600 })
    expect(view.center.x + view.size.x / 2).toBe(VIEW_WIDTH)
  })

  it('stageOffsetX: カメラ中心が画面中央へ写るオフセットを返す', () => {
    // 中心 x * scale + offset = 画面幅 / 2
    const scale = portraitStageScale(360, 640)
    for (const centerX of [168.75, 430, 631.25]) {
      const offset = stageOffsetX(centerX, scale, 360)
      expect(centerX * scale + offset).toBeCloseTo(360 / 2, 9)
    }
    expect(stageOffsetX(430, 1, 800)).toBe(800 / 2 - 430)
  })
})
