import {
  Bullet,
  Enemy,
  SHELL_LAUNCH_OFFSET_PX,
  shellBurstDurationMs,
  shellRiseDecelForPlayAreaHeight,
  TWO_STAGE_AIM_SPEED,
} from '../types/GameState'
import { areaFromPoint, areaRect, AREA_COUNT } from './areas'
import { applyBulletBehaviors } from './bulletBehaviors'
import { computeAreaDanger, DANGER_THRESHOLD } from './danger'
import { GravityField } from './GravityField'
import { getActiveLayout, gravityOrbitRadiusScale, type Layout } from './layout'

/**
 * 安全エリア保証 (kako 指示, Issue #16): 少なくとも 1 エリアは常に
 * 安全 (非赤) に残し、全 9 エリア同時危険による「詰み」をなくす。
 *
 * 背景: 危険度は実際の弾から算出される (danger.ts) ため、密度の高い
 * 弾幕が重なると 9 エリア全部が同時に赤くなりうる。シミュレーション
 * 実測でも、通常プレイのスポーンサイクルのままでは開始 7〜9 秒で
 * 全エリア同時危険が頻発した (180 秒で 42〜76 回)。パターン定義だけの
 * 調整では「複数敵 × 異なるパターン」の組合せを防げないため、
 * 保証はスポーン側 + ランタイムのセーフティネットで担保する。
 * 危険度の表示自体は一切細工しない (実在する弾からのみ算出される)。
 *
 * 第 1 層: スポーン時ガード (wouldBlanketAllAreas)
 *   敵弾のスポーン (GameScene.spawnEnemyBullet が唯一の経路で、
 *   scheduleDelay 経由の遅延スポーンもここを通る) のたびに、候補弾を
 *   加えた状態で今後 SPAWN_GUARD_HORIZON_MS の弾道を先読みし
 *   (重力・弾ビヘイビア・玉の上昇と開花まで本物と同じ規則で進める)、
 *   その間に全 9 エリアが同時に危険になる瞬間があるなら、その弾は
 *   スポーンしない。
 *
 * 第 2 層: セーフティネット (planFizzle) — 第 1 層だけでは防げない
 *   ケースのためのランタイム措置。理由は実測に基づく:
 *   - 重力源の近傍を通過する弾はスリングショット的に軌道が敏感で、
 *     0.5 秒を超える先読みでは実軌道と 100px 級にずれることがある
 *   - そのため、既存弾だけで詰みが「確定」してしまう状態が起こり
 *     うる (実測: 違反の 250ms 前にはスポーン拒否では回避不能だった)
 *   そこで GameScene が定期的に短時間 (FIZZLE_HORIZON_MS) の先読みを
 *   行い、詰みが迫っている場合は、最も安全なエリアへ寄与している弾を
 *   「不発」として消す (実在する弾が減るので危険度表示は正直なまま)。
 *   発動は詰みが予測された場合に限られる。さらに短期ネット
 *   (FIZZLE_SHORT_HORIZON_MS、毎フレーム) が、閾値ちょうどで
 *   1 フレームだけ発生する詰みを完成直前に捉える。
 *
 * 第 3 層: 打ち上げ位置の統制 (enemySpawnOk)
 *   玉本体だけの寄与で赤くなるエリアは弾の不発では救えないため、
 *   玉の打ち上げ位置は「玉だけの寄与が上限を超えるエリアが出ない」
 *   位置に限る (玉の上昇は初速と一定減速だけで決まる決定論的な
 *   軌道だが、予測は 50ms 刻みの半陰的オイラーによる近似であり、
 *   実機の可変フレーム刻みとの軌道差が開花時点で数 px 〜約 10px
 *   出る。ずれは上限側の安全マージン (ENEMY_ONLY_DANGER_LIMIT の
 *   0.35) と第 1・第 2 層が吸収する設計で、予測自体は「正確」では
 *   ない。詳細は enemySpawnOk の doc を参照)。
 *
 * 先読みの共通の前提:
 * - プレイヤーは現在位置に静止していると仮定する (ホーミング弾・
 *   二段階弾の狙いは現在位置固定で予測する)。ガードはスポーンの
 *   たびに再評価されるため、ずれが蓄積する前に再判定がかかる
 * - 先読み期間中に新規に打ち上がる玉本体は数えない (玉が開花して
 *   出す弾は全て改めてガードを通る)。玉本体の
 *   危険度寄与は最大でも 1 体 1.7 程度で、単独ではエリアを赤くできない
 * - 重力場はスクラッチ用の GravityField を nowMs まで進めて同期する
 *   (角度は経過時間に線形なので 1 回の update で一致する)
 * - 刻みは 60fps の 1 フレームに合わせる。bulletBehaviors の旋回が
 *   「1 呼び出しあたり」の角度で設計されているため、刻みが違うと
 *   予測軌道が実軌道からずれる (50ms 刻みでは旋回が 1/3 になった)
 */

/** スポーン時ガードが先読みする時間幅 (ms)。弾の寿命 (6000ms) の半分程度まで見て、遅れて効いてくる弾幕の重なりを拾う */
export const SPAWN_GUARD_HORIZON_MS = 3000
/** 先読みの刻み (ms) = 60fps の 1 フレーム (理由はモジュール冒頭の注記) */
export const SPAWN_GUARD_STEP_MS = 1000 / 60
/**
 * スポーン時ガードの安全マージン。先読みは実軌道と完全には一致
 * しない (エリア境界付近の投影ポイントの出入りや、チェック位相の
 * ずれ、重力スリングショットによる軌道の敏感さで、1 エリアあたり
 * 1.1 程度ずれる — 実測)。そのためガード側では危険判定の閾値を
 * この分だけ下げて判定する。1.65 = 危険度の投影 3 ステップ分
 * (danger.ts の projW 0.55 × 3)。マージン 1.1 ではシミュレーション
 * で全エリア同時危険が残ったため、この値に引き上げた (実測で選定)
 */
export const SPAWN_GUARD_MARGIN = 1.65

/** セーフティネットが先読みする時間幅 (ms)。短いほど予測が正確で、この範囲なら重力のカオス的ずれも小さい */
export const FIZZLE_HORIZON_MS = 1200
/** セーフティネットの判定間隔 (ms)。GameScene 側の呼び出し間隔 */
export const FIZZLE_CHECK_INTERVAL_MS = 50
/**
 * 短期セーフティネットの先読み時間幅 (ms)。GameScene はこちらを
 * 毎フレーム実行する。数フレーム先なら重力のカオス的ずれがほぼ
 * 効かないため、閾値ちょうどで 1 フレームだけ発生する詰みの
 * フリッカーを、完成する直前のフレームで捉えて防ぐ
 */
export const FIZZLE_SHORT_HORIZON_MS = 50
/** セーフティネットが除去→再先読みを繰り返す最大回数 */
export const FIZZLE_MAX_ROUNDS = 4
/**
 * セーフティネットの発動マージン。先読みと実軌道のずれ (境界上の
 * 投影 2 件分) を見込んで、詰みが完全に確定する前に発動する。
 * 救済エリアの選定と「敵だけで赤いか」の判定は実閾値で行う
 */
export const FIZZLE_MARGIN = 1.65

/**
 * 玉本体だけの危険度寄与の上限。玉本体はスポーン時ガードでも
 * セーフティネット (弾の不発化) でも制御できないため、玉の打ち上げ
 * 位置の段階で「玉だけでエリアが赤くなる (2 玉の寄与が重なる)」
 * 事態を防ぐ。玉の軌道自体は初速と一定減速だけで決まるが、この
 * チェックのシミュレーションは 50ms 刻みの半陰的オイラーによる
 * 近似であり、実機の可変フレーム刻みで進む実軌道とは開花時点で
 * 数 px 〜約 10px ずれる (enemySpawnOk の doc 参照)。そのため
 * 上限 = 危険閾値 − 接近 1 件分 (0.35) とし、この 0.35 の余裕と
 * エリア単位 (1 セル約 187〜249px) の判定粒度でずれを吸収する。
 * 単独の玉の最大寄与は 1.7 (内部 0.8 + 投影 0.3×3) なので単独では
 * 必ず打ち上げでき、2 玉の寄与が重なる場合だけを弾く。弾の寄与が
 * 少し乗っても赤くならない余裕も残す
 */
export const ENEMY_ONLY_DANGER_LIMIT = DANGER_THRESHOLD - 0.35
/** 打ち上げ位置の再抽選回数 (GameScene.launchShell が使う) */
export const ENEMY_SPAWN_MAX_ATTEMPTS = 8
/** enemySpawnOk のシミュレーション刻み (ms)。玉の軌道は滑らかな等加速度運動なので、スポーン時ガードのような細かい刻みは不要。その代わり半陰的オイラーの離散化誤差 (開花時点で数 px 〜約 10px) を受け入れる前提の刻みであり、誤差は上限側のマージンが吸収する */
export const ENEMY_SPAWN_CHECK_STEP_MS = 50
/**
 * enemySpawnOk の先読み上限 (ms)。玉は導火時間 (初速の最大値でも
 * 500 / 300 × 0.88 ≈ 1.47 秒) で全て開花して消えるため、実際は
 * その時点でループが早期終了する。これは全玉が消えるまでの
 * 安全弁としての上限
 */
export const ENEMY_SPAWN_HORIZON_MS = 8200

type SimEnemy = {
  x: number
  y: number
  vx: number
  vy: number
  riseDecel: number
  burstAt: number
}

type SimState = {
  bullets: Bullet[]
  enemies: SimEnemy[]
  gravity: GravityField
}

/** 先読み用の状態コピーを作る。引数のオブジェクトは変更しない */
function createSimulation(
  bullets: readonly Bullet[],
  enemies: readonly Enemy[],
  nowMs: number,
  layout: Layout,
): SimState {
  // 重力源の公転中心・半径スケールは GameScene 側の GravityField と
  // 一致させる (引数で受け取ったレイアウトから導く。#28 / Q1)
  const gravity = new GravityField({
    showMarkers: false,
    center: layout.viewCenter,
    radiusScale: gravityOrbitRadiusScale(layout),
  })
  if (nowMs > 0) gravity.update(nowMs)
  return {
    bullets: bullets.map(b => ({ ...b, data: { ...b.data } })),
    enemies: enemies.map(e => ({
      x: e.x,
      y: e.y,
      vx: e.vx,
      vy: e.vy,
      riseDecel: e.riseDecel,
      burstAt: e.burstAt,
    })),
    gravity,
  }
}

/** 先読みを 1 フレーム進める (GameScene.updateEnemyBullets と同じ規則) */
function stepSimulation(
  sim: SimState,
  player: { x: number; y: number },
  t: number,
  layout: Layout,
): void {
  const area = layout.playArea
  const dt = SPAWN_GUARD_STEP_MS / 1000
  sim.gravity.update(SPAWN_GUARD_STEP_MS)
  // 玉は GameScene.updateEnemies と同じ規則で進める: 減速を適用して
  // 上昇し、導火時刻 (burstAt) に達したら開花して消える
  sim.enemies = sim.enemies.filter(e => {
    e.vy += e.riseDecel * dt
    e.x += e.vx * dt
    e.y += e.vy * dt
    return t < e.burstAt
  })
  sim.bullets = sim.bullets.filter(b => {
    sim.gravity.applyTo(b, SPAWN_GUARD_STEP_MS)
    applyBulletBehaviors(b, {
      nowMs: t,
      dtMs: SPAWN_GUARD_STEP_MS,
      homingTarget: player,
      convergePoint: { x: layout.viewCenter.x, y: layout.viewCenter.y },
      twoStageBehavior: 'aim',
      twoStageTarget: { x: player.x, y: player.y, speed: TWO_STAGE_AIM_SPEED },
    })
    b.x += b.vx * dt
    b.y += b.vy * dt
    const age = t - b.spawnedAt
    return !(
      age > b.lifespan ||
      b.x < area.left - 60 ||
      b.x > area.right + 60 ||
      b.y < area.top - 60 ||
      b.y > area.bottom + 60
    )
  })
}

function distanceToRect(x: number, y: number, index: number, layout: Layout): number {
  const rect = areaRect(index, layout)
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.width))
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

/**
 * 弾 1 発がエリア index へ寄与しているかを判定する
 * (セーフティネットの対象選定用)。danger.ts のスコア内訳とは
 * 細部が異なる (プレイエリア ±80px 外の弾の無視や、接近 +0.35 を
 * home 以外のエリアに限る扱いはこちらには無い) が、寄与の有無の
 * 判定としては等価になる。danger.ts 側の定数・規則が変わったら
 * こちらも追随が必要
 */
function contributesToArea(bullet: Bullet, index: number, layout: Layout): boolean {
  const area = layout.playArea
  if (areaFromPoint(bullet.x, bullet.y, layout) === index) return true
  for (const t of [0.35, 0.7, 1.0]) {
    const px = bullet.x + bullet.vx * t
    const py = bullet.y + bullet.vy * t
    if (px < area.left || px > area.right || py < area.top || py > area.bottom) {
      continue
    }
    if (areaFromPoint(px, py, layout) === index) return true
  }
  return distanceToRect(bullet.x, bullet.y, index, layout) <= 46
}

/**
 * 安全エリア保証の判定群 (#28 S2 でレイアウトを明示化)。
 *
 * 幾何は全メソッドとも Layout を引数で受け取る (省略時はアクティブな
 * レイアウト = areas / danger と同じ流儀)。かつては内部で
 * getActiveLayout() を直接参照していたため、テストがグローバルな
 * アクティブレイアウトの差し替え・復元に依存していたが、呼び出し側
 * (GameScene) が自シーンのレイアウトを明示的に渡す形に統一した。
 */
export class SpawnGuard {
  /**
   * 打ち上げ位置の可否: 候補位置 (x, 初速 candidateVy) に玉を打ち
   * 上げると、その玉が開花するまでの間に「玉本体だけの危険度寄与」が
   * ENEMY_ONLY_DANGER_LIMIT 以上になるエリアが出るかを、既存の玉の
   * 上昇・開花と合わせてシミュレーションする。true = 打ち上げてよい。
   *
   * 予測の精度について (近似であり「正確」ではない): 玉の軌道自体は
   * 初速と一定減速だけで決まる決定論的なものだが、このシミュレー
   * ションは ENEMY_SPAWN_CHECK_STEP_MS (50ms) 刻みの半陰的オイラーで
   * 進める一方、実機は ticker の可変フレーム刻み (60fps なら約
   * 16.7ms、120Hz では約 8.3ms) で進む。半陰的オイラーの位置誤差は
   * おおよそ (減速/2) × 刻み × 経過時間 で、50ms 刻みと実機刻みの
   * 差により開花時点 (約 1.2〜1.5 秒後) で数 px 〜約 10px の軌道差が
   * 出る。このずれは、(a) 上限 ENEMY_ONLY_DANGER_LIMIT が危険閾値
   * から 0.35 (接近 1 件分) 下げてあること、(b) 危険度判定がエリア
   * 単位 (1 セル約 187〜249px) で 10px 級のずれでは所属エリアが
   * 境界付近でしか変わらないこと、(c) 万一玉の寄与でエリアが赤く
   * なっても被弾には RED_GRACE_MS の滞留が必要で、その間に第 1・
   * 第 2 層 (スポーン時ガード / セーフティネット) が弾側を制御
   * できること、の 3 点で吸収する設計とする。
   *
   * 候補の減速・導火時間は実物と同じ規則 (レイアウトのプレイエリア
   * 高さから導く実効減速 shellRiseDecelForPlayAreaHeight /
   * shellBurstDurationMs) から導く。
   *
   * nowMs は必須引数: 既存の玉の burstAt (絶対時刻) と候補の導火
   * 時刻を同じ時計で比べるための現在時刻。デフォルト 0 のままだと
   * 実時刻とずれた時計で開花タイミングを誤判定する (過去に DT-1 で
   * 特性化した罠) ため、呼び出し側に明示させる (#37 レビュー should-4)
   */
  enemySpawnOk(
    candidateX: number,
    candidateVy: number,
    enemies: readonly Enemy[],
    nowMs: number,
    layout: Layout = getActiveLayout(),
  ): boolean {
    const candidateRiseDecel = shellRiseDecelForPlayAreaHeight(
      layout.playArea.bottom - layout.playArea.top,
    )
    const simEnemies: SimEnemy[] = enemies.map(e => ({
      x: e.x,
      y: e.y,
      vx: e.vx,
      vy: e.vy,
      riseDecel: e.riseDecel,
      burstAt: e.burstAt,
    }))
    simEnemies.push({
      x: candidateX,
      y: layout.playArea.bottom + SHELL_LAUNCH_OFFSET_PX,
      vx: 0,
      vy: candidateVy,
      riseDecel: candidateRiseDecel,
      burstAt: nowMs + shellBurstDurationMs(candidateVy, candidateRiseDecel),
    })
    const stepMs = ENEMY_SPAWN_CHECK_STEP_MS
    const dt = stepMs / 1000
    // 全ての玉が開花して消えるまで
    for (let t = 0; t <= ENEMY_SPAWN_HORIZON_MS; t += stepMs) {
      const scores = computeAreaDanger([], simEnemies, layout)
      if (scores.some(score => score >= ENEMY_ONLY_DANGER_LIMIT)) return false
      for (const e of simEnemies) {
        e.vy += e.riseDecel * dt
        e.x += e.vx * dt
        e.y += e.vy * dt
      }
      // 開花した玉を取り除く (全て消えたら終了)
      for (let i = simEnemies.length - 1; i >= 0; i--) {
        if (nowMs + t + stepMs >= simEnemies[i].burstAt) simEnemies.splice(i, 1)
      }
      if (simEnemies.length === 0) break
    }
    return true
  }


  /**
   * 候補弾をスポーンすると、先読み期間内に全 9 エリア同時危険
   * (マージン込み判定) が発生するか。true ならスポーンすべきでない。
   * candidate / bullets / enemies は変更しない。
   */
  wouldBlanketAllAreas(
    candidate: Bullet,
    bullets: readonly Bullet[],
    enemies: readonly Enemy[],
    player: { x: number; y: number },
    nowMs: number,
    layout: Layout = getActiveLayout(),
  ): boolean {
    const sim = createSimulation(bullets, enemies, nowMs, layout)
    sim.bullets.push({ ...candidate, data: { ...candidate.data } })
    const limit = DANGER_THRESHOLD - SPAWN_GUARD_MARGIN
    const blanketed = (): boolean =>
      computeAreaDanger(sim.bullets, sim.enemies, layout).every(score => score >= limit)
    if (blanketed()) return true
    const stepCount = Math.floor(SPAWN_GUARD_HORIZON_MS / SPAWN_GUARD_STEP_MS)
    for (let step = 1; step <= stepCount; step++) {
      stepSimulation(sim, player, nowMs + step * SPAWN_GUARD_STEP_MS, layout)
      if (blanketed()) return true
    }
    return false
  }

  /**
   * セーフティネット: 現状の弾のまま進むと FIZZLE_HORIZON_MS 以内に
   * 全 9 エリア同時危険になる場合、それを防ぐために不発として消す
   * 弾の id 集合を返す。詰みが予測されなければ null。
   * bullets / enemies は変更しない。
   *
   * 救うエリアの選び方: 詰みが確定するステップで最も安全なエリアを
   * 候補にするが、敵本体だけの寄与ですでに赤いエリアは弾を消しても
   * 救えないため、「敵だけでは赤くならないエリア」の中で最も安全な
   * エリアを選ぶ。除去を決めたら、その弾を取り除いた状態で再度
   * 先読みし直し、別の詰みが残っていれば追加で除去する (最大
   * FIZZLE_MAX_ROUNDS 回)。これで先読み期間いっぱいまで詰みが
   * 起きないことを確認してから返す
   */
  planFizzle(
    bullets: readonly Bullet[],
    enemies: readonly Enemy[],
    player: { x: number; y: number },
    nowMs: number,
    horizonMs: number = FIZZLE_HORIZON_MS,
    layout: Layout = getActiveLayout(),
  ): Set<number> | null {
    const removed = new Set<number>()
    for (let round = 0; round < FIZZLE_MAX_ROUNDS; round++) {
      const remaining = bullets.filter(b => !removed.has(b.id))
      const sim = createSimulation(remaining, enemies, nowMs, layout)
      const stepCount = Math.floor(horizonMs / SPAWN_GUARD_STEP_MS)
      let roundIds: Set<number> | null = null
      for (let step = 1; step <= stepCount; step++) {
        stepSimulation(sim, player, nowMs + step * SPAWN_GUARD_STEP_MS, layout)
        const scores = computeAreaDanger(sim.bullets, sim.enemies, layout)
        if (!scores.every(score => score >= DANGER_THRESHOLD - FIZZLE_MARGIN)) continue
        // 敵本体だけの寄与 (弾を全部消しても残るスコア)
        const enemyOnly = computeAreaDanger([], sim.enemies, layout)
        // 救済可能なエリア (敵だけでは赤くならない) をスコアの低い
        // 順に最大 2 つ救う。1 つだけだと、先読みと実軌道のずれで
        // 片方のエリアが予測より早く赤くなるケース (閾値ちょうどの
        // 1 ティックのフリッカー) を防ぎきれないため
        const savable = [...Array(AREA_COUNT).keys()]
          .filter(i => enemyOnly[i] < DANGER_THRESHOLD)
          .sort((a, b) => scores[a] - scores[b])
          .slice(0, 2)
        if (savable.length === 0) return removed.size > 0 ? removed : null
        roundIds = new Set<number>()
        for (const b of sim.bullets) {
          if (savable.some(i => contributesToArea(b, i, layout))) roundIds.add(b.id)
        }
        break
      }
      if (roundIds === null) {
        // 先読み期間内に詰みはもう起きない
        return removed.size > 0 ? removed : null
      }
      if (roundIds.size === 0) return removed.size > 0 ? removed : null
      for (const id of roundIds) removed.add(id)
    }
    return removed.size > 0 ? removed : null
  }
}
