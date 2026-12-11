import { Container, Graphics, Text, Ticker} from 'pixi.js'
import { COLORS} from '../constants/colors'
import { AerialBackground} from '../game/AerialBackground'
import {
AREA_COUNT,
areaCenter,
areaFromPoint,
areaHeight,
areaIndexFromKeyCode,
areaNumber,
areaRect,
areaWidth,
remapPointAcrossLayouts,
} from '../game/areas'
import {
beginPendingLongMove,
effectiveTransitOffset,
evaluateLongMoveArrival,
hoverSwayOffset,
pickMicroOffset,
pickTransitOffset,
planPath,
transitWeaveOffset,
type PendingLongMove,
} from '../game/areaControl'
import { applyBulletBehaviors} from '../game/bulletBehaviors'
import { clamp} from '../game/collision'
import {
computeAreaDanger,
isDangerous,
isWarning,
redGraceProgress,
updateDangerTracking,
} from '../game/danger'
import { GravityField} from '../game/GravityField'
import {
hitDartPosition,
planHitDart,
remapHitPresentationAcrossLayouts,
type HitDartPlan,
advanceHitCinematic,
cinematicGameDeltaMs,
hitCinematicCamera,
hitCinematicCanSkip,
hitCinematicFrozenBulletId,
isFrozenBullet,
isPlayerFrozen,
survivalScoreAccrues,
HIT_CINEMATIC_DURATION_MS,
} from '../game/hitPresentation'
import { playHitSound } from '../game/hitSound'
import {
getActiveLayout,
gravityOrbitRadiusScale,
layoutViewWindow,
setActiveLayout,
type Layout,
} from '../game/layout'
import { bulletHitboxRadius, drawFireworkBullet } from '../game/bulletVisual'
import { Input} from '../game/Input'
import { measureWhiteInkBoundsX, measureWhiteInkCenterOffset } from '../game/inkMeasure'
import { captionBandRect, CAPTION_BAND_HEIGHT_PX } from '../game/newsCaption'
import {
  buildTickerSetText,
  CAPTION_FONT_FAMILY,
  captionFontSizePx,
  CAPTION_LINES,
  pushTickerEvent,
  routeDisplayEvent,
  TELOP_FONT_FAMILY,
  tickerPhaseAfterRebuild,
  type DisplayEvent,
} from '../game/displayRouting'
import {
ENEMY_SPAWN_MAX_ATTEMPTS,
FIZZLE_CHECK_INTERVAL_MS,
FIZZLE_HORIZON_MS,
FIZZLE_SHORT_HORIZON_MS,
SpawnGuard,
} from '../game/spawnGuard'
import { PixelFireworkLayer, type PixelRenderer } from '../game/PixelFireworkLayer'
import { TrailLayer} from '../game/Trail'
import { FizzleEffectLayer } from '../game/fizzleEffect'
import { firePattern, PATTERN_COUNT} from '../game/patterns'
import type { GameSceneTestHook, IntegrationBulletSpec} from '../testing/integrationTestHook'
import {
advanceShell,
Bullet,
Enemy,
GameState,
SHELL_LAUNCH_OFFSET_PX,
shellBaseAngle,
shellBurstDurationMs,
shellRiseDecelForPlayAreaHeight,
shellScaleForPlayAreaHeight,
TWO_STAGE_AIM_SPEED,
type Vec2,
} from '../types/GameState'

/** 打ち上げ間隔 (ms)。玉はこの間隔で 1 発ずつ打ち上がる (#37) */
const ENEMY_SPAWN_INTERVAL_MS = 1000
/**
 * 初回打ち上げ時刻のランダム範囲 (ms、ゲーム開始からの絶対時刻。#33)。
 * 開幕の時間軸が毎回固定だった問題への仕様変更で、出現位置・パターンと
 * 同様に初回打ち上げ時刻も毎回変わるようにする。2 発目以降の打ち上げ
 * 間隔は従来通り ENEMY_SPAWN_INTERVAL_MS で変わらない。
 * #37 で敵モデルが打ち上げ玉に変わったが、この窓の趣旨 (初回登場
 * 時刻 2000〜3000ms) は「初回打ち上げ時刻」としてそのまま維持する
 */
export const FIRST_ENEMY_SPAWN_TIME_MIN_MS = 2000
export const FIRST_ENEMY_SPAWN_TIME_MAX_MS = 3000
/**
 * 打ち上げ玉の初速の大きさの範囲 (px/s、#37)。実際の vy はこの値の
 * 負数 (上向き)。減速 SHELL_RISE_DECEL = 300 px/s²・導火係数 0.88 と
 * 合わせると、導火時間は約 1173〜1467ms、開花点は横向きで
 * y ≈ 169〜317 (打ち上げ Y = 580 基準) に分布する
 * (docs/game-balance.md の打ち上げ玉節に幾何の検証を記載)。
 * これらは横向き (プレイエリア高さ 560px) 基準の値で、実際の
 * 初速・減速は launchShell がレイアウトのプレイエリア高さ比
 * (shellScaleForPlayAreaHeight) でスケールする。初速と減速を同じ
 * 倍率で動かすため導火時間はレイアウトに依らず不変で、開花点の
 * 相対位置 (高さ比) が両レイアウトで揃う (#37 レビュー question)
 */
const SHELL_VY0_SPEED_MIN = 400
const SHELL_VY0_SPEED_MAX = 500
const BULLET_DEFAULT_LIFESPAN_MS = 6000
const BULLET_DEFAULT_RADIUS = 4
const ENEMY_RADIUS = 15

/** カラスの自動移動速度 (px/s)。エリア間を素早くホップする */
const CROW_MOVE_SPEED = 560
/** エリア内マイクロ回避の移動速度 (px/s) */
const CROW_MICRO_SPEED = 320
const MICRO_SAMPLE_INTERVAL_MS = 120
/** 移動中マイクロ回避 (追跡点の横オフセット) の再サンプル間隔 (ms) */
const TRANSIT_SAMPLE_INTERVAL_MS = 120
// ウェイポイント間近でオフセットを切る距離 (72px) の判定は
// areaControl.effectiveTransitOffset (純粋関数) に寄せた
/** エリア選択フィードバック (選択エリアの枠フラッシュ) の表示時間 (ms) */
const SELECTION_FLASH_MS = 500
const SCORE_PER_SECOND = 10
const ESCAPE_BONUS = 50

/**
 * 3 表示の役割分担は #45 で整理し、定義データと振り分けは
 * src/game/displayRouting.ts に集約した:
 * 上部テロップ = 大きな事象専用 / 下部字幕 = 実況の言葉中心 /
 * L 字下端ティッカー = 回数の多いテンプレ的事象を事実として流す。
 */
const CAPTION_CYCLE_MS = 7000
const CAPTION_VISIBLE_MS = 5600

/** ティッカー速度 (px/s)。実放送の読み取り速度 (毎秒 全角4字程度) に合わせた値 */
const TICKER_SPEED_PX = 72

/** 右上 LIVE バッジの寸法と余白 (px)。可視領域の右端からこの余白で置く */
const LIVE_BADGE_WIDTH = 166
const LIVE_BADGE_HEIGHT = 26
const LIVE_BADGE_TOP = 10
const LIVE_BADGE_RIGHT_MARGIN = 10

/**
 * ニュース枠・テロップの書体: 実在の放送テロップに倣う角ゴシック系
 * (displayRouting.TELOP_FONT_FAMILY)。字幕は別系統の丸ゴシック
 * (CAPTION_FONT_FAMILY) にして見た目でも役割を分ける (#45)。
 * 文字サイズは画面高 600 に対する比率で設計した (実在の放送テロップの
 * 実測比率に基づく):
 * 上部テロップ 24px (4.0%) / 字幕 最大 26px (4.3%、#45 で NHK 字幕に
 * 寄せて拡大。実効サイズはレイアウトごとに displayRouting の
 * captionFontSizePx がビューに収まる大きさへ落とす) /
 * ティッカー 17px (2.8%) / L 字側帯 13〜16px (2.2〜2.7%)。
 */
const NEWS_FONT_FAMILY = TELOP_FONT_FAMILY

type ScheduledCallback = { fireAt: number; fn: () => void}

export class GameScene extends Container {
onGameOver: ((score: number) => void) | null = null

private state: GameState | null = null
private input: Input
private gravity: GravityField
private spawnGuard = new SpawnGuard()
private background = new AerialBackground(getActiveLayout())
/** このシーンが現在従っているレイアウト (#28)。幾何は全てここから導く */
private layout: Layout = getActiveLayout()
/** カメラ演出用レイヤー: 背景とプレイ層を包み、シネマティックのズームはここへ適用する (UI 層は包まない) */
private worldLayer = new Container()
private playLayer = new Container()
private gridGraphics = new Graphics()
/** プレイヤー (id 0) のトレイルは分離し、ドット化せず鮮明に保つ (#32) */
private trailLayer = new TrailLayer(0)
private fizzleLayer = new FizzleEffectLayer()
/**
 * 花火・弾のドット化レイヤー (#32)。トレイル (敵・敵弾)・花火 Graphics・
 * fizzle を content に集め、低解像度 RT 経由で背景と同じ粒度に揃える
 */
private pixelLayer = new PixelFireworkLayer(getActiveLayout())
/** 花火の殻と敵弾専用 Graphics (ドット化レイヤー内) */
private fireworkGraphics = new Graphics()
/** カラス専用 Graphics (ドット化対象外。鮮明なまま最前面に描く) */
private crowGraphics = new Graphics()
private uiLayer = new Container()
private scoreText!: Text
private areaText!: Text
private newsLineTexts: Text[] = []
private newsInkOffsetCache = new Map<string, number>()
private newsAppliedOffsets: number[] = []
private captionBand!: Graphics
private captionText!: Text
private liveBadge!: Graphics
private liveBadgeText!: Text
private tickerText!: Text
private tickerCopyWidth = 0
/**
 * ティッカーのスクロール位相 (px、#45 レビュー対応)。オフセットは
 * (位相 + 経過時刻 * 速度) % 1 セット幅 で決め、文字列を組み直す
 * たびに displayRouting.tickerPhaseAfterRebuild で位相を付け替えて
 * 組み直しの瞬間のオフセットを保つ (refreshTickerText 参照)
 */
private tickerPhasePx = 0
/**
 * ティッカーへ流す直近の事象項目 (#45)。表示専用のシーン側状態で、
 * initWithState で空に戻す。項目の保持規則は displayRouting 側の
 * 純粋関数 (pushTickerEvent / buildTickerSetText) が担う
 */
private tickerEventItems: string[] = []
/** 選択フィードバック: フラッシュ中のエリア index と表示期限 (ms) */
private selectionFlashArea = -1
private selectionFlashUntil = 0
/** 移動中マイクロ回避の横オフセット (現在位置からの相対 px) */
private transitOffset = { x: 0, y: 0 }
private transitSampleAt = 0
/** 被弾演出ダート (#25 ポイント6): 現在の計画と開始位置アンカー */
private hitDartPlan: HitDartPlan | null = null
private hitDartAnchor: Vec2 | null = null
/**
 * 被弾シネマティック (#25 ポイント6拡張): 開始後の実時間経過と接触点。
 * #32 で凍結情報を追加: frozenBulletId は「当てた弾」(経路ごとの定義は
 * hitPresentation.hitCinematicFrozenBulletId)、frozenPhaseMs は被弾
 * フレームの state.elapsedMs で、カラスと凍結弾の描画位相をこの時刻で
 * 固定する。どちらも座標スナップショットではない (id と時刻スカラー)
 * ため、レイアウト切替 (#28) でも再配置は不要
 */
private hitCinematic: {
elapsedRealMs: number
focus: Vec2
skipRequested: boolean
frozenBulletId: number | null
frozenPhaseMs: number
} | null = null
/** 長距離移動ボーナス (#25 ポイント7): 選択時に記録し、到達時に評価する */
private pendingLongMove: PendingLongMove | null = null
private nextEntityId = 1
/**
 * 打ち上げ成功回数の通算インデックス (0 始まり、#37 レビュー should-1)。
 * 開花時の基準角 (shellBaseAngle) の決定にだけ使う。rng は消費しない
 */
private launchCount = 0
private scheduled: ScheduledCallback[] = []
/** スポーン抽選用の乱数源。テスト等で決定論化できるよう注入可能にする */
private rng: () => number

// 9 エリア仕様の状態 (選択エリア・経路・危険度など) は GameState 側に集約した
// (notes「スマホ操作の再設計案」)。ここに残るのは表示に結びついた状態だけ
private microSampleAt = 0
/** セーフティネット (spawnGuard.planFizzle) の次回判定時刻 */
private nextFizzleCheckAt = 0
/**
 * UI の中心 x (上部スーパー・字幕のセンタリング目標)。
 * L 字左帯を除いた映像エリアの左右中心 = アクティブなレイアウトの
 * playAreaCenterX (#28)。レイアウト切替時に setLayout で引き直す
 */
private uiCenterX = getActiveLayout().playAreaCenterX
/** UI 層での可視領域の右端 x = アクティブなレイアウトのビュー幅 (LIVE バッジ配置用) */
private uiVisibleRightX = getActiveLayout().viewWidth
/** ティッカー表示領域の左端 x (下帯の「速報」ブロック幅 + 余白。buildUI でレイアウトから決める) */
private tickerLeft = 120
private newsShown = ''
private captionShown = ''
private captionVisible = false

constructor(rng: () => number = Math.random) {
super()
this.rng = rng
this.input = new Input()
// 重力源のたま（オーブ）はデバッグ／弾幕実験モード専用の表示。
// 通常ゲームでは出さない（重力の効果自体はそのまま効く）。
// 公転中心はアクティブなレイアウトのビュー中心、公転半径スケールは
// プレイエリア幅の比率 (spawnGuard の先読みと一致させる。#28 Q1)
this.gravity = new GravityField({
showMarkers: false,
center: this.layout.viewCenter,
radiusScale: gravityOrbitRadiusScale(this.layout),
})

this.addChild(this.worldLayer)
this.worldLayer.addChild(this.background.container)
this.worldLayer.addChild(this.playLayer)
this.playLayer.addChild(this.gridGraphics)
// ドット化レイヤー (#32): 中身 (敵・敵弾トレイル + 花火 + fizzle) は
// pixelLayer.content へ集め、表示は低解像度 RT 経由の Sprite になる。
// カラスとプレイヤーのトレイルは対象外としてレイヤーの上に鮮明に描く
// (従来はカラスが弾の下だったが、「カラスを絶対に見失わない」設計
// 優先で最前面に置く)
this.pixelLayer.content.addChild(this.trailLayer.container)
this.pixelLayer.content.addChild(this.fireworkGraphics)
this.pixelLayer.content.addChild(this.fizzleLayer.container)
this.playLayer.addChild(this.pixelLayer.container)
this.playLayer.addChild(this.gravity.container)
this.playLayer.addChild(this.trailLayer.splitContainer)
this.playLayer.addChild(this.crowGraphics)

this.buildUI()
this.addChild(this.uiLayer)

// タッチ/クリック: タップしたエリアを選択 (指で自機を隠さない)
this.input.attachPointer(this, this.layout.viewWidth, this.layout.viewHeight)
this.input.onAction(action => {
if (!this.state || this.state.gameOver) return
if (this.hitCinematic !== null) {
// シネマティック中の入力はエリア選択にしない。最小時間経過後の
// 任意入力はスキップとして扱う (#25)
if (hitCinematicCanSkip(this.hitCinematic.elapsedRealMs)) {
this.hitCinematic.skipRequested = true
}
return
}
// UI 帯 (L 字の左帯・下帯) へのタップはエリア選択にしない。
// プレイエリアの矩形の外側は無視する
const playArea = this.layout.playArea
if (
action.x < playArea.left ||
action.x >= playArea.right ||
action.y < playArea.top ||
action.y >= playArea.bottom
) {
return
}
this.selectArea(areaFromPoint(action.x, action.y))
})

// テンキー / 数字キー: キーの数字 = エリア表示番号
window.addEventListener('keydown', event => {
if (!this.visible ||!this.state || this.state.gameOver) return
if (this.hitCinematic !== null) {
if (hitCinematicCanSkip(this.hitCinematic.elapsedRealMs)) {
this.hitCinematic.skipRequested = true
}
return
}
const index = areaIndexFromKeyCode(event.code)
if (index!== null) {
event.preventDefault()
this.selectArea(index)
}
})
}

initWithState(state: GameState): void {
this.state = state
// 開幕タイムラインのランダム化 (#33): 初回打ち上げ時刻を
// FIRST_ENEMY_SPAWN_TIME_MIN_MS〜MAX_MS の窓で抽選する。打ち上げの
// ゲートは elapsedMs - enemySpawnAt >= ENEMY_SPAWN_INTERVAL_MS なので、
// 抽選した初回打ち上げ時刻から ENEMY_SPAWN_INTERVAL_MS を引いた値を
// enemySpawnAt に入れる (復元 state では elapsedMs を起点にする。
// nextScoreAt 等の他の初期時刻と同じ流儀)。
// 抽選をここで行う理由: rng は GameScene 側にしか無く、
// createInitialGameState は rng を持たない純粋な初期状態生成として
// 保ちたいため (その enemySpawnAt = 1500 はここで上書きされる仮の値)。
// rng 消費はゲーム開始時にこの 1 回だけで、launchShell 内の抽選
// (vy0 → 候補 x → patternId) の回数・順序は変えない
state.enemySpawnAt =
state.elapsedMs +
(FIRST_ENEMY_SPAWN_TIME_MIN_MS - ENEMY_SPAWN_INTERVAL_MS) +
this.rng() *
(FIRST_ENEMY_SPAWN_TIME_MAX_MS - FIRST_ENEMY_SPAWN_TIME_MIN_MS)
this.scheduled = []
this.nextEntityId = 1
this.launchCount = 0
state.selectedArea = areaFromPoint(state.player.x, state.player.y)
state.path = []
state.microOffset = { x: 0, y: 0}
state.dangerScores = new Array<number>(AREA_COUNT).fill(0)
state.redSince = new Array<number | null>(AREA_COUNT).fill(null)
state.redEpisodeActive = false
state.redEpisodeStartArea = null
state.redEpisodeMoved = false
state.transitDangerSince = null
// 生存スコアの次回加算時刻は復元された経過時刻から導出する。
// 固定値 1000 を入れると elapsedMs > 0 の復元 state で即時多重加算される。
// 新規 state (elapsedMs = 0) では従来通り 1000 になる
state.nextScoreAt = state.elapsedMs + 1000
this.microSampleAt = 0
this.selectionFlashArea = -1
this.selectionFlashUntil = 0
this.transitOffset = { x: 0, y: 0 }
this.transitSampleAt = state.elapsedMs
this.hitDartPlan = null
this.hitDartAnchor = null
// セーフティネットの時刻基準も同様に復元された経過時刻から導出して
// 統一する (0 でも elapsedMs でも、復元直後の初回フレームに長期
// ネットが走る点は変わらない)
this.nextFizzleCheckAt = state.elapsedMs
this.hitCinematic = null
this.pendingLongMove = null
this.worldLayer.scale.set(1)
this.worldLayer.position.set(0, 0)
state.newsPriority = null
this.tickerEventItems = []
// 前のゲームの事象項目が新しいゲームへ漏れないよう、表示文字列も
// ここで組み直す (#45 レビュー対応)。あわせて位相と幅をリセットし、
// ティッカーは新しいゲームでは先頭から流れ始める。tickerText は
// コンストラクタの buildUI で生成済みのため、この時点で安全に呼べる
// (refreshTickerText 側にも未生成時のガードがある)
this.tickerPhasePx = 0
this.tickerCopyWidth = 0
this.refreshTickerText()
this.newsShown = ''
this.captionShown = ''
this.captionVisible = false
this.input.resetState()
this.trailLayer.clear()
this.fizzleLayer.clear()
this.fireworkGraphics.clear()
this.crowGraphics.clear()
this.updateUI()
// 開始直後は「何が出現したか」を大きな事象としてテロップで短く出す (#45)
this.showDisplayEvent({ kind: 'crowAppeared' })
}

update(ticker: Ticker): void {
if (!this.state) return
const realDeltaMs = ticker.deltaMS
if (this.state.gameOver) return

// 被弾シネマティック (#25 ポイント6拡張): 実時間で 5 秒数え、
// ゲーム内時間はスローモーション倍率で進める。終了 (またはスキップ)
// で初めてゲームオーバーにする。判定は既に確定済みで、ここは演出のみ
if (this.hitCinematic !== null) {
const advanced = advanceHitCinematic(
this.hitCinematic.elapsedRealMs,
realDeltaMs,
this.hitCinematic.skipRequested,
)
this.hitCinematic.elapsedRealMs = advanced.elapsedRealMs
if (advanced.finished) {
this.finishHitCinematic()
return
}
// ズームの寄せ先は「実際に見えている窓」の中心。#28 以降は両向き
// ともレイアウト全体が常に見えているため、窓 = アクティブな
// レイアウト全体 (layoutViewWindow)。縦向きでもこの窓の中で
// カラスが収まるよう、クランプもレイアウトのビュー寸法基準になる
const cineView = layoutViewWindow(this.layout)
const cam = hitCinematicCamera(
this.hitCinematic.focus,
this.hitCinematic.elapsedRealMs / HIT_CINEMATIC_DURATION_MS,
cineView.center,
cineView.size,
{ x: this.layout.viewWidth, y: this.layout.viewHeight },
)
this.worldLayer.scale.set(cam.zoom)
this.worldLayer.position.set(cam.x, cam.y)
}
const deltaMs = cinematicGameDeltaMs(realDeltaMs, this.hitCinematic !== null)

this.state.elapsedMs += deltaMs

this.background.update(this.state.elapsedMs)
this.gravity.update(deltaMs)
this.processScheduled()
this.updatePlayerMovement(deltaMs)
this.updateBullets(deltaMs)
this.updateEnemies(deltaMs)
this.updateEnemyBullets(deltaMs)
this.spawnEnemiesIfNeeded()
this.updateSafetyNet()
this.updateDanger()
this.updateSurvivalScore()
this.updateTrailsAndDraw()
this.drawGrid()
this.updateNewsAndCaptions()
this.updateUI()

if (!this.state.player.alive &&!this.state.gameOver && this.hitCinematic === null) {
this.state.gameOver = true
this.onGameOver?.(this.state.score)
}
}

/** シネマティック終了: カメラを戻し、ゲームオーバー画面へ進む */
private finishHitCinematic(): void {
if (!this.state) return
this.hitCinematic = null
this.worldLayer.scale.set(1)
this.worldLayer.position.set(0, 0)
this.state.gameOver = true
this.onGameOver?.(this.state.score)
}

/**
 * シネマティック開始 (playerHit が初めて立ったフレームで 1 回だけ)。
 * 被弾音を接触の瞬間に鳴らし、フォールバック (clamped / burst) では
 * カラスの位置に花火のパフを出して接触の絵を補う
 */
private startHitCinematic(plan: HitDartPlan | null): void {
if (!this.state) return
const state = this.state
playHitSound()
if (plan !== null && plan.mode !== 'intercept') {
const bullet = state.enemyBullets.find(b => b.id === plan.bulletId)
this.fizzleLayer.spawn(
state.player.x,
state.player.y,
bullet?.color ?? COLORS.enemyBullet,
bullet?.size ?? 6,
bullet?.id ?? 9999,
state.elapsedMs,
)
}
this.hitCinematic = {
elapsedRealMs: 0,
focus: { x: state.player.x, y: state.player.y },
skipRequested: false,
// 凍結弾 (#32): plan の経路ごとの定義 + plan が null の経路の最寄り弾は
// 純粋関数 hitCinematicFrozenBulletId が決める。凍結位相時刻は被弾
// フレームの elapsedMs (時刻スカラー。座標は保持しない)
frozenBulletId: hitCinematicFrozenBulletId(plan, state.enemyBullets, {
x: state.player.x,
y: state.player.y,
}),
frozenPhaseMs: state.elapsedMs,
}
}

/**
 * 統合テスト用フックの生成 (Issue #22、型は testing/integrationTestHook.ts)。
 * main.ts が `?integration-test=1` のときだけ呼び、結果を window に載せる。
 * 通常プレイでは一切呼ばれない。公開するのは観測とシナリオ駆動の最小限で、
 * 危険度計算・スポーン時ガード・セーフティネット等のゲームルール自体は
 * 迂回しない (injectBullet は本物の spawnEnemyBullet を通す)。
 */
/**
 * レイアウト切替 (#28)。main.ts がアスペクトの変化 (回転・リサイズで
 * 横⇄縦を跨いだとき) に呼ぶ。同じレイアウトなら何もしない。
 *
 * - アクティブなレイアウトを差し替え、背景・重力中心・UI (L 字
 *   フレーム含む) を新しい幾何で引き直す
 * - ゲーム状態 (スコア・経過時間・危険度) は保持する。危険度は
 *   次フレームの updateDanger が新幾何で再計算する
 * - プレイヤーは同じエリア index に留まり、セル内相対位置を保って
 *   再配置する (remapPointAcrossLayouts)。移動中だった場合は目的地
 *   (選択エリア) への経路を新幾何で組み直す
 * - 進行中の被弾演出が保持する座標スナップショット (ダートの
 *   アンカー・目標、シネマティックのズーム焦点) も同じ再配置で
 *   新レイアウトへ移す (remapHitPresentationAcrossLayouts、#28 M1)。
 *   不発フィードバックの座標も同じ方針で移す (#28 N1)
 * - 弾・敵の座標は移さない: プレイエリア外へ出たものは通常の
 *   カリングで消え、危険度は新幾何で正直に再計算される
 *
 * 契約 (N1): setLayout のうちアクティブなレイアウト
 * (layout.setActiveLayout) の更新責任を持つのはこのメソッドだけ。
 * TitleScene / GameOverScene の setLayout は自シーンの再配置のみを行い、
 * グローバルな activeLayout には触れない (main.ts の applyLayout が
 * 先に setActiveLayout し、本メソッドも冪等に同じ更新を行う)。
 */
setLayout(layout: Layout): void {
// 同 id なら早期リターンを先にする。呼び出し経路は main.ts の
// applyLayout のみで、渡されるのは layoutForAspect が返す
// LANDSCAPE_LAYOUT / PORTRAIT_LAYOUT のシングルトン (または
// LANDSCAPE_LAYOUT 定数) だけなので、同 id = 同一オブジェクト =
// 同一寸法が前提として成り立つ。そのため早期リターン後に
// setActiveLayout しても乖離は起きないが、順序を入れ替えることで
// 「同 id・別寸法のオブジェクト」が将来渡されても、グローバルな
// activeLayout だけが先行して this.layout と食い違う事態を防ぐ。
// この前提が変わる (id ごとに複数の Layout が生まれる等) 場合は
// 早期リターンの条件を見直すこと
if (layout.id === this.layout.id) return
setActiveLayout(layout)
const prev = this.layout
this.layout = layout
// Input のエッジ判定寸法も新しいレイアウトへ追随させる (#28)
this.input.setViewSize(layout.viewWidth, layout.viewHeight)
this.uiCenterX = layout.playAreaCenterX
this.uiVisibleRightX = layout.viewWidth
this.background.setLayout(layout)
// ドット化レイヤー (#32) も新しいビュー寸法で RT を作り直す (粒度は不変)
this.pixelLayer.setLayout(layout)
// 重力は中心と公転半径スケールを一緒に移す (#28 Q1): 縦向きでも
// 全源がプレイエリア内に収まるよう半径を幅比率でスケールする
this.gravity.setCenterAndOrbitScale(layout.viewCenter, gravityOrbitRadiusScale(layout))
// 不発フィードバックの座標も新レイアウトへ移す (#28 N1)。寿命は最大
// 300ms と短いが、座標スナップショットは移す方針 (M1) と揃える
this.fizzleLayer.remapAcrossLayouts(prev, layout)
this.buildUI()
// スーパーと字幕は新しい中心で引き直す (次フレームの更新で再描画される)
this.newsShown = ''
this.captionShown = ''
this.captionVisible = false
if (this.state) {
const state = this.state
const pos = remapPointAcrossLayouts(
{ x: state.player.x, y: state.player.y },
prev,
layout,
)
state.player.x = pos.x
state.player.y = pos.y
// マイクロ回避オフセットはセル寸法の比率でスケールして意味を保つ
state.microOffset = {
x: state.microOffset.x * (areaWidth(layout) / areaWidth(prev)),
y: state.microOffset.y * (areaHeight(layout) / areaHeight(prev)),
}
if (state.path.length > 0) {
state.path = planPath({ x: state.player.x, y: state.player.y }, state.selectedArea, state.enemyBullets)
}
this.transitOffset = { x: 0, y: 0 }
// 被弾演出の座標スナップショットも新レイアウトへ移す (#28 M1)。
// 移さないと、ダート中は旧幾何の補間が再配置済みのプレイヤー位置を
// 上書きして位置が不連続になり、シネマティック中は旧 focus で
// カメラを計算してカラスがズーム先から外れる
const anchors = remapHitPresentationAcrossLayouts(
{
dartAnchor: this.hitDartAnchor,
dartPlan: this.hitDartPlan,
cinematicFocus: this.hitCinematic?.focus ?? null,
},
prev,
layout,
)
this.hitDartAnchor = anchors.dartAnchor
this.hitDartPlan = anchors.dartPlan
if (this.hitCinematic !== null && anchors.cinematicFocus !== null) {
this.hitCinematic.focus = anchors.cinematicFocus
}
// 凍結情報 (#32) は再配置不要: frozenBulletId は id、frozenPhaseMs は
// 時刻スカラーであり、座標スナップショットを持たないため
// 新プレイエリアの x 範囲外の玉はここで除去する (#28 S1)。玉の
// 通常の消滅は開花 (burstAt) でしか起きないため、横→縦切替で右側に
// 残った玉が画面外から開花して弾を出し続けてしまう。除去マージンは
// danger.ts の危険度計算が源として数える範囲 (±80px) に合わせる:
// その外の玉は危険度へ一切寄与しない (赤予告に出ない) ため残す
// 意味がなく、±80 以内の玉は home / 投影として危険度に効くので
// 開花での消滅に任せる (docs/architecture.md「プレイエリア外へ
// 出たものは通常のカリングで消える」を玉の x 方向についても
// 成立させる)
const area = layout.playArea
state.enemies = state.enemies.filter(enemy => {
if (enemy.x < area.left - 80 || enemy.x > area.right + 80) {
this.trailLayer.remove(enemy.id)
return false
}
return true
})
this.updateUI()
}
}

createTestHook(): GameSceneTestHook {
let steppedFrames = 0
let rngCalls = 0
// rng の消費数を数える (launchShell の再抽選回数の観測用)。
// フック生成時 = テストモードでしか差し替わらない
const baseRng = this.rng
this.rng = () => {
rngCalls++
return baseRng()
}
return {
getSnapshot: () => {
const state = this.state
return {
hasState: state !== null,
elapsedMs: state?.elapsedMs ?? 0,
gameOver: state?.gameOver ?? false,
playerAlive: state?.player.alive ?? false,
selectedArea: state?.selectedArea ?? -1,
enemyBulletIds: state ? state.enemyBullets.map(b => b.id) : [],
enemyCount: state?.enemies.length ?? 0,
dangerScores: state ? [...state.dangerScores] : [],
trailIds: this.trailLayer.ids(),
fizzleSeeds: this.fizzleLayer.activeSeeds(),
steppedFrames,
layoutId: this.layout.id,
playerX: state ? state.player.x : null,
playerY: state ? state.player.y : null,
pathLength: state ? state.path.length : 0,
pathDestination:
state && state.path.length > 0
? { x: state.path[state.path.length - 1].x, y: state.path[state.path.length - 1].y }
: null,
score: state?.score ?? 0,
hitCinematicFocus: this.hitCinematic ? { ...this.hitCinematic.focus } : null,
hitDartAnchor: this.hitDartAnchor ? { ...this.hitDartAnchor } : null,
hitDartTarget: this.hitDartPlan ? { ...this.hitDartPlan.target } : null,
// #32: 凍結 pair (カラス + 当てた弾) の観測項目。凍結情報は
// hitCinematic の id と時刻スカラーそのまま (座標は弾・プレイヤーの
// 既存項目から取る)
enemyBulletPositions: state
? state.enemyBullets.map(b => ({ id: b.id, x: b.x, y: b.y }))
: [],
hitCinematicFrozenBulletId: this.hitCinematic?.frozenBulletId ?? null,
hitCinematicFrozenPhaseMs: this.hitCinematic?.frozenPhaseMs ?? null,
hitCinematicElapsedRealMs: this.hitCinematic?.elapsedRealMs ?? null,
hitDartMode: this.hitDartPlan?.mode ?? null,
// #43: トランジット露出の開始時刻そのまま (state が無ければ null)。
// initWithState のリセットを INT-T4 が直接観測するための項目
transitDangerSince: state?.transitDangerSince ?? null,
trailPointCounts: (() => {
const counts: Record<string, number> = {}
for (const [id, count] of this.trailLayer.pointCounts()) {
counts[String(id)] = count
}
return counts
})(),
}
},
stepFrames: (frames: number, deltaMs: number = 1000 / 60) => {
for (let i = 0; i < frames; i++) {
this.update({ deltaMS: deltaMs } as unknown as Ticker)
steppedFrames++
}
},
injectBullet: spec => {
const bullet = this.spawnEnemyBullet(spec)
return bullet ? bullet.id : null
},
injectBulletDirect: spec => {
if (!this.state) return -1
const state = this.state
// 弾オブジェクトの組み立ては spawnEnemyBullet と共有の
// createEnemyBullet を使う。違うのはスポーン時ガードを通さない
// 点だけで、「詰み寸前」のシナリオ構築専用
// (検証対象のネット・危険度は本物を通す)
const bullet = this.createEnemyBullet(spec, state.elapsedMs)
state.enemyBullets.push(bullet)
return bullet.id
},
clearEnemyBullets: () => {
if (!this.state) return
for (const bullet of this.state.enemyBullets) {
this.trailLayer.remove(bullet.id)
}
this.state.enemyBullets = []
},
setInvincible: invincible => {
if (!this.state) return
this.state.invincibleUntilMs = invincible ? Number.MAX_SAFE_INTEGER : 0
},
spawnEnemyNow: () => {
if (!this.state) return { spawned: false, rngCallsUsed: 0 }
const before = this.state.enemies.length
const callsBefore = rngCalls
this.launchShell()
return { spawned: this.state.enemies.length > before, rngCallsUsed: rngCalls - callsBefore }
},
setRngSequence: values => {
let index = 0
this.rng = () => {
rngCalls++
const value = values[Math.min(index, values.length - 1)] ?? 0.5
index++
return value
}
},
rngCallCount: () => rngCalls,
selectAreaByIndex: index => {
this.selectArea(index)
},
// #43 (INT-T4): 現在の live state そのものを本物の initWithState へ
// 通し直す。復元 state のように transitDangerSince を持ち込んだ
// state でもリセットが効くことを守るための駆動
reinitWithCurrentState: () => {
if (!this.state) return
this.initWithState(this.state)
},
}
}

// ---------------------------------------------------------------- 9エリア

/**
 * エリア選択: 経路は目的地中心への直行のみ (#25 ポイント8)。
 * 弾を避けて見せるのは経路ではなく、移動中のマイクロ回避オフセットと
 * 蛇行が担う (移動中は被弾判定自体が無いため、回避は演出として行う)
 */
private selectArea(index: number): void {
if (!this.state) return
const player = this.state.player
// 新しい移動を始めたら被弾演出ダートは破棄する (移動中は判定自体が凍結する)
this.hitDartPlan = null
this.hitDartAnchor = null
// 神回避ボーナスはここでは付けない。選択の連打で稼げてしまうため、
// 実際に危険エリアの外へ出た時点で updateDanger が付与する
// 長距離移動ボーナス (#25 ポイント7) も同じ考え方で、ここでは
// 出発エリアとその危険度だけを記録し、付与は到達時に行う。
// 移動中の再選択では起点を物理位置から取り直さず、移動開始時の
// 起点を引き継ぐ (beginPendingLongMove が判定する)
this.pendingLongMove = beginPendingLongMove(
this.pendingLongMove,
this.state.path.length > 0,
areaFromPoint(player.x, player.y),
index,
this.state.dangerScores,
)
this.state.selectedArea = index
this.state.path = planPath({ x: player.x, y: player.y}, index, this.state.enemyBullets)
this.microSampleAt = 0
this.transitOffset = { x: 0, y: 0 }
this.transitSampleAt = 0
// 選択フィードバックは「タップした点」ではなく「選択したエリア」に出す。
// テンキー選択でも同じフィードバックになるよう、ポインタ側ではなく
// selectArea の中で立てる (drawGrid が期限まで枠を明るく光らせる)
this.selectionFlashArea = index
this.selectionFlashUntil = this.state.elapsedMs + SELECTION_FLASH_MS
}

private updatePlayerMovement(deltaMs: number): void {
if (!this.state) return
// 被弾確定後・シネマティック中はカラスの位置と速度を凍結する。
// 経路が空のためエリア内マイクロ回避ブランチに入り、接触点
// (シネマティックの focus) からカラスが離れていくのを防ぐ。
// 速度の書き戻しも含め、死後は player.x/y/vx/vy を一切変えない
if (isPlayerFrozen(this.state.player.alive, this.hitCinematic !== null)) return
const dt = deltaMs / 1000
const player = this.state.player
const startX = player.x
const startY = player.y

// 被弾演出ダート (#25 ポイント6): 計画がある間は通常のマイクロ回避を
// 止め、アンカーから目標へ ease-in で連続的に進む (位置の跳びは無い)。
// 目標は所在セル内にクランプ済みなので所在セルは変わらない
const dartActive =
this.hitDartPlan !== null && this.hitDartAnchor !== null && this.state.path.length === 0
if (dartActive) {
const pos = hitDartPosition(
this.hitDartAnchor as Vec2,
(this.hitDartPlan as HitDartPlan).target,
(this.hitDartPlan as HitDartPlan).startMs,
(this.hitDartPlan as HitDartPlan).deadlineMs,
this.state.elapsedMs,
)
player.x = pos.x
player.y = pos.y
}

if (dartActive) {
// ダート中は経路追従もマイクロ回避もしない (下のクランプと速度書き戻しのみ)
} else if (this.state.path.length > 0) {
const target = this.state.path[0]
const dx = target.x - player.x
const dy = target.y - player.y
const dist = Math.hypot(dx, dy)
const step = CROW_MOVE_SPEED * dt
if (dist <= step) {
player.x = target.x
player.y = target.y
this.state.path.shift()
} else {
// 移動中マイクロ回避: 追跡点を近くの弾から横へずらし、弾の間を
// 縫うように進む。ウェイポイントの間近ではずらさない (周回防止)
if (this.state.elapsedMs - this.transitSampleAt >= TRANSIT_SAMPLE_INTERVAL_MS) {
this.transitSampleAt = this.state.elapsedMs
// オフセットは追跡点 (target) へ付けるので、評価も追跡点側を含めて
// 行い、前回オフセットを渡してヒステリシスで符号反転の震えを防ぐ
this.transitOffset = pickTransitOffset(
{ x: player.x, y: player.y },
this.state.enemyBullets,
target,
this.transitOffset,
)
}
const off = effectiveTransitOffset(this.transitOffset, dist)
// 蛇行 (#25): 進行方向と直交する横揺れを追跡点へ加え、鳥らしく
// 弾の近くを縫って進ませる。移動中は被弾判定が無いため実リスクは
// 増えず、移動速度も変えないので到達タイミングはほぼ従来通り
const weave = transitWeaveOffset(dx, dy, this.state.elapsedMs, dist)
const aimX = target.x + off.x + weave.x
const aimY = target.y + off.y + weave.y
const adx = aimX - player.x
const ady = aimY - player.y
const adist = Math.hypot(adx, ady)
if (adist > 0.5) {
player.x += (adx / adist) * step
player.y += (ady / adist) * step
}
}
} else {
// エリア内マイクロ回避: 中心付近で最も弾道から遠いオフセットへ寄り続ける
if (this.state.elapsedMs - this.microSampleAt >= MICRO_SAMPLE_INTERVAL_MS) {
this.microSampleAt = this.state.elapsedMs
this.state.microOffset = pickMicroOffset(this.state.selectedArea, this.state.enemyBullets)
}
const center = areaCenter(this.state.selectedArea)
const desiredX = center.x + this.state.microOffset.x
const desiredY = center.y + this.state.microOffset.y
const dx = desiredX - player.x
const dy = desiredY - player.y
const dist = Math.hypot(dx, dy)
const step = CROW_MICRO_SPEED * dt
if (dist > 0.5) {
const move = Math.min(dist, step)
player.x += (dx / dist) * move
player.y += (dy / dist) * move
}
}

const clampArea = this.layout.playArea
player.x = clamp(player.x, clampArea.left + player.radius, clampArea.right - player.radius)
player.y = clamp(player.y, clampArea.top + player.radius, clampArea.bottom - player.radius)

// 長距離移動ボーナスの到達判定 (#25 ポイント7): 経路が尽きたフレームで
// 目的地エリアに居れば評価する。途中で別の選択をすれば pending は
// 上書きされるため、引き返しや連打では付かない
if (this.pendingLongMove !== null && this.state.path.length === 0) {
const pending = this.pendingLongMove
this.pendingLongMove = null
const bonus = evaluateLongMoveArrival(pending, areaFromPoint(player.x, player.y))
if (bonus > 0) {
this.state.score += bonus
// 長距離移動は回数の多いテンプレ的事象: テロップではなく
// ティッカーへ事実として流す (#45)
this.showDisplayEvent({ kind: 'longMove', bonus })
}
}

// 実効速度を書き戻す: 自動移動 (経路追従・マイクロ回避とも) は位置を
// 直接書き換えるため、このままでは player.vx/vy が常に 0 になり、
// 偏差撃ち (パターン 30) が静止目標前提になってしまう。実変位 / dt を
// 速度として記録し、静止しているフレームでは 0 に落ちるようにする
if (dt > 0) {
player.vx = (player.x - startX) / dt
player.vy = (player.y - startY) / dt
} else {
player.vx = 0
player.vy = 0
}
}

/**
 * 安全エリア保証のセーフティネット (spawnGuard.ts の第 2 層)。
 * スポーン時ガードをすり抜けて「既存弾だけで詰みが確定する」状態が
 * 迫った場合のみ、最も安全なエリアへ寄与している弾を不発として消す。
 * 危険度算出の前に実在する弾を減らすので、表示は正直なままになる
 */
private updateSafetyNet(): void {
if (!this.state) return
const state = this.state
// 短期ネット: 毎フレーム、数フレーム先だけを見て詰みの完成を防ぐ
this.applyFizzle(
this.spawnGuard.planFizzle(
state.enemyBullets,
state.enemies,
state.player,
state.elapsedMs,
FIZZLE_SHORT_HORIZON_MS,
this.layout,
),
)
// 長期ネット: 一定間隔で FIZZLE_HORIZON_MS 先まで見る
if (state.elapsedMs < this.nextFizzleCheckAt) return
this.nextFizzleCheckAt = state.elapsedMs + FIZZLE_CHECK_INTERVAL_MS
this.applyFizzle(
this.spawnGuard.planFizzle(
state.enemyBullets,
state.enemies,
state.player,
state.elapsedMs,
FIZZLE_HORIZON_MS,
this.layout,
),
)
}

private applyFizzle(ids: Set<number> | null): void {
if (!this.state || ids === null || ids.size === 0) return
const state = this.state
const frozenBulletId = this.hitCinematic?.frozenBulletId ?? null
state.enemyBullets = state.enemyBullets.filter(bullet => {
if (!ids.has(bullet.id)) return true
// 凍結弾 (#32 レビュー M-1): シネマティック中もセーフティネットは
// 止めないが、凍結弾だけは除去対象から外す。planFizzle の先読みは
// 凍結をモデル化していないため候補に含まれうるが、ここで弾くので
// 「凍結弾は完全凍結」の保証は保たれる
if (isFrozenBullet(bullet.id, frozenBulletId)) return true
this.trailLayer.remove(bullet.id)
// 不発フィードバック: 実際に除去された弾にだけ、その位置・色で
// 小さく短いパフを出す (描画専用。スポーン拒否の候補弾はここを通らない)
this.fizzleLayer.spawn(bullet.x, bullet.y, bullet.color, bullet.size, bullet.id, state.elapsedMs)
return false
})
}

/**
 * 実際の弾の分布から危険度を算出し、赤エリア滞留 1 秒で被弾にする。
 * 滞留タイマーと赤エピソードの進行は danger.updateDangerTracking が担う。
 * 被弾はこの経路のみ (#25): 弾とカラスの接触では被弾しない。
 * エリア間移動中 (path が残っている間) は inTransit を渡し、滞留の
 * 蓄積・判定は止めるが、安全になったエリアのエポック破棄だけは
 * 反映される (#27)。判定は落ち着いたエリアで再開する。例外として、
 * 移動中でも今いるエリアが危険なまま RED_GRACE_MS 居続けると被弾する
 * (トランジット露出、#43: 連続タップで無敵化する抜け穴対策)
 * v3: 危険の告知は赤い予告エリアの見た目だけで行う。
 * 「どこが危険か」を伝える字幕テキストは出さない (kako 指示)
 */
private updateDanger(): void {
if (!this.state) return
const state = this.state
state.dangerScores = computeAreaDanger(state.enemyBullets, state.enemies)
const playerArea = areaFromPoint(state.player.x, state.player.y)
const result = updateDangerTracking(
{
redSince: state.redSince,
redEpisodeActive: state.redEpisodeActive,
redEpisodeStartArea: state.redEpisodeStartArea,
redEpisodeMoved: state.redEpisodeMoved,
transitDangerSince: state.transitDangerSince,
},
state.dangerScores,
playerArea,
state.elapsedMs,
state.invincibleUntilMs,
state.path.length > 0,
)
state.redSince = result.redSince
state.redEpisodeActive = result.redEpisodeActive
state.redEpisodeStartArea = result.redEpisodeStartArea
state.redEpisodeMoved = result.redEpisodeMoved
state.transitDangerSince = result.transitDangerSince
if (result.escapeCompleted) {
// 神回避ボーナス: 赤エピソードを被弾せずに抜けた時点で 1 回だけ付与。
// 表示は回数の多いテンプレ的事象としてティッカーへ事実として流し、
// テロップや字幕で連呼しない (#45)
state.score += ESCAPE_BONUS
this.showDisplayEvent({ kind: 'divineEscape', bonus: ESCAPE_BONUS })
}
if (result.playerHit) {
const plan = this.hitDartPlan
this.hitDartPlan = null
this.hitDartAnchor = null
if (state.player.alive) {
this.startHitCinematic(plan)
}
state.player.alive = false
} else {
// 被弾演出ダートの計画 (#25 ポイント6): 判定には一切触れず、
// 赤グレース終盤だけ計画を立てる。移動中・無敵中は対象外
const canDart =
state.path.length === 0 && state.elapsedMs >= state.invincibleUntilMs && state.player.alive
const planned = canDart
? planHitDart(
{ x: state.player.x, y: state.player.y },
playerArea,
state.enemyBullets,
state.redSince[playerArea],
state.elapsedMs,
)
: null
if (planned === null) {
this.hitDartPlan = null
this.hitDartAnchor = null
} else if (
this.hitDartPlan === null ||
this.hitDartAnchor === null ||
this.hitDartPlan.deadlineMs !== planned.deadlineMs
) {
// 新規採用: アンカーは現在位置、開始時刻は今 (この瞬間から連続に動き出す)
this.hitDartAnchor = { x: state.player.x, y: state.player.y }
this.hitDartPlan = { ...planned, startMs: state.elapsedMs }
} else {
// 継続中: 目標だけ最新化する (弾の実位置に追従。アンカーと開始時刻は不変)
this.hitDartPlan = { ...planned, startMs: this.hitDartPlan.startMs }
}
}
}

private updateSurvivalScore(): void {
if (!this.state) return
// 判定確定後は生存スコアを加算しない (位置凍結と同じゲーティング原則)
if (!survivalScoreAccrues(this.state.player.alive, this.hitCinematic !== null)) return
while (this.state.elapsedMs >= this.state.nextScoreAt) {
this.state.score += SCORE_PER_SECOND
this.state.nextScoreAt += 1000
}
}

// -------------------------------------------------------------------- UI

private buildUI(): void {
const layout = this.layout
const area = layout.playArea
const viewW = layout.viewWidth
const viewH = layout.viewHeight
const bandW = area.left
const bottomBandH = viewH - area.bottom
// レイアウト切替 (#28) での再構築: 旧レイアウトの UI 子要素を破棄して
// から作り直す (初回は子要素が無いので何も起きない)
for (const child of this.uiLayer.removeChildren()) {
child.destroy({ children: true })
}
this.newsLineTexts = []
this.newsAppliedOffsets = []
this.uiCenterX = layout.playAreaCenterX
this.uiVisibleRightX = viewW
// 左帯上部の赤ヘッダー高さと下帯「速報」ブロック幅は、横向きの
// 画面比率 (56/600・108/800) を保ってレイアウト寸法から導く
// (横向きでは従来値 56 / 108 と完全一致する)
const headerH = Math.round((56 * viewH) / 600)
const sokuhouW = Math.round((108 * viewW) / 800)
this.tickerLeft = sokuhouW + 12

// L 字ニュース枠: 左縦帯 + 下横帯 (画面固定・背景が傾いても揺れない)。
// 縦向きでは帯自体が縦長い L になる (#28: layout.ts の縦向き幾何)
const leftBar = new Graphics()
leftBar.rect(0, 0, bandW, viewH).fill({ color: COLORS.newsNavy, alpha: 0.94})
leftBar.rect(0, 0, bandW, headerH).fill({ color: COLORS.newsRed})
this.uiLayer.addChild(leftBar)

// LIVE 文字は帯幅に収まる大きさにする (縦向きの帯幅 34px では 18px の
// 'LIVE' は幅がはみ出すため 14px に落とす。横向きは従来の 18px)
const liveText = new Text({
text: 'LIVE',
style: {
fontFamily: NEWS_FONT_FAMILY,
fontSize: layout.id === 'landscape' ? 18 : 14,
fill: 0xffffff,
fontWeight: 'bold',
},
})
liveText.anchor.set(0.5)
liveText.x = bandW / 2
liveText.y = headerH / 2
this.uiLayer.addChild(liveText)

// 左帯の見出し (v5): 実際の放送の L 字画面を実測して決めた。
// NHK の L 字 (2021 年・2024 年の特設ニュース実フレーム) では、左帯の
// 縦書き見出しは 1 項目だけを画面高の約 5.5〜6.3% (字送り) で流す。
// 600px では 33〜38px 相当になるため、36px / 字送り 38px にした。
// 実放送に倣い、帯には小さい項目を積まず見出し 1 本に絞る
// (旧来の小さい STAGE 縦書きは廃止した)。
// 縦向き (#28): 比率通りだと 1 字 46〜50px になり、字の幅が帯幅 34px を
// 超えて帯の両側にはみ出す。そのため帯に収まる上限として 24px /
// 字送り 26px を選んだ (画面高比では 3.0% で実測比率を外れるが、
// 帯幅の比率 7.5% 側を優先した結果である)。
const vertical = new Text({
text: '花\n火\n大\n会\n打\nち\n上\nげ\n実\n施\n中',
style: {
fontFamily: NEWS_FONT_FAMILY,
fontSize: layout.id === 'landscape' ? 36 : 24,
fill: 0xffffff,
fontWeight: 'bold',
align: 'center',
lineHeight: layout.id === 'landscape' ? 38 : 26,
},
})
vertical.anchor.set(0.5, 0)
vertical.x = bandW / 2
vertical.y = headerH + 14
this.uiLayer.addChild(vertical)

const bottomBar = new Graphics()
bottomBar
.rect(0, area.bottom, viewW, bottomBandH)
.fill({ color: COLORS.newsNavy, alpha: 0.96})
bottomBar.rect(0, area.bottom, sokuhouW, bottomBandH).fill({
color: COLORS.newsRed,
})
this.uiLayer.addChild(bottomBar)

const sokuhou = new Text({
text: '速報',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 20, fill: 0xffffff, fontWeight: 'bold'},
})
sokuhou.anchor.set(0.5)
sokuhou.x = sokuhouW / 2
sokuhou.y = area.bottom + bottomBandH / 2
this.uiLayer.addChild(sokuhou)

// 下帯はティッカー (v4): 情報項目の羅列が左へ流れ続ける。
// 左端の「速報」ブロックはティッカーの見出しとして固定し、その右を
// マスクした表示領域にしてテキストだけをスクロールさせる
const tickerClip = new Graphics()
tickerClip
.rect(this.tickerLeft, area.bottom, viewW - this.tickerLeft, bottomBandH)
.fill({ color: 0xffffff})
const tickerContainer = new Container()
tickerContainer.mask = tickerClip
this.uiLayer.addChild(tickerClip)
this.uiLayer.addChild(tickerContainer)

this.tickerText = new Text({
text: '',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 17, fill: 0xeaf2ff},
})
this.tickerText.anchor.set(0, 0.5)
this.tickerText.y = area.bottom + bottomBandH / 2
// 1 セット分の文字列 (事象項目 + 定常項目) を組み、循環用に 3 セット並べる
this.refreshTickerText()
tickerContainer.addChild(this.tickerText)

// 上部テロップ (#45 で大きな事象専用に限定):
// 画面上部中央へ白文字・複数行。背景の色付き帯は敷かず透過のまま、
// 可読性は太字の白 + 黒の縁取りと薄い影で担保する (緊急速報の字幕と
// 同じ流儀)。字幕 (丸ゴシック + 黒帯) とは見た目でも役割を分ける。
// v7: 行ごとに Text を分け、各行の「インク (実際に塗られる字形) の中心」が
// 映像エリアの左右中央 (uiCenterX = レイアウトの playAreaCenterX) に来るよう光学センタリングする。従来は複数行
// Text の送り幅 (advance) 中心で揃えていたため、字形のインク中心が最大で
// 約 1.5px 左に寄って見えた。実測と補正方法は setNewsSuper /
// measureNewsInkOffset を参照。

// 音声字幕: 実況・解説の発話は字幕放送の流儀で、映像領域の下部に
// 黒帯 + 白文字 (話者が替われば黄色) で出す。上部テロップとは別系統。
// #45: NHK の字幕に寄せて大きめの丸ゴシックにし、帯も文字に合わせて
// 高くした (幾何は newsCaption.captionBandRect、帯の中心 = テキスト中心)
this.captionBand = new Graphics()
this.uiLayer.addChild(this.captionBand)
this.captionText = new Text({
text: '',
style: {
fontFamily: CAPTION_FONT_FAMILY,
// 実効サイズはレイアウトごと: 横向きは上限の 26px、縦向きは最長文が
// ビュー幅に収まる大きさ (captionFontSizePx が中心基準で導出する)。
// 帯の高さ (46px) はどちらのサイズより大きいため不変条件は保たれる
fontSize: captionFontSizePx(viewW, layout.playAreaCenterX),
fill: 0xffffff,
fontWeight: 'bold',
align: 'center',
},
})
this.captionText.anchor.set(0.5, 0.5)
this.captionText.x = this.uiCenterX
this.captionText.y = captionBandRect(this.uiCenterX, 0, area.bottom).y + CAPTION_BAND_HEIGHT_PX / 2
this.uiLayer.addChild(this.captionText)

// 右上の生中継バッジ: レイアウトのビュー右端基準で置く (layoutLiveBadge)
this.liveBadge = new Graphics()
this.uiLayer.addChild(this.liveBadge)
this.liveBadgeText = new Text({
text: 'LIVE 花火大会 上空',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 13, fill: 0xffffff, fontWeight: 'bold'},
})
this.liveBadgeText.anchor.set(0, 0.5)
this.uiLayer.addChild(this.liveBadgeText)
this.layoutLiveBadge()

this.scoreText = new Text({
text: 'スコア: 0',
style: { fontFamily: 'sans-serif', fontSize: 22, fill: 0xffffff, fontWeight: 'bold'},
})
this.scoreText.x = bandW + 16
this.scoreText.y = 10
this.uiLayer.addChild(this.scoreText)

this.areaText = new Text({
text: 'エリア: 2',
style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xbfe3ff},
})
this.areaText.x = bandW + 16
this.areaText.y = 40
this.uiLayer.addChild(this.areaText)
}

/**
 * 右上 LIVE バッジを可視領域の右端基準で引き直す。
 * 可視幅がバッジ幅 + 余白より狭い場合は左端に張り付ける (画面外へは出さない)
 */
private layoutLiveBadge(): void {
const x = Math.max(
0,
this.uiVisibleRightX - LIVE_BADGE_RIGHT_MARGIN - LIVE_BADGE_WIDTH,
)
this.liveBadge.clear()
this.liveBadge
.rect(x, LIVE_BADGE_TOP, LIVE_BADGE_WIDTH, LIVE_BADGE_HEIGHT)
.fill({ color: 0x000000, alpha: 0.55})
.stroke({ width: 1, color: COLORS.newsRed})
this.liveBadgeText.x = x + 10
this.liveBadgeText.y = LIVE_BADGE_TOP + LIVE_BADGE_HEIGHT / 2
}

/** 字幕帯を現在の UI 中心とテキスト幅で引き直す (幾何は newsCaption の純粋関数) */
private drawCaptionBand(): void {
const rect = captionBandRect(this.uiCenterX, this.captionText.width, this.layout.playArea.bottom)
this.captionBand.clear()
this.captionBand
.rect(rect.x, rect.y, rect.width, rect.height)
.fill({ color: 0x000000, alpha: 0.85})
}

private updateUI(): void {
if (!this.state) return
this.scoreText.text = `スコア: ${this.state.score}`
const current = areaFromPoint(this.state.player.x, this.state.player.y)
// v3: HUD にも危険の文字告知は出さない (赤い予告エリアが伝える)
this.areaText.text = `エリア: ${areaNumber(current)}`
}

/**
 * 事象を表示へ流す入口 (#45)。表示先の振り分けは純粋関数
 * displayRouting.routeDisplayEvent が決める:
 * 大きな事象はテロップ、回数の多いテンプレ的事象はティッカー。
 */
private showDisplayEvent(event: DisplayEvent): void {
const routing = routeDisplayEvent(event)
if (routing.target === 'telop') {
this.setTelop(routing.text, routing.durationMs)
} else {
this.tickerEventItems = pushTickerEvent(this.tickerEventItems, routing.text)
this.refreshTickerText()
}
}

/** 上部テロップの優先表示を設定する (大きな事象専用、#45) */
private setTelop(text: string, durationMs: number): void {
if (!this.state) return
this.state.newsPriority = { text, until: this.state.elapsedMs + durationMs}
}

/**
 * ティッカーの表示文字列を現在の事象項目で組み直す (#45)。
 * オフセットは (位相 + 経過時刻 * 速度) % 1 セット幅 で決まる。
 * 組み直しで 1 セット幅が変わると剰余が跳んでしまうため、組み直しの
 * 瞬間のオフセットを新しい幅でも保つよう、位相を
 * tickerPhaseAfterRebuild で付け替える。これにより組み直しの前後で
 * tickerText.x は連続する (その位置に流れている項目自体は、新しい
 * 事象が先頭へ差し込まれる分だけ差し替わる)。
 */
private refreshTickerText(): void {
if (!this.tickerText) return
const elapsedScrollPx = ((this.state?.elapsedMs ?? 0) / 1000) * TICKER_SPEED_PX
const currentOffsetPx =
this.tickerCopyWidth > 0
? (this.tickerPhasePx + elapsedScrollPx) % this.tickerCopyWidth
: 0
const tickerOneSet = buildTickerSetText(this.tickerEventItems)
this.tickerText.text = tickerOneSet
this.tickerCopyWidth = this.tickerText.width
this.tickerPhasePx = tickerPhaseAfterRebuild(
currentOffsetPx,
elapsedScrollPx,
this.tickerCopyWidth,
)
this.tickerText.text = tickerOneSet.repeat(3)
}

/**
 * 上部テロップ (スーパー) を行単位で表示する (v7)。
 * 各行を独立した Text にし、行ごとに「インク中心」が映像エリアの
 * 左右中央 (uiCenterX = L 字左帯を除いた映像エリアの中心) へ来るよう
 * x を補正する (光学センタリング)。行送りは従来と同じ 33px、開始 y も
 * 従来と同じ 42px で、他の要素 (L 字・字幕・ティッカー) は動かさない。
 */
private setNewsSuper(text: string): void {
const lines = text.split('\n')
while (this.newsLineTexts.length < lines.length) {
const t = new Text({
text: '',
style: {
fontFamily: NEWS_FONT_FAMILY,
fontSize: 24,
fill: 0xffffff,
fontWeight: 'bold',
stroke: { color: 0x000000, width: 5, join: 'round'},
dropShadow: { color: 0x000000, blur: 4, distance: 2, angle: Math.PI / 2, alpha: 0.85},
},
})
t.anchor.set(0.5, 0)
this.uiLayer.addChild(t)
this.newsLineTexts.push(t)
}
this.newsLineTexts.forEach((t, i) => {
if (i >= lines.length) {
t.visible = false
return
}
t.visible = true
if (t.text !== lines[i]) t.text = lines[i]
const rendered = this.measureRenderedInkOffset(t)
const applied = rendered ?? this.measureNewsInkOffset(lines[i])
this.newsAppliedOffsets[i] = applied
// +0.5 はラスタライズ時の半画素丸めの補償 (実測で補正後の残差が
// -1.0px に張り付いたため、その分を先回りして足している)
t.x = this.uiCenterX - applied + 0.5
t.y = 42 + i * 33
})
}

/**
 * テクスチャ生成後にだけ測れる実描画インク中心で、スーパーの x を
 * 後追いで精密化する (毎フレーム呼ばれるが、測定は文字列ごとに 1 回
 * だけ走り、補正値が変わらなければ何もしない)。
 * setNewsSuper の時点では Text のテクスチャがまだ無いことがあるため、
 * その場合は文字列ベースの測定で仮置きし、こちらで確定させる。
 */
private refineNewsCentering(): void {
this.newsLineTexts.forEach((t, i) => {
if (!t.visible || !t.text) return
const rendered = this.measureRenderedInkOffset(t)
if (rendered === null) return
if (this.newsAppliedOffsets[i] !== rendered) {
this.newsAppliedOffsets[i] = rendered
t.x = this.uiCenterX - rendered + 0.5
}
})
}

/**
 * Pixi が実際に描画した Text のテクスチャを走査し、白インク (字形の
 * 塗り) の bounding box 中心がテクスチャ中心から何 px ずれているかを
 * ローカル座標で返す。縁取り・影・テクスチャのパディングなど描画側の
 * 事情をすべて含んだ実測値になる。テクスチャへアクセスできない環境
 * では null を返し、呼び出し側は文字列ベースの測定にフォールバック
 * する。結果は文字列単位でキャッシュされる (同じ行は 1 回だけ測る)。
 * 画素走査そのものは inkMeasure.measureWhiteInkCenterOffset に委譲する。
 */
private renderedInkOffsetCache = new Map<string, number>()

private measureRenderedInkOffset(t: Text): number | null {
const key = t.text
const cached = this.renderedInkOffsetCache.get(key)
if (cached !== undefined) return cached
let offset: number | null = null
try {
const source = (t as unknown as { texture?: { source?: { resource?: unknown; resolution?: number } } }).texture?.source
const resource = source?.resource as HTMLCanvasElement | undefined
if (resource && typeof resource.getContext === 'function' && resource.width > 0) {
const w = resource.width
const h = resource.height
const cv = document.createElement('canvas')
cv.width = w
cv.height = h
const ctx = cv.getContext('2d', { willReadFrequently: true })
if (ctx) {
ctx.drawImage(resource, 0, 0)
const data = ctx.getImageData(0, 0, w, h).data
offset = measureWhiteInkCenterOffset(data, w, h, source?.resolution ?? 1)
}
}
} catch {
offset = null
}
// null (未生成テクスチャ等) はキャッシュしない。生成後に再測定する。
if (offset !== null) this.renderedInkOffsetCache.set(key, offset)
return offset
}

/**
 * 1 行の文字列について、送り幅 (advance) の中心に対するインク (字形の
 * 実際に塗られる部分) の中心のずれを px で返す。Canvas 2D で同じ
 * フォント・太さ・サイズで描いて alpha を走査し、インクの bounding box
 * 中心と advance 中心の差を測る。結果は文字列ごとにキャッシュする。
 * 測定できない環境では 0 (従来の advance センタリング) にフォールバック。
 */
private measureNewsInkOffset(line: string): number {
const cached = this.newsInkOffsetCache.get(line)
if (cached !== undefined) return cached
let offset = 0
try {
const font = `bold 24px ${NEWS_FONT_FAMILY}`
const measureCtx = document.createElement('canvas').getContext('2d')
if (measureCtx) {
measureCtx.font = font
const advance = measureCtx.measureText(line).width
const pad = 24
const cv = document.createElement('canvas')
cv.width = Math.ceil(advance) + pad * 2
cv.height = 56
const ctx = cv.getContext('2d', { willReadFrequently: true })
if (ctx && advance > 0) {
ctx.font = font
ctx.textAlign = 'left'
ctx.textBaseline = 'middle'
ctx.fillStyle = '#ffffff'
ctx.fillText(line, pad, cv.height / 2)
const data = ctx.getImageData(0, 0, cv.width, cv.height).data
// 判定基準は実描画テクスチャの測定と共通の白インク基準
// (alpha > 10 かつ RGB 全て > 230) に統一する。この Canvas は
// 白文字を縁取りなしで塗るだけなので、旧来の alpha のみの基準と
// 拾う画素は一致し、仮置き値は変わらない
const bounds = measureWhiteInkBoundsX(data, cv.width, cv.height)
if (bounds !== null) {
offset = (bounds.minX + bounds.maxX) / 2 - pad - advance / 2
}
}
}
} catch {
offset = 0
}
this.newsInkOffsetCache.set(line, offset)
return offset
}

private updateNewsAndCaptions(): void {
if (!this.state) return
const now = this.state.elapsedMs

// 上部テロップ: 大きな事象の優先表示がある間だけ出す (#45)。
// 事象が無い間はテロップ自体を消す (定常の事実文の巡回表示はやめた:
// 定常情報はティッカーと字幕の役割)
const text =
this.state.newsPriority && now < this.state.newsPriority.until ? this.state.newsPriority.text : ''
if (text!== this.newsShown) {
this.newsShown = text
if (text === '') {
for (const t of this.newsLineTexts) t.visible = false
} else {
this.setNewsSuper(text)
}
}
if (text !== '') this.refineNewsCentering()

// ティッカー: 位相 + 経過時間からオフセットを決め、1 セット分で
// 循環させる。位相は refreshTickerText が組み直しのたびに付け替える
if (this.tickerCopyWidth > 0) {
const offset = (this.tickerPhasePx + (now / 1000) * TICKER_SPEED_PX) % this.tickerCopyWidth
this.tickerText.x = this.tickerLeft - offset
}

// 音声字幕: 実況・解説の発話を周期表示する。発話の無い間は帯ごと消す
const cyclePos = now % (CAPTION_CYCLE_MS * CAPTION_LINES.length)
const lineIndex = Math.floor(cyclePos / CAPTION_CYCLE_MS)
const visible = cyclePos % CAPTION_CYCLE_MS < CAPTION_VISIBLE_MS
const line = CAPTION_LINES[lineIndex]
if (visible && (line.text!== this.captionShown ||!this.captionVisible)) {
this.captionShown = line.text
this.captionVisible = true
this.captionText.text = line.text
this.captionText.style.fill = line.speaker === 'kaisetsu'? 0xffea00: 0xffffff
this.captionText.visible = true
this.drawCaptionBand()
} else if (!visible && this.captionVisible) {
this.captionVisible = false
this.captionText.visible = false
this.captionBand.clear()
}
}

// ------------------------------------------------------------------ 描画

private drawGrid(): void {
if (!this.state) return
const state = this.state
const g = this.gridGraphics
g.clear()
const playerArea = areaFromPoint(state.player.x, state.player.y)
for (let i = 0; i < AREA_COUNT; i++) {
const rect = areaRect(i)
const score = state.dangerScores[i]
if (isDangerous(score)) {
const pulse = 0.2 + 0.09 * Math.sin(state.elapsedMs * 0.012)
g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: 0xff2222, alpha: pulse})
g.rect(rect.x, rect.y, rect.width, rect.height).stroke({
width: 2.5,
color: 0xff4444,
alpha: 0.95,
})
} else if (isWarning(score)) {
const pulse = 0.08 + 0.04 * Math.sin(state.elapsedMs * 0.009)
g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: 0xffb020, alpha: pulse})
g.rect(rect.x, rect.y, rect.width, rect.height).stroke({
width: 1,
color: 0xffb020,
alpha: 0.55,
})
}
if (i === state.selectedArea) {
g.rect(rect.x + 2, rect.y + 2, rect.width - 4, rect.height - 4).stroke({
width: 2,
color: COLORS.player,
alpha: 0.85,
})
g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: COLORS.player, alpha: 0.05})
} else {
g.rect(rect.x, rect.y, rect.width, rect.height).stroke({
width: 1,
color: 0xffffff,
alpha: 0.1,
})
}
// 選択直後のフラッシュ: 選択エリアの枠と面を短時間だけ明るくし、
// SELECTION_FLASH_MS かけてフェードさせる (選択フィードバックは
// タップ座標の点ではなくエリア面で出す)
if (i === this.selectionFlashArea && state.elapsedMs < this.selectionFlashUntil) {
const fade = 1 - (this.selectionFlashUntil - state.elapsedMs) / SELECTION_FLASH_MS
const glow = 1 - fade
g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: COLORS.player, alpha: 0.22 * glow })
g.rect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2).stroke({
width: 3.5,
color: COLORS.player,
// 枠も塗りと同じく期限で 0 まで落とす (下限を残すと消える瞬間に
// ポップする)。フェード途中は塗り (最大 0.22) より視認できる曲線にする
alpha: glow * (0.35 + 0.65 * glow),
})
}
// 自機が赤エリアにいる間、猶予の経過を上端の赤バーで示す。
// バーは時間とともに伸びていき、セル幅いっぱいに伸び切ったら
// (進行度が 1 に達したら) 被弾が確定する (#44)。
// 移動中は滞留タイマーが凍結している (#25) のでバーも出さない
// (通過中のセルでバーが伸びて見えるのは誤解を招くため)
// 被弾が確定したフレーム以降は出さない (シネマティック中を含む)
if (i === playerArea && state.path.length === 0 && state.redSince[i]!== null && this.hitCinematic === null) {
const progress = redGraceProgress(state.elapsedMs, state.redSince[i])
g.rect(rect.x, rect.y, rect.width * progress, 6).fill({ color: 0xff2a2a, alpha: 0.9})
}
}
}

private updateBullets(deltaMs: number): void {
if (!this.state) return
const dt = deltaMs / 1000
const state = this.state
state.bullets = state.bullets.filter(bullet => {
// 凍結弾 (#32): 現行では state.bullets に発射経路が無く凍結弾がここに
// 存在することは無いが、敵弾側と同じ扱いに揃えておく
if (
this.hitCinematic !== null &&
isFrozenBullet(bullet.id, this.hitCinematic.frozenBulletId)
) {
return true
}
bullet.x += bullet.vx * dt
bullet.y += bullet.vy * dt
const cullArea = this.layout.playArea
if (
bullet.x < cullArea.left - 10 ||
bullet.x > cullArea.right + 10 ||
bullet.y < cullArea.top - 10 ||
bullet.y > cullArea.bottom + 10
) {
this.trailLayer.remove(bullet.id)
return false
}
return true
})
}

private spawnEnemiesIfNeeded(): void {
if (!this.state) return
const state = this.state
if (state.elapsedMs - state.enemySpawnAt < ENEMY_SPAWN_INTERVAL_MS) return
state.enemySpawnAt = state.elapsedMs
this.launchShell()
}

/**
 * 打ち上げ玉を 1 発打ち上げる (#37)。玉はプレイエリア下端の外から
 * 上昇し、導火時刻 (burstAt) に開花して消える一発完結モデルで、
 * 旧「上端から落下しながら撃ち続ける砲台」は廃止した。
 *
 * rng の消費順序 (統合フック setRngSequence の決定論再現のため固定し、
 * 無駄な消費を足さない): 1. vy0 (初速) → 2. 候補 x (再抽選のたびに
 * 1 回) → 3. patternId (打ち上げ成功時のみ)。
 * 開花時の基準角は rng から引かず、打ち上げ回数インデックスから
 * 決定的に導く (shellBaseAngle) ため、消費順序・消費数は変わらない
 */
private launchShell(): void {
if (!this.state) return
// 初速・減速はプレイエリア高さ比でスケールする (縦向きでも開花点が
// 相対的に上部〜中部の帯に分布するように。GameState 側の根拠コメント
// と docs/game-balance.md の幾何検証を参照)
const playAreaHeight = this.layout.playArea.bottom - this.layout.playArea.top
const riseDecel = shellRiseDecelForPlayAreaHeight(playAreaHeight)
const vy =
-(SHELL_VY0_SPEED_MIN + this.rng() * (SHELL_VY0_SPEED_MAX - SHELL_VY0_SPEED_MIN)) *
shellScaleForPlayAreaHeight(playAreaHeight)
// 安全エリア保証 (spawnGuard.enemySpawnOk): 玉本体だけの危険度
// 寄与が重なってエリアが赤くなる位置には打ち上げない。
// 位置を最大 ENEMY_SPAWN_MAX_ATTEMPTS 回まで引き直し、すべて
// 不可なら今回の打ち上げ自体を見送る (次回は 1 秒後)
let x: number | null = null
for (let attempt = 0; attempt < ENEMY_SPAWN_MAX_ATTEMPTS; attempt++) {
const spawnArea = this.layout.playArea
const candidateX =
spawnArea.left + 50 + this.rng() * (spawnArea.right - spawnArea.left - 100)
if (
this.spawnGuard.enemySpawnOk(candidateX, vy, this.state.enemies, this.state.elapsedMs, this.layout)
) {
x = candidateX
break
}
}
if (x === null) return
const patternId = 1 + Math.floor(this.rng() * PATTERN_COUNT)
const now = this.state.elapsedMs
const enemy: Enemy = {
id: this.nextEntityId++,
x,
y: this.layout.playArea.bottom + SHELL_LAUNCH_OFFSET_PX,
vx: 0,
vy,
radius: ENEMY_RADIUS,
alive: true,
patternId,
spawnedAt: now,
burstAt: now + shellBurstDurationMs(vy, riseDecel),
riseDecel,
// 開花時の基準角: 玉ごとに打ち上げ回数由来の黄金角ステップで
// 変わる (shellBaseAngle)。スパイラル/回転パターンが毎回同じ
// 向きで開花しないためのもので、rng は消費しない (should-1)
spiralAngle: shellBaseAngle(this.launchCount),
rotationAngle: shellBaseAngle(this.launchCount),
}
this.launchCount++
this.state.enemies.push(enemy)
}

private updateEnemies(deltaMs: number): void {
if (!this.state) return
const state = this.state
state.enemies = state.enemies.filter(enemy => {
// 玉の物理: 一定減速で上昇する (spawnGuard の先読みと同規則)。
// 進行は純粋関数 advanceShell に寄せる (大きなフレーム落ちでは
// 行き過ぎた位置で開花する現行挙動も含め、そちらで固定する)
const advanced = advanceShell(enemy, state.elapsedMs, deltaMs)
enemy.vy = advanced.vy
enemy.x = advanced.x
enemy.y = advanced.y
if (advanced.burst) {
// 開花: パターンを 1 回だけ発射して玉は消える。scheduleDelay の
// 遅延発射は開花点のスナップショットから出る (burstShell 側の
// ctx.enemy がこの時点の座標を閉じ込める) ため、そのまま成立する
this.burstShell(enemy)
this.trailLayer.remove(enemy.id)
return false
}
return true
})
}

/** 開花: 玉のパターンを 1 回だけ発射する (#37。旧 enemyShoot の周回発射は廃止) */
private burstShell(enemy: Enemy): void {
if (!this.state) return
const state = this.state
const player = state.player
// 基準角は開花の入力として渡すだけ: パターン側は ref を進めず、
// 玉は開花と同時に除去されるため、ref の値を玉へ書き戻す処理は
// 置かない (旧書き戻しは書き戻し先が即除去される死んだ処理だった。
// #37 レビュー should-1)
firePattern(enemy.patternId, {
enemy: { x: enemy.x, y: enemy.y},
player: { x: player.x, y: player.y},
playerVelocity: { vx: player.vx, vy: player.vy},
now: state.elapsedMs,
spawn: input => this.spawnEnemyBullet(input),
scheduleDelay: (delayMs, fn) =>
this.scheduled.push({ fireAt: state.elapsedMs + delayMs, fn}),
spiralAngleRef: { value: enemy.spiralAngle},
rotationAngleRef: { value: enemy.rotationAngle},
})
}

/**
 * 敵弾オブジェクトの組み立て (spawnEnemyBullet とテストフックの
 * injectBulletDirect で共有)。id の採番もここで行う。
 * スポーン時ガードの判定と state への追加は呼び出し側の責務。
 */
private createEnemyBullet(input: IntegrationBulletSpec, spawnedAt: number): Bullet {
const bullet: Bullet = {
id: this.nextEntityId++,
x: input.x,
y: input.y,
vx: input.vx,
vy: input.vy,
// 見た目のコア半径 (v9): size * 0.55。実際の被弾判定はエリア滞留
// 方式で、この値は描画 (濃いコア) にのみ使う
radius: bulletHitboxRadius(input.size?? BULLET_DEFAULT_RADIUS),
alive: true,
color: input.color?? COLORS.enemyBullet,
size: input.size?? BULLET_DEFAULT_RADIUS,
spawnedAt,
lifespan: input.lifespan?? BULLET_DEFAULT_LIFESPAN_MS,
flags: input.flags?? {},
data: {
homingDelay: input.homingDelay,
wavePhase: input.wavePhase,
},
}
if (bullet.flags.twoStage) {
bullet.data.stageSwitchAt = spawnedAt + 500
}
return bullet
}

private spawnEnemyBullet(input: IntegrationBulletSpec): Bullet | null {
if (!this.state) return null
const bullet = this.createEnemyBullet(input, this.state.elapsedMs)
// 安全エリア保証 (spawnGuard): この弾を出すと先読み期間内に
// 全 9 エリアが同時に赤くなる (詰み) ならスポーンしない。
// 敵弾のスポーンは通常・遅延 (scheduleDelay) とも全てここを通る
if (
this.spawnGuard.wouldBlanketAllAreas(
bullet,
this.state.enemyBullets,
this.state.enemies,
this.state.player,
this.state.elapsedMs,
this.layout,
)
) {
return null
}
this.state.enemyBullets.push(bullet)
return bullet
}

private updateEnemyBullets(deltaMs: number): void {
if (!this.state) return
const dt = deltaMs / 1000
const state = this.state
const player = state.player
const homingTarget = { x: player.x, y: player.y}
const convergePoint = { x: this.layout.viewCenter.x, y: this.layout.viewCenter.y }
const twoStageTarget = { x: player.x, y: player.y, speed: TWO_STAGE_AIM_SPEED}
state.enemyBullets = state.enemyBullets.filter(bullet => {
// 凍結弾 (#32): シネマティック中は重力・振る舞い・位置積分・寿命/
// カリングの全てをスキップして完全停止させる (除去もしない)
if (
this.hitCinematic !== null &&
isFrozenBullet(bullet.id, this.hitCinematic.frozenBulletId)
) {
return true
}
this.gravity.applyTo(bullet, deltaMs)
applyBulletBehaviors(bullet, {
nowMs: state.elapsedMs,
dtMs: deltaMs,
homingTarget,
convergePoint,
twoStageBehavior: 'aim',
twoStageTarget,
})
bullet.x += bullet.vx * dt
bullet.y += bullet.vy * dt
const age = state.elapsedMs - bullet.spawnedAt
const bulletArea = this.layout.playArea
if (
age > bullet.lifespan ||
bullet.x < bulletArea.left - 60 ||
bullet.x > bulletArea.right + 60 ||
bullet.y < bulletArea.top - 60 ||
bullet.y > bulletArea.bottom + 60
) {
this.trailLayer.remove(bullet.id)
return false
}
return true
})
}

private processScheduled(): void {
if (!this.state) return
const now = this.state.elapsedMs
if (this.scheduled.length === 0) return
const remaining: ScheduledCallback[] = []
for (const item of this.scheduled) {
if (item.fireAt <= now) {
item.fn()
} else {
remaining.push(item)
}
}
this.scheduled = remaining
}

private updateTrailsAndDraw(): void {
if (!this.state) return
const state = this.state
const player = state.player

// カラスのトレイル (#32 レビュー N-1): シネマティック中は新規追加
// しない (凍結弾側の「新規追加しない」と対称にする)。既存の点は
// TrailLayer の通常の減衰で自然に消える。カラス自体の描画
// (drawCrow) は従来通りシネマティック中も行う
if (player.alive && this.hitCinematic === null) this.trailLayer.add(0, player.x, player.y, COLORS.player, 4)
for (const enemy of state.enemies) {
this.trailLayer.add(enemy.id, enemy.x, enemy.y, COLORS.enemy, 4)
}
for (const bullet of state.enemyBullets) {
// 凍結弾 (#32): トレイルへ新規追加しない。既存の点は TrailLayer の
// 通常の減衰で自然に消える (カリングで消すことはしない)
if (
this.hitCinematic !== null &&
isFrozenBullet(bullet.id, this.hitCinematic.frozenBulletId)
) {
continue
}
this.trailLayer.add(bullet.id, bullet.x, bullet.y, bullet.color, bullet.size)
}
this.trailLayer.update()
this.fizzleLayer.update(state.elapsedMs)

// 凍結位相時刻 (#32): シネマティック中はカラスと凍結弾の描画位相
// (揺れ・羽ばたき・脈動・瞬き・回転・子火花) を被弾フレームの時刻で
// 固定し、描画が全フレーム完全同一になるようにする
const phaseMs = this.hitCinematic?.frozenPhaseMs ?? state.elapsedMs

// カラスはドット化対象外の専用 Graphics へ鮮明に描く (#32)
const crowG = this.crowGraphics
crowG.clear()
if (player.alive || this.hitCinematic !== null) {
this.drawCrow(crowG, phaseMs)
}
// 打ち上げ玉・敵弾はドット化レイヤー内の Graphics へ描く (#32)
const g = this.fireworkGraphics
g.clear()
for (const enemy of state.enemies) {
this.drawRisingShell(g, enemy, state.elapsedMs)
}
for (const bullet of state.enemyBullets) {
// v9: 弾は「花火の火花」として描く (濃いコア = 判定相当の見せ方、周りは装飾)
const bulletPhaseMs =
this.hitCinematic !== null &&
isFrozenBullet(bullet.id, this.hitCinematic.frozenBulletId)
? phaseMs
: state.elapsedMs
drawFireworkBullet(g, bullet, bulletPhaseMs)
}
// ドット化レイヤーを低解像度 RT へ描き直す (#32)。renderer 未接続時は
// content が直接表示されているため何もしない
this.pixelLayer.update()
}

/**
 * ドット化レイヤー (#32) へ renderer を接続する。main.ts が
 * Application 生成後に 1 回だけ呼ぶ
 */
attachRenderer(renderer: PixelRenderer): void {
this.pixelLayer.attachRenderer(renderer)
}

/**
 * 八咫烏: ハロー + 地面の影 + 足元の脈動リング + 羽ばたく翼 + 体 + 金の嘴
 * + 中心の白点。
 * v8: 現在エリアをパネルで示すことはしない (パネルの色は危険/警告/選択先
 * の意味だけを保つ)。代わりにカラス自体の描画で「絶対に見失わない」こと
 * を担保する。暗いシルエットは明るい花火・赤パネル・写真背景のどこでも
 * 沈むため、輪郭は明るいリムで縁取り、背後に淡いハローを敷く。影と
 * 足元リングで接地感 (高度感) を出す。UI 的なステッカーにならないよう、
 * 追加要素はすべて自機の色 (シアン) と影の範囲に抑えている。
 */
private drawCrow(g: Graphics, elapsedMs: number): void {
if (!this.state) return
const player = this.state.player
// 点滅も含め時間依存要素は全て引数の elapsedMs で決める (#32: シネマ
// ティック中は凍結位相時刻が渡され、描画が完全に固定される)
const blink =
elapsedMs < this.state.invincibleUntilMs
? 0.55 + 0.45 * Math.sin(elapsedMs * 0.02)
: 1
const flap = Math.sin(elapsedMs * 0.018) * 5
const haloPulse = 1 + 0.07 * Math.sin(elapsedMs * 0.004)
// 待機揺れ (#25): 描画位置だけをわずかに揺らす。論理位置 (player.x/y)
// には加えないため、エリア判定が揺れで隣セルに誤認されることはない。
// 移動中も同じ揺れが乗り、ホバリング感が途切れない
const sway = hoverSwayOffset(elapsedMs)
const cx = player.x + sway.x
const cy = player.y + sway.y
// ハロー (背後の柔らかい光。明るい背景でも暗い背景でも自機の居場所を作る)
g.circle(cx, cy, 27 * haloPulse).fill({ color: COLORS.player, alpha: 0.07 * blink})
g.circle(cx, cy, 18 * haloPulse).fill({ color: COLORS.player, alpha: 0.1 * blink})
// 影 (見下ろし視点の高度感。v8 で少し濃く・大きくして接地を強める)
g.ellipse(cx, cy + 20, 17, 6.5).fill({ color: 0x000000, alpha: 0.45 * blink})
// 足元の脈動リング (影の縁を光らせる程度の、控えめな鼓動)
const ringPulse = 0.38 + 0.18 * Math.sin(elapsedMs * 0.005)
g.ellipse(cx, cy + 20, 19, 7.5).stroke({
width: 1.6,
color: COLORS.player,
alpha: ringPulse * blink,
})
const wingStroke = { width: 1.6, color: 0xbfefff, alpha: 0.85 * blink }
// 翼 (塗り + 明るいリム)
const leftWing = [
cx - 4,
cy - 2,
cx - 24,
cy - 8 - flap,
cx - 20,
cy + 8,
]
const rightWing = [
cx + 4,
cy - 2,
cx + 24,
cy - 8 - flap,
cx + 20,
cy + 8,
]
g.poly(leftWing).fill({ color: 0x1a2030, alpha: blink})
g.poly(leftWing).stroke(wingStroke)
g.poly(rightWing).fill({ color: 0x1a2030, alpha: blink})
g.poly(rightWing).stroke(wingStroke)
// 尾羽 (三本足ならぬ三枚尾: 八咫烏らしさ)
const tail = [cx - 5, cy + 8, cx, cy + 20, cx + 5, cy + 8]
g.poly(tail).fill({ color: 0x1a2030, alpha: blink})
g.poly(tail).stroke(wingStroke)
// 体と頭
g.circle(cx, cy, 10).fill({ color: 0x252c40, alpha: blink})
g.circle(cx, cy - 8, 6.5).fill({ color: 0x2e3752, alpha: blink})
// 嘴
g.poly([cx - 2.5, cy - 11, cx + 2.5, cy - 11, cx, cy - 17]).fill(
{ color: 0xffc933, alpha: blink},
)
// 中心の白点と縁取り: 体の輪郭は明るいリムで強く縁取る (v8)
g.circle(cx, cy, 10).stroke({ width: 2.2, color: 0xdffcff, alpha: 0.95 * blink})
g.circle(cx, cy - 8, 6.5).stroke({ width: 1.6, color: 0xdffcff, alpha: 0.9 * blink})
g.circle(cx, cy + 1, 3).fill({ color: 0xffffff, alpha: blink})
}

/**
 * 打ち上げ玉 (#37): 明るい芯 + 下向きの火花の尾 + ちらつき。
 * ドット化レイヤー (PixelFireworkLayer) 内の Graphics へ描くため、
 * 開花した星 (敵弾) と同じドット粒度で表示される。尾は上昇方向と
 * 逆 (下向き) に伸ばし、玉ごとの位相で長さと明滅が揺れる。
 * ちらつきは elapsedMs と玉 id だけで決まる決定論的な位相にする
 */
private drawRisingShell(g: Graphics, enemy: Enemy, elapsedMs: number): void {
const phase = enemy.id * 1.7
const flicker = 0.75 + 0.25 * Math.sin(elapsedMs * 0.045 + phase)
// 光晕
g.circle(enemy.x, enemy.y, enemy.radius * 1.9).fill({ color: COLORS.enemy, alpha: 0.13 * flicker})
// 下向きの火花の尾: 玉の真下から放射状に短い火花を 5 本、
// 位相で長さを変えながら落とす
for (let s = 0; s < 5; s++) {
const spread = (s - 2) * 0.22
const tailLen =
enemy.radius * (1.1 + 0.5 * Math.sin(elapsedMs * 0.03 + phase + s * 1.3))
const x2 = enemy.x + Math.sin(spread) * tailLen
const y2 = enemy.y + Math.cos(spread) * tailLen
g.moveTo(enemy.x, enemy.y + enemy.radius * 0.4).lineTo(x2, y2).stroke({
width: 2,
color: 0xffaa33,
alpha: 0.55 * flicker,
})
// 尾の先の火花 (点)
g.circle(x2, y2, 1.8).fill({ color: 0xffd166, alpha: 0.8 * flicker})
}
// 明るい芯 (外周の玉体 + 白熱した中心)
g.circle(enemy.x, enemy.y, enemy.radius * 0.62).fill({ color: COLORS.enemy, alpha: flicker})
g.circle(enemy.x, enemy.y, enemy.radius * 0.3).fill({ color: 0xfff3c4, alpha: flicker})
}

}
