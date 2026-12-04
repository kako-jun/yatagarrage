/**
 * 画素データから白インクを測る純粋関数群。
 *
 * GameScene の measureRenderedInkOffset / measureNewsInkOffset が
 * 行っていた走査の中核を、DOM / Pixi 非依存で切り出したもの。
 * テクスチャ取得・例外処理・キャッシュ管理は呼び出し側に残る。
 *
 * 白インクの判定基準は全経路で共通: alpha > 10 かつ R, G, B 全て > 230。
 */

/**
 * RGBA 画素データを走査し、白インクの bounding box の X 範囲を返す。
 * 白インクが 1 px も無い場合は null を返す。
 */
export function measureWhiteInkBoundsX(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { minX: number; maxX: number } | null {
  let minX = Infinity
  let maxX = -Infinity
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4
      // 白文字の塗りだけを数える (縁取りと影は黒なので混ざらない)
      if (data[idx + 3] > 10 && data[idx] > 230 && data[idx + 1] > 230 && data[idx + 2] > 230) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
      }
    }
  }
  if (maxX < minX) return null
  return { minX, maxX }
}

/**
 * 白インクの bounding box の中心が、画像の中心から何 px ずれているかを
 * 論理 px (デバイス px を resolution で割った値) で返す。
 * 白インクが 1 px も無い場合は null を返す。
 */
export function measureWhiteInkCenterOffset(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  resolution = 1,
): number | null {
  const bounds = measureWhiteInkBoundsX(data, width, height)
  if (bounds === null) return null
  return ((bounds.minX + bounds.maxX) / 2 - width / 2) / resolution
}
