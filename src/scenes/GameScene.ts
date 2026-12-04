import { Container, Graphics, Text, Ticker} from 'pixi.js'
import { COLORS} from '../constants/colors'
import { AerialBackground} from '../game/AerialBackground'
import {
AREA_COUNT,
areaCenter,
areaFromPoint,
areaIndexFromKeyCode,
areaNumber,
areaRect,
} from '../game/areas'
import { applyBulletBehaviors} from '../game/bulletBehaviors'
import { clamp} from '../game/collision'
import {
computeAreaDanger,
isDangerous,
isWarning,
RED_GRACE_MS,
trajectoryClearance,
} from '../game/danger'
import { GravityField} from '../game/GravityField'
import { bulletHitboxRadius, drawFireworkBullet } from '../game/bulletVisual'
import { Input} from '../game/Input'
import { TrailLayer} from '../game/Trail'
import { firePattern, PATTERN_COUNT} from '../game/patterns'
import {
Bullet,
BulletFlags,
Enemy,
GameState,
PLAY_AREA_BOTTOM,
PLAY_AREA_LEFT,
PLAY_AREA_RIGHT,
PLAY_AREA_TOP,
VIEW_HEIGHT,
VIEW_WIDTH,
} from '../types/GameState'

const ENEMY_SPAWN_INTERVAL_MS = 1000
const ENEMY_FALL_SPEED_MIN = 100
const ENEMY_FALL_SPEED_MAX = 200
const ENEMY_FIRE_INTERVAL_MIN = 800
const ENEMY_FIRE_INTERVAL_MAX = 1500
const BULLET_DEFAULT_LIFESPAN_MS = 6000
const BULLET_DEFAULT_RADIUS = 4
const ENEMY_RADIUS = 15
const TWO_STAGE_AIM_SPEED = 250

/** カラスの自動移動速度 (px/s)。エリア間を素早くホップする */
const CROW_MOVE_SPEED = 560
/** エリア内マイクロ回避の移動速度 (px/s) */
const CROW_MICRO_SPEED = 320
const MICRO_SAMPLE_INTERVAL_MS = 120
const SCORE_PER_SECOND = 10
const ESCAPE_BONUS = 50

/**
 * ニュース文体 (v4): 画面上部中央の文字は実況の発話ではなく「ニュース」。
 * 何が出現したか・何が起きているかを名詞句中心に端的に記す。
 * 括弧装飾 (【】・「」) や感嘆の実況口調は使わない。
 * 危険の告知 (どこが危険か) は v3 の方針通り文字では出さない。
 */
const NEWS_ITEMS = [
'花火大会\n会場上空',
'八咫烏\n上空を飛行中',
'花火\n打ち上げ継続中',
'重力源\n弾道に影響',
] as const

/**
 * 実況・解説の発話は音声字幕 (クローズドキャプション) として出す (v4)。
 * テレビの字幕放送の流儀: 黒帯の上に白文字、話者が替わると黄色を使う。
 * speaker: 'play' = 実況 (白)、'kaisetsu' = 解説 (黄)
 */
const CAPTION_LINES = [
{ text: '八咫烏が花火の間隙を縫って飛行中です', speaker: 'play'},
{ text: '打ち上げの間隔が少しずつ短くなってまいりました', speaker: 'play'},
{ text: '八咫烏の三本足は過去・現在・未来を掴むと言われます', speaker: 'kaisetsu'},
] as const
const CAPTION_CYCLE_MS = 7000
const CAPTION_VISIBLE_MS = 5600

/** L 字下帯のティッカー: 情報の羅列を左へ流し続ける (実在のニュースティッカー準拠) */
const TICKER_ITEMS = [
'会場 河川敷特設会場',
'打ち上げ予定 1万発',
'天候 晴れ',
'気温 24度',
'風速 北西の風 2メートル',
'観客 約8万人',
'交通 会場周辺は混雑',
'主催 花火大会実行委員会',
] as const
const TICKER_SEPARATOR = '　／　'
/** ティッカー速度 (px/s)。実放送の読み取り速度 (毎秒 全角4字程度) に合わせた値 */
const TICKER_SPEED_PX = 72
const TICKER_LEFT = 120

/** 上部スーパーの光学センタリング目標: L 字左帯を除いた映像エリアの左右中心 */
const NEWS_SUPER_CENTER_X = (PLAY_AREA_LEFT + PLAY_AREA_RIGHT) / 2

/**
 * ニュース枠の書体 (v4): 実在の放送テロップに倣い角ゴシック系を指定する。
 * 文字サイズは画面高 600 に対する比率で設計した (根拠は REPORT 参照):
 * 上部ニュース 24px (4.0%) / 字幕 19px (3.2%) / ティッカー 17px (2.8%) /
 * L 字側帯 13〜16px (2.2〜2.7%)。
 */
const NEWS_FONT_FAMILY = "'Hiragino Kaku Gothic ProN', 'Hiragino Sans', 'Noto Sans JP', sans-serif"

type ScheduledCallback = { fireAt: number; fn: () => void}

export class GameScene extends Container {
onGameOver: ((score: number) => void) | null = null

private state: GameState | null = null
private input: Input
private gravity: GravityField
private background = new AerialBackground()
private playLayer = new Container()
private gridGraphics = new Graphics()
private gridLabels: Text[] = []
private trailLayer = new TrailLayer()
private entityGraphics = new Graphics()
private uiLayer = new Container()
private scoreText!: Text
private areaText!: Text
private newsLineTexts: Text[] = []
private newsInkOffsetCache = new Map<string, number>()
private newsAppliedOffsets: number[] = []
private captionBand!: Graphics
private captionText!: Text
private tickerText!: Text
private tickerCopyWidth = 0
private moveIndicator = new Graphics()
private indicatorClearAt = 0
private nextEntityId = 1
private scheduled: ScheduledCallback[] = []

// --- 9 エリア仕様の状態 (notes「スマホ操作の再設計案」) ---
private selectedArea = 7
private path: { x: number; y: number}[] = []
private microOffset = { x: 0, y: 0}
private microSampleAt = 0
private dangerScores: number[] = new Array<number>(AREA_COUNT).fill(0)
private redSince: (number | null)[] = new Array<number | null>(AREA_COUNT).fill(null)
private nextScoreAt = 1000
private newsPriority: { text: string; until: number} | null = null
private newsShown = ''
private captionShown = ''
private captionVisible = false

constructor() {
super()
this.input = new Input()
// 重力源のたま（オーブ）はデバッグ／弾幕実験モード専用の表示。
// 通常ゲームでは出さない（重力の効果自体はそのまま効く）。
this.gravity = new GravityField({ showMarkers: false })

this.addChild(this.background.container)
this.addChild(this.playLayer)
this.playLayer.addChild(this.gridGraphics)
this.playLayer.addChild(this.trailLayer.container)
this.playLayer.addChild(this.gravity.container)
this.playLayer.addChild(this.entityGraphics)
this.playLayer.addChild(this.moveIndicator)

this.buildGridLabels()
this.buildUI()
this.addChild(this.uiLayer)

// タッチ/クリック: タップしたエリアを選択 (指で自機を隠さない)
this.input.attachPointer(this, VIEW_WIDTH, VIEW_HEIGHT)
this.input.onAction(action => {
if (!this.state || this.state.gameOver) return
this.selectArea(areaFromPoint(action.x, action.y))
this.drawMoveIndicator(action.x, action.y)
})

// テンキー / 数字キー: キーの数字 = エリア表示番号
window.addEventListener('keydown', event => {
if (!this.visible ||!this.state || this.state.gameOver) return
const index = areaIndexFromKeyCode(event.code)
if (index!== null) {
event.preventDefault()
this.selectArea(index)
}
})
}

initWithState(state: GameState): void {
this.state = state
this.scheduled = []
this.nextEntityId = 1
this.selectedArea = areaFromPoint(state.player.x, state.player.y)
this.path = []
this.microOffset = { x: 0, y: 0}
this.dangerScores = new Array<number>(AREA_COUNT).fill(0)
this.redSince = new Array<number | null>(AREA_COUNT).fill(null)
this.nextScoreAt = 1000
this.newsPriority = null
this.newsShown = ''
this.captionShown = ''
this.captionVisible = false
this.input.resetState()
this.trailLayer.clear()
this.moveIndicator.clear()
this.entityGraphics.clear()
this.updateUI()
// 開始直後は「何が出現したか」をニュースとして短く出す
this.setNews('八咫烏\n会場上空に出現', 3500)
}

update(ticker: Ticker): void {
if (!this.state) return
const deltaMs = ticker.deltaMS
if (this.state.gameOver) return

this.state.elapsedMs += deltaMs

this.background.update(this.state.elapsedMs)
this.gravity.update(deltaMs)
this.processScheduled()
this.updatePlayerMovement(deltaMs)
this.updateBullets(deltaMs)
this.updateEnemies(deltaMs)
this.updateEnemyBullets(deltaMs)
this.spawnEnemiesIfNeeded()
this.updateDanger()
this.updateSurvivalScore()
this.updateTrailsAndDraw()
this.drawGrid()
this.tickIndicators()
this.updateNewsAndCaptions()
this.updateUI()

if (!this.state.player.alive &&!this.state.gameOver) {
this.state.gameOver = true
this.onGameOver?.(this.state.score)
}
}

// ---------------------------------------------------------------- 9エリア

/** エリア選択: 経路は弾を避けるよう自動で組む (直線で突っ切らない) */
private selectArea(index: number): void {
if (!this.state) return
const player = this.state.player
const currentArea = areaFromPoint(player.x, player.y)
if (index!== currentArea && isDangerous(this.dangerScores[currentArea])) {
// 赤エリアからの離脱ボーナス (神回避)。
// v4: 上部テキストはニュース文体に統一し、感嘆符なしの名詞句で記す
this.state.score += ESCAPE_BONUS
this.setNews(`神回避\n離脱ボーナス +${ESCAPE_BONUS}`, 2200)
}
this.selectedArea = index
this.path = this.planPath({ x: player.x, y: player.y}, index)
this.microSampleAt = 0
}

/** 弾道との最小距離が最大になる経路候補を選ぶ */
private planPath(from: { x: number; y: number}, targetIndex: number): { x: number; y: number}[] {
if (!this.state) return []
const goal = areaCenter(targetIndex)
if (Math.hypot(goal.x - from.x, goal.y - from.y) < 4) return []
const bullets = this.state.enemyBullets
const candidates: { x: number; y: number}[][] = [
[goal],
[
{ x: goal.x, y: from.y},
goal,
],
[
{ x: from.x, y: goal.y},
goal,
],
[areaCenter(4), goal],
]
let best: { x: number; y: number}[] = candidates[0]
let bestScore = Number.NEGATIVE_INFINITY
for (const route of candidates) {
let clearance = Number.POSITIVE_INFINITY
let length = 0
let prev = from
for (const wp of route) {
const segLen = Math.hypot(wp.x - prev.x, wp.y - prev.y)
length += segLen
const steps = Math.max(1, Math.floor(segLen / 24))
for (let s = 0; s <= steps; s++) {
const x = prev.x + ((wp.x - prev.x) * s) / steps
const y = prev.y + ((wp.y - prev.y) * s) / steps
const c = trajectoryClearance(x, y, bullets, 0.8)
if (c < clearance) clearance = c
}
prev = wp
}
const score = Math.min(clearance, 220) - length * 0.05
if (score > bestScore) {
bestScore = score
best = route
}
}
return best
}

private updatePlayerMovement(deltaMs: number): void {
if (!this.state) return
const dt = deltaMs / 1000
const player = this.state.player

if (this.path.length > 0) {
const target = this.path[0]
const dx = target.x - player.x
const dy = target.y - player.y
const dist = Math.hypot(dx, dy)
const step = CROW_MOVE_SPEED * dt
if (dist <= step) {
player.x = target.x
player.y = target.y
this.path.shift()
} else {
player.x += (dx / dist) * step
player.y += (dy / dist) * step
}
} else {
// エリア内マイクロ回避: 中心付近で最も弾道から遠いオフセットへ寄り続ける
if (this.state.elapsedMs - this.microSampleAt >= MICRO_SAMPLE_INTERVAL_MS) {
this.microSampleAt = this.state.elapsedMs
this.microOffset = this.pickMicroOffset()
}
const center = areaCenter(this.selectedArea)
const desiredX = center.x + this.microOffset.x
const desiredY = center.y + this.microOffset.y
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

player.x = clamp(player.x, PLAY_AREA_LEFT + player.radius, PLAY_AREA_RIGHT - player.radius)
player.y = clamp(player.y, PLAY_AREA_TOP + player.radius, PLAY_AREA_BOTTOM - player.radius)
}

private pickMicroOffset(): { x: number; y: number} {
if (!this.state) return { x: 0, y: 0}
const rect = areaRect(this.selectedArea)
const center = areaCenter(this.selectedArea)
const bullets = this.state.enemyBullets
const inset = 40
let best = { x: 0, y: 0}
let bestScore = Number.NEGATIVE_INFINITY
for (const ox of [-64, -32, 0, 32, 64]) {
for (const oy of [-52, -26, 0, 26, 52]) {
const x = clamp(center.x + ox, rect.x + inset, rect.x + rect.width - inset)
const y = clamp(center.y + oy, rect.y + inset, rect.y + rect.height - inset)
const clearance = Math.min(trajectoryClearance(x, y, bullets, 0.7), 170)
const score = clearance - Math.hypot(x - center.x, y - center.y) * 0.18
if (score > bestScore) {
bestScore = score
best = { x: x - center.x, y: y - center.y}
}
}
}
return best
}

/** 実際の弾の分布から危険度を算出し、赤エリア滞留 1 秒で被弾にする */
private updateDanger(): void {
if (!this.state) return
const state = this.state
const now = state.elapsedMs
this.dangerScores = computeAreaDanger(state.enemyBullets, state.enemies)
const playerArea = areaFromPoint(state.player.x, state.player.y)
for (let i = 0; i < AREA_COUNT; i++) {
if (isDangerous(this.dangerScores[i])) {
if (this.redSince[i] === null) {
this.redSince[i] = now
// v3: 危険の告知は赤い予告エリアの見た目だけで行う。
// 「どこが危険か」を伝える字幕テキストは出さない (kako 指示)
}
} else {
this.redSince[i] = null
}
}
const since = this.redSince[playerArea]
if (since!== null && now - since >= RED_GRACE_MS && state.elapsedMs >= state.invincibleUntilMs) {
state.player.alive = false
}
}

private updateSurvivalScore(): void {
if (!this.state) return
while (this.state.elapsedMs >= this.nextScoreAt) {
this.state.score += SCORE_PER_SECOND
this.nextScoreAt += 1000
}
}

// -------------------------------------------------------------------- UI

private buildGridLabels(): void {
for (let i = 0; i < AREA_COUNT; i++) {
const rect = areaRect(i)
const label = new Text({
text: String(areaNumber(i)),
style: {
fontFamily: 'sans-serif',
fontSize: 22,
fill: 0xffffff,
fontWeight: 'bold',
},
})
label.x = rect.x + 12
label.y = rect.y + 8
label.alpha = 0.45
this.gridLabels.push(label)
this.playLayer.addChild(label)
}
}

private buildUI(): void {
// L 字ニュース枠: 左縦帯 + 下横帯 (画面固定・背景が傾いても揺れない)
const leftBar = new Graphics()
leftBar.rect(0, 0, PLAY_AREA_LEFT, VIEW_HEIGHT).fill({ color: COLORS.newsNavy, alpha: 0.94})
leftBar.rect(0, 0, PLAY_AREA_LEFT, 56).fill({ color: COLORS.newsRed})
this.uiLayer.addChild(leftBar)

const liveText = new Text({
text: 'LIVE',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 18, fill: 0xffffff, fontWeight: 'bold'},
})
liveText.anchor.set(0.5)
liveText.x = PLAY_AREA_LEFT / 2
liveText.y = 28
this.uiLayer.addChild(liveText)

// 左帯の見出し (v5): 実際の放送の L 字画面を実測して決めた。
// NHK の L 字 (2021 年・2024 年の特設ニュース実フレーム) では、左帯の
// 縦書き見出しは 1 項目だけを画面高の約 5.5〜6.3% (字送り) で流す。
// 600px では 33〜38px 相当になるため、36px / 字送り 38px にした。
// 実放送に倣い、帯には小さい項目を積まず見出し 1 本に絞る
// (旧来の小さい STAGE 縦書きは廃止した)。
const vertical = new Text({
text: '花\n火\n大\n会\n打\nち\n上\nげ\n実\n施\n中',
style: {
fontFamily: NEWS_FONT_FAMILY,
fontSize: 36,
fill: 0xffffff,
fontWeight: 'bold',
align: 'center',
lineHeight: 38,
},
})
vertical.anchor.set(0.5, 0)
vertical.x = PLAY_AREA_LEFT / 2
vertical.y = 70
this.uiLayer.addChild(vertical)

const bottomBar = new Graphics()
bottomBar
.rect(0, PLAY_AREA_BOTTOM, VIEW_WIDTH, VIEW_HEIGHT - PLAY_AREA_BOTTOM)
.fill({ color: COLORS.newsNavy, alpha: 0.96})
bottomBar.rect(0, PLAY_AREA_BOTTOM, 108, VIEW_HEIGHT - PLAY_AREA_BOTTOM).fill({
color: COLORS.newsRed,
})
this.uiLayer.addChild(bottomBar)

const sokuhou = new Text({
text: '速報',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 20, fill: 0xffffff, fontWeight: 'bold'},
})
sokuhou.anchor.set(0.5)
sokuhou.x = 54
sokuhou.y = PLAY_AREA_BOTTOM + 20
this.uiLayer.addChild(sokuhou)

// 下帯はティッカー (v4): 情報項目の羅列が左へ流れ続ける。
// 左端の「速報」ブロックはティッカーの見出しとして固定し、その右を
// マスクした表示領域にしてテキストだけをスクロールさせる
const tickerClip = new Graphics()
tickerClip
.rect(TICKER_LEFT, PLAY_AREA_BOTTOM, VIEW_WIDTH - TICKER_LEFT, VIEW_HEIGHT - PLAY_AREA_BOTTOM)
.fill({ color: 0xffffff})
const tickerContainer = new Container()
tickerContainer.mask = tickerClip
this.uiLayer.addChild(tickerClip)
this.uiLayer.addChild(tickerContainer)

const tickerOneSet = TICKER_ITEMS.join(TICKER_SEPARATOR) + TICKER_SEPARATOR
this.tickerText = new Text({
text: tickerOneSet,
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 17, fill: 0xeaf2ff},
})
this.tickerText.anchor.set(0, 0.5)
this.tickerText.y = PLAY_AREA_BOTTOM + 20
this.tickerCopyWidth = this.tickerText.width
this.tickerText.text = tickerOneSet.repeat(3)
tickerContainer.addChild(this.tickerText)

// 上部ニュース (v2 の緊急字幕の器を継承し、v4 で文体をニュースに統一):
// 画面上部中央へ白文字・複数行。背景の色付き帯は敷かず、可読性は太字の
// 白 + 黒の縁取りと薄い影で担保する (緊急速報の字幕と同じ流儀)。
// v7: 行ごとに Text を分け、各行の「インク (実際に塗られる字形) の中心」が
// 映像エリアの左右中央 (NEWS_SUPER_CENTER_X) に来るよう光学センタリングする。従来は複数行
// Text の送り幅 (advance) 中心で揃えていたため、字形のインク中心が最大で
// 約 1.5px 左に寄って見えた。実測と補正方法は setNewsSuper /
// measureNewsInkOffset を参照。

// 音声字幕 (v4): 実況・解説の発話は字幕放送の流儀で、映像領域の下部に
// 黒帯 + 白文字 (話者が替われば黄色) で出す。上部ニュースとは別系統
this.captionBand = new Graphics()
this.uiLayer.addChild(this.captionBand)
this.captionText = new Text({
text: '',
style: {
fontFamily: NEWS_FONT_FAMILY,
fontSize: 19,
fill: 0xffffff,
fontWeight: 'bold',
align: 'center',
},
})
this.captionText.anchor.set(0.5, 0.5)
this.captionText.x = (PLAY_AREA_LEFT + VIEW_WIDTH) / 2
this.captionText.y = PLAY_AREA_BOTTOM - 24
this.uiLayer.addChild(this.captionText)

// 右上の生中継バッジ
const bug = new Graphics()
bug
.rect(VIEW_WIDTH - 176, 10, 166, 26)
.fill({ color: 0x000000, alpha: 0.55})
.stroke({ width: 1, color: COLORS.newsRed})
this.uiLayer.addChild(bug)
const bugText = new Text({
text: 'LIVE 花火大会 上空',
style: { fontFamily: NEWS_FONT_FAMILY, fontSize: 13, fill: 0xffffff, fontWeight: 'bold'},
})
bugText.anchor.set(0, 0.5)
bugText.x = VIEW_WIDTH - 166
bugText.y = 23
this.uiLayer.addChild(bugText)

this.scoreText = new Text({
text: 'スコア: 0',
style: { fontFamily: 'sans-serif', fontSize: 22, fill: 0xffffff, fontWeight: 'bold'},
})
this.scoreText.x = PLAY_AREA_LEFT + 16
this.scoreText.y = 10
this.uiLayer.addChild(this.scoreText)

this.areaText = new Text({
text: 'エリア: 2',
style: { fontFamily: 'sans-serif', fontSize: 14, fill: 0xbfe3ff},
})
this.areaText.x = PLAY_AREA_LEFT + 16
this.areaText.y = 40
this.uiLayer.addChild(this.areaText)
}

private updateUI(): void {
if (!this.state) return
this.scoreText.text = `スコア: ${this.state.score}`
const current = areaFromPoint(this.state.player.x, this.state.player.y)
// v3: HUD にも危険の文字告知は出さない (赤い予告エリアが伝える)
this.areaText.text = `エリア: ${areaNumber(current)}`
for (let i = 0; i < AREA_COUNT; i++) {
this.gridLabels[i].alpha = i === this.selectedArea? 0.95: 0.4
}
}

private setNews(text: string, durationMs: number): void {
if (!this.state) return
this.newsPriority = { text, until: this.state.elapsedMs + durationMs}
}

/**
 * 上部ニュース (スーパー) を行単位で表示する (v7)。
 * 各行を独立した Text にし、行ごとに「インク中心」が映像エリアの
 * 左右中央 (NEWS_SUPER_CENTER_X = L 字左帯を除いた中心) へ来るよう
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
// +0.5 はラスタライズ時の半画素丸めの補償 (実測で残差が -1.0px に
// 張り付いたため。詳細は v7 レポートの実測表を参照)
t.x = NEWS_SUPER_CENTER_X - applied + 0.5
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
t.x = NEWS_SUPER_CENTER_X - rendered + 0.5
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
 */
private renderedInkOffsetCache = new Map<string, number | null>()

private measureRenderedInkOffset(t: Text): number | null {
const key = t.text
if (this.renderedInkOffsetCache.has(key)) return this.renderedInkOffsetCache.get(key) ?? null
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
let minX = Infinity
let maxX = -Infinity
for (let y = 0; y < h; y++) {
for (let x = 0; x < w; x++) {
const idx = (y * w + x) * 4
// 白文字の塗りだけを数える (縁取りと影は黒なので混ざらない)
if (data[idx + 3] > 10 && data[idx] > 230 && data[idx + 1] > 230 && data[idx + 2] > 230) {
if (x < minX) minX = x
if (x > maxX) maxX = x
}
}
}
if (maxX >= minX) {
const resolution = source?.resolution ?? 1
offset = ((minX + maxX) / 2 - w / 2) / resolution
}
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
let minX = Infinity
let maxX = -Infinity
for (let y = 0; y < cv.height; y++) {
for (let x = 0; x < cv.width; x++) {
if (data[(y * cv.width + x) * 4 + 3] > 10) {
if (x < minX) minX = x
if (x > maxX) maxX = x
}
}
}
if (maxX >= minX) {
offset = (minX + maxX) / 2 - pad - advance / 2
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

// 上部ニュース: 優先項目 (出現・神回避) があればそれ、無ければ
// 事実の短文を 6 秒ごとに切り替える
let text: string
if (this.newsPriority && now < this.newsPriority.until) {
text = this.newsPriority.text
} else {
text = NEWS_ITEMS[Math.floor(now / 6000) % NEWS_ITEMS.length]
}
if (text!== this.newsShown) {
this.newsShown = text
this.setNewsSuper(text)
}
this.refineNewsCentering()

// ティッカー: 経過時間からオフセットを決め、1 セット分で循環させる
if (this.tickerCopyWidth > 0) {
const offset = ((now / 1000) * TICKER_SPEED_PX) % this.tickerCopyWidth
this.tickerText.x = TICKER_LEFT - offset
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
const centerX = (PLAY_AREA_LEFT + VIEW_WIDTH) / 2
const bandW = this.captionText.width + 36
const bandH = 36
this.captionBand.clear()
this.captionBand
.rect(centerX - bandW / 2, PLAY_AREA_BOTTOM - 42, bandW, bandH)
.fill({ color: 0x000000, alpha: 0.85})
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
const score = this.dangerScores[i]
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
if (i === this.selectedArea) {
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
// 自機が赤エリアにいる間、残り猶予を上端バーで示す
if (i === playerArea && this.redSince[i]!== null) {
const remain = 1 - (state.elapsedMs - (this.redSince[i] as number)) / RED_GRACE_MS
if (remain > 0) {
g.rect(rect.x, rect.y, rect.width * remain, 6).fill({ color: 0xffffff, alpha: 0.9})
}
}
}
}

private updateBullets(deltaMs: number): void {
if (!this.state) return
const dt = deltaMs / 1000
const state = this.state
state.bullets = state.bullets.filter(bullet => {
bullet.x += bullet.vx * dt
bullet.y += bullet.vy * dt
if (
bullet.x < PLAY_AREA_LEFT - 10 ||
bullet.x > PLAY_AREA_RIGHT + 10 ||
bullet.y < PLAY_AREA_TOP - 10 ||
bullet.y > PLAY_AREA_BOTTOM + 10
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
this.spawnEnemy()
}

private spawnEnemy(): void {
if (!this.state) return
const x = PLAY_AREA_LEFT + 50 + Math.random() * (PLAY_AREA_RIGHT - PLAY_AREA_LEFT - 100)
const enemy: Enemy = {
id: this.nextEntityId++,
x,
y: PLAY_AREA_TOP - 20,
vx: 0,
vy: ENEMY_FALL_SPEED_MIN + Math.random() * (ENEMY_FALL_SPEED_MAX - ENEMY_FALL_SPEED_MIN),
radius: ENEMY_RADIUS,
alive: true,
patternId: 1 + Math.floor(Math.random() * PATTERN_COUNT),
spawnedAt: this.state.elapsedMs,
shootIntervalMs:
ENEMY_FIRE_INTERVAL_MIN +
Math.random() * (ENEMY_FIRE_INTERVAL_MAX - ENEMY_FIRE_INTERVAL_MIN),
nextShootAt: this.state.elapsedMs + 1500,
spiralAngle: 0,
rotationAngle: 0,
}
this.state.enemies.push(enemy)
}

private updateEnemies(deltaMs: number): void {
if (!this.state) return
const dt = deltaMs / 1000
const state = this.state
state.enemies = state.enemies.filter(enemy => {
enemy.x += enemy.vx * dt
enemy.y += enemy.vy * dt
if (enemy.y > PLAY_AREA_BOTTOM + 30) {
this.trailLayer.remove(enemy.id)
return false
}
if (state.elapsedMs >= enemy.nextShootAt) {
this.enemyShoot(enemy)
enemy.nextShootAt = state.elapsedMs + enemy.shootIntervalMs
}
return true
})
}

private enemyShoot(enemy: Enemy): void {
if (!this.state) return
const state = this.state
const player = state.player
const spiralRef = { value: enemy.spiralAngle}
const rotationRef = { value: enemy.rotationAngle}
firePattern(enemy.patternId, {
enemy: { x: enemy.x, y: enemy.y},
player: { x: player.x, y: player.y},
playerVelocity: { vx: player.vx, vy: player.vy},
now: state.elapsedMs,
spawn: input => this.spawnEnemyBullet(input),
scheduleDelay: (delayMs, fn) =>
this.scheduled.push({ fireAt: state.elapsedMs + delayMs, fn}),
spiralAngleRef: spiralRef,
rotationAngleRef: rotationRef,
})
enemy.spiralAngle = spiralRef.value
enemy.rotationAngle = rotationRef.value
}

private spawnEnemyBullet(input: {
x: number
y: number
vx: number
vy: number
color?: number
size?: number
lifespan?: number
flags?: BulletFlags
homingDelay?: number
wavePhase?: number
}): Bullet | null {
if (!this.state) return null
const bullet: Bullet = {
id: this.nextEntityId++,
x: input.x,
y: input.y,
vx: input.vx,
vy: input.vy,
// 当たり判定は見た目より小さい (v9): 濃いコアの半径 = size * 0.55
radius: bulletHitboxRadius(input.size?? BULLET_DEFAULT_RADIUS),
alive: true,
color: input.color?? COLORS.enemyBullet,
size: input.size?? BULLET_DEFAULT_RADIUS,
spawnedAt: this.state.elapsedMs,
lifespan: input.lifespan?? BULLET_DEFAULT_LIFESPAN_MS,
flags: input.flags?? {},
data: {
homingDelay: input.homingDelay,
wavePhase: input.wavePhase,
},
}
if (bullet.flags.twoStage) {
bullet.data.stageSwitchAt = this.state.elapsedMs + 500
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
const convergePoint = { x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2}
const twoStageTarget = { x: player.x, y: player.y, speed: TWO_STAGE_AIM_SPEED}
state.enemyBullets = state.enemyBullets.filter(bullet => {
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
if (
age > bullet.lifespan ||
bullet.x < PLAY_AREA_LEFT - 60 ||
bullet.x > PLAY_AREA_RIGHT + 60 ||
bullet.y < PLAY_AREA_TOP - 60 ||
bullet.y > PLAY_AREA_BOTTOM + 60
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

if (player.alive) this.trailLayer.add(0, player.x, player.y, COLORS.player, 4)
for (const enemy of state.enemies) {
this.trailLayer.add(enemy.id, enemy.x, enemy.y, COLORS.enemy, 4)
}
for (const bullet of state.enemyBullets) {
this.trailLayer.add(bullet.id, bullet.x, bullet.y, bullet.color, bullet.size)
}
this.trailLayer.update()

const g = this.entityGraphics
g.clear()
if (player.alive) {
this.drawCrow(g, state.elapsedMs)
}
for (const enemy of state.enemies) {
this.drawFireworkShell(g, enemy, state.elapsedMs)
}
for (const bullet of state.enemyBullets) {
// v9: 弾は「花火の火花」として描く (濃いコア = 当たり判定、周りは装飾)
drawFireworkBullet(g, bullet, state.elapsedMs)
}
}

/**
 * 八咫烏: ハロー + 地面の影 + 足元の脈動リング + 羽ばたく翼 + 体 + 金の嘴
 * + 当たり判定コア。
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
const blink =
this.state.elapsedMs < this.state.invincibleUntilMs
? 0.55 + 0.45 * Math.sin(this.state.elapsedMs * 0.02)
: 1
const flap = Math.sin(elapsedMs * 0.018) * 5
const haloPulse = 1 + 0.07 * Math.sin(elapsedMs * 0.004)
// ハロー (背後の柔らかい光。明るい背景でも暗い背景でも自機の居場所を作る)
g.circle(player.x, player.y, 27 * haloPulse).fill({ color: COLORS.player, alpha: 0.07 * blink})
g.circle(player.x, player.y, 18 * haloPulse).fill({ color: COLORS.player, alpha: 0.1 * blink})
// 影 (見下ろし視点の高度感。v8 で少し濃く・大きくして接地を強める)
g.ellipse(player.x, player.y + 20, 17, 6.5).fill({ color: 0x000000, alpha: 0.45 * blink})
// 足元の脈動リング (影の縁を光らせる程度の、控えめな鼓動)
const ringPulse = 0.38 + 0.18 * Math.sin(elapsedMs * 0.005)
g.ellipse(player.x, player.y + 20, 19, 7.5).stroke({
width: 1.6,
color: COLORS.player,
alpha: ringPulse * blink,
})
const wingStroke = { width: 1.6, color: 0xbfefff, alpha: 0.85 * blink }
// 翼 (塗り + 明るいリム)
const leftWing = [
player.x - 4,
player.y - 2,
player.x - 24,
player.y - 8 - flap,
player.x - 20,
player.y + 8,
]
const rightWing = [
player.x + 4,
player.y - 2,
player.x + 24,
player.y - 8 - flap,
player.x + 20,
player.y + 8,
]
g.poly(leftWing).fill({ color: 0x1a2030, alpha: blink})
g.poly(leftWing).stroke(wingStroke)
g.poly(rightWing).fill({ color: 0x1a2030, alpha: blink})
g.poly(rightWing).stroke(wingStroke)
// 尾羽 (三本足ならぬ三枚尾: 八咫烏らしさ)
const tail = [player.x - 5, player.y + 8, player.x, player.y + 20, player.x + 5, player.y + 8]
g.poly(tail).fill({ color: 0x1a2030, alpha: blink})
g.poly(tail).stroke(wingStroke)
// 体と頭
g.circle(player.x, player.y, 10).fill({ color: 0x252c40, alpha: blink})
g.circle(player.x, player.y - 8, 6.5).fill({ color: 0x2e3752, alpha: blink})
// 嘴
g.poly([player.x - 2.5, player.y - 11, player.x + 2.5, player.y - 11, player.x, player.y - 17]).fill(
{ color: 0xffc933, alpha: blink},
)
// コア (判定点) と縁取り: 体の輪郭は明るいリムで強く縁取る (v8)
g.circle(player.x, player.y, 10).stroke({ width: 2.2, color: 0xdffcff, alpha: 0.95 * blink})
g.circle(player.x, player.y - 8, 6.5).stroke({ width: 1.6, color: 0xdffcff, alpha: 0.9 * blink})
g.circle(player.x, player.y + 1, 3).fill({ color: 0xffffff, alpha: blink})
}

/** 花火玉: 光晕 + 回転する星形の導火 + 芯 */
private drawFireworkShell(g: Graphics, enemy: Enemy, elapsedMs: number): void {
const rot = elapsedMs * 0.003 + enemy.id * 1.7
g.circle(enemy.x, enemy.y, enemy.radius * 1.9).fill({ color: COLORS.enemy, alpha: 0.13})
for (let s = 0; s < 8; s++) {
const a = rot + (s * Math.PI) / 4
const x2 = enemy.x + Math.cos(a) * enemy.radius * 1.25
const y2 = enemy.y + Math.sin(a) * enemy.radius * 1.25
g.moveTo(enemy.x, enemy.y).lineTo(x2, y2).stroke({
width: 2,
color: 0xff8855,
alpha: 0.8,
})
}
g.circle(enemy.x, enemy.y, enemy.radius * 0.62).fill({ color: COLORS.enemy})
g.circle(enemy.x, enemy.y, enemy.radius * 0.3).fill({ color: 0xffd166})
}

private drawMoveIndicator(x: number, y: number): void {
this.moveIndicator.clear()
this.moveIndicator.circle(x, y, 20).fill({ color: COLORS.moveIndicator, alpha: 0.3})
this.indicatorClearAt = (this.state?.elapsedMs?? 0) + 500
}

private tickIndicators(): void {
if (!this.state) return
if (this.state.elapsedMs >= this.indicatorClearAt) {
this.moveIndicator.clear()
}
}
}
