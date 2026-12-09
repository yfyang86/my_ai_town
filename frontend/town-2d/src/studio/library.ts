// 编剧室的门厅：写过的剧本，新建、导入（Fountain、纯文本、编剧室文件）、让模型按提纲拆成分场大纲、
// 从故事编辑器写过的故事转过来。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import { newId } from 'town-shared/ids'
import type { MapEntry } from 'town-shared/mapDocument'
import type { StoryDraft } from 'town-shared/prefabs/scenario'
import { parseFountain } from 'town-shared/screenplay/fountain'
import {
  SCREENPLAY_VERSION,
  newScreenplay,
  type Screenplay,
  type ScreenplayRow,
} from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import { fromStory, storyTowns } from './convert'
import { $t, langSwitch, locale } from 'town-shared/i18n'

export const freshPlayId = () =>
  'sp-' +
  newId()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12)

/** 存下一份新剧本，回它的编号 */
export async function saveNew(play: Screenplay): Promise<string> {
  await api(`/screenplays/${play.id}`, { screenplay: play })
  return play.id
}

/** 读一个文件成剧本：编剧室文件（JSON）原样，别的当 Fountain 或中文剧本文本读 */
export function readFile(name: string, text: string): Screenplay {
  const id = freshPlayId()
  if (/\.json$/i.test(name) || text.trimStart().startsWith('{')) {
    const data = JSON.parse(text) as Screenplay
    if (data.version !== SCREENPLAY_VERSION || !Array.isArray(data.scenes))
      throw Error($t('这不是编剧室的文件'))
    return { ...data, id, updated_at: 0 }
  }
  const play = parseFountain(text, id)
  if (play.title === '导入的剧本') play.title = name.replace(/\.[^.]+$/, '') || play.title
  return play
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = el('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export function createLibrary(d: { open: (id: string) => void; maps: () => MapEntry[] }) {
  const root = el('div', '', 'sp-library')
  let rows: ScreenplayRow[] = []
  let status = ''
  let busy = false
  let outline = ''
  let scenes = 8
  let drafting = false
  let abort: AbortController | null = null

  async function load() {
    try {
      rows = (await api<{ screenplays: ScreenplayRow[] }>('/screenplays')).screenplays
      status = ''
    } catch (error) {
      status = errorText(error)
    }
    render()
  }

  async function run(work: () => Promise<Screenplay | null>) {
    busy = true
    status = ''
    render()
    try {
      const play = await work()
      if (play) d.open(await saveNew(play))
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) status = errorText(error)
    } finally {
      busy = false
      render()
    }
  }

  function render() {
    const head = el('header')
    head.append(langSwitch())
    head.append(
      el('h1', $t('编剧室')),
      el('p', $t('在这里写剧本，让小镇里的人把一场戏演给你看，调一调再来一遍，把好的留下。'))
    )
    const actions = el('div', '', 'sp-library-actions')
    const create = button(
      $t('新建剧本'),
      () => void run(async () => newScreenplay(freshPlayId())),
      'primary'
    )
    const load = button(
      $t('导入…'),
      () =>
        void run(async () => {
          const file = await pickFile('.fountain,.txt,.md,.json,text/plain,application/json')
          return file ? readFile(file.name, await file.text()) : null
        })
    )
    load.title = $t('Fountain、纯文本的中文剧本，或者编剧室自己下载的文件')
    actions.append(create, load)
    const stories = storyTowns(d.maps())
    if (stories.length) {
      const pick = el('select')
      pick.append(new Option($t('从写过的故事转过来…'), ''))
      for (const m of stories) pick.append(new Option(m.name, m.id))
      pick.onchange = () => {
        const town = stories.find((m) => m.id === pick.value)
        const draft = (town as { creation?: { scenario?: StoryDraft } } | undefined)?.creation
          ?.scenario
        if (town && draft) void run(async () => fromStory(freshPlayId(), draft, town.id))
      }
      actions.append(pick)
    }
    for (const b of actions.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
      'button, select'
    ))
      b.disabled = busy

    const draft = el('section', '', 'sp-outline')
    const text = el('textarea')
    text.placeholder = $t(
      '贴一段故事或提纲，模型把它拆成分场大纲：人物、地点、每场戏谁在场、各人想要什么。不写台词。'
    )
    text.value = outline
    text.disabled = busy
    text.oninput = () => {
      outline = text.value
      go.disabled = busy || !outline.trim()
    }
    const count = el('input')
    count.type = 'number'
    count.min = '1'
    count.max = '40'
    count.value = String(scenes)
    count.disabled = busy
    count.onchange = () => (scenes = Math.min(40, Math.max(1, Number(count.value) || 8)))
    const go = button(drafting ? $t('模型在拆…（点一下取消）') : $t('让模型拆成分场大纲'), () => {
      if (drafting) return abort?.abort()
      drafting = true
      abort = new AbortController()
      void run(async () => {
        try {
          const id = freshPlayId()
          const reply = await api<{ screenplay: Screenplay }>(
            '/screenplays/outline',
            { text: outline, scenes, id },
            AbortSignal.any([abort!.signal, AbortSignal.timeout(300000)])
          )
          return reply.screenplay
        } finally {
          drafting = false
        }
      })
    })
    go.disabled = (busy && !drafting) || !outline.trim()
    const line = el('div', '', 'sp-outline-line')
    const label = el('label')
    label.append($t('大约'), count, $t('场'))
    line.append(label, go)
    draft.append(el('h2', $t('从提纲起头')), text, line)

    const list = el('section', '', 'sp-library-list')
    list.append(el('h2', $t('写过的')))
    if (!rows.length) list.append(el('p', $t('还没有剧本。'), 'sp-hint'))
    for (const row of rows) {
      const item = el('div', '', 'sp-library-row')
      const open = button('', () => d.open(row.id), 'sp-library-open')
      open.append(
        el('b', row.title),
        el('span', row.logline || $t`${row.scenes} 场 · ${row.characters} 个人物`),
        el('i', new Date(row.updated_at).toLocaleString(locale, { hour12: false }))
      )
      const remove = button($t('删除'), async () => {
        if (!confirm($t`删除《${row.title}》？删了找不回来。`)) return
        try {
          await api(`/screenplays/${row.id}/delete`, {})
        } catch (error) {
          status = errorText(error)
        }
        await loadRows()
      })
      item.append(open, remove)
      list.append(item)
    }
    const back = el('a', $t('← 回小镇'), 'sp-back')
    back.href = '/'
    root.replaceChildren(
      back,
      head,
      actions,
      draft,
      list,
      ...(status ? [el('p', status, 'sp-error')] : [])
    )
  }
  const loadRows = load

  return { el: root, load, render }
}
