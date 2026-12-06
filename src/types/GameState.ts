import { getActiveLayout, type Layout } from '../game/layout'

/**
 * 横向きレイアウト (layout.ts の LANDSCAPE_LAYOUT) の寸法。
 * #28 でレイアウト概念を導入した後は、プレイエリア幾何の正本は
 * Layout 側にあり、これらの定数は横向きレイアウトの値として
 * LANDSCAPE_LAYOUT と一致する (タイトル等の横向き前提シーンと
 * 後方互換のために残す)。
 */
export const VIEW_WIDTH = 800
export const VIEW_HEIGHT = 600

export const PLAY_AREA_LEFT = 60
export const PLAY_AREA_RIGHT = VIEW_WIDTH
export const PLAY_AREA_TOP = 0
export const PLAY_AREA_BOTTOM = 560

/** 映像エリア (L 字左帯を除いた再生エリア) の左右中心 X */
export const PLAY_AREA_CENTER_X = (PLAY_AREA_LEFT + PLAY_AREA_RIGHT) / 2

/** 二段階弾が後半でプレイヤー狙いに切り替わる時の速度 (px/s)。GameScene と spawnGuard で共有する */
export const TWO_STAGE_AIM_SPEED = 250

/**
 * 打ち上げ玉の発射 Y オフセット (px): 玉はプレイエリア下端の外
 * (bottom + この値) から打ち上がる (#37)。GameScene と spawnGuard で共有する
 */
export const SHELL_LAUNCH_OFFSET_PX = 20

/** 横向きレイアウトでの打ち上げ Y 座標 (プレイエリア下端 + オフセット) */
export const SHELL_LAUNCH_Y = PLAY_AREA_BOTTOM + SHELL_LAUNCH_OFFSET_PX

/** 打ち上げ玉の減速 (px/s²)。上昇中は vy に毎秒この値が加わる (上向きが負) */
export const SHELL_RISE_DECEL = 300

/**
 * 導火時刻の係数: 開花は頂点到達時刻 (|vy0| / 減速) のこの割合の時点で
 * 起きる (#37)。1 未満なので玉はまだ上昇している間に開花する
 */
export const SHELL_BURST_TIME_RATIO = 0.88

/**
 * 初速 vy0 (px/s、上向きが負) から導火時間 (ms) を導く純粋関数。
 * GameScene (玉の生成) と spawnGuard (候補玉の先読み) で共有する
 */
export const shellBurstDurationMs = (vy0: number): number =>
  (Math.abs(vy0) / SHELL_RISE_DECEL) * SHELL_BURST_TIME_RATIO * 1000

export type Vec2 = { x: number; y: number }

export type Entity = {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  alive: boolean
}

export type Bullet = Entity & {
  color: number
  size: number
  spawnedAt: number
  lifespan: number
  flags: BulletFlags
  data: BulletData
}

export type BulletFlags = {
  homing?: boolean
  accelerating?: boolean
  decelerating?: boolean
  wave?: boolean
  converging?: boolean
  diverging?: boolean
  twoStage?: boolean
}

export type BulletData = {
  homingDelay?: number
  wavePhase?: number
  stageSwitchAt?: number
  secondStage?: boolean
}

/**
 * 打ち上げ玉 (#37): プレイエリア下端の外から打ち上がり、減速しながら
 * 上昇して burstAt に 1 回だけ開花 (パターン発射) して消える。
 * 旧「落下しながら撃ち続ける砲台」モデルは廃止した
 */
export type Enemy = Entity & {
  patternId: number
  spawnedAt: number
  /** 開花する絶対時刻 (ms)。この時刻に firePattern を 1 回だけ呼んで玉は消える */
  burstAt: number
  /** 上昇の減速 (px/s²)。毎フレーム vy += riseDecel * dt で適用する */
  riseDecel: number
  /** 開花時の基準角 (スパイラル用)。繰り返し発射では使わない */
  spiralAngle: number
  /** 開花時の基準角 (回転用)。繰り返し発射では使わない */
  rotationAngle: number
}

export type PlayerBullet = Entity & {
  color: number
  size: number
}

export type GameState = {
  score: number
  gameOver: boolean
  elapsedMs: number
  player: {
    x: number
    y: number
    vx: number
    vy: number
    radius: number
    alive: boolean
  }
  bullets: PlayerBullet[]
  enemies: Enemy[]
  enemyBullets: Bullet[]
  lastFiredAt: number
  enemySpawnAt: number
  invincibleUntilMs: number
  // --- 9 エリア仕様の状態 (プレーンなデータのみ。表示物は持たない) ---
  /** 現在選択中のエリア index (0 = 左上, row-major) */
  selectedArea: number
  /** 選択エリアへの自動移動の経路 (ウェイポイント列) */
  path: Vec2[]
  /** エリア内マイクロ回避の目標オフセット (エリア中心からの相対 px) */
  microOffset: Vec2
  /** エリアごとの危険度スコア (danger.computeAreaDanger の結果) */
  dangerScores: number[]
  /** エリアごとに「現在のエポックが始まった時刻 (ms)」。赤でないエリアは null */
  redSince: (number | null)[]
  /** プレイヤーが赤エピソード (赤エリア滞在) の最中か。神回避ボーナスの 1 回性管理 */
  redEpisodeActive: boolean
  /** 赤エピソード開始時点のプレイヤーエリア。エピソード外では null */
  redEpisodeStartArea: number | null
  /** 赤エピソード中にプレイヤーがエリアを移動したか。神回避ボーナスの付与資格 */
  redEpisodeMoved: boolean
  /** 生存スコアを次に加算する時刻 (ms) */
  nextScoreAt: number
  /** 上部ニュースの優先表示 (文言と表示期限 ms)。表示そのものはシーン側 */
  newsPriority: { text: string; until: number } | null
}

export const createInitialGameState = (layout: Layout = getActiveLayout()): GameState => ({
  score: 0,
  gameOver: false,
  elapsedMs: 0,
  player: {
    // ゲーム開始時は中央エリア (index 4) の中心から開始する (#25)。
    // x は映像エリアの左右中心 = 中央エリアの中心 x、y はプレイエリアの
    // 上下中心 = 中央エリアの中心 y (areas.areaCenter(4, layout) と一致する)。
    // レイアウトはアクティブなものに従う (#28): 縦向きでは縦向き幾何の
    // 中央エリア中心になる
    x: layout.playAreaCenterX,
    y: (layout.playArea.top + layout.playArea.bottom) / 2,
    vx: 0,
    vy: 0,
    radius: 12,
    alive: true,
  },
  bullets: [],
  enemies: [],
  enemyBullets: [],
  lastFiredAt: 0,
  // 仮の値。実際の初回打ち上げ時刻は GameScene.initWithState が rng で
  // 抽選して上書きする (#33)。打ち上げ後は「前回打ち上げ時刻」として使われる
  enemySpawnAt: 1500,
  invincibleUntilMs: 2500,
  // 初期位置 (中央エリア) のエリア index。initWithState で現在位置から再計算される
  selectedArea: 4,
  path: [],
  microOffset: { x: 0, y: 0 },
  // エリア数は 3×3 = 9 (areas.AREA_COUNT と一致させる)
  dangerScores: new Array<number>(9).fill(0),
  redSince: new Array<number | null>(9).fill(null),
  redEpisodeActive: false,
  redEpisodeStartArea: null,
  redEpisodeMoved: false,
  nextScoreAt: 1000,
  newsPriority: null,
})
