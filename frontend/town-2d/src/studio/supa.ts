// Supa：把这部戏换个讲法，或者照现在的讲法收拾。先挑动哪样——故事线（几条线怎么分、场次照什么先后讲）
// 还是叙述（一场戏的正文用谁的口气讲）；再挑是收拾还是改成哪一种。按下去调一次模型，回来的是提议：
// 故事线给一张新旧对照的场次表，叙述给改过的正文和「对白留住了几句」。写作者点了才进剧本
// （怎么换在 town-shared 的 screenplay/supa.ts），叙述采纳以后还能撤回。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import {
  SUPA_STYLES,
  applyLines,
  applyNarration,
  dialogueKept,
  lineNames,
  linesPreview,
  type LinesProposal,
  type SupaMode,
  type SupaTarget,
} from 'town-shared/screenplay/supa'
import { headingText, type ScreenElement, type ScreenScene } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

const TARGETS: [SupaTarget, string, string][] = [
  ['storylines', $t('故事线'), $t('几条线怎么分、场次照什么先后讲。动的是分场大纲。')],
  ['narration', $t('叙述'), $t('一场戏的正文用谁的口气讲。动的是动作行和旁白，对白不动。')],
]
const MODES: [SupaMode, string, string][] = [
  ['polish', $t('收拾'), $t('不换讲法，照现在的样子收紧')],
  ['refactor', $t('改成…'), $t('换成另一种讲法')],
]
/** 模型想得久：故事线要通盘排一遍 */
const WAIT_MS = 300000
const hasPages = (s: ScreenScene) => !!s.elements?.some((e) => e.kind === 'dialogue')

interface Rewrite {
  scene: string
  elements: ScreenElement[]
  /** 采纳以前的正文：有了就是已经采纳，可以撤回 */
  undo?: ScreenElement[]
}

export function createSupa(store: Store, close: () => void) {
  const root = el('section', '', 'sp-supa')
  let target: SupaTarget = 'storylines'
  let mode: SupaMode = 'refactor'
  const style: Record<SupaTarget, string> = { storylines: 'interweave', narration: 'first' }
  /** 叙述：改哪一场（空的是有正文的每一场）、由谁来讲 */
  let where = ''
  let narrator = ''
  let note = ''
  let busy = ''
  let error = ''
  let lines: { proposal: LinesProposal; style: string } | undefined
  let rewrites: Rewrite[] = []
  /** 刚采纳的故事线之前留的那一稿：撤回就是回到它 */
  let adopted = ''

  const play = () => store.play
  const sceneNo = (id: string | undefined) => play().scenes.findIndex((s) => s.id === id) + 1

  function segments<T extends string>(
    options: [T, string, string][],
    value: T,
    set: (v: T) => void
  ) {
    const row = el('div', '', 'sp-segments')
    for (const [id, label, hint] of options) {
      const b = button(label, () => {
        set(id)
        render()
      })
      b.title = hint
      b.classList.toggle('on', id === value)
      row.append(b)
    }
    return row
  }

  async function ask<T>(body: Record<string, unknown>): Promise<T> {
    await store.flush()
    return api<T>(
      `/screenplays/${play().id}/supa`,
      { target, mode, style: style[target], note, ...body },
      AbortSignal.timeout(WAIT_MS)
    )
  }

  async function run() {
    if (busy) return
    error = ''
    try {
      if (target === 'storylines') {
        busy = $t('在排故事线…')
        render()
        lines = {
          proposal: await ask<LinesProposal>({}),
          style: mode === 'refactor' ? style[target] : '',
        }
        adopted = ''
      } else {
        const scenes = play().scenes.filter((s) => hasPages(s) && (!where || s.id === where))
        rewrites = []
        for (const s of scenes) {
          busy = $t`在改第 ${sceneNo(s.id)} 场…`
          render()
          const reply = await ask<{ elements: ScreenElement[] }>({ scene: s.id, narrator })
          rewrites.push({ scene: s.id, elements: reply.elements })
        }
      }
    } catch (e) {
      error = errorText(e)
    }
    busy = ''
    render()
  }

  function controls() {
    const box = el('div', '', 'sp-supa-controls')
    const styles = SUPA_STYLES[target]
    const chosen = styles.find((s) => s.id === style[target])!
    box.append(
      segments(TARGETS, target, (v) => (target = v)),
      el('p', TARGETS.find((t) => t[0] === target)![2], 'sp-hint'),
      segments(MODES, mode, (v) => (mode = v))
    )
    if (mode === 'refactor') {
      const row = el('div', '', 'sp-segments sp-supa-styles')
      for (const s of styles) {
        const b = button(s.label, () => {
          style[target] = s.id
          render()
        })
        b.title = s.hint
        b.classList.toggle('on', s.id === chosen.id)
        row.append(b)
      }
      box.append(row, el('p', chosen.hint, 'sp-hint'))
    } else box.append(el('p', MODES[0][2], 'sp-hint'))

    if (target === 'narration') {
      const row = el('div', '', 'sp-supa-row')
      const scenePick = el('select')
      const written = play().scenes.filter(hasPages)
      const all = el('option', $t`有正文的每一场（${written.length} 场）`)
      all.value = ''
      scenePick.append(all)
      for (const s of written) {
        const o = el('option', $t`第 ${sceneNo(s.id)} 场　${headingText(play(), s)}`)
        o.value = s.id
        scenePick.append(o)
      }
      if (!written.some((s) => s.id === where)) where = ''
      scenePick.value = where
      scenePick.onchange = () => (where = scenePick.value)
      row.append(el('span', $t('改哪一场')), scenePick)
      if (mode === 'refactor' && chosen.narrator) {
        const who = el('select')
        const any = el('option', $t('主角（让模型看）'))
        any.value = ''
        who.append(any)
        for (const c of play().characters) {
          const o = el('option', c.name)
          o.value = c.id
          who.append(o)
        }
        who.value = narrator
        who.onchange = () => (narrator = who.value)
        row.append(el('span', chosen.id === 'second' ? $t('「你」是谁') : $t('由谁来讲')), who)
      }
      box.append(row)
      if (!written.length)
        box.append(
          el('p', $t('还没有哪场戏写了正文。先写几句，或者排一条、整理成页再来。'), 'sp-hint')
        )
    }
    const extra = el('textarea')
    extra.rows = 2
    extra.placeholder = $t('另外的要求（可以不写）：两条线靠那只箱子碰头；旁白少一点、冷一点……')
    extra.value = note
    extra.oninput = () => (note = extra.value)
    const go = button(
      busy || (mode === 'polish' ? $t('收拾一遍') : $t`改成${chosen.label}`),
      () => void run()
    )
    go.className = 'primary'
    go.disabled =
      !!busy || (target === 'narration' ? !play().scenes.some(hasPages) : play().scenes.length < 2)
    const foot = el('div', '', 'sp-supa-row')
    foot.append(go, el('span', $t('调模型，回来的只是提议；你点了才改剧本。'), 'sp-hint'))
    box.append(extra, foot)
    if (error) box.append(el('p', error, 'sp-error'))
    return box
  }

  function linesBox() {
    if (!lines) return []
    const { proposal } = lines
    const view = linesPreview(play(), proposal)
    const box = el('div', '', 'sp-supa-result')
    const names = el('ul', '', 'sp-supa-lines')
    for (const l of proposal.lines)
      names.append(el('li', l.about ? $t`${l.name}：${l.about}` : l.name))
    const table = el('table')
    const head = el('tr')
    for (const h of [$t('新'), $t('原来'), $t('故事线'), $t('梗概')]) head.append(el('th', h))
    table.append(head)
    view.rows.forEach((r, i) => {
      const tr = el('tr', '', r.scene ? (r.moved ? 'moved' : '') : 'added')
      const synopsis = el('td')
      if (r.rewritten) {
        synopsis.append(el('del', r.scene!.synopsis?.trim() ?? ''), el('ins', r.synopsis))
      } else synopsis.textContent = r.synopsis
      tr.append(
        el('td', String(i + 1)),
        el('td', r.was ? $t`第 ${r.was} 场${r.moved ? ' ↕' : ''}` : $t('新添')),
        el('td', r.line),
        synopsis
      )
      table.append(tr)
    })
    // 采纳之前先留一稿：模型排的东西再要一次不会一样，撤回只能靠这一稿
    const adopt = (take: { order: boolean; synopses: boolean }) => async () => {
      if (busy) return
      busy = $t('在留一稿…')
      error = ''
      render()
      try {
        const kept = await store.keep($t('采纳 Supa 的故事线之前'), true)
        applyLines(play(), proposal, { ...take, style: lines!.style })
        lines = undefined
        adopted = kept
      } catch (e) {
        error = errorText(e)
      }
      busy = ''
      store.touch(true)
    }
    const actions = el('div', '', 'sp-supa-row')
    const changes = view.moved + view.added
    actions.append(button($t('只标故事线'), adopt({ order: false, synopses: false })))
    if (changes)
      actions.append(button($t('采纳次序和故事线'), adopt({ order: true, synopses: false })))
    if (view.rewritten || changes) {
      const all = button($t('连梗概一起采纳'), adopt({ order: true, synopses: true }))
      all.className = 'primary'
      actions.append(all)
    }
    actions.append(
      button($t('不要'), () => {
        lines = undefined
        render()
      })
    )
    box.append(
      el('h3', $t('提议的故事线')),
      names,
      ...(proposal.notes ? [el('p', proposal.notes)] : []),
      el(
        'p',
        $t`挪了 ${view.moved} 场，添了 ${view.added} 场，改了 ${view.rewritten} 场的梗概。` +
          (changes && lines.style !== 'linear'
            ? $t('采纳次序时，原来的先后会记成故事时间（脉络里看得到），角色知道什么还照它算。')
            : ''),
        'sp-hint'
      ),
      table,
      actions
    )
    return [box]
  }

  function adoptedBox() {
    if (!adopted) return []
    const box = el('div', '', 'sp-supa-result')
    const row = el('div', '', 'sp-supa-row')
    row.append(
      el(
        'span',
        $t('故事线已经换进剧本。采纳之前的样子留了一稿，在「稿本」里也找得到。'),
        'sp-hint'
      ),
      button(busy || $t('撤回'), async () => {
        if (busy) return
        busy = $t('在撤回…')
        render()
        try {
          await store.goBack(adopted)
          adopted = ''
        } catch (e) {
          error = errorText(e)
        }
        busy = ''
        render()
      })
    )
    box.append(row)
    return [box]
  }

  function pageLines(elements: ScreenElement[]) {
    const page = el('div', '', 'sp-supa-page')
    for (const e of elements) {
      if (e.kind === 'transition' || e.kind === 'note') continue
      page.append(el('p', e.kind === 'parenthetical' ? $t`（${e.text}）` : e.text, `k-${e.kind}`))
    }
    return page
  }

  function rewritesBox() {
    return rewrites.flatMap((r) => {
      const scene = play().scenes.find((s) => s.id === r.scene)
      if (!scene) return []
      const box = el('div', '', 'sp-supa-result')
      const before = r.undo ?? scene.elements ?? []
      const kept = dialogueKept(before, r.elements)
      const ok = kept.kept === kept.total && kept.inOrder
      const badge = el(
        'span',
        ok
          ? $t`对白 ${kept.total} 句，都原样留着`
          : $t`对白 ${kept.total} 句，只留住 ${kept.kept} 句${kept.inOrder ? '' : $t('，次序也动了')}——采纳前看仔细`,
        ok ? 'sp-hint' : 'sp-error'
      )
      const sides = el('div', '', 'sp-supa-sides')
      const was = el('div')
      was.append(el('h4', $t('原来')), pageLines(before))
      const now = el('div')
      now.append(el('h4', $t('改过的')), pageLines(r.elements))
      sides.append(was, now)
      const actions = el('div', '', 'sp-supa-row')
      if (r.undo) {
        actions.append(
          el('span', $t('已经换进正文。'), 'sp-hint'),
          button($t('撤回'), () => {
            scene.elements = r.undo
            delete r.undo
            store.touch(true)
          })
        )
      } else {
        const take = button($t('采纳'), () => {
          r.undo = applyNarration(scene, r.elements)
          store.touch(true)
        })
        take.className = 'primary'
        take.disabled = scene.status === 'locked'
        actions.append(
          take,
          button($t('不要'), () => {
            rewrites = rewrites.filter((x) => x !== r)
            render()
          })
        )
        if (scene.status === 'locked')
          actions.append(el('span', $t('这场戏定稿了，先解开。'), 'sp-hint'))
      }
      box.append(
        el('h3', $t`第 ${sceneNo(scene.id)} 场　${headingText(play(), scene)}`),
        badge,
        sides,
        actions
      )
      return [box]
    })
  }

  function render() {
    const head = el('div', '', 'sp-report-head')
    head.append(el('h2', `${play().title} · Supa`), button($t('回到正文'), close))
    const now = lineNames(play())
    root.replaceChildren(
      head,
      el(
        'p',
        $t('换个讲法，或者照现在的讲法收拾：故事线怎么分、怎么穿插，叙述用谁的口气。') +
          (now.length ? $t`现在有 ${now.length} 条故事线：${now.join($t('、'))}。` : ''),
        'sp-hint'
      ),
      controls(),
      ...(target === 'storylines' ? [...adoptedBox(), ...linesBox()] : rewritesBox())
    )
  }

  return { el: root, render }
}
