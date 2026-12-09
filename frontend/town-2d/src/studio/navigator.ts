// 左边一栏：场次（列表或卡片板，拖着换次序）、人物、地点。点一项，正文滚过去，右边换成它的细目。
import { button, el } from 'town-shared/dom'
import { STATUS_WORD, freshId, headingText, type ScreenScene } from 'town-shared/screenplay/types'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

type Tab = 'scenes' | 'characters' | 'locations'

export function createNavigator(store: Store, d: { reveal: (sceneId: string) => void }) {
  const root = el('nav', '', 'sp-nav')
  let tab: Tab = 'scenes'
  let board = false
  let dragged: string | null = null

  function tabs() {
    const bar = el('div', '', 'ui-seg sp-tabs')
    const items: [Tab, string][] = [
      ['scenes', $t`场次 ${store.play.scenes.length}`],
      ['characters', $t`人物 ${store.play.characters.length}`],
      ['locations', $t`地点 ${store.play.locations.length}`],
    ]
    for (const [id, label] of items) {
      const b = button(label, () => {
        tab = id
        render()
      })
      b.setAttribute('aria-pressed', String(tab === id))
      bar.append(b)
    }
    return bar
  }

  function sceneItem(scene: ScreenScene, number: number) {
    const play = store.play
    const item = el('div', '', 'sp-nav-scene')
    const selected = store.selection.kind === 'scene' && store.selection.id === scene.id
    item.classList.toggle('selected', selected)
    item.tabIndex = 0
    item.draggable = true
    const names = (scene.present ?? [])
      .map((id) => play.characters.find((c) => c.id === id)?.name)
      .filter(Boolean)
    const top = el('div', '', 'sp-nav-top')
    top.append(
      el('b', String(number)),
      el('span', headingText(play, scene) || $t('还没写场景头'), 'sp-nav-heading'),
      el('i', STATUS_WORD[scene.status], `sp-status sp-status-${scene.status}`)
    )
    item.append(top)
    if (scene.line) item.append(el('em', scene.line, 'sp-nav-line'))
    if (scene.synopsis) item.append(el('p', scene.synopsis))
    if (names.length) item.append(el('small', names.join($t('、'))))
    const go = () => {
      store.select({ kind: 'scene', id: scene.id })
      d.reveal(scene.id)
    }
    item.onclick = go
    item.onkeydown = (e) => {
      if (e.key === 'Enter') go()
    }
    item.ondragstart = (e) => {
      dragged = scene.id
      e.dataTransfer?.setData('text/plain', scene.id)
      item.classList.add('dragging')
    }
    item.ondragend = () => {
      dragged = null
      item.classList.remove('dragging')
    }
    item.ondragover = (e) => {
      if (dragged && dragged !== scene.id) e.preventDefault()
    }
    item.ondrop = (e) => {
      e.preventDefault()
      const scenes = play.scenes
      const from = scenes.findIndex((s) => s.id === dragged)
      const to = scenes.indexOf(scene)
      if (from < 0 || to < 0 || from === to) return
      scenes.splice(to, 0, scenes.splice(from, 1)[0])
      store.touch(true)
    }
    return item
  }

  function render() {
    const play = store.play
    const body = el('div', '', 'sp-nav-body')
    if (tab === 'scenes') {
      const tools = el('div', '', 'sp-nav-tools')
      const view = button(board ? $t('列表') : $t('卡片板'), () => {
        board = !board
        root.classList.toggle('board', board)
        render()
      })
      tools.append(view, el('span', $t('拖动可以换次序')))
      const list = el('div', '', board ? 'sp-board' : 'sp-list')
      play.scenes.forEach((s, i) => list.append(sceneItem(s, i + 1)))
      body.append(tools, list)
    } else if (tab === 'characters') {
      const list = el('div', '', 'sp-list')
      for (const c of play.characters) {
        const item = button('', () => store.select({ kind: 'character', id: c.id }), 'sp-nav-row')
        const scenes = play.scenes.filter((s) => s.present?.includes(c.id)).length
        item.append(
          el('b', c.name),
          el('span', c.intro || c.occupation || ''),
          el('i', $t`${scenes} 场`)
        )
        item.classList.toggle(
          'selected',
          store.selection.kind === 'character' && store.selection.id === c.id
        )
        list.append(item)
      }
      body.append(
        list,
        button(
          $t('＋ 加一个人物'),
          () => {
            const id = freshId('c', play.characters)
            play.characters.push({ id, name: $t`人物${play.characters.length + 1}` })
            store.selection = { kind: 'character', id }
            store.touch(true)
          },
          'sp-nav-add'
        )
      )
    } else {
      const list = el('div', '', 'sp-list')
      for (const l of play.locations) {
        const item = button('', () => store.select({ kind: 'location', id: l.id }), 'sp-nav-row')
        const scenes = play.scenes.filter((s) => s.location === l.id).length
        item.append(
          el('b', l.name),
          el('span', l.place ? `→ ${l.place}` : ''),
          el('i', $t`${scenes} 场`)
        )
        item.classList.toggle(
          'selected',
          store.selection.kind === 'location' && store.selection.id === l.id
        )
        list.append(item)
      }
      body.append(
        list,
        button(
          $t('＋ 加一个地点'),
          () => {
            const id = freshId('l', play.locations)
            play.locations.push({ id, name: $t`地点${play.locations.length + 1}` })
            store.selection = { kind: 'location', id }
            store.touch(true)
          },
          'sp-nav-add'
        )
      )
    }
    root.replaceChildren(tabs(), body)
  }

  return { el: root, render }
}
