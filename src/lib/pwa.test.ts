import { existsSync, readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

/**
 * PWA assets consistency: manifest, icons, service worker source,
 * index.html wiring, and the build-time cache-name stamping in
 * package.json must not drift apart.
 *
 * Files are read inside each test body (not at module top), following
 * the convention of src/assets/fonts/fonts.test.ts, so a missing or
 * renamed file fails only the tests that depend on it.
 */

const repoRoot = new URL('../../', import.meta.url)
const manifestUrl = new URL('public/manifest.webmanifest', repoRoot)
const swUrl = new URL('public/sw.js', repoRoot)
const indexHtmlUrl = new URL('index.html', repoRoot)
const packageJsonUrl = new URL('package.json', repoRoot)
const iconMasterUrl = new URL('tools/pwa-icon-master.webp', repoRoot)
const iconMasterSmallUrl = new URL('tools/pwa-icon-master-small.webp', repoRoot)
const iconScriptUrl = new URL('tools/make-pwa-icons.py', repoRoot)

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose: string
}

interface Manifest {
  name: string
  short_name: string
  lang: string
  description: string
  display: string
  orientation: string
  scope: string
  start_url: string
  theme_color: string
  background_color: string
  icons: ManifestIcon[]
}

function readManifest(): Manifest {
  return JSON.parse(readFileSync(manifestUrl, 'utf8')) as Manifest
}

function publicUrlFor(src: string): URL {
  return new URL(`public${src}`, repoRoot)
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * Minimal PNG decoder (8-bit, colour types 0/2/3/4/6) used to inspect
 * actual pixel values without adding a dependency: IDAT is inflated
 * with node's built-in zlib and the per-row filters (types 0–4,
 * including Paeth) are undone. Returns RGB triplets.
 */
function decodePngRgb(bytes: Buffer): {
  width: number
  height: number
  rgb: Buffer
} {
  expect(Array.from(bytes.subarray(0, 8))).toEqual(PNG_SIGNATURE)
  let width = 0
  let height = 0
  let colorType = -1
  let palette: Buffer | null = null
  const idat: Buffer[] = []
  for (let offset = 8; offset < bytes.length; ) {
    const length = bytes.readUInt32BE(offset)
    const type = bytes.subarray(offset + 4, offset + 8).toString('ascii')
    const data = bytes.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      expect(data[8]).toBe(8) // bit depth: only 8 is supported here
      colorType = data[9]
    } else if (type === 'PLTE') {
      palette = Buffer.from(data)
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data))
    }
    offset += 12 + length
  }
  const channelsByType: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const channels = channelsByType[colorType]
  expect(channels, `unsupported PNG colour type ${colorType}`).toBeDefined()
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const unfiltered = Buffer.alloc(height * stride)
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    if (pa <= pb && pa <= pc) return a
    if (pb <= pc) return b
    return c
  }
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const filter = raw[rowStart]
    const outStart = y * stride
    for (let i = 0; i < stride; i++) {
      const value = raw[rowStart + 1 + i]
      const left = i >= channels ? unfiltered[outStart + i - channels] : 0
      const up = y > 0 ? unfiltered[outStart - stride + i] : 0
      const upLeft =
        y > 0 && i >= channels ? unfiltered[outStart - stride + i - channels] : 0
      let predictor = 0
      if (filter === 1) predictor = left
      else if (filter === 2) predictor = up
      else if (filter === 3) predictor = Math.floor((left + up) / 2)
      else if (filter === 4) predictor = paeth(left, up, upLeft)
      else expect(filter, `unsupported PNG filter ${filter}`).toBe(0)
      unfiltered[outStart + i] = (value + predictor) & 0xff
    }
  }
  const rgb = Buffer.alloc(width * height * 3)
  for (let p = 0; p < width * height; p++) {
    const src = p * channels
    const dst = p * 3
    if (colorType === 2 || colorType === 6) {
      rgb[dst] = unfiltered[src]
      rgb[dst + 1] = unfiltered[src + 1]
      rgb[dst + 2] = unfiltered[src + 2]
    } else if (colorType === 3) {
      const paletteOffset = unfiltered[src] * 3
      expect(palette).not.toBeNull()
      rgb[dst] = (palette as Buffer)[paletteOffset]
      rgb[dst + 1] = (palette as Buffer)[paletteOffset + 1]
      rgb[dst + 2] = (palette as Buffer)[paletteOffset + 2]
    } else {
      // greyscale (0) and greyscale+alpha (4): replicate the grey channel
      rgb[dst] = unfiltered[src]
      rgb[dst + 1] = unfiltered[src]
      rgb[dst + 2] = unfiltered[src]
    }
  }
  return { width, height, rgb }
}

function cornerPixels(src: string): Array<[number, number, number]> {
  const { width, height, rgb } = decodePngRgb(readFileSync(publicUrlFor(src)))
  const corners: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ]
  return corners.map(([x, y]) => {
    const offset = (y * width + x) * 3
    return [rgb[offset], rgb[offset + 1], rgb[offset + 2]]
  })
}

describe('PWA manifest (public/manifest.webmanifest)', () => {
  it('PWA-1: exists and parses as JSON', () => {
    expect(existsSync(manifestUrl)).toBe(true)
    expect(() => readManifest()).not.toThrow()
  })

  it('PWA-2: name, short_name, lang and description are pinned', () => {
    const manifest = readManifest()
    expect(manifest.name).toBe('Yatagarrage: Hanabi Sparkout')
    expect(manifest.short_name).toBe('Yatagarrage')
    expect(manifest.lang).toBe('ja')
    expect(manifest.description).toBe(
      '八咫烏が花火の弾幕をしのぐブラウザ弾幕ゲーム'
    )
  })

  it('PWA-3: display, orientation, scope and start_url are pinned', () => {
    const manifest = readManifest()
    expect(manifest.display).toBe('standalone')
    expect(manifest.orientation).toBe('any')
    expect(manifest.scope).toBe('/')
    expect(manifest.start_url).toBe('/')
  })

  it('PWA-4: theme_color and background_color are #080010', () => {
    const manifest = readManifest()
    expect(manifest.theme_color).toBe('#080010')
    expect(manifest.background_color).toBe('#080010')
  })

  it('PWA-5: icons are exactly the 192 any, 512 any and 512 maskable entries', () => {
    const manifest = readManifest()
    expect(manifest.icons).toEqual([
      {
        src: '/pwa-icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ])
    expect(
      manifest.icons.filter((icon) => icon.purpose === 'maskable')
    ).toHaveLength(1)
  })
})

describe('PWA icons (public/*.png)', () => {
  it('PWA-6: every manifest icon src resolves to an existing file under public/', () => {
    const manifest = readManifest()
    for (const icon of manifest.icons) {
      expect(existsSync(publicUrlFor(icon.src)), icon.src).toBe(true)
    }
  })

  it('PWA-7: every icon file carries the PNG signature', () => {
    for (const src of [
      '/pwa-icon-192.png',
      '/pwa-icon-512.png',
      '/pwa-icon-maskable-512.png',
    ]) {
      const bytes = readFileSync(publicUrlFor(src))
      expect(Array.from(bytes.subarray(0, 8)), src).toEqual(PNG_SIGNATURE)
    }
  })

  it('PWA-8: IHDR dimensions are 192x192 and 512x512 and match the manifest sizes', () => {
    const manifest = readManifest()
    const cases: Array<{ src: string; width: number; height: number }> = [
      { src: '/pwa-icon-192.png', width: 192, height: 192 },
      { src: '/pwa-icon-512.png', width: 512, height: 512 },
      { src: '/pwa-icon-maskable-512.png', width: 512, height: 512 },
    ]
    for (const { src, width, height } of cases) {
      const bytes = readFileSync(publicUrlFor(src))
      expect(bytes.subarray(12, 16).toString('ascii'), src).toBe('IHDR')
      expect(bytes.readUInt32BE(16), src).toBe(width)
      expect(bytes.readUInt32BE(20), src).toBe(height)
      const declared = manifest.icons.find((icon) => icon.src === src)
      expect(declared, src).toBeDefined()
      expect((declared as ManifestIcon).sizes, src).toBe(
        `${width}x${height}`
      )
    }
  })

  it('PWA-24: icon corners are not near-white (full-bleed, no white corners)', () => {
    // The generator (tools/make-pwa-icons.py) treats a pixel as
    // near-white when every channel is >= 240 (its NEAR_WHITE), so a
    // corner is genuinely filled only when at least one channel is
    // below 240; asserting every channel < 240 is the stricter form
    // and holds for the night-sky violet the corners are filled with.
    // The maskable icon's corners are its violet canvas, so it is
    // checked the same way.
    for (const src of [
      '/pwa-icon-192.png',
      '/pwa-icon-512.png',
      '/pwa-icon-maskable-512.png',
    ]) {
      for (const [r, g, b] of cornerPixels(src)) {
        expect(r, src).toBeLessThan(240)
        expect(g, src).toBeLessThan(240)
        expect(b, src).toBeLessThan(240)
      }
    }
  })
})

describe('PWA service worker (public/sw.js source)', () => {
  it("PWA-9: CACHE_NAME is exactly 'yatagarrage-__BUILD_DATE__'", () => {
    expect(readFileSync(swUrl, 'utf8')).toContain(
      "const CACHE_NAME = 'yatagarrage-__BUILD_DATE__'"
    )
  })

  it("PWA-10: PRECACHE_URLS contains '/' and '/manifest.webmanifest'", () => {
    const source = readFileSync(swUrl, 'utf8')
    expect(source).toContain('PRECACHE_URLS')
    expect(source).toContain("'/'")
    expect(source).toContain("'/manifest.webmanifest'")
  })

  it('PWA-11: install/activate lifecycle markers are present', () => {
    const source = readFileSync(swUrl, 'utf8')
    expect(source).toContain("addEventListener('install'")
    expect(source).toContain('self.skipWaiting()')
    expect(source).toContain("addEventListener('activate'")
    expect(source).toContain('self.clients.claim()')
    // sw.js wraps the chain: "caches\n      .keys()"
    expect(source).toMatch(/caches\s*\.\s*keys\(\)/)
    expect(source).toContain('caches.delete')
  })

  it("PWA-12: fetch handler guards and the 503 'Offline' fallback are present", () => {
    const source = readFileSync(swUrl, 'utf8')
    expect(source).toContain("addEventListener('fetch'")
    expect(source).toContain("event.request.method !== 'GET'")
    expect(source).toContain("'blob:'")
    expect(source).toContain("'data:'")
    expect(source).toContain('self.location.origin')
    // sw.js wraps the chain: "caches\n          .match(event.request)"
    expect(source).toMatch(/caches\s*\.\s*match\(event\.request\)/)
    expect(source).toContain("new Response('Offline', { status: 503 })")
    // Within the fetch handler specifically: only ok responses are
    // cached (the response.ok guard), and the network is attempted
    // before the caches.match fallback (network-first, not cache-first).
    const fetchBody = source.slice(source.indexOf("addEventListener('fetch'"))
    expect(fetchBody).toContain('response.ok')
    const fetchIndex = fetchBody.indexOf('fetch(event.request)')
    expect(fetchIndex).toBeGreaterThanOrEqual(0)
    const matchIndex = fetchBody.search(/caches\s*\.\s*match\(event\.request\)/)
    expect(matchIndex).toBeGreaterThan(fetchIndex)
  })
})

describe('PWA wiring in index.html', () => {
  it('PWA-13: manifest link is present', () => {
    expect(readFileSync(indexHtmlUrl, 'utf8')).toContain(
      '<link rel="manifest" href="/manifest.webmanifest" />'
    )
  })

  it('PWA-14: theme-color meta is #080010', () => {
    expect(readFileSync(indexHtmlUrl, 'utf8')).toContain(
      '<meta name="theme-color" content="#080010" />'
    )
  })

  it('PWA-15: service worker registration is guarded and scoped to /', () => {
    const html = readFileSync(indexHtmlUrl, 'utf8')
    expect(html).toContain("'serviceWorker' in navigator")
    expect(html).toContain(
      "navigator.serviceWorker.register('/sw.js', { scope: '/' })"
    )
  })
})

describe('PWA build stamping (package.json)', () => {
  it('PWA-16: build script stamps __BUILD_DATE__ into dist/sw.js using the JST offset', () => {
    const pkg = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as {
      scripts: Record<string, string>
    }
    const build = pkg.scripts.build
    expect(build).toContain('dist/sw.js')
    expect(build).toContain('__BUILD_DATE__')
    expect(build).toContain('.replace(')
    expect(build).toContain('9*36e5')
  })
})

describe('PWA icon tooling (tools/)', () => {
  it('PWA-17: icon master and generator script exist', () => {
    expect(existsSync(iconMasterUrl)).toBe(true)
    expect(existsSync(iconScriptUrl)).toBe(true)
  })

  it('PWA-18: generator script references the master and all outputs', () => {
    const script = readFileSync(iconScriptUrl, 'utf8')
    expect(script).toContain('pwa-icon-master.webp')
    expect(script).toContain('pwa-icon-192.png')
    expect(script).toContain('pwa-icon-512.png')
    expect(script).toContain('pwa-icon-maskable-512.png')
  })

  it('PWA-25: small icon master exists and carries the RIFF/WEBP signature', () => {
    expect(existsSync(iconMasterSmallUrl)).toBe(true)
    const bytes = readFileSync(iconMasterSmallUrl)
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP')
  })

  it('PWA-26: generator script references both masters and all outputs', () => {
    // Two-master structure (#53): the detailed master feeds only the
    // 512 icon, the small master feeds the 192 and maskable icons, so
    // the script must name both masters alongside all three outputs.
    const script = readFileSync(iconScriptUrl, 'utf8')
    expect(script).toContain('pwa-icon-master.webp')
    expect(script).toContain('pwa-icon-master-small.webp')
    expect(script).toContain('pwa-icon-192.png')
    expect(script).toContain('pwa-icon-512.png')
    expect(script).toContain('pwa-icon-maskable-512.png')
  })

  it('PWA-27: generator script actually loads the small master', () => {
    // Naming the file is not enough (that is PWA-26): this pin catches
    // deletion or renaming of the small-master load
    // ('Image.open(MASTER_SMALL)') and of the master constant itself
    // ('MASTER_SMALL'). It is a string-presence check only — it does
    // not prove the loaded image is what the 192/maskable outputs are
    // actually derived from; proving that would require executing the
    // generator, which is outside this file's string-check style.
    const script = readFileSync(iconScriptUrl, 'utf8')
    expect(script).toContain('MASTER_SMALL')
    expect(script).toContain('Image.open(MASTER_SMALL)')
  })

  it('PWA-28: small icon master is a square VP8X WebP at least 512px wide', () => {
    // VP8X canvas size is stored as (width - 1) and (height - 1),
    // each a 24-bit little-endian integer at offsets 24 and 27 —
    // the WebP analogue of the PNG IHDR reads in PWA-8. The small
    // master is downscaled to 512 for the maskable icon, so it must
    // be square and at least that large (no upscaling).
    // Note: this pin assumes the master's current VP8X encoding. If
    // the file is ever re-encoded as VP8 or VP8L, the chunk check
    // below fails loudly — that is intended; the pin would then need
    // updating to the new chunk layout rather than being weakened.
    const bytes = readFileSync(iconMasterSmallUrl)
    expect(bytes.subarray(12, 16).toString('ascii')).toBe('VP8X')
    const width = bytes.readUIntLE(24, 3) + 1
    const height = bytes.readUIntLE(27, 3) + 1
    expect(width).toBe(height)
    expect(width).toBeGreaterThanOrEqual(512)
  })
})

describe('PWA cross-file consistency', () => {
  it('PWA-19: theme colour agrees across index.html and the manifest', () => {
    const html = readFileSync(indexHtmlUrl, 'utf8')
    const match = html.match(/<meta name="theme-color" content="([^"]+)"/)
    expect(match).not.toBeNull()
    const htmlThemeColor = (match as RegExpMatchArray)[1]
    const manifest = readManifest()
    expect(htmlThemeColor).toBe(manifest.theme_color)
    expect(manifest.theme_color).toBe(manifest.background_color)
    expect(htmlThemeColor).toBe('#080010')
  })

  it('PWA-20: source sw.js has exactly one __BUILD_DATE__ placeholder and no pre-stamped date', () => {
    const source = readFileSync(swUrl, 'utf8')
    expect(source.split('__BUILD_DATE__')).toHaveLength(2)
    expect(source).not.toMatch(/yatagarrage-\d{4}-\d{2}-\d{2}/)
  })

  it('PWA-21: start_url starts with scope', () => {
    const manifest = readManifest()
    expect(manifest.start_url.startsWith(manifest.scope)).toBe(true)
  })

  it('PWA-22: every PRECACHE_URLS entry maps to an existing file', () => {
    const source = readFileSync(swUrl, 'utf8')
    const arrayMatch = source.match(/PRECACHE_URLS\s*=\s*\[([^\]]*)\]/)
    expect(arrayMatch).not.toBeNull()
    const urls = [...(arrayMatch as RegExpMatchArray)[1].matchAll(/'([^']+)'/g)].map(
      (entry) => entry[1]
    )
    expect(urls.length).toBeGreaterThan(0)
    // '/' is served from the repo-root index.html; every other entry
    // '/<path>' maps to public/<path>.
    for (const url of urls) {
      const fileUrl = url === '/' ? indexHtmlUrl : publicUrlFor(url)
      expect(existsSync(fileUrl), url).toBe(true)
    }
  })

  it("PWA-23: every icon src is root-absolute and type is 'image/png'", () => {
    const manifest = readManifest()
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/'), icon.src).toBe(true)
      expect(icon.type, icon.src).toBe('image/png')
    }
  })
})
