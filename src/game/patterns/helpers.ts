import { PatternContext } from './types'

export const angleTo = (
  ax: number,
  ay: number,
  bx: number,
  by: number
): number => Math.atan2(by - ay, bx - ax)

export const baseAngle = (ctx: PatternContext): number =>
  angleTo(ctx.enemy.x, ctx.enemy.y, ctx.player.x, ctx.player.y)

export const fan = (
  ctx: PatternContext,
  count: number,
  spread: number,
  speed: number
): void => {
  const base = baseAngle(ctx)
  for (let i = 0; i < count; i += 1) {
    const angle = base + (i - (count - 1) / 2) * spread
    ctx.spawn({
      x: ctx.enemy.x,
      y: ctx.enemy.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    })
  }
}

export const ring = (
  ctx: PatternContext,
  count: number,
  speed: number,
  color?: number
): void => {
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count
    ctx.spawn({
      x: ctx.enemy.x,
      y: ctx.enemy.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
    })
  }
}

/**
 * スパイラルの 1 ステップあたりの角度進行 (rad)。1 回の fire で
 * steps ステップ進めても渦として読める値 (#37 の一発完結化)
 */
export const SPIRAL_STEP_ANGLE = 0.36

/**
 * スパイラルを 1 回の呼び出しで完結させる (#37): 腕の本数 × ステップ数
 * 分の星を、ステップごとに SPIRAL_STEP_ANGLE ずつ角度を進めながら出す。
 * 基準角は ctx.spiralAngleRef (開花時の基準角) で、呼び出しでは進めない
 * (繰り返し発射で形を作る旧方式は廃止)
 */
export const spiral = (
  ctx: PatternContext,
  arms: number,
  steps: number,
  speed: number
): void => {
  const offset = ctx.spiralAngleRef.value
  for (let step = 0; step < steps; step += 1) {
    for (let arm = 0; arm < arms; arm += 1) {
      const angle = offset + step * SPIRAL_STEP_ANGLE + (Math.PI * 2 * arm) / arms
      ctx.spawn({
        x: ctx.enemy.x,
        y: ctx.enemy.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
      })
    }
  }
}

/**
 * 回転弾幕を 1 回の呼び出しで完結させる (#37): count 方向の輪を
 * rings 重、重ごとに ringStep (rad) ずつ回転オフセットを進めて出し、
 * ピンホイール状にする。基準角は ctx.rotationAngleRef (開花時の基準角)
 * で、呼び出しでは進めない
 */
export const rotating = (
  ctx: PatternContext,
  count: number,
  rings: number,
  ringStep: number,
  speed: number
): void => {
  const offset = ctx.rotationAngleRef.value
  for (let ringIndex = 0; ringIndex < rings; ringIndex += 1) {
    for (let i = 0; i < count; i += 1) {
      const angle = offset + ringIndex * ringStep + (Math.PI * 2 * i) / count
      ctx.spawn({
        x: ctx.enemy.x,
        y: ctx.enemy.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
      })
    }
  }
}
