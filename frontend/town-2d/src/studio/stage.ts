// 排演台：把选中的一场戏交给模型演一遍。一条排演是一个用完就扔的世界——管理服务照剧本用的地图建一个
// 临时小镇并打开，这里连上去交开局计划（世界观、在场角色照剧本的人设入住、打开片场玩法），世界开始走，
// 名册一拍一拍传回来，台词逐句列在这里；片场收了（或写作者喊停）就取回整场的记录、交给管理服务存成一条，
// 临时小镇随后删掉。同一时间只排一条。排出来的东西只是参考：不采纳就不进剧本。
//
// 三种排法：即兴、排练（照写好的对白的次序和意思）、围读（原样念一遍，不调模型）。排的过程中可以对
// 所有人或某一个人说一句（下一次轮到时他们照着调整）、点名让谁现在说、喊停。「怎么演」那一段所有剧本共用，
// 存在设定的提示词里（/prompts 的 performance）。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import { newId } from 'town-shared/ids'
import type { ChatEntry } from 'town-shared/chat/types'
import type {
  ClientMsg,
  ScreenplayView,
  ServerMsg,
  StageEnding,
  StageNote,
  StagePlay,
  StageScene,
} from 'town-shared/protocol'
import {
  STAGE_LINES,
  stageCast,
  stagePlan,
  stageProblem,
  stageScene,
  stageScript,
} from 'town-shared/screenplay/stage'
import { estimateTokens, whatIfs, withinBudget } from 'town-shared/screenplay/harvest'
import type { ScreenScene } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import { createHarvest } from './harvest'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

/** 一句排出来的话：谁说的；exit 是这个人下场了（text 是怎么下的） */
export interface TakeLine {
  name: string
  text: string
  exit?: boolean
}
/** 一条排演怎么收的：片场自己收的几种，加上世界断了（lost） */
type TakeEnding = StageEnding | 'lost'
export interface TakeRecord {
  id: string
  scene: string
  status: 'running' | 'done'
  started_at: number
  finished_at?: number
  setup?: { scene?: StageScene; note?: string }
  /** 打了星的台词（result.lines 的序号） */
  stars?: number[]
  result?: {
    ending: TakeEnding
    lines: TakeLine[]
    seconds: number
    usage?: { calls: number; tokens: number }
    /** 排的过程中导演说过的话；to 是名字 */
    notes?: StageNote[]
  }
}

const ENDING: Record<TakeEnding, string> = {
  silence: $t('没人再接话'),
  exits: $t('人都下场了'),
  cap: $t('说到了句数上限'),
  cut: $t('喊停'),
  script: $t('对白走完了'),
  lost: $t('世界断了'),
}
const PLAY: Record<StagePlay, string> = {
  improv: $t('即兴'),
  rehearse: $t('排练'),
  read: $t('围读'),
}
const PLAY_HINT: Record<StagePlay, string> = {
  improv: $t('在场的人照各自带进来的东西即兴演一遍，一人一句。'),
  rehearse: $t('照写好的对白的次序走：每句归谁就轮到谁，用他自己的口气说那句的意思。'),
  read: $t('把写好的对白原样念一遍，不调模型，听听顺不顺。'),
}
/** 这么久没等到回音就当世界没了（毫秒）：入住要等世界把人安顿好 */
const REPLY_TIMEOUT = 180_000

interface Run {
  scene: string
  take: string
  status: string
  lines: TakeLine[]
  view: ScreenplayView | null
  /** 村民编号 → 名字 */
  names: Map<string, string>
  command(action: 'cut' | 'note' | 'cue', target?: string, text?: string): void
}

/** 连上临时世界的那根线：发命令、等某一条回音 */
function wire(endpoint: string, onMessage: (m: ServerMsg) => void, onClose: () => void) {
  const ws = new WebSocket(endpoint)
  const waiters = new Set<(m: ServerMsg) => boolean>()
  ws.onmessage = (event) => {
    const m = JSON.parse(String(event.data)) as ServerMsg
    for (const w of [...waiters]) if (w(m)) waiters.delete(w)
    onMessage(m)
  }
  ws.onclose = onClose
  const send = (m: ClientMsg) => ws.send(JSON.stringify(m))
  function wait<T>(pick: (m: ServerMsg) => T | undefined, timeout = REPLY_TIMEOUT): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(w)
        reject(Error($t('排演的世界很久没有回音')))
      }, timeout)
      const w = (m: ServerMsg) => {
        const value = pick(m)
        if (value === undefined) return false
        clearTimeout(timer)
        resolve(value)
        return true
      }
      waiters.add(w)
    })
  }
  const opened = new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve()
    ws.onerror = () => reject(Error($t('连不上排演的世界')))
  })
  return { send, wait, opened, close: () => ws.close() }
}

interface PromptsView {
  settings: { performance?: string } & Record<string, unknown>
  defaults: { performance: string }
}

export function createStage(store: Store) {
  const root = el('section', '', 'sp-stage')
  let scene: ScreenScene | null = null
  let run: Run | null = null
  let error = ''
  let maxLines = STAGE_LINES.default
  let how: StagePlay = 'improv'
  /** 只给下一条的要求 */
  let note = ''
  let takes: TakeRecord[] | null = null
  /** 「换个试法」：勾了哪几种、预算（千 token）、正在照预算排的那一批 */
  const tries = new Set<string>()
  let budget = 150
  let triesOpen = false
  let batch: { left: number; spent: number } | null = null
  let prompts: PromptsView | null = null
  let craftOpen = false
  /** 排的过程中正在写的那句导演的话，和对谁说 */
  let saying = ''
  let sayingTo = ''

  const path = (rest = '') => `/screenplays/${store.play.id}/takes${rest}`

  async function loadTakes() {
    try {
      takes = (await api<{ takes: TakeRecord[] }>(path())).takes
    } catch {
      takes = []
    }
    render()
  }
  async function loadPrompts() {
    try {
      prompts = await api<PromptsView>('/prompts')
    } catch {
      prompts = null
    }
    render()
  }

  /** 排一条。over 是「换个试法」改过的那场戏（不给就照剧本现拼）。排完交回怎么收的、花了多少 */
  async function start(
    target: ScreenScene,
    over?: { scene: StageScene; label: string }
  ): Promise<{ ending: TakeEnding; tokens: number } | null> {
    if (run) return null
    error = ''
    let settle: (r: { ending: TakeEnding; tokens: number } | null) => void = () => {}
    const done = new Promise<{ ending: TakeEnding; tokens: number } | null>((r) => (settle = r))
    const state: Run = {
      scene: target.id,
      take: '',
      status: $t('正在保存剧本…'),
      lines: [],
      view: null,
      names: new Map(),
      command: () => {},
    }
    run = state
    saying = ''
    sayingTo = ''
    render()
    const say = (status: string) => {
      state.status = status
      render()
    }
    let line: ReturnType<typeof wire> | null = null
    let finished = false
    const started = Date.now()
    /** 已经列出来的最后一句是这场交谈的第几条 */
    let seen = 0
    /** 收：取回整场的记录和花销，交给管理服务存成一条 */
    const finish = async (ending: TakeEnding) => {
      if (finished) return
      finished = true
      say($t('正在收这一条…'))
      let lines = state.lines
      let usage: { calls: number; tokens: number } | undefined
      const chat = state.view?.chat
      const who = state.view?.cast[0]
      if (line && ending !== 'lost') {
        try {
          if (chat && who) {
            const entries: ChatEntry[] = []
            for (let total = 1; entries.length < total;) {
              const request_id = newId()
              line.send({
                type: 'get_chat_history',
                resident: who,
                request_id,
                chat_id: chat,
                offset: entries.length,
              })
              const page = await line.wait(
                (m) => (m.type === 'chat_history' && m.request_id === request_id ? m : undefined),
                10_000
              )
              if (!page.entries.length) break
              entries.push(...page.entries)
              total = page.total
            }
            const spoken: TakeLine[] = entries
              .sort((a, b) => a.seq - b.seq)
              .flatMap((e) =>
                e.kind === 'speech'
                  ? [{ name: e.name, text: e.text }]
                  : e.kind === 'left'
                    ? [{ name: e.name, text: e.text, exit: true }]
                    : []
              )
            if (spoken.filter((l) => !l.exit).length >= lines.length) lines = spoken
          }
          line.send({ type: 'get_usage' })
          const summary = await line.wait(
            (m) => (m.type === 'usage' ? m.summary : undefined),
            5_000
          )
          usage = { calls: summary.lifetime_calls, tokens: summary.lifetime_tokens }
        } catch {
          // 取不回来就用一路看到的那些
        }
      }
      const notes = (state.view?.notes ?? []).map((n) => ({
        ...n,
        ...(n.to && { to: state.names.get(n.to) ?? n.to }),
      }))
      try {
        await api(path(`/${state.take}/finish`), {
          result: {
            ending,
            lines,
            seconds: Math.round((Date.now() - started) / 1000),
            ...(usage && { usage }),
            ...(notes.length && { notes }),
          },
        })
        const played = store.play.scenes.find((s) => s.id === state.scene)
        if (played && (played.status === 'outline' || played.status === 'drafted')) {
          played.status = 'played'
          store.touch(true)
        }
        harvest.show(state.take)
      } catch (e) {
        error = errorText(e)
      }
      line?.close()
      run = null
      await loadTakes()
      settle({ ending, tokens: usage?.tokens ?? 0 })
    }
    try {
      if (!(await store.flush())) throw Error(store.save.message || $t('剧本没存上，先不排'))
      say($t('正在搭台…'))
      const options = {
        maxLines,
        play: how,
        note,
        craft: prompts?.settings.performance,
        scene: over?.scene,
      }
      const told = over ? `试法：${over.label}` : note.trim()
      const opened = await api<{ take: string; town: { endpoint: string } }>(path(), {
        scene: target.id,
        setup: {
          scene: over?.scene ?? stageScene(store.play, target, options),
          ...(told && { note: told }),
        },
      })
      state.take = opened.take
      line = wire(
        opened.town.endpoint,
        (m) => {
          if (m.type !== 'roster' || finished) return
          const view = m.game_mode?.kind === 'screenplay' ? m.game_mode : null
          if (!view) return
          state.view = view
          const members = m.locales.flatMap((l) => l.members)
          for (const who of members) state.names.set(who.id, who.name)
          // 名册上每个人带着自己最近的一句：照这场交谈里的句序排进来
          const fresh = members
            .flatMap((who) =>
              who.speech && who.speech.chat_id === view.chat
                ? [{ name: who.name, seq: who.speech.seq, text: who.speech.text }]
                : []
            )
            .sort((a, b) => a.seq - b.seq)
          for (const { name, seq, text } of fresh) {
            if (seq > seen) {
              seen = seq
              state.lines.push({ name, text })
            }
          }
          if (view.ended) void finish(view.ended)
          else say(view.chat ? $t('正在演') : $t('就位'))
        },
        () => void finish('lost')
      )
      await line.opened
      line.send({ type: 'get_world_settings' })
      const world = await line.wait((m) => (m.type === 'world_settings' ? m.state : undefined))
      const plan = stagePlan(store.play, target, {
        ...options,
        model: world.mock ? undefined : { provider: world.provider, model: world.model },
      })
      const submit = async (message: ClientMsg & { request_id: string }) => {
        line!.send(message)
        const reply = await line!.wait((m) =>
          (m.type === 'prefab_setup_saved' || m.type === 'error') &&
          m.request_id === message.request_id
            ? m
            : undefined
        )
        if (reply.type === 'error' || !reply.ok) throw Error(reply.message)
      }
      const setup_id = newId()
      await submit({
        type: 'begin_prefab_setup',
        request_id: newId(),
        setup_id,
        world_id: world.world_id,
        expected_revision: world.revision,
        plan,
      })
      for (let step = 0; step < plan.steps.length; step++) {
        const kind = plan.steps[step].kind
        say(kind === 'join' ? $t('角色入场…') : $t('正在搭台…'))
        await submit({
          type: 'advance_prefab_setup',
          request_id: newId(),
          setup_id,
          world_id: world.world_id,
          next_step: step,
        })
      }
      state.command = (action, target, text) => {
        if (action === 'cut') say($t('喊停…'))
        line!.send({
          type: 'game_mode_control',
          request_id: newId(),
          world_id: world.world_id,
          command: { action, ...(target && { target }), ...(text && { text }) },
        })
      }
      line.send({ type: 'set_speed', request_id: newId(), speed: 1 })
      if (!over) note = ''
      say($t('就位'))
    } catch (e) {
      error = errorText(e)
      if (state.take) await finish('lost')
      else {
        run = null
        settle(null)
        render()
      }
    }
    return done
  }

  /** 这场戏照现在的设置交给片场的那一份，和它能换的几种试法 */
  const base = (target: ScreenScene) =>
    stageScene(store.play, target, {
      maxLines,
      play: how,
      note,
      craft: prompts?.settings.performance,
    })

  /** 照预算把勾了的试法一条一条排：估着放不下的不开；实际花的超了、喊了停或世界断了就不再往下排 */
  async function runTries(target: ScreenScene) {
    if (run || batch) return
    const limit = budget * 1000
    const picked = whatIfs(base(target)).filter((w) => tries.has(w.id))
    const fits = withinBudget(
      picked.map((w) => estimateTokens(w.scene, maxLines)),
      limit
    )
    batch = { left: fits, spent: 0 }
    for (const w of picked.slice(0, fits)) {
      if (batch.spent + estimateTokens(w.scene, maxLines) > limit) break
      const result = await start(target, w)
      batch.left--
      batch.spent += result?.tokens ?? 0
      if (!result || result.ending === 'cut' || result.ending === 'lost') break
    }
    batch = null
    render()
  }

  function lineRow(l: TakeLine) {
    const row = el('p', '', l.exit ? 'sp-take-line exit' : 'sp-take-line')
    row.append(el('b', l.name), el('span', l.exit ? $t('（下场）') : l.text))
    return row
  }

  function noteRow(n: StageNote, names?: Map<string, string>) {
    const to = n.to ? (names?.get(n.to) ?? n.to) : $t('大家')
    return el('p', $t`导演对${to}（第 ${n.at_line} 句后）：${n.text}`, 'sp-take-note')
  }

  /** 一条排演的一行摘要：排法、几句、怎么收的、花了多少 */
  function summary(t: TakeRecord) {
    const r = t.result
    if (!r) return $t('没排完')
    return [
      PLAY[t.setup?.scene?.play ?? 'improv'],
      $t`${r.lines.filter((l) => !l.exit).length} 句`,
      ENDING[r.ending] ?? r.ending,
      $t`${r.seconds} 秒`,
      r.usage?.calls
        ? $t`${r.usage.calls} 次调用 · ${Math.round(r.usage.tokens / 1000)}k tokens`
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }

  const harvest = createHarvest(store, {
    summary,
    again(t) {
      how = t.setup?.scene?.play ?? 'improv'
      // 「试法：……」是这一批自己记的，不是写作者写的要求
      note = t.setup?.note?.startsWith('试法：') ? '' : (t.setup?.note ?? '')
      if (t.setup?.scene?.max_lines) maxLines = t.setup.scene.max_lines
      render()
    },
    reload: loadTakes,
    render: () => render(),
  })

  /** 「换个试法」：勾几种，给个预算，一条一条排 */
  function triesBox(target: ScreenScene) {
    const box = el('details', '', 'sp-given')
    box.open = triesOpen
    box.ontoggle = () => (triesOpen = box.open)
    const options = whatIfs(base(target))
    const summary = el('summary')
    summary.append(el('b', $t('换个试法')), el('span', $t`${options.length} 种`))
    box.append(summary, el('p', $t('每种只改交给演员的那一份，各排一条，不动剧本。'), 'sp-hint'))
    const picked = options.filter((w) => tries.has(w.id))
    for (const w of options) {
      const row = el('label', '', 'sp-try')
      const input = el('input')
      input.type = 'checkbox'
      input.checked = tries.has(w.id)
      input.onchange = () => {
        if (input.checked) tries.add(w.id)
        else tries.delete(w.id)
        render()
      }
      const cost = Math.round(estimateTokens(w.scene, maxLines) / 1000)
      row.append(input, el('span', w.label), el('i', $t`约 ${cost}k`))
      box.append(row)
    }
    const cap = el('input')
    cap.type = 'number'
    cap.min = '10'
    cap.step = '10'
    cap.value = String(budget)
    cap.onchange = () => {
      budget = Math.max(10, Math.round(Number(cap.value)) || 10)
      render()
    }
    const capLine = el('label', '', 'sp-field')
    capLine.append(el('span', $t('预算（千 token）')), cap)
    const fits = withinBudget(
      picked.map((w) => estimateTokens(w.scene, maxLines)),
      budget * 1000
    )
    const go = button($t`照预算排 ${fits} 条`, () => void runTries(target))
    go.disabled = !fits || !!run || !!stageProblem(store.play, target, how)
    const row = el('div', '', 'sp-side-tools')
    row.append(go)
    box.append(capLine, row)
    if (picked.length > fits)
      box.append(el('p', $t`预算只够前 ${fits} 种；估的是上限，多半用不完。`, 'sp-hint'))
    return box
  }

  /** 排的过程中：对谁说一句、点名、停 */
  function controls(mine: Run) {
    const v = mine.view
    const live = !!v?.chat && !v.ended
    const box = el('div', '', 'sp-stage-direct')
    const who = el('select')
    const everyone = el('option', $t('对大家'))
    everyone.value = ''
    who.append(everyone)
    for (const id of v?.cast ?? []) {
      const o = el('option', $t`对${mine.names.get(id) ?? id}`)
      o.value = id
      who.append(o)
    }
    who.value = sayingTo
    who.onchange = () => (sayingTo = who.value)
    const text = el('input')
    text.placeholder = $t('导演说一句：再冷一点、别急着摊牌……')
    text.value = saying
    text.oninput = () => (saying = text.value)
    const send = () => {
      if (!saying.trim()) return
      mine.command('note', sayingTo || undefined, saying.trim())
      saying = ''
      render()
    }
    text.onkeydown = (e) => {
      if (e.key === 'Enter') send()
    }
    const row = el('div', '', 'sp-side-tools')
    const cue = button($t('让他现在说'), () => sayingTo && mine.command('cue', sayingTo))
    cue.title = $t('先在左边选一个人')
    cue.disabled = !live || v?.play === 'rehearse' || v?.play === 'read'
    const tell = button($t('说'), send)
    const stop = button($t('停'), () => mine.command('cut'))
    for (const b of [who, text, tell, stop]) (b as HTMLButtonElement).disabled = !live
    row.append(tell, cue, stop)
    box.append(who, text, row)
    return box
  }

  /** 「怎么演」那一段：所有剧本共用 */
  function craftBox() {
    const box = el('details', '', 'sp-given')
    box.open = craftOpen
    box.ontoggle = () => (craftOpen = box.open)
    const custom = prompts?.settings.performance?.trim()
    const summary = el('summary')
    summary.append(el('b', $t('怎么演')), el('span', custom ? $t('改过') : $t('默认')))
    const text = el('textarea')
    text.rows = 6
    text.value = custom || prompts?.defaults.performance || ''
    const save = (performance: string) => {
      if (!prompts) return
      void api<PromptsView>('/prompts', { settings: { ...prompts.settings, performance } }).then(
        (view) => {
          prompts = view
          render()
        },
        (e) => {
          error = errorText(e)
          render()
        }
      )
    }
    const tools = el('div', '', 'sp-side-tools')
    tools.append(
      button($t('存'), () =>
        save(text.value.trim() === prompts?.defaults.performance ? '' : text.value)
      ),
      button($t('恢复默认'), () => save(''))
    )
    box.append(
      summary,
      el('p', $t('每个角色每次轮到时都看得到的一段话。所有剧本共用。'), 'sp-hint'),
      text,
      tools
    )
    return box
  }

  function render() {
    root.replaceChildren()
    if (!scene) return
    root.append(el('h3', $t('排演')))
    const mine = run?.scene === scene.id ? run : null
    if (mine) {
      const v = mine.view
      const live = el('div', '', 'sp-take-body live')
      const notes = [...(v?.notes ?? [])]
      mine.lines.forEach((l, i) => {
        while (notes.length && notes[0].at_line <= i)
          live.append(noteRow(notes.shift()!, mine.names))
        live.append(lineRow(l))
      })
      live.append(...notes.map((n) => noteRow(n, mine.names)))
      const turn = v?.turn && !v.ended ? $t` · 轮到${mine.names.get(v.turn) ?? ''}` : ''
      const status = el(
        'p',
        v && !v.ended ? $t`${mine.status} · ${v.lines} / ${v.max_lines} 句${turn}` : mine.status,
        'sp-stage-status'
      )
      if (batch)
        root.append(
          el(
            'p',
            $t`换个试法：还有 ${Math.max(0, batch.left - 1)} 条要排，已花 ${Math.round(batch.spent / 1000)}k / ${budget}k tokens`,
            'sp-hint'
          )
        )
      root.append(status, live, controls(mine))
      live.scrollTop = live.scrollHeight
    } else {
      const written = stageScript(store.play, scene).length
      const kinds = el('div', '', 'sp-stage-kinds')
      for (const kind of ['improv', 'rehearse', 'read'] as StagePlay[]) {
        const b = button(PLAY[kind], () => {
          how = kind
          render()
        })
        b.className = how === kind ? 'on' : ''
        b.disabled = kind !== 'improv' && !written
        if (b.disabled) b.title = $t('这场戏还没有写好的对白')
        kinds.append(b)
      }
      if (how !== 'improv' && !written) how = 'improv'
      const problem = stageProblem(store.play, scene, how)
      const go = button($t('开拍'), () => void start(scene!), 'primary')
      go.disabled = !!problem || !!run
      root.append(kinds)
      if (how === 'improv') {
        const cap = el('input')
        cap.type = 'number'
        cap.min = '2'
        cap.max = String(STAGE_LINES.max)
        cap.value = String(maxLines)
        cap.onchange = () => {
          maxLines = Math.min(STAGE_LINES.max, Math.max(2, Math.round(Number(cap.value)) || 2))
          // 估的花销跟着句数上限变
          render()
        }
        const capLine = el('label', '', 'sp-field')
        capLine.append(el('span', $t('最多几句')), cap)
        root.append(capLine)
      } else root.append(el('p', $t`写好的对白 ${written} 句。`, 'sp-hint'))
      if (how !== 'read') {
        const once = el('textarea')
        once.rows = 2
        once.placeholder = $t('只给这一条的要求（不进剧本）：这回让他先开口、谁都别提那封信……')
        once.value = note
        once.oninput = () => (note = once.value)
        const onceLine = el('label', '', 'sp-field long')
        onceLine.append(el('span', $t('这一条')), once)
        root.append(onceLine)
      }
      const row = el('div', '', 'sp-side-tools')
      row.append(go)
      root.append(row)
      // 开拍之前先说大概要花多少：即兴按句数上限估，多半用不完
      if (!problem && how !== 'read') {
        const cost = Math.round(estimateTokens(base(scene), maxLines) / 1000)
        row.append(el('span', $t`约 ${cost}k tokens 以内`, 'sp-cost'))
      }
      const hint = problem ?? (run ? $t('另一场戏正在排，等它收了再排这一场。') : '')
      root.append(el('p', hint || $t`${PLAY_HINT[how]}排出来的只是参考，不动正文。`, 'sp-hint'))
      if (how !== 'read' && !problem && whatIfs(base(scene)).length) root.append(triesBox(scene))
      if (prompts && how !== 'read') root.append(craftBox())
    }
    if (error) root.append(el('p', error, 'sp-error'))
    const past = (takes ?? []).filter((t) => t.scene === scene!.id && t.id !== mine?.take)
    past.forEach((t, i) => root.append(harvest.row(t, past.length - i, past[i + 1], past)))
    if (stageCast(store.play, scene).length && !past.length && !mine && takes)
      root.append(el('p', $t('这场戏还没排过。'), 'sp-hint'))
  }

  void loadTakes()
  void loadPrompts()
  return {
    /** 一场戏的细目下面接上排演台 */
    extras(target: ScreenScene): HTMLElement[] {
      scene = target
      render()
      return [root]
    },
  }
}
