import { areaFromPoint, areaRect, AREA_COUNT } from './areas'
import { getActiveLayout, type Layout } from './layout'

/**
 * FF14 風 AoE 予告のための危険度算出。
 *
 * 仕様 (notes/dev/yatagarrage.md「スマホ操作の再設計案」):
 * - エリアを危険にするために弾を撃つのではなく「実際に弾が来ているから赤くなる」
 * - 各エリアの弾の位置・数・接近度から危険度を判定し、閾値超えで赤予告
 *
 * スコア内訳 (弾 1 発ごと):
 * - エリア内に実在する弾: +1.0
 * - 0.35 / 0.7 / 1.0 秒後の予測位置がエリア内: +0.55 ずつ (接近度)
 * - エリア境界から 46px 以内に接近した弾: +0.35
 * 敵 (花火) 本体も「これから弾を撃つ源」として弱めに数える (+0.8 / 予測 +0.3)。
 */

export type DangerSource = { x: number; y: number; vx: number; vy: number }

export const DANGER_THRESHOLD = 2.2
export const WARNING_THRESHOLD = DANGER_THRESHOLD * 0.55
/** 赤エリアに居続けたら被弾になるまでの猶予 (ms) */
export const RED_GRACE_MS = 1000

/**
 * 赤エリア猶予の進行度 (経過割合) を返す純粋関数 (#44)。
 * redSince (現在のエポックが始まった時刻) から nowMs までの経過を
 * graceMs で割った値で、[0, 1] にクランプする: 0 = 赤くなった直後、
 * 1 = 猶予を使い切り被弾が確定する瞬間。エポックが無い (redSince が
 * null の) エリアでは 0 を返す。表示専用の計算で、判定には使わない
 */
export function redGraceProgress(
  nowMs: number,
  redSince: number | null,
  graceMs: number = RED_GRACE_MS,
): number {
  if (redSince === null) return 0
  // 猶予が 0 以下ならエポック開始時点で猶予切れとする (NaN も防ぐ)
  if (graceMs <= 0) return nowMs >= redSince ? 1 : 0
  return Math.min(1, Math.max(0, (nowMs - redSince) / graceMs))
}

const PROJECTION_TIMES_S = [0.35, 0.7, 1.0] as const
const PROXIMITY_PX = 46

function distanceToRect(x: number, y: number, index: number, layout: Layout): number {
  const rect = areaRect(index, layout)
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.width))
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

function addSource(
  scores: number[],
  src: DangerSource,
  insideW: number,
  projW: number,
  layout: Layout,
): void {
  const area = layout.playArea
  if (src.x < area.left - 80 || src.x > area.right + 80) return
  if (src.y < area.top - 80 || src.y > area.bottom + 80) return
  const home = areaFromPoint(src.x, src.y, layout)
  scores[home] += insideW
  for (const t of PROJECTION_TIMES_S) {
    const px = src.x + src.vx * t
    const py = src.y + src.vy * t
    if (px < area.left || px > area.right || py < area.top || py > area.bottom) {
      continue
    }
    scores[areaFromPoint(px, py, layout)] += projW
  }
  // 隣接エリアへの接近 (境界付近の弾は両側に弱く効く)
  for (let i = 0; i < AREA_COUNT; i++) {
    if (i === home) continue
    if (distanceToRect(src.x, src.y, i, layout) <= PROXIMITY_PX) {
      scores[i] += 0.35
    }
  }
}

export function computeAreaDanger(
  bullets: DangerSource[],
  enemies: DangerSource[],
  layout: Layout = getActiveLayout(),
): number[] {
  const scores = new Array<number>(AREA_COUNT).fill(0)
  for (const bullet of bullets) addSource(scores, bullet, 1.0, 0.55, layout)
  for (const enemy of enemies) addSource(scores, enemy, 0.8, 0.3, layout)
  return scores
}

export function isDangerous(score: number): boolean {
  return score >= DANGER_THRESHOLD
}

/**
 * 赤エリア滞留の追跡状態 (プレーンなデータのみ)。
 * GameState 側に保持し、毎フレーム updateDangerTracking へ渡す。
 */
export type DangerTracking = {
  /**
   * エリアごとに「現在のエポックが始まった時刻 (ms)」。赤でないエリアは null。
   * エポックは「安全→赤」の遷移で開始する: 一旦安全になったエリアの
   * エポックは破棄され、再び赤くなったら (再赤化) その遷移フレームから
   * 猶予が仕切り直しになる (#27)。赤いまま継続している場合は従来どおり
   * 「エリアが赤くなった時刻」基準を維持する
   */
  redSince: (number | null)[]
  /**
   * プレイヤーが現在「赤エピソード」の中にいるか。
   * エピソード = プレイヤーの居るエリアが赤くなってから安全になるまで。
   * 神回避ボーナスはエピソード終了 (離脱) 時に 1 回だけ付与する。
   */
  redEpisodeActive: boolean
  /** エピソード開始時点のプレイヤーエリア。エピソード外では null */
  redEpisodeStartArea: number | null
  /**
   * エピソード中にプレイヤーがエリアを一度でも移動したか。
   * 神回避ボーナスは「移動による回避」にのみ付与する: 危険度が閾値付近で
   * 揺れてエピソードが自然に終わるだけでは (プレイヤーが動いていなくても)
   * ボーナスが繰り返し付いてしまうため、移動していないエピソードの
   * 終了では escapeCompleted を立てない
   */
  redEpisodeMoved: boolean
  /**
   * 移動中 (トランジット中) に危険なエリアの上空に居続けた連続露出の
   * 開始時刻 (ms)。露出が無い (着座中・安全なエリア上空・無敵中) 場合は
   * null (#43)。連続タップで目的地を変え続け、どのエリアにも落ち着か
   * ないまま危険なエリアの上をウロウロし続ける抜け穴を塞ぐための計測で、
   * 危険なエリアから別の危険なエリアへ直接移ってもリセットされない
   * (赤→赤の徘徊で露出は継続する)。安全なエリアの上空を通るか、着座
   * するか、無敵になるとリセットされる
   */
  transitDangerSince: number | null
}

export type DangerUpdate = DangerTracking & {
  /**
   * プレイヤーが赤エリアに RED_GRACE_MS 滞留し、被弾した。
   * 被弾後も redSince は消さないため、エリアが赤いままなら次のフレーム以降も
   * playerHit は true を返し続ける (仕様)。GameScene 側は被弾で gameOver に
   * なり、以後の update 自体が遮断されるので実害はない
   */
  playerHit: boolean
  /**
   * プレイヤーが被弾せずに赤エピソードを抜けた (神回避ボーナス対象)。
   * ただしエピソード中にエリア移動があった場合のみ true になる
   */
  escapeCompleted: boolean
}

/**
 * 危険度スコアから滞留タイマーと赤エピソードを 1 フレーム進める純粋関数。
 *
 * 被弾モデル (#25): 被弾は「赤テレグラフが確定する瞬間 (赤くなってから
 * RED_GRACE_MS 経過) に、そのセル内にプレイヤーがいたか」だけで決まる。
 * 弾とカラスのスプライトの接触では絶対に被弾しない (この関数が被弾の
 * 唯一の入口で、弾の座標とプレイヤー座標の距離は一切見ない)。
 *
 * - 滞留タイマーのエポックは「安全→赤」の遷移で開始する (#27):
 *   エリアが一旦安全になってから再び赤くなったら (再赤化)、猶予は
 *   その遷移フレームから仕切り直しになる。初回赤化の時計は安全区間を
 *   跨いで生き残らない。赤いまま継続している場合は従来どおり
 *   「エリアが赤くなった時刻」基準を維持する。既に着座しているエリアが
 *   再赤化した場合は、再赤化フレームから猶予が始まる
 * - 移動中 (inTransit = true、エリア間トランジット) は原則として
 *   当たり判定を行わない: 通常の滞留タイマー (redSince) の蓄積・
 *   エピソードの進行は凍結する。経路が赤セルや弾を横切っても通常は被弾せず、
 *   移動中に通過したセルに滞留時間も残らない。ただし凍結中も「安全の観測」だけは
 *   反映する: そのフレームで危険でないエリアの redSince は null に
 *   なり、エポックが破棄される (#27)。そのためトランジット中に
 *   一旦安全化→再赤化したエリアへ着地した場合は、初回赤化の時計は
 *   残っておらず、猶予が着地フレームから full に始まる。危険なままの
 *   エリアのタイムスタンプは凍結したまま保持され、判定はプレイヤーが
 *   目標エリアに落ち着いた (トランジットが終わった) フレームから、
 *   そのエリアに基づいて再開する。再開時点で既に (現在のエポックが
 *   始まってから) RED_GRACE_MS を過ぎているエリアに落ち着いた場合は
 *   そのフレームで被弾しうる (従来の「赤くなった時刻基準」を維持)。
 *   逆にトランジット中に新しく赤くなったエリアは redSince がまだ
 *   null のため、落ち着いたフレームから猶予が始まる
 * - 移動中の例外として「トランジット露出」だけは進む (#43): 移動中で
 *   あっても、自機が今いるエリア (playerArea = カラスの実位置の下の
 *   エリア) が危険で、かつ無敵でない間は、露出の連続時間を
 *   transitDangerSince で数える。露出が RED_GRACE_MS に達したら移動中
 *   でも被弾する。これは連続タップで目的地を変え続け、どのエリアにも
 *   落ち着かないまま危険なエリアの上をウロウロし続けることで無敵化
 *   する抜け穴への対策であり、通常の移動 (数百 ms でエリアを横切る)
 *   では露出が閾値に達しないため従来どおり安全である。露出は危険な
 *   エリアから別の危険なエリアへ直接移っても継続し (赤→赤の徘徊で
 *   リセットされない)、安全なエリアの上空を通る・着座する
 *   (inTransit = false になる)・無敵になるとリセットされる。
 *   露出で被弾したフレームでは transitDangerSince は開始時刻のまま
 *   保持する (着座側の被弾で redSince を消さない規則と揃える。実プレイ
 *   では被弾で gameOver になり以後の update は遮断される)。エピソードは
 *   露出被弾でも凍結したまま変えない (ボーナスも発生しない)
 * - 無敵期間中 (nowMs < invincibleUntilMs) はプレイヤーエリアの滞留
 *   タイマーを進めない。無敵が明けてから RED_GRACE_MS の猶予が始まる
 * - エピソードはプレイヤーエリア単位で見る: 赤エリアから別の赤エリアへ
 *   移ってもエピソードは継続し、安全な状態になって初めて離脱になる。
 *   赤→赤の移動も「移動した事実」としては数える
 * - ボーナス (escapeCompleted) はエピソード中にプレイヤーがエリアを
 *   移動した場合にのみ立つ。動かないまま危険が自然に過ぎた場合は立てない
 * - 被弾したフレームでは離脱にはならない (ボーナスは付与しない)
 */
export function updateDangerTracking(
  prev: DangerTracking,
  scores: number[],
  playerArea: number,
  nowMs: number,
  invincibleUntilMs: number,
  inTransit = false,
): DangerUpdate {
  if (inTransit) {
    // 移動中は原則無敵: 滞留タイマー (全エリア分) と赤エピソードを凍結し、
    // 神回避ボーナスも発生させない (#25)。ただし安全になった
    // エリアのエポックは破棄する (#27): 凍結中に安全を観測したエリアは
    // redSince を null にし、再赤化したら着地フレームから猶予が始まる。
    // 危険なままのエリアのタイムスタンプは凍結したまま保持する。
    // 例外はトランジット露出 (#43): 今いるエリアが危険で無敵でない間は
    // 露出が蓄積し、RED_GRACE_MS に達したら移動中でも被弾する
    const redSince = prev.redSince.slice()
    for (let i = 0; i < AREA_COUNT; i++) {
      if (!isDangerous(scores[i])) redSince[i] = null
    }
    let transitDangerSince: number | null = null
    let playerHit = false
    if (nowMs >= invincibleUntilMs && isDangerous(scores[playerArea])) {
      transitDangerSince = prev.transitDangerSince ?? nowMs
      if (nowMs - transitDangerSince >= RED_GRACE_MS) playerHit = true
    }
    return {
      redSince,
      redEpisodeActive: prev.redEpisodeActive,
      redEpisodeStartArea: prev.redEpisodeStartArea,
      redEpisodeMoved: prev.redEpisodeMoved,
      // 露出中 (今いるエリアが危険で無敵でない) の全フレームで露出開始
      // 時刻を返し、それ以外は null。被弾フレームでも開始時刻は変更せず
      // そのまま保持する (着座側の redSince と同じ扱い)
      transitDangerSince,
      playerHit,
      escapeCompleted: false,
    }
  }
  const redSince = prev.redSince.slice()
  for (let i = 0; i < AREA_COUNT; i++) {
    if (i === playerArea) continue
    if (isDangerous(scores[i])) {
      if (redSince[i] === null) redSince[i] = nowMs
    } else {
      redSince[i] = null
    }
  }

  let redEpisodeActive = prev.redEpisodeActive
  let redEpisodeStartArea = prev.redEpisodeStartArea
  let redEpisodeMoved = prev.redEpisodeMoved
  let playerHit = false
  let escapeCompleted = false

  if (nowMs < invincibleUntilMs) {
    // 無敵中はタイマーを進めず、エピソードも開始しない
    redSince[playerArea] = null
    redEpisodeActive = false
    redEpisodeStartArea = null
    redEpisodeMoved = false
  } else if (isDangerous(scores[playerArea])) {
    if (!redEpisodeActive) {
      // エピソード開始: 開始エリアを記録し、移動フラグを初期化する
      redEpisodeStartArea = playerArea
      redEpisodeMoved = false
    } else if (redEpisodeStartArea === null) {
      redEpisodeStartArea = playerArea
    } else if (playerArea !== redEpisodeStartArea) {
      // 赤→赤を含むエリア移動はボーナス資格として数える
      redEpisodeMoved = true
    }
    if (redSince[playerArea] === null) {
      redSince[playerArea] = nowMs
    }
    // 滞留タイマーの基準は「エリアが赤くなった時刻」であって
    // プレイヤーの入場時刻ではない (仕様として維持する)。
    // notes の仕様文「赤くなったエリアに 1 秒後もいると被弾」に一致する:
    // 赤くなってから 1 秒経ったエリアへ入った場合は入場直後に被弾しうる。
    // エピソードは「赤の中にいる間」全体で見る
    redEpisodeActive = true
    if (nowMs - (redSince[playerArea] as number) >= RED_GRACE_MS) {
      playerHit = true
      redEpisodeActive = false
      redEpisodeStartArea = null
      redEpisodeMoved = false
      // redSince[playerArea] はここでは消さない。被弾後もエリアが赤い間は
      // playerHit が返り続ける (DangerUpdate.playerHit のコメント参照)
    }
  } else {
    // ボーナスはエピソード中にエリア移動した場合のみ (神回避 = 移動による回避)。
    // このフレームで安全なエリアへ移ったこと自体も「移動」として数える
    const movedThisFrame =
      redEpisodeStartArea !== null && playerArea !== redEpisodeStartArea
    if (redEpisodeActive && (redEpisodeMoved || movedThisFrame)) escapeCompleted = true
    redSince[playerArea] = null
    redEpisodeActive = false
    redEpisodeStartArea = null
    redEpisodeMoved = false
  }

  // 着座したフレームではトランジット露出はリセットされる (#43)
  return {
    redSince,
    redEpisodeActive,
    redEpisodeStartArea,
    redEpisodeMoved,
    transitDangerSince: null,
    playerHit,
    escapeCompleted,
  }
}

export function isWarning(score: number): boolean {
  return score >= WARNING_THRESHOLD && score < DANGER_THRESHOLD
}

/**
 * ある点の安全度 = 「今後 horizon 秒の弾道 (直線近似) との最小距離」。
 * 経路選択とエリア内マイクロ回避の両方で使う。
 */
export function trajectoryClearance(x: number, y: number, bullets: DangerSource[], horizonS = 0.8): number {
  let min = Number.POSITIVE_INFINITY
  for (const b of bullets) {
    // 点と弾道線分の距離 (t を [0, horizon] にクランプ)
    const dx = b.vx
    const dy = b.vy
    const lenSq = dx * dx + dy * dy
    let t = 0
    if (lenSq > 0) {
      t = ((x - b.x) * dx + (y - b.y) * dy) / lenSq
      t = Math.max(0, Math.min(horizonS, t))
    }
    const cx = b.x + dx * t
    const cy = b.y + dy * t
    const d = Math.hypot(x - cx, y - cy)
    if (d < min) min = d
  }
  return min
}
