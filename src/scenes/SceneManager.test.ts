// @vitest-environment happy-dom
import { Container } from 'pixi.js'
import { describe, expect, it, vi } from 'vitest'
import { SceneManager, type SceneKey } from './SceneManager'

const KEYS: SceneKey[] = ['title', 'game', 'gameover', 'debug']

function setup(): { manager: SceneManager; scenes: Map<SceneKey, Container> } {
  const manager = new SceneManager()
  const scenes = new Map<SceneKey, Container>()
  for (const key of KEYS) {
    const scene = new Container()
    scenes.set(key, scene)
    manager.registerScene(key, scene)
  }
  return { manager, scenes }
}

describe('SceneManager のシーン変更通知 (#41)', () => {
  it("SM-1: 初回 show('title') で通知が 1 回、キー 'title' で届く", () => {
    const { manager } = setup()
    const listener = vi.fn()
    manager.onSceneChange(listener)
    manager.show('title')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('title')
  })

  it('SM-2: 同一キーの再 show では通知されない', () => {
    const { manager } = setup()
    const listener = vi.fn()
    manager.onSceneChange(listener)
    manager.show('title')
    manager.show('title')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('SM-3: title→game で通知列が [title, game] になる', () => {
    const { manager } = setup()
    const seen: SceneKey[] = []
    manager.onSceneChange(key => seen.push(key))
    manager.show('title')
    manager.show('game')
    expect(seen).toEqual(['title', 'game'])
  })

  it('SM-4: title→game→title の往復で通知列が [title, game, title] になる', () => {
    const { manager } = setup()
    const seen: SceneKey[] = []
    manager.onSceneChange(key => seen.push(key))
    manager.show('title')
    manager.show('game')
    manager.show('title')
    expect(seen).toEqual(['title', 'game', 'title'])
  })

  it('SM-5: title→game→gameover→game で通知列がその順になる', () => {
    const { manager } = setup()
    const seen: SceneKey[] = []
    manager.onSceneChange(key => seen.push(key))
    manager.show('title')
    manager.show('game')
    manager.show('gameover')
    manager.show('game')
    expect(seen).toEqual(['title', 'game', 'gameover', 'game'])
  })

  it('SM-6: title→debug→title で通知列が [title, debug, title] になる', () => {
    const { manager } = setup()
    const seen: SceneKey[] = []
    manager.onSceneChange(key => seen.push(key))
    manager.show('title')
    manager.show('debug')
    manager.show('title')
    expect(seen).toEqual(['title', 'debug', 'title'])
  })

  it('SM-7: 複数のリスナ全員に通知される', () => {
    const { manager } = setup()
    const a = vi.fn()
    const b = vi.fn()
    manager.onSceneChange(a)
    manager.onSceneChange(b)
    manager.show('title')
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
  })

  it('SM-8: 同一関数を二重登録しても通知は 1 回だけ (Set セマンティクス)', () => {
    const { manager } = setup()
    const listener = vi.fn()
    manager.onSceneChange(listener)
    manager.onSceneChange(listener)
    manager.show('title')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('SM-9: 登録解除した後は通知されない', () => {
    const { manager } = setup()
    const listener = vi.fn()
    const off = manager.onSceneChange(listener)
    manager.show('title')
    off()
    manager.show('game')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('title')
  })

  it('SM-10: 一方のリスナを解除しても他方は通知され続ける', () => {
    const { manager } = setup()
    const a = vi.fn()
    const b = vi.fn()
    const offA = manager.onSceneChange(a)
    manager.onSceneChange(b)
    manager.show('title')
    offA()
    manager.show('game')
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('SM-11: 通知の時点で current は新しいキーになっている', () => {
    const { manager } = setup()
    const currents: (SceneKey | null)[] = []
    manager.onSceneChange(() => currents.push(manager.current))
    manager.show('title')
    manager.show('game')
    expect(currents).toEqual(['title', 'game'])
  })

  it('SM-12: 通知の時点で対象シーンだけ visible=true になっている', () => {
    const { manager, scenes } = setup()
    const snapshots: Record<SceneKey, boolean>[] = []
    manager.onSceneChange(() => {
      const snap = {} as Record<SceneKey, boolean>
      for (const key of KEYS) snap[key] = scenes.get(key)!.visible
      snapshots.push(snap)
    })
    manager.show('game')
    expect(snapshots).toEqual([{ title: false, game: true, gameover: false, debug: false }])
  })

  it('SM-13: show 前は current が null で通知は 0 回', () => {
    const { manager } = setup()
    const listener = vi.fn()
    manager.onSceneChange(listener)
    expect(manager.current).toBeNull()
    expect(listener).not.toHaveBeenCalled()
  })

  it('SM-14: 未登録キーへの show でも current が更新され通知が行われる (現行挙動の固定)', () => {
    const manager = new SceneManager()
    const listener = vi.fn()
    manager.onSceneChange(listener)
    manager.show('gameover')
    expect(manager.current).toBe('gameover')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('gameover')
  })
})
