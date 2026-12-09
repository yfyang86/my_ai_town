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
import { toFdx, toPrintHtml } from 'town-shared/screenplay/export'
import { toFountain } from 'town-shared/screenplay/fountain'
import type { Screenplay } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import { createEditor } from './editor'
import { createInspector } from './inspector'
import { createLibrary } from './library'
import { createNavigator } from './navigator'
import { createReport } from './report'
import { createStage } from './stage'
import { createStore, type Store } from './store'
import { createSupa } from './supa'
import { createThreads } from './threads'
import { createVersions } from './versions'
import { $t } from 'town-shared/i18n'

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

/** 打印或存成 PDF：排好版的一页放进看不见的框里，交给浏览器的打印（不开新窗口，应用壳里也行） */
function print(html: string) {
  const frame = el('iframe')
  frame.className = 'sp-print-frame'
  frame.srcdoc = html
  frame.onload = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 60_000)
  }
  document.body.append(frame)
}

const SAVE_WORD = {
  saved: $t('已保存'),
  dirty: $t('有改动…'),
  saving: $t('保存中…'),
  failed: $t('没存上'),
}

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
  const back = el('a', $t('← 剧本'), 'sp-back')
  back.href = '/studio.html'
  const title = button('', () => store.select({ kind: 'play' }), 'sp-title')
  const save = el('span', '', 'sp-save')
  const exports: Record<string, () => void> = {
    'Fountain（.fountain）': () =>
      download(
        `${fileName(store.play)}.fountain`,
        toFountain(store.play),
        'text/plain;charset=utf-8'
      ),
    'Final Draft（.fdx）': () =>
      download(`${fileName(store.play)}.fdx`, toFdx(store.play), 'application/xml'),
    [$t('打印 / 存成 PDF')]: () => print(toPrintHtml(store.play)),
    [$t('编剧室文件（全部设定）')]: () =>
      download(
        `${fileName(store.play)}.json`,
        JSON.stringify(store.play, null, 2),
        'application/json'
      ),
  }
  const exportAs = el('select')
  exportAs.className = 'sp-export'
  exportAs.title = $t('前三种只带正文；编剧室文件带上各人的设定和给演员的话')
  for (const label of [$t('导出…'), ...Object.keys(exports)]) exportAs.append(el('option', label))
  exportAs.onchange = () => {
    exports[exportAs.value]?.()
    exportAs.selectedIndex = 0
  }
  const report = createReport(store, () => showView('script'))
  const threads = createThreads(store, () => showView('script'))
  const supa = createSupa(store, () => showView('script'))
  const versions = createVersions(store, () => showView('script'))
  const toggle = (view: 'report' | 'threads' | 'supa' | 'versions') => () =>
    showView(middle.firstChild === { report, threads, supa, versions }[view].el ? 'script' : view)
  const versionsButton = button($t('稿本'), toggle('versions'))
  versionsButton.title = $t('留过的稿：留一稿、回到某一稿、照某一稿另写一份')
  const supaButton = button('Supa', toggle('supa'))
  supaButton.title = $t('换个讲法，或者照现在的讲法收拾：故事线怎么穿插，叙述用谁的口气')
  const reportButton = button($t('报表'), toggle('report'))
  const threadsButton = button($t('脉络'), toggle('threads'))
  threadsButton.title = $t('时间线和关系图：谁在哪场戏、谁在哪一场知道了什么')
  // 手机上三栏一次只看一栏
  const panes = el('div', '', 'sp-panes')
  const PANES = { nav: $t('场次'), script: $t('正文'), side: $t('细目 · 排演') }
  const showPane = (pane: keyof typeof PANES) => {
    main.dataset.pane = pane
    ;[...panes.children].forEach((b, i) => b.classList.toggle('on', Object.keys(PANES)[i] === pane))
  }
  for (const [pane, label] of Object.entries(PANES))
    panes.append(button(label, () => showPane(pane as keyof typeof PANES)))
  bar.append(back, title, save, supaButton, threadsButton, reportButton, versionsButton, exportAs)
  const main = el('div', '', 'sp-desk')
  const middle = el('div', '', 'sp-middle')
  middle.append(editor.el)
  main.append(navigator.el, middle, inspector.el)
  root.replaceChildren(bar, panes, main)
  showPane('script')
  /** 中间那一栏看什么：正文、报表、脉络、Supa 还是稿本 */
  function showView(view: 'script' | 'report' | 'threads' | 'supa' | 'versions') {
    middle.replaceChildren(
      {
        script: editor.el,
        report: report.el,
        threads: threads.el,
        supa: supa.el,
        versions: versions.el,
      }[view]
    )
    versionsButton.classList.toggle('on', view === 'versions')
    supaButton.classList.toggle('on', view === 'supa')
    reportButton.classList.toggle('on', view === 'report')
    threadsButton.classList.toggle('on', view === 'threads')
    if (view === 'script') return
    showPane('script')
    if (view === 'report') void report.show()
    else if (view === 'threads') threads.render()
    else if (view === 'versions') void versions.show()
    else supa.render()
  }

  function status() {
    title.textContent = $t`${store.play.title} · 剧本设置`
    document.title = $t`${store.play.title} · 编剧室`
    save.textContent =
      SAVE_WORD[store.save.state] + (store.save.message ? $t`：${store.save.message}` : '')
    save.className = `sp-save ${store.save.state}`
  }
  store.onChange((structure) => {
    status()
    if (!structure) return
    navigator.render()
    editor.render()
    inspector.render()
    if (middle.firstChild === report.el) report.render()
    if (middle.firstChild === threads.el) threads.render()
    if (middle.firstChild === supa.el) supa.render()
    if (middle.firstChild === versions.el) versions.render()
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
    const back = el('a', $t('← 回到剧本列表'), 'sp-back')
    back.href = '/studio.html'
    root.replaceChildren(back, el('p', $t('打不开这个剧本：') + errorText(error), 'sp-error'))
  }
}

void start()
