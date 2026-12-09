// 剧本正文：一场一块，每块是场景头、梗概和一段段的正文（动作、人物、括注、对白、转场、批注）。
// 打字的习惯照剧本软件：回车到下一段（人物之后是对白，对白之后是人物），Tab 换这一段的种类，
// 空段上退格删掉这一段，在动作段里写「内景 茶馆 夜」回车就另起一场。
// 输入时只改数据、不重画（免得丢光标）；段落增删、换种类才重画这一场。
import { button, el } from 'town-shared/dom'
import { parseHeading } from 'town-shared/screenplay/fountain'
import {
  ELEMENT_KINDS,
  ELEMENT_WORD,
  SETTING_WORD,
  STATUS_WORD,
  characterByName,
  cueName,
  freshId,
  locationByName,
  locationName,
  newScene,
  syncPresent,
  type ScreenElement,
  type ScreenElementKind,
  type ScreenScene,
  type ScreenSetting,
} from 'town-shared/screenplay/types'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

/** 回车之后下一段是什么 */
const NEXT: Record<ScreenElementKind, ScreenElementKind> = {
  action: 'action',
  character: 'dialogue',
  parenthetical: 'dialogue',
  dialogue: 'character',
  transition: 'action',
  note: 'action',
}
const PLACEHOLDER: Record<ScreenElementKind, string> = {
  action: $t('动作：看得见、听得见的事'),
  character: $t('人物'),
  parenthetical: $t('括注'),
  dialogue: $t('对白'),
  transition: $t('转场'),
  note: $t('批注（不算正文）'),
}

function grow(area: HTMLTextAreaElement) {
  area.style.height = 'auto'
  area.style.height = area.scrollHeight + 'px'
}

export function createEditor(store: Store) {
  const root = el('div', '', 'sp-script')
  const blocks = new Map<string, HTMLElement>()

  function focusElement(sceneId: string, index: number, caret: 'start' | 'end' | number = 'end') {
    const area = blocks
      .get(sceneId)
      ?.querySelectorAll<HTMLTextAreaElement>('.sp-el textarea')
      .item(index)
    if (!area) return
    area.focus()
    const at = caret === 'start' ? 0 : caret === 'end' ? area.value.length : caret
    area.setSelectionRange(at, at)
  }

  function sceneChanged(scene: ScreenScene, structure = false) {
    if (scene.status === 'outline' && (scene.elements ?? []).some((e) => e.text.trim()))
      scene.status = 'drafted'
    store.touch(structure)
  }

  function elementRow(scene: ScreenScene, index: number): HTMLElement {
    const elements = scene.elements!
    const e = elements[index]
    const row = el('div', '', `sp-el sp-${e.kind}`)
    const kind = button(ELEMENT_WORD[e.kind], () => setKind(scene, index, 1), 'sp-kind')
    kind.title = $t('点一下或按 Tab 换种类')
    kind.tabIndex = -1
    const area = el('textarea')
    area.rows = 1
    area.value = e.text
    area.placeholder = PLACEHOLDER[e.kind]
    area.spellcheck = false
    area.disabled = scene.status === 'locked'
    area.oninput = () => {
      e.text = area.value
      grow(area)
      sceneChanged(scene)
    }
    area.onblur = () => {
      if (e.kind !== 'character') return
      const name = cueName(e.text)
      if (name && !characterByName(store.play, name)) {
        characterByName(store.play, name, true)
        syncPresent(store.play, scene)
        store.touch(true)
      } else if (name) {
        const before = (scene.present ?? []).length
        syncPresent(store.play, scene)
        if ((scene.present ?? []).length !== before) store.touch(true)
      }
    }
    area.onkeydown = (event) => {
      if (event.isComposing) return
      if (event.key === 'Tab') {
        event.preventDefault()
        setKind(scene, index, event.shiftKey ? -1 : 1)
      } else if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        enter(scene, index, area)
      } else if (event.key === 'Backspace' && !area.value && elements.length > 1) {
        event.preventDefault()
        elements.splice(index, 1)
        sceneChanged(scene, true)
        focusElement(scene.id, Math.max(0, index - 1))
      } else if (event.key === 'ArrowUp' && area.selectionStart === 0 && index > 0) {
        event.preventDefault()
        focusElement(scene.id, index - 1)
      } else if (
        event.key === 'ArrowDown' &&
        area.selectionEnd === area.value.length &&
        index < elements.length - 1
      ) {
        event.preventDefault()
        focusElement(scene.id, index + 1, 'start')
      }
    }
    row.append(kind, area)
    if (e.alts?.length) {
      const alts = el('div', '', 'sp-alts')
      e.alts.forEach((alt, n) => {
        const line = el('div', '', 'sp-alt')
        line.append(
          el('span', alt),
          button($t('换上'), () => {
            const current = e.text
            e.text = alt
            e.alts![n] = current
            sceneChanged(scene, true)
          }),
          button($t('删'), () => {
            e.alts!.splice(n, 1)
            sceneChanged(scene, true)
          })
        )
        alts.append(line)
      })
      row.append(alts)
    }
    queueMicrotask(() => grow(area))
    return row
  }

  function setKind(scene: ScreenScene, index: number, step: number) {
    const e = scene.elements![index]
    const at = ELEMENT_KINDS.indexOf(e.kind)
    e.kind = ELEMENT_KINDS[(at + step + ELEMENT_KINDS.length) % ELEMENT_KINDS.length]
    sceneChanged(scene, true)
    focusElement(scene.id, index)
  }

  function enter(scene: ScreenScene, index: number, area: HTMLTextAreaElement) {
    const elements = scene.elements!
    const e = elements[index]
    const text = area.value.trim()
    // 动作段里写了场景头：从这里另起一场，后面的段落跟过去
    const head = e.kind === 'action' && !text.includes('\n') ? parseHeading(text) : null
    if (head) {
      const made = newScene(freshId('s', store.play.scenes))
      made.setting = head.setting
      if (head.time) made.time = head.time
      const place = locationByName(store.play, head.location, true)
      if (place) made.location = place.id
      made.elements = elements.splice(index).slice(1)
      if (!made.elements.length) made.elements.push({ kind: 'action', text: '' })
      if (!elements.length) elements.push({ kind: 'action', text: '' })
      syncPresent(store.play, scene)
      syncPresent(store.play, made)
      if (made.elements.some((x) => x.text.trim())) made.status = 'drafted'
      store.play.scenes.splice(store.play.scenes.indexOf(scene) + 1, 0, made)
      store.selection = { kind: 'scene', id: made.id }
      store.touch(true)
      focusElement(made.id, 0)
      return
    }
    // 空的人物段上再按回车：这一段不是人物，是动作
    if (e.kind === 'character' && !text) {
      e.kind = 'action'
      sceneChanged(scene, true)
      focusElement(scene.id, index)
      return
    }
    if (e.kind === 'character') {
      // 写了开头就补全成在场或已有的人物
      const names = store.play.characters.map((c) => c.name).filter((n) => n.startsWith(text))
      if (names.length === 1 && names[0] !== text) e.text = names[0]
      characterByName(store.play, cueName(e.text), true)
      syncPresent(store.play, scene)
    }
    // 光标在段中间：从光标处断成两段
    const at = area.selectionStart
    const tail = e.kind === 'character' ? '' : area.value.slice(at)
    if (tail) e.text = area.value.slice(0, at)
    const next: ScreenElement = { kind: tail ? e.kind : NEXT[e.kind], text: tail }
    elements.splice(index + 1, 0, next)
    sceneChanged(scene, true)
    focusElement(scene.id, index + 1, 'start')
  }

  function sceneBlock(scene: ScreenScene, number: number): HTMLElement {
    const play = store.play
    const block = el('section', '', 'sp-scene')
    block.dataset.id = scene.id
    const selected = store.selection.kind === 'scene' && store.selection.id === scene.id
    block.classList.toggle('selected', selected)
    block.addEventListener('focusin', () => {
      if (store.selection.kind === 'scene' && store.selection.id === scene.id) return
      store.selection = { kind: 'scene', id: scene.id }
      // 只换选中，不重画正文（光标还在这一场里）
      for (const [id, b] of blocks) b.classList.toggle('selected', id === scene.id)
      selectionChanged()
    })
    const locked = scene.status === 'locked'
    const head = el('header', '', 'sp-heading')
    const setting = el('select')
    for (const [value, word] of Object.entries(SETTING_WORD)) {
      const o = el('option', word)
      o.value = value
      setting.append(o)
    }
    setting.value = scene.setting
    setting.disabled = locked
    setting.onchange = () => {
      scene.setting = setting.value as ScreenSetting
      store.touch(true)
    }
    const place = el('input')
    place.value = locationName(play, scene)
    place.placeholder = $t('地点')
    place.setAttribute('list', 'sp-locations')
    place.disabled = locked
    place.onchange = () => {
      const made = locationByName(play, place.value.trim(), true)
      scene.location = made?.id
      if (!made) delete scene.location
      store.touch(true)
    }
    const time = el('input')
    time.value = scene.time ?? ''
    time.placeholder = $t('日 / 夜')
    time.className = 'sp-time'
    time.setAttribute('list', 'sp-times')
    time.disabled = locked
    time.onchange = () => {
      scene.time = time.value.trim()
      store.touch(true)
    }
    head.append(
      el('b', String(number), 'sp-number'),
      setting,
      place,
      time,
      el('span', STATUS_WORD[scene.status], `sp-status sp-status-${scene.status}`)
    )
    const synopsis = el('textarea')
    synopsis.className = 'sp-synopsis'
    synopsis.rows = 1
    synopsis.placeholder = $t('梗概：这场戏发生什么，转折在哪')
    synopsis.value = scene.synopsis ?? ''
    synopsis.disabled = locked
    synopsis.oninput = () => {
      scene.synopsis = synopsis.value
      grow(synopsis)
      store.touch()
    }
    queueMicrotask(() => grow(synopsis))
    const body = el('div', '', 'sp-elements')
    if (!scene.elements?.length) scene.elements = [{ kind: 'action', text: '' }]
    scene.elements.forEach((_, i) => body.append(elementRow(scene, i)))
    block.append(head, synopsis, body)
    return block
  }

  let selectionChanged = () => {}

  function render() {
    const active = document.activeElement
    const focused =
      active instanceof HTMLTextAreaElement && active.closest('.sp-el')
        ? {
            scene: active.closest<HTMLElement>('.sp-scene')?.dataset.id ?? '',
            index: [
              ...(active.closest('.sp-elements')?.querySelectorAll('.sp-el textarea') ?? []),
            ].indexOf(active),
            caret: active.selectionStart,
          }
        : null
    const places = el('datalist')
    places.id = 'sp-locations'
    for (const l of store.play.locations) places.append(new Option(l.name))
    const times = el('datalist')
    times.id = 'sp-times'
    for (const t of [$t('日'), $t('夜'), $t('清晨'), $t('黄昏'), $t('午后'), $t('深夜')])
      times.append(new Option(t))
    blocks.clear()
    const nodes: HTMLElement[] = [places, times]
    store.play.scenes.forEach((scene, i) => {
      const block = sceneBlock(scene, i + 1)
      blocks.set(scene.id, block)
      nodes.push(block)
    })
    nodes.push(
      button(
        $t('＋ 加一场'),
        () => {
          const made = newScene(freshId('s', store.play.scenes))
          store.play.scenes.push(made)
          store.selection = { kind: 'scene', id: made.id }
          store.touch(true)
          reveal(made.id)
        },
        'sp-add-scene'
      )
    )
    root.replaceChildren(...nodes)
    if (focused && focused.index >= 0) focusElement(focused.scene, focused.index, focused.caret)
  }

  /** 把这一场滚到眼前 */
  function reveal(sceneId: string) {
    blocks.get(sceneId)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  return {
    el: root,
    render,
    reveal,
    onSelection(listener: () => void) {
      selectionChanged = listener
    },
  }
}
