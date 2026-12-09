// 收成：看一条排演，把值得留的东西收回剧本。台词旁边是说话人开口前心里想的（那个世界的想法记录里
// 配上的）；一句话可以打星、接进正文、或者挂在写好的某句对白下面当另一种说法；两条排演可以并排看；
// 整条可以排成一段正文（原样排，或者让模型排版式、删掉兜圈子的话），过目了再接进这场戏；还可以在戏外
// 问一个角色当时为什么那样说。除了打星记在这一条排演上，别的都只在写作者点了之后才改剧本；
// 问角色的回答看完就没了。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import type { StageNote, StagePlay } from 'town-shared/protocol'
import {
  addAlt,
  dialogueSlots,
  takeElements,
  type SpokenLine,
} from 'town-shared/screenplay/harvest'
import { stageDiff } from 'town-shared/screenplay/stage'
import type { ScreenElement, ScreenScene } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import type { TakeRecord } from './stage'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

const PLAY: Record<StagePlay, string> = {
  improv: $t('即兴'),
  rehearse: $t('排练'),
  read: $t('围读'),
}
const ELEMENT_WORD: Record<ScreenElement['kind'], string> = {
  action: $t('动作'),
  character: $t('人物'),
  parenthetical: $t('括注'),
  dialogue: $t('对白'),
  transition: $t('转场'),
  note: $t('批注'),
}

interface Deps {
  /** 这条排演怎么收的、花了多少：一行字 */
  summary(t: TakeRecord): string
  /** 把这一条的排法和要求放回排演台，准备再来一条 */
  again(t: TakeRecord): void
  /** 排演的列表变了（删了一条、打了星）：重新取 */
  reload(): Promise<void>
  render(): void
}

export function createHarvest(store: Store, deps: Deps) {
  let open = ''
  /** 配好念头的台词，按排演编号存着 */
  const detail = new Map<string, SpokenLine[]>()
  let thoughts = true
  let onlyStars = false
  /** 和哪一条并排看 */
  let beside = ''
  /** 整理出来、等写作者过目的一段正文 */
  let pages: { take: string; elements: ScreenElement[]; by: string } | null = null
  let asking: { take: string; who: string; question: string; answer: string } | null = null
  let busy = ''
  let error = ''

  const path = (take: string, rest = '') => `/screenplays/${store.play.id}/takes/${take}${rest}`

  async function load(take: string) {
    if (detail.has(take)) return
    try {
      const read = await api<{ lines: SpokenLine[] }>(path(take))
      detail.set(take, read.lines ?? [])
    } catch {
      // 取不到配好的就用记录里的那些，只是没有心里话
    }
    deps.render()
  }

  /** 做一件要等的事：等的时候按钮上有字，出错写在这一条下面 */
  async function work(label: string, job: () => Promise<void>) {
    if (busy) return
    busy = label
    error = ''
    deps.render()
    try {
      await job()
    } catch (e) {
      error = errorText(e)
    }
    busy = ''
    deps.render()
  }

  const linesOf = (t: TakeRecord): SpokenLine[] => detail.get(t.id) ?? t.result?.lines ?? []

  /** 往这场戏的正文后面接几段 */
  function append(scene: ScreenScene, elements: ScreenElement[], replace = false) {
    if (!elements.length) return
    if (scene.status === 'locked') {
      error = $t('这场戏已经定稿，先在场次里解开再收。')
      deps.render()
      return
    }
    scene.elements = replace ? elements : [...(scene.elements ?? []), ...elements]
    if (scene.status === 'outline' || scene.status === 'played') scene.status = 'drafted'
    store.touch(true)
  }

  function toggleStar(t: TakeRecord, index: number) {
    const stars = new Set(t.stars ?? [])
    if (stars.has(index)) stars.delete(index)
    else stars.add(index)
    t.stars = [...stars].sort((a, b) => a - b)
    deps.render()
    void api(path(t.id, '/mark'), { stars: t.stars }).catch((e) => {
      error = errorText(e)
      deps.render()
    })
  }

  function noteRow(n: StageNote) {
    return el(
      'p',
      $t`导演对${n.to ?? $t('大家')}（第 ${n.at_line} 句后）：${n.text}`,
      'sp-take-note'
    )
  }

  /** 一句话：星、谁、说了什么、心里想的，和往剧本里收的两个口子 */
  function lineRow(t: TakeRecord, scene: ScreenScene, l: SpokenLine, index: number, said: number) {
    const row = el('div', '', l.exit ? 'sp-take-line exit' : 'sp-take-line')
    if (l.exit) {
      row.append(el('span', '', 'sp-star'), el('b', l.name), el('span', $t('（下场）')))
      return row
    }
    const starred = t.stars?.includes(index)
    const star = button(starred ? '★' : '☆', () => toggleStar(t, index), 'sp-star')
    star.title = starred ? $t('取消星标') : $t('打个星：这句值得留')
    if (starred) row.classList.add('starred')
    const text = el('div', '', 'sp-take-said')
    // 排练：写好的那句放在上面，看演员改了什么
    const written = t.setup?.scene?.play === 'rehearse' ? t.setup.scene.script?.[said] : undefined
    if (written && written.name === l.name)
      text.append(el('p', $t`写的：${written.text}`, 'sp-written'))
    text.append(el('p', l.text))
    if (thoughts && l.thought) text.append(el('p', l.thought, 'sp-thought'))
    const keep = el('span', '', 'sp-take-keep')
    const insert = button($t('进正文'), () => append(scene, takeElements([l])))
    insert.title = $t('把这句接在这场戏正文的后面')
    keep.append(insert)
    const slots = dialogueSlots(store.play, scene).filter((s) => s.name === l.name)
    if (slots.length) {
      const alt = el('select')
      const none = el('option', $t('当另一种说法…'))
      none.value = ''
      alt.append(none)
      for (const s of slots) {
        const o = el('option', s.text.length > 18 ? `${s.text.slice(0, 18)}…` : s.text)
        o.value = String(s.index)
        alt.append(o)
      }
      alt.title = $t('挂在写好的某句对白下面，正文不变')
      alt.onchange = () => {
        if (alt.value && scene.status !== 'locked' && addAlt(scene, Number(alt.value), l.text))
          store.touch(true)
        else alt.value = ''
      }
      keep.append(alt)
    }
    row.append(star, el('b', l.name), text, keep)
    return row
  }

  function linesBox(t: TakeRecord, scene: ScreenScene) {
    const box = el('div', '', 'sp-take-lines')
    const notes = [...(t.result?.notes ?? [])]
    let said = 0
    linesOf(t).forEach((l, index) => {
      while (notes.length && notes[0].at_line <= said) box.append(noteRow(notes.shift()!))
      if (!onlyStars || t.stars?.includes(index)) box.append(lineRow(t, scene, l, index, said))
      if (!l.exit) said++
    })
    box.append(...notes.map(noteRow))
    if (!linesOf(t).length) box.append(el('p', $t('这一条没有留下台词。'), 'sp-hint'))
    return box
  }

  /** 另一条排演，只看说了什么：并排比 */
  function plainBox(t: TakeRecord, title: string) {
    const box = el('div', '', 'sp-take-lines')
    box.append(el('p', title, 'sp-hint'))
    for (const l of linesOf(t)) {
      const row = el('div', '', l.exit ? 'sp-take-line exit' : 'sp-take-line')
      row.append(el('b', l.name), el('span', l.exit ? $t('（下场）') : l.text))
      box.append(row)
    }
    return box
  }

  /** 整理出来的那一段：过目，接进去、换掉，或者不要 */
  function pagesBox(scene: ScreenScene) {
    const box = el('div', '', 'sp-pages')
    box.append(el('p', $t`${pages!.by}，${pages!.elements.length} 段。看过再收：`, 'sp-hint'))
    for (const e of pages!.elements) {
      const row = el('p', '', `sp-page-el ${e.kind}`)
      row.append(el('i', ELEMENT_WORD[e.kind]), el('span', e.text))
      box.append(row)
    }
    const tools = el('div', '', 'sp-side-tools')
    const done = () => {
      pages = null
      deps.render()
    }
    tools.append(
      button($t('接在正文后面'), () => {
        append(scene, pages!.elements)
        done()
      }),
      button($t('不要'), done)
    )
    if (scene.elements?.length) {
      const swap = button($t('换掉这场的正文'), () => {
        if (!confirm($t('这场戏现在的正文会被换掉。确定？'))) return
        append(scene, pages!.elements, true)
        done()
      })
      tools.append(swap)
    }
    box.append(tools)
    return box
  }

  /** 戏外问一个角色 */
  function askBox(t: TakeRecord) {
    const a = asking!
    const box = el('div', '', 'sp-ask')
    const who = el('select')
    for (const p of t.setup?.scene?.cast ?? []) {
      const o = el('option', $t`问${p.name}`)
      o.value = p.name
      who.append(o)
    }
    who.value = a.who
    who.onchange = () => (a.who = who.value)
    const question = el('input')
    question.placeholder = $t('你刚才为什么不接他的话？')
    question.value = a.question
    question.oninput = () => (a.question = question.value)
    const send = () => {
      if (!a.question.trim()) return
      void work('ask', async () => {
        const reply = await api<{ answer: string }>(path(t.id, '/ask'), {
          character: a.who,
          question: a.question.trim(),
        })
        a.answer = reply.answer
      })
    }
    question.onkeydown = (e) => {
      if (e.key === 'Enter') send()
    }
    const row = el('div', '', 'sp-side-tools')
    row.append(
      button(busy === 'ask' ? $t('在想…') : $t('问'), send),
      button($t('收起'), () => {
        asking = null
        deps.render()
      })
    )
    box.append(who, question, row)
    if (a.answer) box.append(el('p', a.answer, 'sp-answer'))
    box.append(el('p', $t('只凭这一条里他带着的、说过听过的和当时想的回答；答完不留。'), 'sp-hint'))
    return box
  }

  return {
    /** 刚排完的那一条：打开它 */
    show(take: string) {
      open = take
      void load(take)
    },
    /** 一条排演：一行摘要，点开是台词和收成的口子。before 是同一场戏更早的那一条 */
    row(t: TakeRecord, n: number, before: TakeRecord | undefined, all: TakeRecord[]): HTMLElement {
      const box = el('div', '', 'sp-take')
      const stars = t.stars?.length ? ` · ★${t.stars.length}` : ''
      const head = button($t`第 ${n} 条　${deps.summary(t)}${stars}`, () => {
        open = open === t.id ? '' : t.id
        if (open) void load(open)
        pages = null
        asking = null
        beside = ''
        error = ''
        deps.render()
      })
      head.className = 'sp-take-head'
      box.append(head)
      const scene = store.play.scenes.find((s) => s.id === t.scene)
      if (open !== t.id || !scene) return box
      const body = el('div', '', 'sp-take-body')
      if (t.setup?.note) body.append(el('p', $t`这一条的要求：${t.setup.note}`, 'sp-take-note'))
      const diff = stageDiff(t.setup?.scene, before?.setup?.scene)
      if (diff.length) body.append(el('p', $t`和上一条比，改了：${diff.join($t('、'))}`, 'sp-hint'))

      // 怎么看：心里话、只看打星的、和哪一条并排
      const view = el('div', '', 'sp-take-view')
      const check = (label: string, on: boolean, set: (on: boolean) => void) => {
        const box = el('label')
        const input = el('input')
        input.type = 'checkbox'
        input.checked = on
        input.onchange = () => {
          set(input.checked)
          deps.render()
        }
        box.append(input, label)
        return box
      }
      view.append(check($t('心里话'), thoughts, (on) => (thoughts = on)))
      if (t.stars?.length) view.append(check($t('只看打星的'), onlyStars, (on) => (onlyStars = on)))
      const others = all.filter((o) => o.id !== t.id && o.result?.lines.length)
      if (others.length) {
        const pick = el('select')
        const none = el('option', $t('和另一条并排…'))
        none.value = ''
        pick.append(none)
        for (const o of others) {
          const label = $t`第 ${all.length - all.indexOf(o)} 条 · ${PLAY[o.setup?.scene?.play ?? 'improv']}`
          const option = el('option', label)
          option.value = o.id
          pick.append(option)
        }
        pick.value = beside
        pick.onchange = () => {
          beside = pick.value
          if (beside) void load(beside)
          deps.render()
        }
        view.append(pick)
      }
      body.append(view)

      const other = others.find((o) => o.id === beside)
      if (other) {
        const pair = el('div', '', 'sp-take-pair')
        const changed = stageDiff(t.setup?.scene, other.setup?.scene)
        pair.append(
          linesBox(t, scene),
          plainBox(
            other,
            $t`第 ${all.length - all.indexOf(other)} 条${changed.length ? $t`（设定不同：${changed.join($t('、'))}）` : $t('（设定一样）')}`
          )
        )
        body.append(pair)
      } else body.append(linesBox(t, scene))

      const lines = linesOf(t)
      const chosen = t.stars?.length ? lines.filter((_, i) => t.stars!.includes(i)) : lines
      const tools = el('div', '', 'sp-side-tools')
      const asIs = button(t.stars?.length ? $t('打星的排成正文') : $t('原样排成正文'), () => {
        pages = { take: t.id, elements: takeElements(chosen), by: $t('照原话排的') }
        deps.render()
      })
      const tidy = button(
        busy === 'pages' ? $t('在整理…') : $t('让模型整理成页'),
        () =>
          void work('pages', async () => {
            const reply = await api<{ elements: ScreenElement[]; model: string }>(
              path(t.id, '/pages'),
              {}
            )
            pages = { take: t.id, elements: reply.elements, by: $t`${reply.model} 整理的` }
          })
      )
      tidy.title = $t('排成剧本的版式，删掉兜圈子的话，不添新的；调一次模型')
      const ask = button($t('问角色'), () => {
        asking = { take: t.id, who: t.setup?.scene?.cast[0]?.name ?? '', question: '', answer: '' }
        deps.render()
      })
      for (const b of [asIs, tidy, ask]) b.disabled = !lines.some((l) => !l.exit) || !!busy
      ask.disabled ||= !t.setup?.scene?.cast.length
      const replay = el('a', $t('重放'))
      replay.className = 'sp-replay'
      replay.href = `/game.html?map=studio-stage&replay=1&take=${store.play.id}/${t.id}`
      replay.target = '_blank'
      replay.title = $t('在小镇画面里把这一条放一遍：不开世界，不调模型')
      tools.append(
        asIs,
        tidy,
        ask,
        replay,
        button($t('照这条再来'), () => {
          open = ''
          deps.again(t)
        }),
        button($t('删掉这一条'), () => {
          if (t.stars?.length && !confirm($t('这一条里有打了星的话。确定删掉？'))) return
          void api(path(t.id, '/delete'), {}).then(deps.reload, deps.reload)
        })
      )
      body.append(tools)
      if (pages?.take === t.id) body.append(pagesBox(scene))
      if (asking?.take === t.id) body.append(askBox(t))
      if (error) body.append(el('p', error, 'sp-error'))
      box.append(body)
      return box
    },
  }
}
