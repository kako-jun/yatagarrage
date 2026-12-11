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
 * GameScene (玉の生成) と spawnGuard (候補玉の先読み) で共有する。
 * riseDecel はレイアウトに応じた実効減速 (shellRiseDecelForPlayAreaHeight)。
 * 初速と減速を同じ倍率でスケールした場合、導火時間は倍率に依らず不変になる
 */
export const shellBurstDurationMs = (vy0: number, riseDecel: number = SHELL_RISE_DECEL): number =>
  (Math.abs(vy0) / riseDecel) * SHELL_BURST_TIME_RATIO * 1000

/**
 * レイアウトに応じた玉の上昇パラメータの倍率 (純粋関数、#37 レビュー
 * question 対応)。横向きのプレイエリア高さ (560px) を基準 1 とし、
 * プレイエリア高さの比で返す。縦向き (高さ 747px) では約 1.334 になる。
 *
 * 根拠: 開花点の分布は「プレイエリア上部〜中部」という相対的な帯で
 * 決めるべきものであり、絶対座標のままでは縦向きの開花点が
 * y ≈ 356〜504 (相対位置 48〜68%、中段〜下段寄り) に寄ってしまう。
 * 初速と減速を同じ倍率でスケールすると導火時間は不変のまま上昇距離
 * だけが倍率に比例し、開花点の相対位置 (高さ比) がレイアウト間で
 * 揃う (縦向きでは y ≈ 219〜416 = 相対位置 29〜56% で、横向きの
 * y ≈ 169〜317 = 30〜57% とほぼ一致する。docs/game-balance.md 参照)
 */
export const shellScaleForPlayAreaHeight = (playAreaHeight: number): number =>
  playAreaHeight / (PLAY_AREA_BOTTOM - PLAY_AREA_TOP)

/** レイアウトに応じた実効減速 (px/s²)。横向きでは SHELL_RISE_DECEL と一致する */
export const shellRiseDecelForPlayAreaHeight = (playAreaHeight: number): number =>
  SHELL_RISE_DECEL * shellScaleForPlayAreaHeight(playAreaHeight)

/**
 * 開花時の基準角の 1 玉あたりの進み (rad) = 黄金角 π(3 − √5) ≈ 2.39996。
 * 連続する打ち上げで基準角が周期的に同じ向きへ戻らず、満遍なく
 * 散らばるための無理数ステップ (植物の葉序と同じ理由)
 */
export const SHELL_BASE_ANGLE_STEP_RAD = Math.PI * (3 - Math.sqrt(5))

/**
 * 打ち上げ回数インデックス (0 始まり) から開花時の基準角を導く
 * 純粋関数 (#37 レビュー should-1 対応)。
 *
 * 根拠: 基準角は rng から引かず打ち上げ回数から決定的に導く。
 * rng の消費順序・消費数はスポーン再現 (統合テストの逆算) の契約で
 * あるため、ここで新規に消費しない。黄金角ステップにより、玉ごとに
 * スパイラル (#6〜#8) と回転 (#32/#33) の開花向きが毎回変わる
 */
export const shellBaseAngle = (launchIndex: number): number =>
  (launchIndex * SHELL_BASE_ANGLE_STEP_RAD) % (Math.PI * 2)

/**
 * 玉を 1 フレーム進める純粋関数 (GameScene.updateEnemies と同じ規則:
 * 半陰的オイラー = 先に減速を適用してから位置を進める)。
 * elapsedAfterMs は進めた後の絶対時刻で、burstAt との比較で開花判定する。
 *
 * 注意 (現行挙動の固定、#37 レビュー nit-1): deltaMs が残り導火時間を
 * 超える大きなフレーム落ちでは、玉は解析上の開花点で止まらず、その
 * フレームの積分で行き過ぎた位置で開花する (開花位置を burstAt 時点へ
 * 巻き戻す補正はしない)。実プレイのフレーム刻み (〜数十 ms) では
 * 行き過ぎは数 px に収まるため、この単純な規則を維持する
 */
export const advanceShell = (
  shell: Pick<Enemy, 'x' | 'y' | 'vx' | 'vy' | 'riseDecel' | 'burstAt'>,
  elapsedAfterMs: number,
  deltaMs: number,
): { x: number; y: number; vy: number; burst: boolean } => {
  const dt = deltaMs / 1000
  const vy = shell.vy + shell.riseDecel * dt
  return {
    x: shell.x + shell.vx * dt,
    y: shell.y + vy * dt,
    vy,
    burst: elapsedAfterMs >= shell.burstAt,
  }
}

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
  /** 開花時の基準角 (スパイラル用)。打ち上げ時に shellBaseAngle(打ち上げ回数) で決まる */
  spiralAngle: number
  /** 開花時の基準角 (回転用)。打ち上げ時に shellBaseAngle(打ち上げ回数) で決まる */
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
  /**
   * 移動中に危険なエリアの上空に居続けた連続露出の開始時刻 (ms)。
   * 露出が無い場合は null (danger.DangerTracking.transitDangerSince と同じ意味、#43)
   */
  transitDangerSince: number | null
  /** 生存スコアを次に加算する時刻 (ms) */
  nextScoreAt: number
  /** 上部テロップの優先表示 (文言と表示期限 ms)。大きな事象専用 (#45)。表示そのものはシーン側 */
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
  transitDangerSince: null,
  nextScoreAt: 1000,
  newsPriority: null,
})
