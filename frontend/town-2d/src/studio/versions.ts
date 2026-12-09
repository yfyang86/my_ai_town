// 稿本：这个剧本留过的稿。模型给的东西每次不一样，退回去只能靠留下的那一份——所以采纳 Supa 的故事线
// 之前、回到早先一稿之前，程序都替写作者留一稿；写作者自己也可以随时「留一稿」。每一稿可以看和现在
// 差在哪、回到这一稿（手上的先留一稿，所以回去也退得回来）、照这一稿另写一份（新开一个剧本，排演的
// 记录跟过去，原来的不动）。存在哪、怎么回去在管理服务的 screenplays.rs；差在哪怎么说在
// town-shared 的 screenplay/versions.ts。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import type { Screenplay } from 'town-shared/screenplay/types'
import { versionDiff, type VersionRow } from 'town-shared/screenplay/versions'
import { api } from '../launcher/api'
import { freshPlayId } from './library'
import type { Store } from './store'
import { $t, locale } from 'town-shared/i18n'

const when = (at: number) => new Date(at).toLocaleString(locale, { hour12: false })

export function createVersions(store: Store, close: () => void) {
  const root = el('section', '', 'sp-versions')
  let rows: VersionRow[] = []
  /** 点开看过的稿：和现在差在哪 */
  const diffs = new Map<string, string[]>()
  let label = ''
  let busy = false
  let error = ''
  const path = () => `/screenplays/${store.play.id}/versions`

  async function act(work: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    render()
    try {
      await work()
      rows = (await api<{ versions: VersionRow[] }>(path())).versions
    } catch (e) {
      error = errorText(e)
    }
    busy = false
    render()
  }

  const show = () => act(async () => diffs.clear())

  /** 照某一稿（current 是手上这份）另写一份，写好就过去 */
  const branch = (version: string) =>
    act(async () => {
      await store.flush()
      const made = await api<{ id: string }>(`${path()}/${version}/branch`, { id: freshPlayId() })
      location.href = `studio.html?id=${made.id}`
    })

  function row(v: VersionRow) {
    const item = el('div', '', 'sp-version')
    const head = el('div', '', 'sp-version-head')
    head.append(
      el('b', v.label || (v.auto ? $t('自动留的一稿') : $t('留的一稿'))),
      el('span', $t`${when(v.at)} · ${v.scenes} 场${v.auto ? $t(' · 自动留的') : ''}`, 'sp-hint')
    )
    const tools = el('div', '', 'sp-supa-row')
    tools.append(
      button($t('和现在差在哪'), () =>
        act(async () => {
          const got = await api<{ version: { screenplay: Screenplay } }>(`${path()}/${v.id}`)
          diffs.set(v.id, versionDiff(got.version.screenplay, store.play))
        })
      ),
      button($t('回到这一稿'), () => {
        if (!confirm($t('回到这一稿？手上现在这份会先自动留一稿，随时能再回来。'))) return
        void act(() => store.goBack(v.id))
      }),
      button($t('照这一稿另写一份'), () => void branch(v.id)),
      button($t('丢掉'), () => {
        if (!confirm($t('丢掉这一稿？丢了找不回来。'))) return
        void act(async () => void (await api(`${path()}/${v.id}/delete`, {})))
      })
    )
    item.append(head, tools)
    const diff = diffs.get(v.id)
    if (diff) {
      if (!diff.length) item.append(el('p', $t('和现在一样。'), 'sp-hint'))
      else {
        const list = el('ul', '', 'sp-version-diff')
        list.append(el('li', $t('从这一稿到现在：')))
        for (const line of diff) list.append(el('li', line))
        item.append(list)
      }
    }
    return item
  }

  function render() {
    const head = el('div', '', 'sp-report-head')
    head.append(el('h2', $t`${store.play.title} · 稿本`), button($t('回到正文'), close))
    const keep = el('div', '', 'sp-supa-row')
    const why = el('input')
    why.placeholder = $t('给这一稿起个名：二稿、给导演看的、改结尾之前……')
    why.maxLength = 60
    why.value = label
    why.oninput = () => (label = why.value)
    const put = button($t('留一稿'), () =>
      act(async () => {
        await store.keep(label.trim() || $t('留的一稿'), false)
        label = ''
      })
    )
    put.className = 'primary'
    keep.append(
      why,
      put,
      button($t('照现在的另写一份'), () => void branch('current'))
    )
    for (const b of keep.querySelectorAll('button')) b.disabled = busy
    const list = el('div', '', 'sp-version-list')
    for (const v of rows) list.append(row(v))
    if (!rows.length) list.append(el('p', $t('还没留过稿。'), 'sp-hint'))
    for (const b of list.querySelectorAll('button')) b.disabled = busy
    root.replaceChildren(
      head,
      el(
        'p',
        $t(
          '平时改的东西自动存着；这里留的是「某一刻的整份剧本」，改坏了能回来。采纳 Supa 的故事线之前、回到早先一稿之前，会自动替你留一稿。另写一份是新开一个剧本，两份各改各的；排过的戏跟过去，角色在戏里知道什么照各自那份剧本算。'
        ),
        'sp-hint'
      ),
      keep,
      ...(error ? [el('p', error, 'sp-error')] : []),
      list
    )
  }

  return { el: root, render, show }
}
