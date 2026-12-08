// 编剧室手上的这一份剧本：改了就记一笔，停手一会儿自动存（管理服务的 /screenplays/<编号>）。
// 存的时候带上手上这份的改动时刻，别处改过就不覆盖，提示刷新。
import { errorText } from 'town-shared/format'
import { pruneEvents } from 'town-shared/screenplay/threads'
import type { ScreenScene, Screenplay } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'

export type Selection =
  | { kind: 'scene'; id: string }
  | { kind: 'character'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'play' }

export type SaveState = 'saved' | 'dirty' | 'saving' | 'failed'

export interface Store {
  play: Screenplay
  selection: Selection
  save: { state: SaveState; message: string }
  /** 内容变了：过一会儿存。structure 为 true 时各栏整个重画，否则只更新状态行 */
  touch(structure?: boolean): void
  select(selection: Selection): void
  scene(): ScreenScene | undefined
  /** 立刻存（离开页面、开始排演之前） */
  flush(): Promise<boolean>
  onChange(listener: (structure: boolean) => void): void
}

export function createStore(play: Screenplay): Store {
  const listeners: ((structure: boolean) => void)[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<boolean> | null = null
  const emit = (structure: boolean) => listeners.forEach((l) => l(structure))
  const store: Store = {
    play,
    selection: play.scenes[0] ? { kind: 'scene', id: play.scenes[0].id } : { kind: 'play' },
    save: { state: 'saved', message: '' },
    touch(structure = false) {
      store.save = { state: 'dirty', message: '' }
      clearTimeout(timer)
      timer = setTimeout(() => void store.flush(), 800)
      emit(structure)
    },
    select(selection) {
      store.selection = selection
      emit(true)
    },
    scene() {
      const s = store.selection
      return s.kind === 'scene' ? store.play.scenes.find((x) => x.id === s.id) : undefined
    },
    async flush() {
      clearTimeout(timer)
      if (running) await running
      if (store.save.state !== 'dirty' && store.save.state !== 'failed') return true
      store.save = { state: 'saving', message: '' }
      emit(false)
      running = (async () => {
        try {
          // 删过人物或场次：关键的事里指着它们的地方先清掉，不然管理服务不收
          pruneEvents(store.play)
          const sent = JSON.stringify(store.play)
          const reply = await api<{ updated_at: number }>(`/screenplays/${store.play.id}`, {
            screenplay: JSON.parse(sent),
            ...(store.play.updated_at && { expected: store.play.updated_at }),
          })
          store.play.updated_at = reply.updated_at
          // 存的这会儿又改了：还是脏的，再排一次
          if (store.save.state === 'saving') store.save = { state: 'saved', message: '' }
          return true
        } catch (error) {
          store.save = { state: 'failed', message: errorText(error) }
          return false
        } finally {
          running = null
          emit(false)
        }
      })()
      return running
    },
    onChange(listener) {
      listeners.push(listener)
    },
  }
  return store
}
