import type { SpawnBulletInput } from '../game/patterns/types'

/**
 * 統合テスト用フックの型定義 (Issue #22)。
 *
 * GameScene は happy-dom 環境ではインスタンス化できない (コンストラクタが
 * 実 Canvas を要する AerialBackground を生成するため)、配線の統合テストは
 * 本番ビルドを実ブラウザ (headless Chrome) で動かして行う。その際の
 * 観測・シナリオ駆動の窓口がこのフックで、`?integration-test=1` の
 * クエリパラメータがあるときだけ main.ts が window に生やす。
 * 通常プレイ・通常ビルドの挙動には一切影響しない。
 *
 * ハーネス本体は tools/integration/ (素の Node + CDP、依存追加なし)。
 */

/**
 * 弾注入の指定。patterns 層の SpawnBulletInput そのもの
 * (GameScene は既に patterns 層に依存し、spawnEnemyBullet を
 * PatternContext.spawn へそのまま渡しているため、別型で複製せず
 * エイリアスで一本化する)
 */
export type IntegrationBulletSpec = SpawnBulletInput

/** 1 時点のゲーム状態の観測スナップショット (JSON 化可能な値のみ) */
export type IntegrationSnapshot = {
  /** ゲームが開始され state が存在するか */
  hasState: boolean
  elapsedMs: number
  gameOver: boolean
  playerAlive: boolean
  selectedArea: number
  /** 実在する敵弾の id 一覧 */
  enemyBulletIds: number[]
  enemyCount: number
  /** エリアごとの危険度スコア (GameScene.updateDanger が算出した本物) */
  dangerScores: number[]
  /**
   * 最後に add されてから remove / clear されていないエンティティ id 一覧
   * (TrailLayer.ids)。点が全て減衰しきった後もキーは残る
   */
  trailIds: number[]
  /** 不発フィードバック表示中の弾 id 一覧 (FizzleEffectLayer.activeSeeds) */
  fizzleSeeds: number[]
  /** stepFrames で手動駆動した累計フレーム数 */
  steppedFrames: number
  /** GameScene が現在使っているレイアウト id ('landscape' / 'portrait') (#28) */
  layoutId: string
  /** プレイヤーの論理座標 (state が無い場合は null) (#28) */
  playerX: number | null
  playerY: number | null
  /** 選択エリアへの移動経路のウェイポイント数 (0 = 静止中) (#28) */
  pathLength: number
  /** 経路の最終ウェイポイント = 目的地 (経路が空なら null) (#28) */
  pathDestination: { x: number; y: number } | null
  score: number
  /** 被弾シネマティックのズーム焦点 (シネマティック中でなければ null) (#28 N2) */
  hitCinematicFocus: { x: number; y: number } | null
  /** 被弾ダートの開始位置アンカー (ダート中でなければ null) (#28 N2) */
  hitDartAnchor: { x: number; y: number } | null
  /** 被弾ダート計画の目標 (ダート中でなければ null) (#28 N2) */
  hitDartTarget: { x: number; y: number } | null
  /** 実在する敵弾の id と論理座標の一覧 (#32: 凍結弾の不動・非凍結弾のスローモーション進行の観測用) */
  enemyBulletPositions: { id: number; x: number; y: number }[]
  /** 被弾シネマティックで凍結されている弾の id (シネマティック中でない / 凍結弾なしは null) (#32) */
  hitCinematicFrozenBulletId: number | null
  /** 凍結位相時刻 = 被弾フレームの elapsedMs (シネマティック中でなければ null) (#32) */
  hitCinematicFrozenPhaseMs: number | null
  /** シネマティック開始後の実時間経過 (ms)。スキップ可否・終了境界の観測用 (#32) */
  hitCinematicElapsedRealMs: number | null
  /** 被弾ダート計画の mode ('intercept' / 'clamped' / 'burst'、計画が無ければ null) (#32) */
  hitDartMode: string | null
  /**
   * トランジット露出の開始時刻 (state が無い / 露出が無ければ null) (#43)。
   * initWithState のリセットを直接観測するために公開する (INT-T4)
   */
  transitDangerSince: number | null
  /**
   * エンティティ id ごとのトレイル点数 (TrailLayer の内部 Map の観測)。
   * 凍結弾はシネマティック中に点が増えないことの検証用 (#32)
   */
  trailPointCounts: Record<string, number>
}

/** GameScene 側のフック (シーン内部の観測とシナリオ駆動) */
export type GameSceneTestHook = {
  getSnapshot: () => IntegrationSnapshot
  /**
   * 実 ticker の代わりに固定 deltaMs で update を frames 回進める。
   * 呼び出し前に pauseTicker で実 ticker を止めること (二重に進む)。
   * ゲームルールは本物の update を通る
   */
  stepFrames: (frames: number, deltaMs?: number) => void
  /**
   * 本物のスポーン経路 (spawnEnemyBullet) で弾を 1 発出す。
   * スポーン時ガードに拒否されたら null、通れば弾の id を返す
   */
  injectBullet: (spec: IntegrationBulletSpec) => number | null
  /**
   * シナリオ構築専用: スポーン時ガードを通さず state へ直接弾を置く。
   * 「詰み寸前」のような、ガードがある限り通常プレイでは作れない状態を
   * 組むために使う。検証対象 (セーフティネット・危険度計算) 自体は
   * この後の stepFrames で本物を通る
   */
  injectBulletDirect: (spec: IntegrationBulletSpec) => number
  /** 実在する敵弾を全て取り除く (トレイルも一緒に除去)。シナリオ再構築用 */
  clearEnemyBullets: () => void
  /** 被弾でシナリオが中断しないよう無敵化する (解除も可) */
  setInvincible: (invincible: boolean) => void
  /**
   * 本物の launchShell を 1 回呼ぶ (今すぐ 1 発打ち上げる。#37 で敵が
   * 打ち上げ玉モデルになったため、フック名は互換のため据え置き)。
   * rng の消費数から再抽選回数を逆算できる:
   * 消費数 = 1 (初速 vy0) + 試行回数 (候補 x の抽選) + (打ち上げ成功時 1:
   * patternId)。決定論化は setRngSequence と組み合わせる
   */
  spawnEnemyNow: () => { spawned: boolean; rngCallsUsed: number }
  /**
   * スポーン抽選用の乱数源を、与えた数列を順に返すものへ差し替える。
   * 数列が尽きたら最後の値を繰り返す
   */
  setRngSequence: (values: readonly number[]) => void
  /** フック生成以降の rng 消費累計 (setRngSequence 前の本物 rng も数える) */
  rngCallCount: () => number
  /**
   * 本物の selectArea を呼ぶ (エリア選択 → 経路計画まで本物を通す)。
   * レイアウト切替中に移動中だった場合の経路再計画 (TC-L-32) の
   * シナリオ構築用 (#28)
   */
  selectAreaByIndex: (index: number) => void
  /**
   * 現在の live state オブジェクトそのものを本物の initWithState へ
   * 通し直す (#43、INT-T4 用)。シリアライズ復元された state のように
   * transitDangerSince 等の途中状態を持ち込んだ state に対しても
   * initWithState がリセットを効かせることを守るための駆動で、
   * startGame (新規 state を作る) では再現できない経路を検証する。
   * 手作業のフィールドリセットで代用してはならない
   */
  reinitWithCurrentState: () => void
}

/** window に生える統合テスト用フック全体 (main.ts が組み立てる) */
export type IntegrationTestHook = GameSceneTestHook & {
  version: 1
  currentScene: () => string | null
  /** タイトル画面を経由せずゲームを開始する (initWithState + シーン切替) */
  startGame: () => void
  /** 実 ticker を止める。以後の進行は stepFrames で決定的に進める */
  pauseTicker: () => void
  resumeTicker: () => void
  /**
   * レイアウト切替を駆動する (#28 の TC-L-32〜34 用)。
   * main.ts 側で組み立てる: 本番の applyLayout と同じ順序で
   * アクティブレイアウトの差し替え + 各シーンの setLayout を呼ぶが、
   * applied 状態 (appliedLayout / appliedAvailW/H) は更新しないため
   * 本番と完全には等価ではない (ticker 再開で refreshLayout が戻す)
   */
  setLayoutById: (id: 'landscape' | 'portrait') => void
}

declare global {
  interface Window {
    __yatagarrageTest?: IntegrationTestHook
  }
}
