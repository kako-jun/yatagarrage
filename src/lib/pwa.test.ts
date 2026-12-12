import { existsSync, readFileSync } from 'node:fs'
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
        src: '/pwa-icon-512.png',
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

  it('PWA-7: both icon files carry the PNG signature', () => {
    for (const src of ['/pwa-icon-192.png', '/pwa-icon-512.png']) {
      const bytes = readFileSync(publicUrlFor(src))
      expect(Array.from(bytes.subarray(0, 8)), src).toEqual(PNG_SIGNATURE)
    }
  })

  it('PWA-8: IHDR dimensions are 192x192 and 512x512 and match the manifest sizes', () => {
    const manifest = readManifest()
    const cases: Array<{ src: string; width: number; height: number }> = [
      { src: '/pwa-icon-192.png', width: 192, height: 192 },
      { src: '/pwa-icon-512.png', width: 512, height: 512 },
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

  it('PWA-18: generator script references the master and both outputs', () => {
    const script = readFileSync(iconScriptUrl, 'utf8')
    expect(script).toContain('pwa-icon-master.webp')
    expect(script).toContain('pwa-icon-192.png')
    expect(script).toContain('pwa-icon-512.png')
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

  it("PWA-22: '/' maps to the root index.html and '/manifest.webmanifest' to public/", () => {
    expect(existsSync(indexHtmlUrl)).toBe(true)
    expect(existsSync(manifestUrl)).toBe(true)
  })

  it("PWA-23: every icon src is root-absolute and type is 'image/png'", () => {
    const manifest = readManifest()
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/'), icon.src).toBe(true)
      expect(icon.type, icon.src).toBe('image/png')
    }
  })
})
