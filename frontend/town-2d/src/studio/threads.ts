// 脉络：时间线和关系图，给写作者对账用。时间线一人一行、一场一列——在不在场、想要什么、瞒着什么、
// 在哪一场知道了哪件关键的事；关系图里人物和事是点，同场过的人连线，人和他知道的事连线。
// 关键的事记在剧本里（Screenplay.events），在这页的下半边增删改：一件事发生在哪一场、谁在哪一场知道的，
// 都是写作者定的。也可以让模型从分场大纲里找一遍，一件一件过目，点了才记下。怎么数、怎么摆在
// town-shared 的 screenplay/threads.ts；记下的事会进排演时每个人「到这场戏为止知道的」。
// 关系图上面有一条时间条：场次照故事时间、剧本次序或梦的次序排开，框出一段就只看这一段里
// 谁出了场、发生了什么、谁知道了什么；按「重放」照这种排法一场一场往后走。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import {
  dreamPreset,
  graph,
  happened,
  moveScene,
  newEvent,
  sceneOrder,
  threadProblems,
  timeline,
  type DreamPreset,
  type GraphNode,
  type SceneOrder,
} from 'town-shared/screenplay/threads'
import { headingText, type ScreenEvent, type ScreenScene } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

const SVG = 'http://www.w3.org/2000/svg'
const svg = (tag: string, attrs: Record<string, string | number>, text = '') => {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  if (text) node.textContent = text
  return node
}
/** 重放时一场戏停多久 */
const STEP_MS = 1800
const ORDERS: [SceneOrder, string, string][] = [
  [
    'story',
    $t('故事时间'),
    $t('事情真正的先后。剧本不照时间讲（倒叙、插叙）时在这里排，角色「已经知道的事」照它算。'),
  ],
  ['cut', $t('剧本次序'), $t('剪出来的样子：观众看到的先后。')],
  [
    'dream',
    $t('梦的次序'),
    $t('另排一种放法：倒着、两头交错、打散，看看换个讲法观众先知道什么。只在这里重放，不动剧本。'),
  ],
]
const short = (text: string, n: number) => (text.length > n ? `${text.slice(0, n)}…` : text)

export function createThreads(store: Store, close: () => void) {
  const root = el('section', '', 'sp-threads')
  /** 关系图里点中的那个点：只亮它和连着它的 */
  let focus = ''
  let draft = ''
  /** 模型提的、还没过目的事 */
  let proposed: ScreenEvent[] = []
  let busy = false
  let error = ''
  /** 时间条：照哪种排法、框住第几到第几个（排法里的位置）、重放到哪停、计时器 */
  let order: SceneOrder = 'cut'
  let from = 0
  let to = Infinity
  let until = 0
  let timer = 0
  const section = el('div', '', 'sp-graph-section')

  const play = () => store.play
  const sceneNo = (id: string | undefined) => play().scenes.findIndex((s) => s.id === id) + 1
  const person = (id: string) =>
    play()
      .characters.find((c) => c.id === id)
      ?.name.trim() ?? id
  const changed = () => {
    if (play().events && !play().events!.length) delete play().events
    store.touch(true)
  }

  function sceneSelect(value: string | undefined, none: string, set: (id: string) => void) {
    const pick = el('select')
    const blank = el('option', none)
    blank.value = ''
    pick.append(blank)
    play().scenes.forEach((s, i) => {
      const o = el('option', $t`第 ${i + 1} 场`)
      o.value = s.id
      pick.append(o)
    })
    pick.value = value ?? ''
    pick.onchange = () => set(pick.value)
    return pick
  }

  function timelineBox() {
    const t = timeline(play())
    const wrap = el('div', '', 'sp-timeline')
    const table = el('table')
    const head = el('tr')
    head.append(el('th', ''))
    for (const s of t.scenes) {
      const th = el('th')
      const go = button(String(s.n), () => {
        store.select({ kind: 'scene', id: s.id })
        close()
      })
      go.title = $t('去这场戏')
      th.append(go)
      head.append(th)
    }
    const happens = el('tr', '', 'happens')
    happens.append(el('th', $t('发生的事')))
    for (const s of t.scenes) {
      const td = el('td')
      for (const e of s.events) {
        const mark = el('span', '◆', 'sp-event-mark')
        mark.title = e.text
        td.append(mark)
      }
      happens.append(td)
    }
    table.append(head, happens)
    for (const row of t.rows) {
      const tr = el('tr')
      const name = el('th')
      name.append(
        button(row.name, () => {
          store.select({ kind: 'character', id: row.id })
          close()
        })
      )
      tr.append(name)
      for (const cell of row.cells) {
        const td = el('td', '', cell.present ? 'on' : '')
        const tips: string[] = []
        if (cell.present) {
          td.append(el('span', cell.hides ? '◎' : '●', 'sp-present'))
          if (cell.wants) tips.push($t`想要：${cell.wants}`)
          if (cell.hides) tips.push($t`瞒着：${cell.hides}`)
        }
        if (cell.learns.length) {
          td.append(el('span', '◆'.repeat(Math.min(3, cell.learns.length)), 'sp-event-mark'))
          tips.push(...cell.learns.map((e) => $t`这一场知道了：${e.text}`))
        }
        if (cell.present && cell.known) {
          td.append(el('i', String(cell.known)))
          tips.push($t`进这场戏时已经知道 ${cell.known} 件事`)
        }
        td.title = tips.join('\n')
        tr.append(td)
      }
      table.append(tr)
    }
    wrap.append(table)
    return wrap
  }

  function stop() {
    window.clearInterval(timer)
    timer = 0
  }
  function replay() {
    if (timer) return stop()
    const last = play().scenes.length - 1
    // 框了一段就放这一段；只点了一场或者没框，就从那里放到底
    until = to > from && !(from === 0 && to >= last) ? to : last
    if (from >= until) from = 0
    to = from
    timer = window.setInterval(() => {
      if (!root.isConnected || to >= until) stop()
      else to++
      drawGraph()
    }, STEP_MS)
  }

  function timeBar(scenes: ScreenScene[]) {
    const bar = el('div', '', 'sp-timebar')
    const top = el('div', '', 'sp-timebar-top')
    const tabs = el('div', '', 'sp-segments')
    for (const [id, label, hint] of ORDERS) {
      const tab = button(label, () => {
        stop()
        order = id
        from = 0
        to = Infinity
        drawGraph()
      })
      tab.title = hint
      tab.classList.toggle('on', order === id)
      tabs.append(tab)
    }
    const whole = from === 0 && to === scenes.length - 1
    const all = button($t('看全部'), () => {
      stop()
      from = 0
      to = Infinity
      drawGraph()
    })
    all.disabled = whole && !timer
    const go = button(timer ? $t('⏸ 停') : $t('▶ 重放'), () => {
      replay()
      drawGraph()
    })
    go.className = 'primary'
    go.disabled = scenes.length < 2
    top.append(tabs, go, all)

    const strip = el('div', '', 'sp-timebar-strip')
    scenes.forEach((s, i) => {
      const n = sceneNo(s.id)
      const chip = button(String(n), () => {})
      chip.onclick = (event) => {
        stop()
        if (event.shiftKey) [from, to] = [Math.min(from, i), Math.max(from, i)]
        else from = to = i
        drawGraph()
      }
      chip.title = [$t`第 ${n} 场　${headingText(play(), s)}`, s.synopsis?.trim()]
        .filter(Boolean)
        .join('\n')
      chip.classList.toggle('in', i >= from && i <= to)
      chip.classList.toggle('now', !!timer && i === to)
      if ((play().events ?? []).some((e) => e.scene === s.id)) chip.classList.add('eventful')
      strip.append(chip)
    })

    const slide = (label: string, value: number, set: (v: number) => void) => {
      const wrap = el('label', label, 'sp-timebar-slide')
      const input = el('input')
      input.type = 'range'
      input.min = '1'
      input.max = String(scenes.length)
      input.value = String(value + 1)
      input.oninput = () => {
        stop()
        set(Number(input.value) - 1)
        drawGraph()
      }
      wrap.append(input)
      return wrap
    }
    const sliders = el('div', '', 'sp-timebar-sliders')
    sliders.append(
      slide($t('从'), from, (v) => {
        from = v
        to = Math.max(to, v)
      }),
      slide($t('到'), to, (v) => {
        to = v
        from = Math.min(from, v)
      })
    )

    bar.append(top, el('p', ORDERS.find((o) => o[0] === order)![2], 'sp-hint'), strip, sliders)
    bar.append(
      el(
        'p',
        $t('数字是剧本里的第几场。点一场只看它，按住 Shift 再点框出一段；有下划线的场次里记着事。'),
        'sp-hint'
      )
    )
    if (order !== 'cut') bar.append(arrange(scenes))
    return bar
  }

  /** 故事时间和梦的次序是写作者排的：把点中的那一场往前往后挪，梦的次序另有几种起手 */
  function arrange(scenes: ScreenScene[]) {
    const kind = order as 'story' | 'dream'
    const key = kind === 'story' ? 'chronology' : 'dream'
    const row = el('div', '', 'sp-timebar-arrange')
    const one = from === to ? scenes[from] : undefined
    const move = (by: -1 | 1) => () => {
      if (!one || !moveScene(play(), kind, one.id, by)) return
      from = to = from + by
      changed()
    }
    const back = button($t('◀ 往前挪'), move(-1))
    const forth = button($t('往后挪 ▶'), move(1))
    back.disabled = !one || from === 0
    forth.disabled = !one || from === scenes.length - 1
    row.append(el('span', one ? $t`第 ${sceneNo(one.id)} 场` : $t('点一场再挪：')), back, forth)
    if (kind === 'dream') {
      const presets: [DreamPreset, string][] = [
        ['reverse', $t('倒着放')],
        ['braid', $t('两头交错')],
        ['shuffle', $t('打散')],
      ]
      for (const [preset, label] of presets)
        row.append(
          button(label, () => {
            play().dream = dreamPreset(play(), preset)
            from = 0
            to = Infinity
            changed()
          })
        )
    }
    if (play()[key]?.length)
      row.append(
        button(kind === 'story' ? $t('还原成剧本次序') : $t('清掉我排的'), () => {
          delete play()[key]
          changed()
        })
      )
    return row
  }

  function happenedBox(scenes: ScreenScene[], now: ScreenScene | undefined) {
    const box = el('ol', '', 'sp-happened')
    for (const h of happened(play(), scenes)) {
      const item = el('li', '', h.scene === now ? 'now' : '')
      item.append(el('b', $t`第 ${h.n} 场　${headingText(play(), h.scene)}`))
      if (h.scene.synopsis?.trim()) item.append(el('p', h.scene.synopsis.trim(), 'sp-hint'))
      for (const e of h.events) item.append(el('p', `◆ ${e.text}`, 'sp-happened-event'))
      for (const t of h.told)
        item.append(el('p', $t`${person(t.character)}知道了：${t.event.text}`, 'sp-happened-told'))
      box.append(item)
    }
    return box
  }

  function drawGraph() {
    const scenes = sceneOrder(play(), order)
    to = Math.max(0, Math.min(to, scenes.length - 1))
    from = Math.max(0, Math.min(from, to))
    const range = scenes.slice(from, to + 1)
    const now = timer ? scenes[to] : undefined
    const title =
      range.length === scenes.length
        ? $t('整部戏里发生的')
        : range.length === 1
          ? $t('这一场里发生的')
          : $t`这 ${range.length} 场里发生的`
    section.replaceChildren(
      timeBar(scenes),
      graphBox(range, now),
      el('h4', title),
      happenedBox(range, now)
    )
  }

  function graphBox(range: ScreenScene[], now: ScreenScene | undefined) {
    const g = graph(play(), 640, range)
    // 重放时正放着的这一场：在场的人、这一场发生的和这一场才知道的事亮一下
    const live = new Set<string>(now?.present ?? [])
    for (const e of play().events ?? [])
      if (now && (e.scene === now.id || e.learns?.some((l) => l.scene === now.id))) live.add(e.id)
    const box = svg('svg', { viewBox: `0 0 ${g.size} ${g.size}`, class: 'sp-graph' })
    const linked = new Set<string>([focus])
    for (const e of g.edges) {
      if (e.from === focus) linked.add(e.to)
      if (e.to === focus) linked.add(e.from)
    }
    const dim = (...ids: string[]) => (focus && !ids.every((id) => linked.has(id)) ? ' dim' : '')
    const at = new Map<string, GraphNode>(g.nodes.map((n) => [n.id, n]))
    for (const e of g.edges) {
      const a = at.get(e.from)!
      const b = at.get(e.to)!
      const touches = e.from === focus || e.to === focus
      const line = svg('line', {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        class: `edge ${e.kind}${focus && !touches ? ' dim' : ''}`,
        'stroke-width': e.kind === 'together' ? Math.min(7, 0.6 + e.weight) : 1.4,
      })
      line.append(
        svg(
          'title',
          {},
          e.kind === 'together'
            ? $t`${a.label}和${b.label}同场 ${e.weight} 次`
            : $t`${a.label}${e.kind === 'witness' ? $t('当场知道') : $t('后来才知道')}：${b.label}`
        )
      )
      box.append(line)
    }
    for (const n of g.nodes) {
      const node = svg('g', {
        class: `node ${n.kind}${dim(n.id)}${n.off ? ' off' : ''}${live.has(n.id) ? ' live' : ''}`,
        tabindex: 0,
      })
      node.append(svg('title', {}, n.label))
      if (n.kind === 'character') {
        node.append(svg('circle', { cx: n.x, cy: n.y, r: 16 + Math.min(10, n.weight * 2) }))
        node.append(svg('text', { x: n.x, y: n.y + 4 }, short(n.label, 4)))
      } else {
        const w = 104
        node.append(svg('rect', { x: n.x - w / 2, y: n.y - 12, width: w, height: 24, rx: 5 }))
        node.append(svg('text', { x: n.x, y: n.y + 4 }, short(n.label, 8)))
      }
      node.onclick = () => {
        focus = focus === n.id ? '' : n.id
        drawGraph()
      }
      box.append(node)
    }
    return box
  }

  /** 一件事：改字、定哪一场、谁在哪一场知道的 */
  function eventRow(e: ScreenEvent) {
    const row = el('div', '', 'sp-event')
    const text = el('input')
    text.value = e.text
    text.onchange = () => {
      if (text.value.trim()) e.text = text.value.trim()
      else text.value = e.text
      changed()
    }
    const where = sceneSelect(e.scene, $t('哪一场还没定'), (id) => {
      if (id) e.scene = id
      else delete e.scene
      changed()
    })
    const top = el('div', '', 'sp-event-top')
    top.append(
      text,
      where,
      button($t('删'), () => {
        play().events = play().events!.filter((x) => x !== e)
        changed()
      })
    )
    const who = el('div', '', 'sp-event-who')
    who.append(el('span', $t('知道的人：')))
    for (const l of e.learns ?? []) {
      const chip = button($t`${person(l.character)} · 第 ${sceneNo(l.scene)} 场 ×`, () => {
        e.learns = e.learns!.filter((x) => x !== l)
        changed()
      })
      chip.title = $t('点一下去掉')
      who.append(chip)
    }
    const rest = play().characters.filter((c) => !e.learns?.some((l) => l.character === c.id))
    if (rest.length && play().scenes.length) {
      const add = el('select')
      const blank = el('option', $t('加一个人…'))
      blank.value = ''
      add.append(blank)
      for (const c of rest) {
        const o = el('option', c.name)
        o.value = c.id
        add.append(o)
      }
      const when = sceneSelect(e.scene ?? play().scenes[0].id, $t('哪一场'), () => {})
      when.title = $t('他在哪一场知道的')
      add.onchange = () => {
        if (!add.value || !when.value) return
        e.learns = [...(e.learns ?? []), { character: add.value, scene: when.value }]
        changed()
      }
      who.append(add, el('span', $t('在')), when, el('span', $t('知道')))
    }
    row.append(top, who)
    return row
  }

  function eventsBox() {
    const box = el('div', '', 'sp-events')
    for (const e of play().events ?? []) box.append(eventRow(e))
    if (!play().events?.length)
      box.append(
        el('p', $t('还没记下关键的事。记一件：谁做了什么、哪个秘密——后面的戏要用到的。'), 'sp-hint')
      )
    const add = el('div', '', 'sp-event-top')
    const text = el('input')
    text.placeholder = $t('一句话记一件事：阿潮把没报关的箱子藏进了船舱')
    text.value = draft
    text.oninput = () => (draft = text.value)
    const here = store.scene() ?? play().scenes[0]
    const note = () => {
      if (!draft.trim()) return
      play().events = [...(play().events ?? []), newEvent(play(), here, draft.trim())]
      draft = ''
      changed()
    }
    text.onkeydown = (ev) => {
      if (ev.key === 'Enter') note()
    }
    const put = button(here ? $t`记在第 ${sceneNo(here.id)} 场` : $t('记下'), note)
    put.title = $t('发生在选中的那场戏，在场的人默认当场知道；记下以后再改')
    const find = button(busy ? $t('在找…') : $t('让模型从大纲里找'), () => {
      if (busy) return
      busy = true
      error = ''
      render()
      void store
        .flush()
        .then(() =>
          api<{ events: ScreenEvent[] }>(
            `/screenplays/${play().id}/events`,
            {},
            AbortSignal.timeout(300000)
          )
        )
        .then(
          (reply) => {
            proposed = reply.events
          },
          (e) => {
            error = errorText(e)
          }
        )
        .finally(() => {
          busy = false
          render()
        })
    })
    find.title = $t('调一次模型；找出来的一件一件给你看，点了才记下')
    add.append(text, put, find)
    box.append(add)
    if (error) box.append(el('p', error, 'sp-error'))
    for (const e of proposed) {
      const row = el('div', '', 'sp-event proposed')
      const who = (e.learns ?? [])
        .map((l) => $t`${person(l.character)}（第 ${sceneNo(l.scene)} 场）`)
        .join($t('、'))
      row.append(
        el('p', `${e.scene ? $t`第 ${sceneNo(e.scene)} 场　` : ''}${e.text}`),
        el('p', who ? $t`知道的人：${who}` : $t('没写谁知道'), 'sp-hint')
      )
      const tools = el('div', '', 'sp-side-tools')
      const drop = () => {
        proposed = proposed.filter((x) => x !== e)
        render()
      }
      tools.append(
        button($t('记下'), () => {
          // 编号重新给：模型提的那批和手上已有的可能撞
          const made = newEvent(play(), undefined, e.text)
          play().events = [
            ...(play().events ?? []),
            { ...made, ...(e.scene && { scene: e.scene }), ...(e.learns && { learns: e.learns }) },
          ]
          proposed = proposed.filter((x) => x !== e)
          changed()
        }),
        button($t('不要'), drop)
      )
      row.append(tools)
      box.append(row)
    }
    return box
  }

  function render() {
    const head = el('div', '', 'sp-report-head')
    head.append(el('h2', $t`${play().title} · 脉络`), button($t('回到正文'), close))
    const problems = threadProblems(play())
    const warn = el('ul', '', 'sp-thread-problems')
    for (const p of problems) warn.append(el('li', p))
    root.replaceChildren(
      head,
      el('h3', $t('时间线')),
      el(
        'p',
        $t(
          '● 在场　◎ 在场并且瞒着什么　◆ 这一场知道了一件事　数字是进这场戏时已经知道几件。停在格子上看细的。'
        ),
        'sp-hint'
      ),
      timelineBox(),
      ...(problems.length ? [el('h3', $t('对不上的地方')), warn] : []),
      el('h3', $t('关键的事')),
      eventsBox(),
      el('h3', $t('关系图')),
      el(
        'p',
        $t(
          '圆是人物（出场越多越大），方块是事。人和人：同场越多线越粗；人和事：实线是当场知道，虚线是后来才知道。点一个点只看它连着的。'
        ),
        'sp-hint'
      ),
      section
    )
    drawGraph()
  }

  return { el: root, render }
}
