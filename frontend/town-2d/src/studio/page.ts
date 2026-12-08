// 编剧室（studio.html）：没带 ?id 是门厅（library.ts），带了就是写作台——左边场次和人物，中间正文，右边细目。
import 'town-shared/style.css'
import '../launcher/theme.css'
import './studio.css'
import { $, button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import type { MapDocument, MapEntry } from 'town-shared/mapDocument'
import { installPlatform } from 'town-shared/platform'
import { installSelects } from 'town-shared/design/select'
import { installFavicon } from 'town-shared/brand/brand'
import { toFountain } from 'town-shared/screenplay/fountain'
import type { Screenplay } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import { createEditor } from './editor'
import { createInspector } from './inspector'
import { createLibrary } from './library'
import { createNavigator } from './navigator'
import { createStage } from './stage'
import { createStore, type Store } from './store'

installPlatform()
installFavicon()
installSelects()

const root = $('studio')
let maps: MapEntry[] = []
const placeNames = new Map<string, string[]>()

async function loadMaps() {
  try {
    maps = (await api<{ towns: MapEntry[] }>('')).towns.filter((m) => m.available)
  } catch {
    maps = []
  }
}

/** 这张地图上有名字的地点（读一次记住） */
async function loadPlaces(map: string | undefined) {
  if (!map || placeNames.has(map)) return
  try {
    const doc = await api<MapDocument>(`/${map}/map`)
    const places = (doc.topology as unknown as { places?: { name: string }[] }).places ?? []
    placeNames.set(map, [...new Set(places.map((p) => p.name))])
  } catch {
    placeNames.set(map, [])
  }
}

function download(name: string, text: string, type: string) {
  const link = el('a')
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

const SAVE_WORD = { saved: '已保存', dirty: '有改动…', saving: '保存中…', failed: '没存上' }

function desk(store: Store) {
  const editor = createEditor(store)
  const navigator = createNavigator(store, { reveal: editor.reveal })
  const stage = createStage(store)
  const inspector = createInspector(store, {
    maps: () => maps.map((m) => ({ id: m.id, name: m.name })),
    places: () => placeNames.get(store.play.map ?? '') ?? [],
    mapChanged: () => void loadPlaces(store.play.map).then(() => inspector.render()),
    sceneExtras: (scene) => stage.extras(scene),
  })
  const bar = el('header', '', 'sp-bar')
  const back = el('a', '← 剧本', 'sp-back')
  back.href = '/studio.html'
  const title = button('', () => store.select({ kind: 'play' }), 'sp-title')
  const save = el('span', '', 'sp-save')
  const exportFountain = button('导出 Fountain', () =>
    download(`${fileName(store.play)}.fountain`, toFountain(store.play), 'text/plain;charset=utf-8')
  )
  exportFountain.title = '剧本正文，别的剧本软件读得了'
  const exportAll = button('下载编剧室文件', () =>
    download(
      `${fileName(store.play)}.json`,
      JSON.stringify(store.play, null, 2),
      'application/json'
    )
  )
  exportAll.title = '整份：正文加上各人的设定和给演员的话'
  bar.append(back, title, save, exportFountain, exportAll)
  const main = el('div', '', 'sp-desk')
  const middle = el('div', '', 'sp-middle')
  middle.append(editor.el)
  main.append(navigator.el, middle, inspector.el)
  root.replaceChildren(bar, main)

  function status() {
    title.textContent = `${store.play.title} · 剧本设置`
    document.title = `${store.play.title} · 编剧室`
    save.textContent =
      SAVE_WORD[store.save.state] + (store.save.message ? `：${store.save.message}` : '')
    save.className = `sp-save ${store.save.state}`
  }
  store.onChange((structure) => {
    status()
    if (!structure) return
    navigator.render()
    editor.render()
    inspector.render()
  })
  editor.onSelection(() => {
    navigator.render()
    inspector.render()
  })
  status()
  navigator.render()
  editor.render()
  inspector.render()
  addEventListener('beforeunload', (event) => {
    if (store.save.state === 'saved') return
    void store.flush()
    event.preventDefault()
  })
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 's') {
      event.preventDefault()
      void store.flush()
    }
  })
}

/** 文件名只用 ASCII：中文名在有的浏览器里会变成 download */
const fileName = (play: Screenplay) => `screenplay-${play.id}`

async function start() {
  await loadMaps()
  const id = new URLSearchParams(location.search).get('id')
  if (!id) {
    const library = createLibrary({
      open: (made) => (location.href = `/studio.html?id=${made}`),
      maps: () => maps,
    })
    root.replaceChildren(library.el)
    await library.load()
    return
  }
  try {
    const { screenplay } = await api<{ screenplay: Screenplay }>(`/screenplays/${id}`)
    await loadPlaces(screenplay.map)
    desk(createStore(screenplay))
  } catch (error) {
    const back = el('a', '← 回到剧本列表', 'sp-back')
    back.href = '/studio.html'
    root.replaceChildren(back, el('p', '打不开这个剧本：' + errorText(error), 'sp-error'))
  }
}

void start()
