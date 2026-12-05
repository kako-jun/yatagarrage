import { areaRect, remapPointAcrossLayouts } from './areas'
import { clamp } from './collision'
import { RED_GRACE_MS, type DangerSource } from './danger'
import type { Layout } from './layout'
import { VIEW_HEIGHT, VIEW_WIDTH, type Vec2 } from '../types/GameState'

/**
 * ポイント6 (#25): 被弾確定瞬間の「接触の絵」を成立させる演出の純粋関数群。
 *
 * 被弾判定そのものは danger.updateDangerTracking の playerHit のみで決まり、
 * 本モジュールは判定を一切見ない・変えない (入力は redSince と弾と時刻だけ)。
 * 演出は判定に乗るだけであり、演出が無くても・失敗しても被弾のタイミングと
 * 結果は変わらない。
 *
 * 設計 (kako 訂正版が正: 瞬間移動・位置の不連続は全面禁止):
 * - 赤グレースの終盤 (締切の HIT_DART_LEAD_MS 前) から演出を開始する。
 * - 目標は「締切時点で所在セル内に来る弾」のうち、締切時点の予測位置が
 *   カラスに最も近いもの。その予測位置へ、カラスが加速する一続きの
 *   ダート (hitDartPosition の ease-in 二次曲線) で向かう。
 * - hitDartPosition は開始位置・目標・開始時刻・締切だけで決まる連続関数で、
 *   隣接フレーム間の位置は常につながる (跳びは構造上あり得ない)。
 *   締切ちょうどで progress = 1 となり、カラスは目標へ到達する。目標は
 *   最後に計画を立て直したフレーム時点での「締切時点の予測位置」であり、
 *   GameScene は毎フレーム計画を再計算するため、通常は締切の直前
 *   フレームの予測になる。ただし予測は直線近似なので、ホーミング等で
 *   締切までの間に弾の速度が変われば、締切時点の弾の実位置とはずれうる
 *   (演出上の近似であり、判定には一切影響しない)。
 * - 演出の移動先は所在セルの内側 (HIT_DART_CELL_INSET_PX で内寄せ) に
 *   必ずクランプする。開始位置もセル内にあるため、線形補間の軌跡全体が
 *   セル内 (凸集合) に収まり、演出が論理的な所在セルを変えることはない。
 */

/** 演出開始の締切前リードタイム (ms)。赤グレース 1000ms の終盤 350ms */
export const HIT_DART_LEAD_MS = 350
/** ダート目標を所在セル矩形から内寄せする量 (px)。自機半径 12px より大きく取る */
export const HIT_DART_CELL_INSET_PX = 16

export type HitDartBullet = DangerSource & { id: number }

export type HitDartMode =
  /** 締切時点で所在セル内に来る弾があり、その予測位置へ直接ダートする */
  | 'intercept'
  /**
   * セル内に来る弾が無いフォールバック: 最寄り弾の予測位置の方向へ向かうが、
   * 目標はセル内へクランプされるため締切時点で弾には届かない。
   * この場合は被弾の瞬間にカラスの位置で小さな花火のパフを出す
   * (GameScene 側の描画) ことで接触の絵を補う。位置の不連続は無い
   */
  | 'clamped'
  /**
   * 画面上に弾が 1 発も無いフォールバック: ダート先が無いのでカラスは
   * その場に留まり、被弾の瞬間にカラスの位置で花火が弾ける絵にする
   * (GameScene 側の描画)。カラスの位置は一切動かさない
   */
  | 'burst'

export type HitDartPlan = {
  mode: HitDartMode
  /** 目標弾の id。burst (弾なし) では null */
  bulletId: number | null
  /** ダート目標点 (所在セル内へクランプ済み)。burst ではカラスの現在位置 */
  target: Vec2
  /** 被弾が確定する時刻 (ms) = redSince + RED_GRACE_MS */
  deadlineMs: number
  /** 演出の開始時刻 (ms) = deadlineMs - HIT_DART_LEAD_MS (下限は redSince) */
  startMs: number
}

/** 弾の t 秒後の予測位置 (直線近似。danger の危険度予測と同じ流儀) */
function predictedPosition(b: DangerSource, horizonS: number): Vec2 {
  return { x: b.x + b.vx * horizonS, y: b.y + b.vy * horizonS }
}

function clampToCell(point: Vec2, areaIndex: number): Vec2 {
  const rect = areaRect(areaIndex)
  return {
    x: clamp(point.x, rect.x + HIT_DART_CELL_INSET_PX, rect.x + rect.width - HIT_DART_CELL_INSET_PX),
    y: clamp(point.y, rect.y + HIT_DART_CELL_INSET_PX, rect.y + rect.height - HIT_DART_CELL_INSET_PX),
  }
}

/**
 * 被弾演出の計画を決める純粋関数。
 *
 * 発火条件: プレイヤーの所在セルが赤く (redSinceMs が非 null)、締切までの
 * 残り時間が 0 < remaining <= HIT_DART_LEAD_MS のときだけ計画を返す。
 * それ以外 (赤でない・まだ終盤でない・締切を過ぎている) は null。
 * 呼び出し側 (GameScene) はさらに「移動中でない・無敵でない」ことを
 * 確認してから使う (移動中は滞留自体が凍結しているため対象外)。
 *
 * 目標弾の選択:
 * 1. 締切時点の予測位置が所在セル内にある弾 → 予測位置がカラスに最も近いもの (intercept)
 * 2. 無ければ全弾の中で締切時点の予測位置がカラスに最も近いもの (clamped)
 * 3. 弾が無ければ burst
 */
export function planHitDart(
  crow: Vec2,
  areaIndex: number,
  bullets: HitDartBullet[],
  redSinceMs: number | null,
  nowMs: number,
): HitDartPlan | null {
  if (redSinceMs === null) return null
  const deadlineMs = redSinceMs + RED_GRACE_MS
  const remainingMs = deadlineMs - nowMs
  if (remainingMs <= 0 || remainingMs > HIT_DART_LEAD_MS) return null
  const startMs = Math.max(redSinceMs, deadlineMs - HIT_DART_LEAD_MS)
  const horizonS = remainingMs / 1000
  const rect = areaRect(areaIndex)

  let bestInside: { bullet: HitDartBullet; pos: Vec2; dist: number } | null = null
  let bestAny: { bullet: HitDartBullet; pos: Vec2; dist: number } | null = null
  for (const bullet of bullets) {
    const pos = predictedPosition(bullet, horizonS)
    const dist = Math.hypot(pos.x - crow.x, pos.y - crow.y)
    if (bestAny === null || dist < bestAny.dist) bestAny = { bullet, pos, dist }
    const inside =
      pos.x >= rect.x && pos.x < rect.x + rect.width && pos.y >= rect.y && pos.y < rect.y + rect.height
    if (inside && (bestInside === null || dist < bestInside.dist)) {
      bestInside = { bullet, pos, dist }
    }
  }
  if (bestInside !== null) {
    return {
      mode: 'intercept',
      bulletId: bestInside.bullet.id,
      target: clampToCell(bestInside.pos, areaIndex),
      deadlineMs,
      startMs,
    }
  }
  if (bestAny !== null) {
    return {
      mode: 'clamped',
      bulletId: bestAny.bullet.id,
      target: clampToCell(bestAny.pos, areaIndex),
      deadlineMs,
      startMs,
    }
  }
  return { mode: 'burst', bulletId: null, target: { x: crow.x, y: crow.y }, deadlineMs, startMs }
}

/**
 * ダート中のカラスの位置 (純粋関数)。
 *
 * start (演出開始時点のカラス位置) から target へ、締切でちょうど到達する
 * ease-in 二次曲線 (progress^2) で進む。開始直後はゆっくり、締切に近づく
 * ほど加速する「失敗するマイクロ回避の足掻き／ダート」として読める動きで、
 * 位置は時刻に対して連続 (跳びなし)。nowMs が開始前なら start、
 * 締切以降なら target を返す。
 */
export function hitDartPosition(start: Vec2, target: Vec2, startMs: number, deadlineMs: number, nowMs: number): Vec2 {
  if (deadlineMs <= startMs) return { x: target.x, y: target.y }
  const progress = clamp((nowMs - startMs) / (deadlineMs - startMs), 0, 1)
  const eased = progress * progress
  return {
    x: start.x + (target.x - start.x) * eased,
    y: start.y + (target.y - start.y) * eased,
  }
}

/**
 * レイアウト切替 (#28 レビュー M1) の際に、進行中の被弾演出が保持する
 * 座標スナップショットを新レイアウトへ移す純粋関数。
 *
 * GameScene はダートの開始位置アンカー (hitDartAnchor)・計画の目標
 * (hitDartPlan.target)・シネマティックのズーム焦点 (hitCinematic.focus)
 * を旧レイアウトの座標のまま保持している。切替時にプレイヤーだけを
 * 再配置してこれらを移さないと:
 * - ダート中 (締切前 350ms) は旧 anchor→旧 target の補間が再配置済みの
 *   プレイヤー位置を上書きし、「瞬間移動・位置の不連続は一切ない」
 *   不変条件の例外になる
 * - シネマティック中 (約 5 秒) は旧 focus のまま新レイアウトの窓で
 *   hitCinematicCamera を計算し、ズーム先にカラスが居ない絵になりうる
 * ため、3 点とも remapPointAcrossLayouts (所在エリアとセル内相対位置を
 * 保つ再配置) で移す。計画の mode / bulletId / 開始・締切時刻は
 * ゲーム内時間の話でありレイアウトに依らないため保持する。
 * 入力は変更せず、null は null のまま返す。
 */
export type HitPresentationAnchors = {
  /** ダートの開始位置アンカー。ダート中でなければ null */
  dartAnchor: Vec2 | null
  /** ダート計画。ダート中でなければ null */
  dartPlan: HitDartPlan | null
  /** シネマティックのズーム焦点。シネマティック中でなければ null */
  cinematicFocus: Vec2 | null
}

export function remapHitPresentationAcrossLayouts(
  anchors: HitPresentationAnchors,
  from: Layout,
  to: Layout,
): HitPresentationAnchors {
  const remap = (point: Vec2): Vec2 => remapPointAcrossLayouts(point, from, to)
  return {
    dartAnchor: anchors.dartAnchor === null ? null : remap(anchors.dartAnchor),
    dartPlan:
      anchors.dartPlan === null
        ? null
        : { ...anchors.dartPlan, target: remap(anchors.dartPlan.target) },
    cinematicFocus: anchors.cinematicFocus === null ? null : remap(anchors.cinematicFocus),
  }
}

// ------------------------------------------------------------------
// 被弾シネマティック (#25 ポイント6拡張): 判定後の演出専用の純粋関数群。
// 判定の意味論・タイミングには一切関与しない (全部、playerHit が立った後)。
// ------------------------------------------------------------------

/** シネマティックの長さ (実時間 ms)。この間ゲームオーバー画面は出さない */
export const HIT_CINEMATIC_DURATION_MS = 5000
/** スローモーションの時間倍率 (実時間 1ms → ゲーム内時間 0.12ms) */
export const HIT_CINEMATIC_SLOWMO_FACTOR = 0.12
/** ズームの最大倍率。カラス (半径 12px) と当たった弾が十分読み取れる大きさ */
export const HIT_CINEMATIC_ZOOM_MAX = 2.6
/**
 * スキップ可能になるまでの最小経過 (実時間 ms)。接触と音とズームの
 * 入りだけは必ず見せるための下限で、これを過ぎたら任意入力で即座に
 * ゲームオーバー画面へ進める (最も煩くない選択として採用)
 */
export const HIT_CINEMATIC_SKIP_MIN_MS = 1000

/** ズーム倍率のイージング: ease-out 四次 (速い初速 → 減速して収まる) */
export function hitCinematicZoom(progress: number): number {
  const p = clamp(progress, 0, 1)
  const eased = 1 - Math.pow(1 - p, 4)
  return 1 + (HIT_CINEMATIC_ZOOM_MAX - 1) * eased
}

export type HitCinematicCamera = {
  /** ワールドレイヤーへ適用する拡大率 */
  zoom: number
  /** ワールドレイヤーの position (px)。focus が画面中心へ来るよう引いた値 */
  x: number
  y: number
}

/**
 * シネマティックのカメラ変換 (純粋関数)。
 * focus (接触点) が可視窓の中心 (viewCenter) へ来るようワールドレイヤーを
 * 拡大・平行移動する。viewCenter / viewSize は「実際に見えている窓」を
 * ワールドレイヤーの親座標で表したもので、#28 以降は両向きとも
 * アクティブなレイアウト全体 (layout.layoutViewWindow が導出する:
 * 横向きでは中心 (400, 300)・大きさ 800×600、縦向きでは中心
 * (225, 400)・大きさ 450×800) を渡す。position は「拡大したワールド
 * (全体は worldSize) が可視窓をはみ出して空白を見せない」範囲に
 * クランプする (端の接触では focus が中心からずれるが、カラスが
 * 可視窓の外へ出ることはない)。
 *
 * worldSize は拡大対象のワールド全体の大きさで、アクティブな
 * レイアウトのビュー寸法を渡す (省略時は横向きの 800×600 = 従来値)。
 *
 * 前提: 呼び出し側は viewSize ≤ worldSize×zoom を満たす窓を渡すこと
 * (成分ごとに viewSize.x ≤ worldSize.x × zoom かつ
 * viewSize.y ≤ worldSize.y × zoom)。満たさないとクランプ区間が
 * 逆転するが、現行の呼び出し経路では窓 = ワールド全体で zoom ≥ 1 の
 * ため常に成立する。
 *
 * 横向き (窓 = 画面全体・worldSize 省略) では従来のクランプ範囲
 * [viewSize * (1 - zoom), 0] と数値的に完全一致する。
 */
export function hitCinematicCamera(
  focus: Vec2,
  progress: number,
  viewCenter: Vec2,
  viewSize: Vec2,
  worldSize: Vec2 = { x: VIEW_WIDTH, y: VIEW_HEIGHT },
): HitCinematicCamera {
  const zoom = hitCinematicZoom(progress)
  const rawX = viewCenter.x - focus.x * zoom
  const rawY = viewCenter.y - focus.y * zoom
  // 可視窓の左端・上端 (親座標)。拡大したワールド全体がこの窓を覆い
  // 続ける条件は x ∈ [left + viewSize.x - worldSize.x * zoom, left]
  const viewLeft = viewCenter.x - viewSize.x / 2
  const viewTop = viewCenter.y - viewSize.y / 2
  return {
    zoom,
    x: clamp(rawX, viewLeft + viewSize.x - worldSize.x * zoom, viewLeft),
    y: clamp(rawY, viewTop + viewSize.y - worldSize.y * zoom, viewTop),
  }
}

/** スキップ入力を受け付けるか (最小時間経過後のみ) */
export function hitCinematicCanSkip(elapsedRealMs: number): boolean {
  return elapsedRealMs >= HIT_CINEMATIC_SKIP_MIN_MS
}

/** シネマティックが終了したか (実時間ベース) */
export function hitCinematicFinished(elapsedRealMs: number): boolean {
  return elapsedRealMs >= HIT_CINEMATIC_DURATION_MS
}

/**
 * プレイヤー位置・速度の凍結条件 (純粋関数)。
 *
 * 被弾が確定した (playerAlive = false) 後、またはシネマティック中は、
 * カラスの論理位置 (player.x/y) と速度 (player.vx/vy) を一切変えない。
 * シネマティックのカメラは開始時点の接触点 (focus) をスナップショット
 * としてズームするため、死後にマイクロ回避等で位置が動くとズームの
 * 絵が崩れ、縦向きでは main.ts のカメラ追従 (player.x 基準) もずれる。
 * 弾・敵・背景のスローモーション継続はこの凍結の対象外 (演出として
 * 動き続けるのが仕様)。
 */
export function isPlayerFrozen(playerAlive: boolean, cinematicActive: boolean): boolean {
  return !playerAlive || cinematicActive
}

/**
 * 生存スコアの加算条件 (純粋関数)。判定が確定した後は加算しない
 * (isPlayerFrozen と同じゲーティング原則: 凍結中は加算しない)。
 */
export function survivalScoreAccrues(playerAlive: boolean, cinematicActive: boolean): boolean {
  return !isPlayerFrozen(playerAlive, cinematicActive)
}

/** シネマティック中のゲーム内時間への換算 (純粋関数)。通常時は等倍 */
export function cinematicGameDeltaMs(realDeltaMs: number, cinematicActive: boolean): number {
  return cinematicActive ? realDeltaMs * HIT_CINEMATIC_SLOWMO_FACTOR : realDeltaMs
}

// ------------------------------------------------------------------
// 被弾シネマティックの完全凍結 (#32): カラスと「当てた弾」だけは
// スローモーションでもなく完全停止させる (kako 指示)。他の弾・敵・
// 背景は従来通りスローモーションで動き続ける。
// ------------------------------------------------------------------

/**
 * 弾がシネマティックの凍結対象か (純粋関数)。isPlayerFrozen と同じ流儀で、
 * 凍結弾 id (frozenBulletId) が非 null で id が一致する弾だけが凍結する。
 * 凍結弾は更新ループで重力・振る舞い・位置積分・寿命/カリング・トレイル
 * 追加の全てをスキップし、描画も凍結位相時刻で固定される。
 */
export function isFrozenBullet(bulletId: number, frozenBulletId: number | null): boolean {
  return frozenBulletId !== null && bulletId === frozenBulletId
}

/**
 * シネマティック開始時に凍結する弾の id を決める純粋関数 (#32)。
 *
 * - plan がある場合: plan.bulletId をそのまま使う。intercept は接触した
 *   弾そのもの、clamped はパフが参照する最寄り弾、burst は bulletId が
 *   null (画面上に弾が無い) なので凍結弾なしになる
 * - plan が null の場合 (ダート計画が立たないまま被弾が確定した経路:
 *   締切を跨いだフレームで落ち着いた場合などに実在する): 被弾時点の
 *   カラスの現在位置への最寄りの敵弾を凍結弾とする。敵弾が 1 発も
 *   無ければ null (カラスのみ凍結)
 *
 * 対象リストは GameScene の被弾経路が使う state.enemyBullets のみ
 * (planHitDart も同じリストから計画する)。state.bullets (自機弾) は
 * 現行では発射経路が無く描画もされないため、ここでは扱わない。
 */
export function hitCinematicFrozenBulletId(
  plan: HitDartPlan | null,
  bullets: HitDartBullet[],
  crow: Vec2,
): number | null {
  if (plan !== null) return plan.bulletId
  let bestId: number | null = null
  let bestDist = Number.POSITIVE_INFINITY
  for (const bullet of bullets) {
    const dist = Math.hypot(bullet.x - crow.x, bullet.y - crow.y)
    if (dist < bestDist) {
      bestDist = dist
      bestId = bullet.id
    }
  }
  return bestId
}

export type HitCinematicAdvance = {
  /** 進行後の実時間経過 (ms) */
  elapsedRealMs: number
  /** この進行でシネマティックが終了するか (時間到達またはスキップ要求) */
  finished: boolean
}

/**
 * シネマティックの 1 フレーム分の進行 (純粋関数)。
 * 実時間経過を realDeltaMs (負値は 0 として扱う) だけ進め、終了条件
 * (skipRequested、または経過が HIT_CINEMATIC_DURATION_MS に到達) を
 * 判定する。スキップ要求そのものの可否 (最小時間) は hitCinematicCanSkip
 * が担い、呼び出し側が skipRequested を立てる前に確認する。
 */
export function advanceHitCinematic(
  elapsedRealMs: number,
  realDeltaMs: number,
  skipRequested: boolean,
): HitCinematicAdvance {
  const next = elapsedRealMs + Math.max(0, realDeltaMs)
  return { elapsedRealMs: next, finished: skipRequested || hitCinematicFinished(next) }
}
