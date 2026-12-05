import { areaCenter, areaRect } from './areas'
import { clamp } from './collision'
import { isDangerous, trajectoryClearance, type DangerSource } from './danger'
import type { Vec2 } from '../types/GameState'

/**
 * エリア選択に伴う経路計画、移動中の経路再計画・マイクロ回避、
 * エリア内マイクロ回避の純粋関数群。
 *
 * GameScene に直書きされていた計算を、PixiJS / DOM / 時刻 / 乱数に
 * 依存しない形で切り出したもの (ハウスルール規律 3・4)。
 * 時刻は引数で受け取る (replanTransit の nowMs / lastCheckMs)。
 */

/**
 * 経路の最小クリアランス (px): from から route の全ウェイポイントを
 * 24px 刻みでサンプルし、各点の弾道クリアランスの最小を取る。
 * 経路が空なら Infinity (脅威なし)。
 */
export function routeClearance(from: Vec2, route: Vec2[], bullets: DangerSource[]): number {
  let clearance = Number.POSITIVE_INFINITY
  let prev = from
  for (const wp of route) {
    const segLen = Math.hypot(wp.x - prev.x, wp.y - prev.y)
    const steps = Math.max(1, Math.floor(segLen / 24))
    for (let s = 0; s <= steps; s++) {
      const x = prev.x + ((wp.x - prev.x) * s) / steps
      const y = prev.y + ((wp.y - prev.y) * s) / steps
      const c = trajectoryClearance(x, y, bullets, 0.8)
      if (c < clearance) clearance = c
    }
    prev = wp
  }
  return clearance
}

/**
 * 経路のスコア: 最小クリアランス (220px で頭打ち) から総距離の
 * ペナルティを引いたもの。大きいほど安全で短い。
 * planPath の候補比較と、移動中の再計画の差し替え判定で共有する。
 */
export function scoreRoute(from: Vec2, route: Vec2[], bullets: DangerSource[]): number {
  let length = 0
  let prev = from
  for (const wp of route) {
    length += Math.hypot(wp.x - prev.x, wp.y - prev.y)
    prev = wp
  }
  return Math.min(routeClearance(from, route, bullets), 220) - length * 0.05
}

/**
 * 経路計画 (#25 ポイント8 で簡素化): 常に目的地中心への直行のみを返す。
 *
 * 旧実装は弾回避のため L 字経路 (横→縦) や中央セル経由の候補をスコアで
 * 選んでいたが、それが斜め移動で直角に迂回し中間セル中心を巡る原因だった。
 * ポイント2以降、移動中は被弾判定自体が無い (無敵) ため、安全のための
 * 迂回は意味を持たない。弾を「避けて見せる」演出は経路ではなく移動中の
 * マイクロ回避オフセット (pickTransitOffset) と蛇行 (transitWeaveOffset)
 * が担い、経路そのものは出発→目的地の直接線に一本化する。
 * bullets 引数は呼び出し側・テストとの互換のために残すが、経路には
 * 一切影響しない (意図的に未使用)。
 */
export function planPath(from: Vec2, targetIndex: number, bullets: DangerSource[]): Vec2[] {
  void bullets
  const goal = areaCenter(targetIndex)
  if (Math.hypot(goal.x - from.x, goal.y - from.y) < 4) return []
  return [goal]
}

/**
 * 移動中の経路再評価の間隔 (ms)。選択時のスナップショットだけで
 * 突っ切らないよう、移動中も現在の弾で経路を見直す。毎フレーム
 * planPath を回すと候補の微差で経路が震えるため、150ms に間引く
 * (危険検知だけは毎フレーム行う。下記 replanTransit 参照)。
 */
export const REPLAN_INTERVAL_MS = 150
/**
 * 残り経路の最小クリアランスがこの値 (px) を下回ったら「危険」とし、
 * 定期間隔を待たず即座に再計画する。自機半径 12px + 弾の見た目を
 * 考えると 48px を割る経路は弾の間近を掠める経路と言える。
 */
export const REPLAN_DANGER_CLEARANCE_PX = 48
/**
 * 定期再計画で経路を差し替えるために必要なスコア改善幅。
 * クリアランス換算で 24px 分より小さい改善では差し替えない
 * (微差での差し替えは進路の震えになるため)。
 */
export const REPLAN_SCORE_MARGIN = 24
/**
 * 危険検知による即時再計画の最小間隔 (ms)。危険が続く間も planPath を
 * 毎フレーム回さないための間引きで、連続する危険時再計画どうしの間に
 * だけ効く。危険の「初回」検知は前回値が無い (null) ため常に対象になり、
 * 即応性は落とさない。候補が現在経路より良い場合だけ採用する (M1 ガード)
 * ことと合わせ、危険が解けない配置でも経路が往復することはない。
 */
export const REPLAN_DANGER_MIN_INTERVAL_MS = 100

export type TransitReplan = {
  /** 採用する残り経路。差し替えなければ currentPath そのもの */
  path: Vec2[]
  /** 経路を差し替えたか */
  replanned: boolean
  /**
   * 次回チェックの基準時刻 (ms)。評価を行った場合は nowMs、
   * 行わなかった場合は lastCheckMs のまま。呼び出し側はこれを保持し、
   * 次フレームの lastCheckMs として渡す
   */
  nextCheckMs: number
  /**
   * 危険時再計画を最後に行った時刻 (ms)。危険時再計画 (planPath の実行)
   * を行った場合は nowMs、それ以外は lastDangerReplanMs のまま。
   * 呼び出し側はこれを保持し、次フレームの lastDangerReplanMs として渡す
   */
  nextDangerReplanMs: number | null
}

function routesEqual(a: Vec2[], b: Vec2[]): boolean {
  if (a.length !== b.length) return false
  return a.every((wp, i) => wp.x === b[i].x && wp.y === b[i].y)
}

/**
 * 移動中の経路再計画の判定 (純粋関数)。
 *
 * 選択時に一度だけ組んだ経路は、その後に出現・移動・重力で曲がった
 * 弾を一切反映しない。そこで移動中も現在の弾で残り経路を評価する:
 * - 残り経路のクリアランスが REPLAN_DANGER_CLEARANCE_PX 未満なら
 *   定期間隔を待たず即座に再計画する。ただし連続する危険時再計画の
 *   間には REPLAN_DANGER_MIN_INTERVAL_MS の最小間隔を置く (初回検知は
 *   前回値が無いので常に即時)。採用は候補が現在経路より良い場合だけ:
 *   planPath の候補は現在位置から組むのに対し現在経路の残りは古い位置
 *   から組んだものなので、候補の最良が現在経路の残りより悪いことも
 *   あり、無条件採用すると危険な状況でかえって悪化する (M1)
 * - そうでなくても REPLAN_INTERVAL_MS ごとに再計画し、スコアが
 *   REPLAN_SCORE_MARGIN を超えて改善する場合だけ差し替える
 * 目標エリアは変えない (goal は常に targetIndex の中心)。
 *
 * lastDangerReplanMs は危険時再計画を最後に行った時刻 (未実施なら null)。
 */
export function replanTransit(
  pos: Vec2,
  currentPath: Vec2[],
  targetIndex: number,
  bullets: DangerSource[],
  nowMs: number,
  lastCheckMs: number,
  lastDangerReplanMs: number | null = null,
): TransitReplan {
  if (currentPath.length === 0) {
    return {
      path: currentPath,
      replanned: false,
      nextCheckMs: lastCheckMs,
      nextDangerReplanMs: lastDangerReplanMs,
    }
  }
  const currentClearance = routeClearance(pos, currentPath, bullets)
  const dangerous = currentClearance < REPLAN_DANGER_CLEARANCE_PX
  const due = nowMs - lastCheckMs >= REPLAN_INTERVAL_MS
  // 危険時再計画の対象か: 危険で、かつ前回の危険時再計画から最小間隔が
  // 経っている (初回は lastDangerReplanMs が null なので常に対象)
  const dangerDue =
    dangerous &&
    (lastDangerReplanMs === null || nowMs - lastDangerReplanMs >= REPLAN_DANGER_MIN_INTERVAL_MS)
  if (!dangerDue && !due) {
    return {
      path: currentPath,
      replanned: false,
      nextCheckMs: lastCheckMs,
      nextDangerReplanMs: lastDangerReplanMs,
    }
  }
  const candidate = planPath(pos, targetIndex, bullets)
  // 危険時再計画として planPath を回した場合は、その時刻を記録して
  // 次回までの最小間隔の起点にする (採用しなかった場合も含む)
  const dangerReplanMs = dangerDue ? nowMs : lastDangerReplanMs
  if (routesEqual(candidate, currentPath)) {
    return {
      path: currentPath,
      replanned: false,
      nextCheckMs: nowMs,
      nextDangerReplanMs: dangerReplanMs,
    }
  }
  const currentScore = scoreRoute(pos, currentPath, bullets)
  const candidateScore = scoreRoute(pos, candidate, bullets)
  if (dangerDue) {
    // M1 ガード: クリアランスとスコアの両方で現在経路を上回る候補だけを
    // 採用する。どちらか一方でも悪化する候補は採らない
    const better =
      routeClearance(pos, candidate, bullets) > currentClearance && candidateScore > currentScore
    return better
      ? { path: candidate, replanned: true, nextCheckMs: nowMs, nextDangerReplanMs: dangerReplanMs }
      : {
          path: currentPath,
          replanned: false,
          nextCheckMs: nowMs,
          nextDangerReplanMs: dangerReplanMs,
        }
  }
  const improved = candidateScore > currentScore + REPLAN_SCORE_MARGIN
  return improved
    ? { path: candidate, replanned: true, nextCheckMs: nowMs, nextDangerReplanMs: dangerReplanMs }
    : { path: currentPath, replanned: false, nextCheckMs: nowMs, nextDangerReplanMs: dangerReplanMs }
}

/**
 * 現在位置のクリアランスがこの値 (px) 以上なら「脅威なし」として
 * 移動中オフセットは 0。弾道が 96px 以遠しか通らない状況でまで
 * 蛇行させないための線引き。
 */
export const TRANSIT_THREAT_CLEARANCE_PX = 96
/** 移動中マイクロ回避のオフセット上限 (px・各軸)。経路から大きく外れない範囲 */
export const TRANSIT_OFFSET_MAX_PX = 56

/**
 * 移動中オフセットの差し替えに必要なスコア改善幅 (ヒステリシス)。
 * 再サンプル (120ms ごと) のたびに最良候補へ乗り換えると、左右対称に
 * 近い弾配置で符号が反転し続けて蛇行する。前回オフセットのスコアを
 * これより上回らない候補には乗り換えない (REPLAN_SCORE_MARGIN と同じ
 * 「微差では差し替えない」流儀)。
 */
export const TRANSIT_OFFSET_HYSTERESIS = 12

/**
 * オフセット候補のスコア: 現在位置と追跡点 (ウェイポイント) の両方に
 * オフセットを付けた点のクリアランスのうち小さい方 (170px で頭打ち)
 * から、オフセット量のペナルティを引いたもの。
 * オフセットは GameScene 側では追跡点へ付けられるため、現在位置だけを
 * 評価すると「実際に操舵される点」が未評価になる (S2)。両点を評価し、
 * 悪い方に律速させることで、どちらの点も弾に近づかないオフセットを選ぶ。
 */
function transitOffsetScore(pos: Vec2, waypoint: Vec2 | undefined, off: Vec2, bullets: DangerSource[]): number {
  let clearance = trajectoryClearance(pos.x + off.x, pos.y + off.y, bullets, 0.8)
  if (waypoint) {
    clearance = Math.min(clearance, trajectoryClearance(waypoint.x + off.x, waypoint.y + off.y, bullets, 0.8))
  }
  return Math.min(clearance, 170) - Math.hypot(off.x, off.y) * 0.18
}

/**
 * 移動中のマイクロ回避: 追跡点へ付ける横オフセット (現在位置からの相対 px)。
 * pickMicroOffset と同じ流儀で、現在位置の周囲の候補格子 (各軸
 * ±TRANSIT_OFFSET_MAX_PX) のうち弾道クリアランスが最大になる点を選ぶ。
 * 脅威が無ければ 0 を返し、追跡は素直にウェイポイントへ向かう。
 * オフセットは各軸 ±TRANSIT_OFFSET_MAX_PX 以内に収まるため、
 * プレイエリアのクランプと合わせても経路から大きく外れない。
 *
 * waypoint を渡すと、オフセットが実際に付けられる追跡点側の
 * クリアランスも評価に含める (S2 (1))。prevOffset を渡すとヒステリシスが
 * 効き、新候補が TRANSIT_OFFSET_HYSTERESIS を超えて良くならない限り
 * 前回オフセットを維持する (S2 (2))。
 */
export function pickTransitOffset(
  pos: Vec2,
  bullets: DangerSource[],
  waypoint?: Vec2,
  prevOffset?: Vec2,
): Vec2 {
  if (bullets.length === 0) return { x: 0, y: 0 }
  const threatened =
    trajectoryClearance(pos.x, pos.y, bullets, 0.8) < TRANSIT_THREAT_CLEARANCE_PX ||
    (waypoint !== undefined &&
      trajectoryClearance(waypoint.x, waypoint.y, bullets, 0.8) < TRANSIT_THREAT_CLEARANCE_PX)
  if (!threatened) return { x: 0, y: 0 }
  // 候補格子は TRANSIT_OFFSET_MAX_PX から導出する (定数とコードの乖離防止)
  const steps = [-1, -0.5, 0, 0.5, 1].map((f) => f * TRANSIT_OFFSET_MAX_PX)
  let best = { x: 0, y: 0 }
  let bestScore = Number.NEGATIVE_INFINITY
  for (const ox of steps) {
    for (const oy of steps) {
      const score = transitOffsetScore(pos, waypoint, { x: ox, y: oy }, bullets)
      if (score > bestScore) {
        bestScore = score
        best = { x: ox, y: oy }
      }
    }
  }
  if (prevOffset && (prevOffset.x !== best.x || prevOffset.y !== best.y)) {
    const prevScore = transitOffsetScore(pos, waypoint, prevOffset, bullets)
    if (bestScore <= prevScore + TRANSIT_OFFSET_HYSTERESIS) return { ...prevOffset }
  }
  return best
}

/**
 * ウェイポイントまでこの距離 (px) を切ったら横オフセットを付けず直進する。
 * 終点付近でオフセットに引かれて周回・震えを起こさないため。
 * 判定は純粋関数 effectiveTransitOffset に寄せ、配線側 (GameScene) は
 * 結果を使うだけにする (S3)
 */
export const TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX = 72

/** 距離に応じて有効な移動中オフセットを返す (カットオフ以内では 0) */
export function effectiveTransitOffset(offset: Vec2, waypointDistPx: number): Vec2 {
  return waypointDistPx > TRANSIT_OFFSET_MIN_WAYPOINT_DIST_PX ? offset : { x: 0, y: 0 }
}

/**
 * 蛇行移動の横揺れの最大振幅 (px)。移動方向と直交する向きにだけ付ける。
 * 追跡点へ付ける演出専用のオフセットで、移動中は被弾判定自体が無い
 * (#25) ため実リスクは生まない。弾の近くを目に見えて掠めて通る
 * 「ギリギリ回避」の感覚を作るのが目的
 */
export const WEAVE_AMPLITUDE_PX = 18
/** 蛇行の周期 (ms)。移動速度 560px/s では波長は約 258px になる */
export const WEAVE_PERIOD_MS = 460
/**
 * ウェイポイントまでこの距離 (px) を切ったら蛇行を線形に弱めて 0 にする。
 * 終点付近で横揺れに引かれて周回・震えを起こさないため
 * (effectiveTransitOffset のカットオフと同じ考え方)
 */
export const WEAVE_FADE_DISTANCE_PX = 140

/**
 * 蛇行移動: 進行方向 (dirX, dirY) と直交する向きの横揺れオフセットを返す。
 * 時刻ベースの正弦波なので経路や乱数に依存せず決定的。到達タイミングへの
 * 影響は、追跡点が横に最大 WEAVE_AMPLITUDE_PX ずれる分だけ進路が
 * わずかに蛇行する程度で、移動速度そのものは変えないため数 % 以内に収まる
 * (赤 2 つの時間差に飛び込む予測可能性を壊さない)。
 */
export function transitWeaveOffset(
  dirX: number,
  dirY: number,
  elapsedMs: number,
  waypointDistPx: number,
): Vec2 {
  const len = Math.hypot(dirX, dirY)
  if (len === 0 || waypointDistPx <= 0) return { x: 0, y: 0 }
  const fade = Math.min(1, waypointDistPx / WEAVE_FADE_DISTANCE_PX)
  const sway =
    WEAVE_AMPLITUDE_PX * Math.sin((elapsedMs * 2 * Math.PI) / WEAVE_PERIOD_MS) * fade
  // 進行方向の右手側を正とする直交ベクトル
  return { x: (-dirY / len) * sway, y: (dirX / len) * sway }
}

/** 待機揺れ (ホバリング) の X 方向の振幅 (px)。描画専用 */
export const HOVER_SWAY_X_PX = 3
/** 待機揺れの Y 方向の振幅 (px)。描画専用 */
export const HOVER_SWAY_Y_PX = 2.5
/** 待機揺れの X 方向の周期 (ms)。Y とずらして単調な楕円運動にしない */
export const HOVER_SWAY_X_PERIOD_MS = 3900
/** 待機揺れの Y 方向の周期 (ms) */
export const HOVER_SWAY_Y_PERIOD_MS = 2700

/**
 * 待機揺れ: 静止中もカラスが常にわずかに揺らぐための描画オフセット。
 * 論理位置には一切加えないため、エリア判定 (areaFromPoint による所在
 * セル) が揺れで隣セルに誤認されることはない。振幅はマイクロ回避の
 * 移動 (数十 px) より十分小さく、合成してもジッターにはならない
 */
export function hoverSwayOffset(elapsedMs: number): Vec2 {
  return {
    x: HOVER_SWAY_X_PX * Math.sin((elapsedMs * 2 * Math.PI) / HOVER_SWAY_X_PERIOD_MS),
    y: HOVER_SWAY_Y_PX * Math.sin((elapsedMs * 2 * Math.PI) / HOVER_SWAY_Y_PERIOD_MS),
  }
}

/**
 * 長距離移動ボーナス (#25 ポイント7): 1 回の移動で 2 マス以上動いたら付与。
 * 距離はチェビシェフ距離 (縦・横の差の大きい方) で測る: 斜め 2 マスは
 * 実際に約 2.8 マス分の移動であり長距離として数える一方、斜め 1 マス
 * (実距離約 1.4 マス) はマンハッタン距離 >= 2 だと誤って数えてしまうため、
 * 「2 マス以上」を素直に表すチェビシェフを採用した。
 */
export const LONG_MOVE_MIN_CHEBYSHEV = 2
/**
 * ボーナス値: 神回避 +50 (危険を抜けた報酬) より小さく、生存 10/秒の
 * 3 秒分。長距離移動は神回避の「ついで」に起きることも多いため、
 * 単独で神回避を超えない値に抑えた
 */
export const LONG_MOVE_BONUS = 30

/** 2 エリア間のチェビシェフ距離 (マス数) */
export function areaChebyshevDistance(a: number, b: number): number {
  const dc = Math.abs((a % 3) - (b % 3))
  const dr = Math.abs(Math.floor(a / 3) - Math.floor(b / 3))
  return Math.max(dc, dr)
}

/**
 * 長距離移動ボーナスの評価 (純粋関数)。目的地ベースで判定するため、
 * 経路の形 (直行・迂回) には一切依存しない (#25 ポイント8 との整合)。
 *
 * 稼ぎ対策: 出発エリアが選択時点で赤 (危険) の場合に限る。危険の無い
 * 長距離往復では一切付かず、付くのは「赤から大胆に逃げる」移動だけ。
 * さらに付与は目的地への到達時点 (GameScene 側) に限るため、選択の
 * 連打や途中での引き返しでは稼げない。クールダウンは設けない:
 * 赤エリアに居続けること自体が被弾リスクであり、追加の縛りは不要と判断した
 */
export function evaluateLongMoveBonus(
  fromArea: number,
  toArea: number,
  originDangerous: boolean,
): number {
  if (!originDangerous) return 0
  return areaChebyshevDistance(fromArea, toArea) >= LONG_MOVE_MIN_CHEBYSHEV ? LONG_MOVE_BONUS : 0
}

/**
 * 長距離移動ボーナスの保留状態 (純粋データ)。選択時に beginPendingLongMove
 * で作り、到達時に evaluateLongMoveArrival で評価して破棄する。
 * GameScene はこの値の保持とライフサイクルだけを担う。
 */
export type PendingLongMove = {
  /** 出発エリア: 移動開始時点でプレイヤーが滞在していたエリア */
  fromArea: number
  /** 目的地エリア */
  toArea: number
  /** 出発エリアが移動開始時点で赤 (危険) だったか */
  originDangerous: boolean
}

/**
 * エリア選択時に保留状態を作る (純粋関数)。
 *
 * 起点 (fromArea / originDangerous) の決め方:
 * - 移動中でない (inTransit = false) 場合: 現在の物理エリアが起点。
 *   そのエリアの危険度は dangerScores から引く。
 * - 移動中の再選択 (inTransit = true で current が残っている) 場合:
 *   起点は current のものを引き継ぐ。物理位置から取り直すと、通過中の
 *   セルが起点になり「滞在していた出発エリアが赤」という意味が崩れ、
 *   実態のないボーナスが付きうるため。再選択で変わるのは目的地だけ。
 * - 移動中でも current が無い (復元直後等) 場合は物理エリアにフォール
 *   バックする。
 */
export function beginPendingLongMove(
  current: PendingLongMove | null,
  inTransit: boolean,
  physicalArea: number,
  toArea: number,
  dangerScores: readonly number[],
): PendingLongMove {
  if (inTransit && current !== null) {
    return { fromArea: current.fromArea, toArea, originDangerous: current.originDangerous }
  }
  return {
    fromArea: physicalArea,
    toArea,
    originDangerous: isDangerous(dangerScores[physicalArea] ?? 0),
  }
}

/**
 * 到達時の評価 (純粋関数)。経路が尽きた時点でプレイヤーが目的地エリアに
 * 居れば evaluateLongMoveBonus の値を、居なければ 0 を返す。
 * 保留状態の破棄そのものは呼び出し側の責務 (評価したら必ず破棄する)。
 */
export function evaluateLongMoveArrival(pending: PendingLongMove, arrivedArea: number): number {
  if (arrivedArea !== pending.toArea) return 0
  return evaluateLongMoveBonus(pending.fromArea, pending.toArea, pending.originDangerous)
}

/**
 * エリア内マイクロ回避: エリア中心付近の候補点のうち、弾道から最も
 * 遠いオフセット (中心からの相対 px) を返す。
 */
export function pickMicroOffset(selectedArea: number, bullets: DangerSource[]): Vec2 {
  const rect = areaRect(selectedArea)
  const center = areaCenter(selectedArea)
  const inset = 40
  let best = { x: 0, y: 0 }
  let bestScore = Number.NEGATIVE_INFINITY
  for (const ox of [-64, -32, 0, 32, 64]) {
    for (const oy of [-52, -26, 0, 26, 52]) {
      const x = clamp(center.x + ox, rect.x + inset, rect.x + rect.width - inset)
      const y = clamp(center.y + oy, rect.y + inset, rect.y + rect.height - inset)
      const clearance = Math.min(trajectoryClearance(x, y, bullets, 0.7), 170)
      const score = clearance - Math.hypot(x - center.x, y - center.y) * 0.18
      if (score > bestScore) {
        bestScore = score
        best = { x: x - center.x, y: y - center.y }
      }
    }
  }
  return best
}
