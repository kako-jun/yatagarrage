import { Container } from 'pixi.js'

export type SceneKey = 'title' | 'game' | 'gameover' | 'debug'

export type SceneChangeListener = (key: SceneKey) => void

export class SceneManager {
  readonly world = new Container()
  private readonly scenes = new Map<SceneKey, Container>()
  private readonly listeners = new Set<SceneChangeListener>()
  private currentKey: SceneKey | null = null

  registerScene(key: SceneKey, scene: Container): void {
    scene.visible = false
    this.scenes.set(key, scene)
    this.world.addChild(scene)
  }

  /**
   * シーン変更の通知を登録する。SceneManager 自体は通知の使い道
   * (DOM・フッター等) を知らない。戻り値は登録解除関数。
   */
  onSceneChange(listener: SceneChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  show(key: SceneKey): void {
    for (const [sceneKey, scene] of this.scenes) {
      scene.visible = sceneKey === key
    }
    // 通知は現在のキーが実際に変わったときだけ発火する
    // (同じシーンへの再表示では購読側の状態も変わらないため)
    const changed = this.currentKey !== key
    this.currentKey = key
    if (changed) {
      for (const listener of this.listeners) {
        listener(key)
      }
    }
  }

  get current(): SceneKey | null {
    return this.currentKey
  }
}
