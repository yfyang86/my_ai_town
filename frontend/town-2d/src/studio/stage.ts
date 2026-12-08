// 排演台：把选中的一场戏交给模型演一遍。一条排演是一个用完就扔的世界——管理服务照剧本用的地图建一个
// 临时小镇并打开，这里连上去交开局计划（世界观、在场角色照剧本的人设入住、打开片场玩法），世界开始走，
// 名册一拍一拍传回来，台词逐句列在这里；片场收了（或写作者喊停）就取回整场的记录、交给管理服务存成一条，
// 临时小镇随后删掉。同一时间只排一条。排出来的东西只是参考：不采纳就不进剧本。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import { newId } from 'town-shared/ids'
import type { ChatEntry } from 'town-shared/chat/types'
import type {
  ClientMsg,
  ScreenplayView,
  ServerMsg,
  StageEnding,
  StageScene,
} from 'town-shared/protocol'
import { STAGE_LINES, stagePlan, stageProblem, stageScene } from 'town-shared/screenplay/stage'
import type { ScreenScene } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import type { Store } from './store'

/** 一句排出来的话：谁说的；下场时带的话也算一句，exit 为真 */
export interface TakeLine {
  name: string
  text: string
  exit?: boolean
}
/** 一条排演怎么收的：片场自己收的四种，加上世界断了（lost） */
type TakeEnding = StageEnding | 'lost'
export interface TakeRecord {
  id: string
  scene: string
  status: 'running' | 'done'
  started_at: number
  finished_at?: number
  setup?: { scene?: StageScene; model?: string }
  result?: {
    ending: TakeEnding
    lines: TakeLine[]
    seconds: number
    usage?: { calls: number; tokens: number }
  }
}

const ENDING: Record<TakeEnding, string> = {
  silence: '没人再接话',
  exits: '人都下场了',
  cap: '说到了句数上限',
  cut: '喊停',
  lost: '世界断了',
}
/** 这么久没等到回音就当世界没了（毫秒）：入住要调模型写人设，等得久 */
const REPLY_TIMEOUT = 180_000

interface Run {
  scene: string
  take: string
  status: string
  lines: TakeLine[]
  view: ScreenplayView | null
  cut(): void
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
        reject(Error('排演的世界很久没有回音'))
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
    ws.onerror = () => reject(Error('连不上排演的世界'))
  })
  return { send, wait, opened, close: () => ws.close() }
}

export function createStage(store: Store) {
  const root = el('section', '', 'sp-stage')
  let scene: ScreenScene | null = null
  let run: Run | null = null
  let error = ''
  let maxLines = STAGE_LINES.default
  let takes: TakeRecord[] | null = null
  let open = ''

  const path = (rest = '') => `/screenplays/${store.play.id}/takes${rest}`

  async function loadTakes() {
    try {
      takes = (await api<{ takes: TakeRecord[] }>(path())).takes
    } catch {
      takes = []
    }
    render()
  }

  async function start(target: ScreenScene) {
    if (run) return
    error = ''
    const state: Run = {
      scene: target.id,
      take: '',
      status: '正在保存剧本…',
      lines: [],
      view: null,
      cut: () => {},
    }
    run = state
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
      say('正在收这一条…')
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
            const spoken = entries
              .filter((e) => e.kind === 'speech')
              .map((e) => ({ name: e.name, text: e.text }))
            if (spoken.length >= lines.length) lines = spoken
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
      try {
        await api(path(`/${state.take}/finish`), {
          result: {
            ending,
            lines,
            seconds: Math.round((Date.now() - started) / 1000),
            ...(usage && { usage }),
          },
        })
        const played = store.play.scenes.find((s) => s.id === state.scene)
        if (played && (played.status === 'outline' || played.status === 'drafted')) {
          played.status = 'played'
          store.touch(true)
        }
        open = state.take
      } catch (e) {
        error = errorText(e)
      }
      line?.close()
      run = null
      await loadTakes()
    }
    try {
      if (!(await store.flush())) throw Error(store.save.message || '剧本没存上，先不排')
      say('正在搭台…')
      const setup = stageScene(store.play, target, maxLines)
      const opened = await api<{ take: string; town: { endpoint: string } }>(path(), {
        scene: target.id,
        setup: { scene: setup },
      })
      state.take = opened.take
      line = wire(
        opened.town.endpoint,
        (m) => {
          if (m.type !== 'roster' || finished) return
          const view = m.game_mode?.kind === 'screenplay' ? m.game_mode : null
          if (!view) return
          state.view = view
          // 名册上每个人带着自己最近的一句：照这场交谈里的句序排进来
          const fresh = m.locales
            .flatMap((l) => l.members)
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
          else say(view.chat ? '正在演' : '就位')
        },
        () => void finish('lost')
      )
      await line.opened
      line.send({ type: 'get_world_settings' })
      const world = await line.wait((m) => (m.type === 'world_settings' ? m.state : undefined))
      const plan = stagePlan(store.play, target, {
        model: world.mock ? undefined : { provider: world.provider, model: world.model },
        maxLines,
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
        say(kind === 'join' ? '角色入场…' : '正在搭台…')
        await submit({
          type: 'advance_prefab_setup',
          request_id: newId(),
          setup_id,
          world_id: world.world_id,
          next_step: step,
        })
      }
      state.cut = () => {
        say('喊停…')
        line!.send({
          type: 'game_mode_control',
          request_id: newId(),
          world_id: world.world_id,
          command: { action: 'cut' },
        })
      }
      line.send({ type: 'set_speed', request_id: newId(), speed: 1 })
      say('就位')
    } catch (e) {
      error = errorText(e)
      if (state.take) await finish('lost')
      else {
        run = null
        render()
      }
    }
  }

  function lineRow(l: TakeLine) {
    const row = el('p', '', 'sp-take-line')
    row.append(el('b', l.name), el('span', l.text))
    return row
  }

  function takeRow(t: TakeRecord, n: number) {
    const box = el('div', '', 'sp-take')
    const r = t.result
    const summary = r
      ? [
          `${r.lines.length} 句`,
          ENDING[r.ending] ?? r.ending,
          `${r.seconds} 秒`,
          r.usage ? `${r.usage.calls} 次调用 · ${Math.round(r.usage.tokens / 1000)}k tokens` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '没排完'
    const head = button(`第 ${n} 条　${summary}`, () => {
      open = open === t.id ? '' : t.id
      render()
    })
    head.className = 'sp-take-head'
    box.append(head)
    if (open === t.id) {
      const body = el('div', '', 'sp-take-body')
      body.append(...(r?.lines ?? []).map(lineRow))
      if (!r?.lines.length) body.append(el('p', '这一条没有留下台词。', 'sp-hint'))
      body.append(
        button('删掉这一条', () => {
          void api(path(`/${t.id}/delete`), {}).then(loadTakes, loadTakes)
        })
      )
      box.append(body)
    }
    return box
  }

  function render() {
    root.replaceChildren()
    if (!scene) return
    root.append(el('h3', '排演'))
    const mine = run?.scene === scene.id ? run : null
    if (mine) {
      const v = mine.view
      const live = el('div', '', 'sp-take-body live')
      live.append(...mine.lines.map(lineRow))
      const status = el(
        'p',
        v && !v.ended ? `${mine.status} · ${v.lines} / ${v.max_lines} 句` : mine.status,
        'sp-stage-status'
      )
      const stop = button('停', () => mine.cut())
      stop.disabled = !v?.chat || !!v.ended
      root.append(status, live, stop)
      live.scrollTop = live.scrollHeight
    } else {
      const problem = stageProblem(store.play, scene)
      const go = button('开拍', () => void start(scene!), 'primary')
      go.disabled = !!problem || !!run
      const cap = el('input')
      cap.type = 'number'
      cap.min = '2'
      cap.max = String(STAGE_LINES.max)
      cap.value = String(maxLines)
      cap.onchange = () => {
        maxLines = Math.min(STAGE_LINES.max, Math.max(2, Math.round(Number(cap.value)) || 2))
        cap.value = String(maxLines)
      }
      const capLine = el('label', '', 'sp-field')
      capLine.append(el('span', '最多几句'), cap)
      const row = el('div', '', 'sp-side-tools')
      row.append(go)
      root.append(capLine, row)
      const hint = problem ?? (run ? '另一场戏正在排，等它收了再排这一场。' : '')
      root.append(
        el(
          'p',
          hint || '在场的人照各自带进来的东西即兴演一遍，一人一句。排出来的只是参考，不动正文。',
          'sp-hint'
        )
      )
    }
    if (error) root.append(el('p', error, 'sp-error'))
    const past = (takes ?? []).filter((t) => t.scene === scene!.id && t.id !== mine?.take)
    past.forEach((t, i) => root.append(takeRow(t, past.length - i)))
  }

  void loadTakes()
  return {
    /** 一场戏的细目下面接上排演台 */
    extras(target: ScreenScene): HTMLElement[] {
      scene = target
      render()
      return [root]
    },
  }
}
