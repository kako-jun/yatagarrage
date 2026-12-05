import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Graphics } from 'pixi.js'
import {
  FIZZLE_LIFETIME_MS,
  FIZZLE_MAX_ACTIVE,
  FIZZLE_SPARK_COUNT,
  FizzleEffectLayer,
} from './fizzleEffect'
import { DANGER_THRESHOLD, WARNING_THRESHOLD } from './danger'
import { LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT } from './layout'
import {
  FIZZLE_HORIZON_MS,
  FIZZLE_MARGIN,
  FIZZLE_MAX_ROUNDS,
  SPAWN_GUARD_HORIZON_MS,
} from './spawnGuard'

// ブラックボックス観測: Graphics.prototype の circle / fill / stroke を spy し、
// 呼び出し回数と引数だけで検証する (private effects には触れない)。
// 1 エフェクトの描画仕様 (fizzleEffect.ts の現行実装):
//   火花 FIZZLE_SPARK_COUNT 個: circle(x + cos(angle)*spread, y + sin(angle)*spread, r).fill({ color, alpha })
//   中心の輪 1 個:              circle(x, y, ringRadius).stroke({ width: 1, color, alpha })
//   → update 1 回で circle は 6 回 (火花 5 + 輪 1)、fill 5 回、stroke 1 回。
// spy の最小インターフェース (呼び出し記録とクリアだけを使う)
type GraphicsSpy = {
  mock: { calls: unknown[][] }
  mockClear: () => void
}

let circleSpy: GraphicsSpy
let fillSpy: GraphicsSpy
let strokeSpy: GraphicsSpy

beforeEach(() => {
  circleSpy = vi.spyOn(Graphics.prototype, 'circle') as unknown as GraphicsSpy
  fillSpy = vi.spyOn(Graphics.prototype, 'fill') as unknown as GraphicsSpy
  strokeSpy = vi.spyOn(Graphics.prototype, 'stroke') as unknown as GraphicsSpy
})

afterEach(() => {
  vi.restoreAllMocks()
})

type CircleCall = [number, number, number]

const circleCalls = (): CircleCall[] =>
  circleSpy.mock.calls as unknown as CircleCall[]

/** 輪の circle 呼び出し (各エフェクトの 6 番目) だけを取り出す */
const ringCalls = (): CircleCall[] =>
  circleCalls().filter((_, i) => i % (FIZZLE_SPARK_COUNT + 1) === FIZZLE_SPARK_COUNT)

/** 火花の circle 呼び出し (輪以外) だけを取り出す */
const sparkCalls = (): CircleCall[] =>
  circleCalls().filter((_, i) => i % (FIZZLE_SPARK_COUNT + 1) !== FIZZLE_SPARK_COUNT)

const fillArgs = (): { color: number; alpha: number }[] =>
  fillSpy.mock.calls.map(c => c[0] as { color: number; alpha: number })

const strokeArgs = (): { width: number; color: number; alpha: number }[] =>
  strokeSpy.mock.calls.map(c => c[0] as { width: number; color: number; alpha: number })

const dist = (cx: number, cy: number, x: number, y: number): number =>
  Math.hypot(cx - x, cy - y)

/** 座標・色・seed がすべて異なる n 件を nowMs に spawn する (x = baseX + i*10) */
const spawnDistinct = (
  layer: FizzleEffectLayer,
  n: number,
  nowMs: number,
  baseX = 100,
  y = 200,
): void => {
  for (let i = 0; i < n; i++) {
    layer.spawn(baseX + i * 10, y, 0x100000 + i, 4, i + 1, nowMs)
  }
}

describe('FizzleEffectLayer 定数 (FZ-01)', () => {
  it('FZ-01: 定数が docs/game-balance.md の定数表と一致する (300ms / 24個 / 5個)', () => {
    expect(FIZZLE_LIFETIME_MS).toBe(300)
    expect(FIZZLE_MAX_ACTIVE).toBe(24)
    expect(FIZZLE_SPARK_COUNT).toBe(5)
  })
})

describe('FizzleEffectLayer 正常系 (FZ-02..FZ-07)', () => {
  it('FZ-02: spawn 後 update(t0) で circle が 6 回 (火花5＋輪1) 呼ばれる', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(6)
    expect(fillSpy).toHaveBeenCalledTimes(FIZZLE_SPARK_COUNT)
    expect(strokeSpy).toHaveBeenCalledTimes(1)
  })

  it('FZ-03: 火花5点はすべて中心から spread (progress=0 で 2px) の円周上に来る', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 7, 1000)
    layer.update(1000)
    const sparks = sparkCalls()
    expect(sparks).toHaveLength(FIZZLE_SPARK_COUNT)
    for (const [cx, cy] of sparks) {
      expect(dist(cx, cy, 100, 200)).toBeCloseTo(2, 10)
    }
    // 輪は中心そのものに描かれる
    expect(ringCalls()[0][0]).toBe(100)
    expect(ringCalls()[0][1]).toBe(200)
  })

  it('FZ-04: fill／stroke に渡る色は両方とも引数 color そのもの', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0x12ab34, 4, 1, 1000)
    layer.update(1000)
    expect(fillArgs()).toHaveLength(FIZZLE_SPARK_COUNT)
    for (const arg of fillArgs()) expect(arg.color).toBe(0x12ab34)
    expect(strokeArgs()).toHaveLength(1)
    expect(strokeArgs()[0].color).toBe(0x12ab34)
  })

  it('FZ-05: 同一 seed・同一時刻では火花角度が完全一致し、異なる seed では角度配置が変わる', () => {
    const anglesOf = (seed: number): number[] => {
      const layer = new FizzleEffectLayer()
      circleSpy.mockClear()
      layer.spawn(100, 200, 0xff0000, 4, seed, 1000)
      layer.update(1100)
      return sparkCalls().map(([cx, cy]) => Math.atan2(cy - 200, cx - 100))
    }
    const a = anglesOf(3)
    const b = anglesOf(3)
    const c = anglesOf(4)
    expect(b).toEqual(a)
    expect(c).not.toEqual(a)
  })

  it('FZ-06: spawn だけでは描画呼び出し 0 回で、update で初めて描画される', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    expect(circleSpy).not.toHaveBeenCalled()
    expect(fillSpy).not.toHaveBeenCalled()
    expect(strokeSpy).not.toHaveBeenCalled()
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(6)
  })

  it('FZ-07: 2件 spawn で update 1回につき circle 12回', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.spawn(300, 400, 0x00ff00, 4, 2, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(12)
    expect(fillSpy).toHaveBeenCalledTimes(10)
    expect(strokeSpy).toHaveBeenCalledTimes(2)
  })
})

describe('FizzleEffectLayer 寿命の境界 (FZ-08..FZ-11)', () => {
  it('FZ-08: 経過299ms の update では描画される', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1299)
    expect(circleSpy).toHaveBeenCalledTimes(6)
  })

  it('FZ-09: 経過300ms の update では描画されない (< 300 の本丸)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1300)
    expect(circleSpy).not.toHaveBeenCalled()
  })

  it('FZ-10: 経過301ms の update では描画されない', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1301)
    expect(circleSpy).not.toHaveBeenCalled()
  })

  it('FZ-11: 経過0ms では progress=0 で描画され alpha が最大 (fill 0.85)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(6)
    for (const arg of fillArgs()) expect(arg.alpha).toBeCloseTo(0.85, 10)
    expect(strokeArgs()[0].alpha).toBeCloseTo(0.5, 10)
    // progress=0 では火花半径も最大 (1.6)
    for (const [, , r] of sparkCalls()) expect(r).toBeCloseTo(1.6, 10)
  })
})

describe('FizzleEffectLayer 上限と spawn 時フィルタの境界 (FZ-12..FZ-17)', () => {
  it('FZ-12: 満杯で既存1件が経過299ms の新規 spawn では既存は除去されず新規も登録されない', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.spawn(9999, 200, 0xffffff, 4, 999, 1299)
    layer.update(1299)
    // 既存24件は全件残り (24*6)、新規の輪 (x=9999) は現れない
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    expect(ringCalls().some(([x]) => x === 9999)).toBe(false)
  })

  it('FZ-13: 満杯で既存が経過ちょうど300ms の新規 spawn では既存が除去され新規が登録される', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.spawn(777, 200, 0xffffff, 4, 999, 1300)
    layer.update(1300)
    // spawn 時のフィルタで既存24件は全件期限切れとなり、新規1件だけが描かれる
    expect(circleSpy).toHaveBeenCalledTimes(6)
    expect(ringCalls()[0][0]).toBe(777)
  })

  it('FZ-14: アクティブ23件で1件 spawn すると登録される (合計24件)', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE - 1, 1000)
    layer.spawn(777, 200, 0xffffff, 4, 999, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    expect(ringCalls().some(([x]) => x === 777)).toBe(true)
  })

  it('FZ-15: アクティブ24件で1件 spawn しても登録されない (>= 24 の本丸)', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.spawn(777, 200, 0xffffff, 4, 999, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    expect(ringCalls().some(([x]) => x === 777)).toBe(false)
  })

  it('FZ-16: 落とされた件は件数を増やさず、その座標・色は描画に現れない', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.spawn(9999, 200, 0xffffff, 4, 999, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    expect(ringCalls().some(([x]) => x === 9999)).toBe(false)
    expect(fillArgs().some(a => a.color === 0xffffff)).toBe(false)
    expect(strokeArgs().some(a => a.color === 0xffffff)).toBe(false)
  })

  it('FZ-17: 落とされた後、最古の1件が期限切れになった後の spawn は登録される', () => {
    const layer = new FizzleEffectLayer()
    // 最古の1件だけ先に spawn し、残り23件は 100ms 後に spawn する
    layer.spawn(100, 200, 0x100000, 4, 1, 0)
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE - 1, 100, 200)
    // t=200: 全件アクティブなので 25 件目は落とされる
    layer.spawn(900, 500, 0xffffff, 4, 999, 200)
    // t=300: 最古の1件だけが期限切れ (300ms) になり、枠が1つ空く
    layer.spawn(950, 550, 0xfefefe, 4, 1000, 300)
    layer.update(300)
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    const rings = ringCalls()
    expect(rings.some(([x, y]) => x === 950 && y === 550)).toBe(true)
    expect(rings.some(([x]) => x === 100)).toBe(false)
    expect(rings.some(([x]) => x === 900)).toBe(false)
  })
})

describe('FizzleEffectLayer サイズのクランプ境界 (FZ-18..FZ-20)', () => {
  it('FZ-18: 輪の半径初期値は min(5, size): size=4 で 4、size=5 で 5、size=6 でも 5', () => {
    const ringRadiusOf = (size: number): number => {
      const layer = new FizzleEffectLayer()
      circleSpy.mockClear()
      layer.spawn(100, 200, 0xff0000, size, 1, 1000)
      layer.update(1000)
      return ringCalls()[0][2]
    }
    expect(ringRadiusOf(4)).toBeCloseTo(4, 10)
    expect(ringRadiusOf(5)).toBeCloseTo(5, 10)
    expect(ringRadiusOf(6)).toBeCloseTo(5, 10)
  })

  it('FZ-19: size*1.2 が 7 を超える size=10 でも広がりは 2+7 を超えない', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 10, 1, 1000)
    layer.update(1299)
    for (const [cx, cy] of sparkCalls()) {
      expect(dist(cx, cy, 100, 200)).toBeLessThanOrEqual(2 + 7 + 1e-9)
    }
    // クランプが効いていれば 299ms 時点の広がりは 2 + (299/300)*7
    for (const [cx, cy] of sparkCalls()) {
      expect(dist(cx, cy, 100, 200)).toBeCloseTo(2 + (299 / 300) * 7, 6)
    }
  })

  it('FZ-20: progress→1 直前 (299ms) で火花半径は下限 0.6、輪半径は下限 0.5 を下回らない', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1299)
    for (const [, , r] of sparkCalls()) expect(r).toBeCloseTo(0.6, 10)
    expect(ringCalls()[0][2]).toBeCloseTo(0.5, 10)
  })
})

describe('FizzleEffectLayer 状態遷移・二重実行 (FZ-21..FZ-25)', () => {
  it('FZ-21: spawn→描画あり → clear() → update で描画0回', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(6)
    layer.clear()
    circleSpy.mockClear()
    fillSpy.mockClear()
    strokeSpy.mockClear()
    layer.update(1000)
    expect(circleSpy).not.toHaveBeenCalled()
    expect(fillSpy).not.toHaveBeenCalled()
    expect(strokeSpy).not.toHaveBeenCalled()
  })

  it('FZ-22: clear() 後の新規 spawn は上限に引っかからず登録・描画される', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.clear()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(6)
  })

  it('FZ-23: 0件で update／clear を呼んでも例外なし・描画0回', () => {
    const layer = new FizzleEffectLayer()
    expect(() => {
      layer.update(1000)
      layer.clear()
      layer.update(2000)
    }).not.toThrow()
    expect(circleSpy).not.toHaveBeenCalled()
  })

  it('FZ-24: 同一 nowMs で update を2回呼んでも描画内容 (circle 引数列) は同一', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.spawn(300, 400, 0x00ff00, 6, 2, 1000)
    layer.update(1150)
    const first = circleCalls().map(c => [...c])
    const firstFill = fillArgs().map(a => ({ ...a }))
    circleSpy.mockClear()
    fillSpy.mockClear()
    layer.update(1150)
    expect(circleCalls().map(c => [...c])).toEqual(first)
    expect(fillArgs()).toEqual(firstFill)
  })

  it('FZ-25: 同一引数の二重 spawn は2件として数えられる (現行挙動の特性化: レイヤーに重複排除なし)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(12)
  })
})

describe('FizzleEffectLayer 異常系 (現行挙動の特性化を含む) (FZ-26..FZ-30)', () => {
  it('FZ-26: startedAtMs より小さい nowMs で update しても例外を投げない (現行挙動の特性化: 時刻逆行)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(100, 200, 0xff0000, 4, 1, 1000)
    expect(() => layer.update(500)).not.toThrow()
    // 現行挙動: 経過時間が負でも < 300 のため除去されず描画される
    expect(circleSpy).toHaveBeenCalledTimes(6)
  })

  it('FZ-27: x=NaN で spawn しても例外なし／nowMs=NaN の update では当該件が除去される (現行挙動の特性化)', () => {
    const layer = new FizzleEffectLayer()
    expect(() => layer.spawn(Number.NaN, 200, 0xff0000, 4, 1, 1000)).not.toThrow()
    expect(() => layer.update(1000)).not.toThrow()

    const layer2 = new FizzleEffectLayer()
    layer2.spawn(100, 200, 0xff0000, 4, 1, 1000)
    circleSpy.mockClear()
    // 現行挙動: NaN - startedAtMs < 300 は false のため件が除去され描画されない
    expect(() => layer2.update(Number.NaN)).not.toThrow()
    expect(circleSpy).not.toHaveBeenCalled()
  })

  it('FZ-28: size=0 でも例外なし (spread 初期2、輪半径下限0.5)、size<0 でも例外なし (現行挙動の特性化)', () => {
    const layer = new FizzleEffectLayer()
    expect(() => {
      layer.spawn(100, 200, 0xff0000, 0, 1, 1000)
      layer.update(1000)
    }).not.toThrow()
    for (const [cx, cy] of sparkCalls()) {
      expect(dist(cx, cy, 100, 200)).toBeCloseTo(2, 10)
    }
    expect(ringCalls()[0][2]).toBeCloseTo(0.5, 10)

    const layer2 = new FizzleEffectLayer()
    circleSpy.mockClear()
    expect(() => {
      layer2.spawn(100, 200, 0xff0000, -3, 1, 1000)
      layer2.update(1000)
    }).not.toThrow()
    expect(ringCalls()[0][2]).toBeCloseTo(0.5, 10)
  })

  it('FZ-29: 画面外・極大値の座標でも例外なし (現行挙動の特性化)', () => {
    const layer = new FizzleEffectLayer()
    expect(() => {
      layer.spawn(1e9, -1e9, 0xff0000, 4, 1, 1000)
      layer.spawn(-10000, 99999, 0x00ff00, 4, 2, 1000)
      layer.update(1000)
    }).not.toThrow()
    expect(circleSpy).toHaveBeenCalledTimes(12)
  })

  it('FZ-30: 一連の spawn／update／clear で console.log/warn/error が呼ばれず例外も投げない', () => {
    const logSpy = vi.spyOn(console, 'log')
    const warnSpy = vi.spyOn(console, 'warn')
    const errorSpy = vi.spyOn(console, 'error')
    const layer = new FizzleEffectLayer()
    expect(() => {
      spawnDistinct(layer, FIZZLE_MAX_ACTIVE + 5, 1000)
      layer.update(1000)
      layer.update(1299)
      layer.update(1300)
      layer.clear()
      layer.spawn(100, 200, 0xff0000, 4, 1, 2000)
      layer.update(2000)
    }).not.toThrow()
    expect(logSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe('FizzleEffectLayer 上限到達時の内訳と他モジュールへの非干渉 (FZ-31..FZ-37)', () => {
  it('FZ-31: 24件到達後に spawn された件だけが描画から落ち、先行24件は全件描画される', () => {
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE, 1000)
    layer.spawn(9999, 200, 0xffffff, 4, 999, 1000)
    layer.update(1000)
    expect(circleSpy).toHaveBeenCalledTimes(FIZZLE_MAX_ACTIVE * 6)
    const rings = ringCalls()
    for (let i = 0; i < FIZZLE_MAX_ACTIVE; i++) {
      expect(rings.some(([x]) => x === 100 + i * 10)).toBe(true)
    }
    expect(rings.some(([x]) => x === 9999)).toBe(false)
  })

  it('FZ-32: レイヤーの操作は danger／spawnGuard の export 値・定数を変更しない', () => {
    const before = {
      DANGER_THRESHOLD,
      WARNING_THRESHOLD,
      FIZZLE_HORIZON_MS,
      FIZZLE_MARGIN,
      FIZZLE_MAX_ROUNDS,
      SPAWN_GUARD_HORIZON_MS,
      FIZZLE_LIFETIME_MS,
      FIZZLE_MAX_ACTIVE,
      FIZZLE_SPARK_COUNT,
    }
    const layer = new FizzleEffectLayer()
    spawnDistinct(layer, FIZZLE_MAX_ACTIVE + 5, 1000)
    layer.update(1000)
    layer.clear()
    layer.spawn(100, 200, 0xff0000, 4, 1, 2000)
    layer.update(2000)
    expect({
      DANGER_THRESHOLD,
      WARNING_THRESHOLD,
      FIZZLE_HORIZON_MS,
      FIZZLE_MARGIN,
      FIZZLE_MAX_ROUNDS,
      SPAWN_GUARD_HORIZON_MS,
      FIZZLE_LIFETIME_MS,
      FIZZLE_MAX_ACTIVE,
      FIZZLE_SPARK_COUNT,
    }).toEqual(before)
  })

  it('FZ-33: remapAcrossLayouts でエフェクトの座標が新レイアウトへ移る (#28 N1)', () => {
    const layer = new FizzleEffectLayer()
    // 横向きの中央エリア中心 (430, 280) に発生させ、縦向きへ移す。
    // 中央セルの中心は縦向きでは (242, 373.5) になる
    layer.spawn(430, 280, 0xff0000, 4, 1, 1000)
    layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    layer.update(1000)
    const rings = ringCalls()
    expect(rings).toHaveLength(1)
    expect(rings[0][0]).toBeCloseTo(242, 9)
    expect(rings[0][1]).toBeCloseTo(373.5, 9)
    // seed (= 弾 id) は再配置後も保持される
    expect(layer.activeSeeds()).toEqual([1])
  })

  it('FZ-34: remapAcrossLayouts の往復で座標が戻り、空レイヤーでも例外にならない (#28 N1)', () => {
    const layer = new FizzleEffectLayer()
    expect(() => layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)).not.toThrow()
    layer.spawn(430, 280, 0xff0000, 4, 1, 1000)
    layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    layer.remapAcrossLayouts(PORTRAIT_LAYOUT, LANDSCAPE_LAYOUT)
    layer.update(1000)
    const rings = ringCalls()
    expect(rings).toHaveLength(1)
    expect(rings[0][0]).toBeCloseTo(430, 9)
    expect(rings[0][1]).toBeCloseTo(280, 9)
  })

  it('FZ-35: remapAcrossLayouts 後も色 (fill／stroke) が保持される (#28 N3)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(430, 280, 0x12ab34, 4, 1, 1000)
    layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    layer.update(1000)
    expect(fillArgs()).toHaveLength(FIZZLE_SPARK_COUNT)
    for (const arg of fillArgs()) expect(arg.color).toBe(0x12ab34)
    expect(strokeArgs()).toHaveLength(1)
    expect(strokeArgs()[0].color).toBe(0x12ab34)
  })

  it('FZ-36: remapAcrossLayouts 後も大きさが保持される (size 由来の輪半径) (#28 N3)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(430, 280, 0xff0000, 4, 1, 1000)
    layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    layer.update(1000)
    // progress=0 の輪半径は min(5, size) = 4 のまま
    expect(ringCalls()[0][2]).toBeCloseTo(4, 10)
  })

  it('FZ-37: remapAcrossLayouts 後も開始時刻が保持され、フェードが元の開始時刻から継続する (#28 N3)', () => {
    const layer = new FizzleEffectLayer()
    layer.spawn(430, 280, 0xff0000, 4, 1, 1000)
    layer.remapAcrossLayouts(LANDSCAPE_LAYOUT, PORTRAIT_LAYOUT)
    // 開始から 150ms 後 (progress=0.5) の update: 開始時刻が保持されていれば
    // fill の alpha は 0.85 * (1 - 0.5) = 0.425 になる
    layer.update(1150)
    expect(circleSpy).toHaveBeenCalledTimes(6)
    for (const arg of fillArgs()) expect(arg.alpha).toBeCloseTo(0.425, 10)
    expect(strokeArgs()[0].alpha).toBeCloseTo(0.25, 10)
  })
})
