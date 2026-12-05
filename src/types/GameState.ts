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

/** 敵のスポーン Y 座標 (プレイエリア上端の 20px 上、画面外から現れる)。GameScene と spawnGuard で共有する */
export const ENEMY_SPAWN_Y = PLAY_AREA_TOP - 20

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

export type Enemy = Entity & {
  patternId: number
  spawnedAt: number
  shootIntervalMs: number
  nextShootAt: number
  spiralAngle: number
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
  // 仮の値。実際の初回スポーン時刻は GameScene.initWithState が rng で
  // 抽選して上書きする (#33)。スポーン後は「前回スポーン時刻」として使われる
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
