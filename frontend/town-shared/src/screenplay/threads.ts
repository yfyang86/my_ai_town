// 脉络：把剧本摊开成两张图给写作者对账。时间线——每个人一行、每场戏一列：在不在场、这场里想要什么、
// 瞒着什么、在这一场知道了哪件关键的事、进这场戏时已经知道几件；关系图——人物和关键的事是点，
// 同场过的人连线（同场越多越粗），人和他知道的事连线（当场知道的实线，后来才知道的虚线）。
// 关键的事是剧本里写作者记下的（Screenplay.events）；这里只是数和摆，不读写别处，
// 编剧室的脉络页（town-2d 的 studio/threads.ts）拿它去画。
import { knownEvents } from './stage.ts'
import type { ScreenEvent, ScreenScene, Screenplay } from './types.ts'

export interface TimelineCell {
  present: boolean
  wants?: string
  hides?: string
  /** 在这一场知道的事 */
  learns: ScreenEvent[]
  /** 进这一场之前已经知道几件 */
  known: number
}
export interface Timeline {
  scenes: { id: string; n: number; events: ScreenEvent[] }[]
  rows: { id: string; name: string; cells: TimelineCell[] }[]
}

export function timeline(play: Screenplay): Timeline {
  const events = play.events ?? []
  return {
    scenes: play.scenes.map((s, i) => ({
      id: s.id,
      n: i + 1,
      events: events.filter((e) => e.scene === s.id),
    })),
    rows: play.characters.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      cells: play.scenes.map((s, i) => {
        const g = s.given?.find((g) => g.character === c.id)
        const wants = g?.wants?.trim()
        const hides = g?.hides?.trim()
        return {
          present: !!s.present?.includes(c.id),
          ...(wants && { wants }),
          ...(hides && { hides }),
          learns: events.filter((e) =>
            e.learns?.some((l) => l.character === c.id && l.scene === s.id)
          ),
          known: knownEvents(play, i, c.id).length,
        }
      }),
    })),
  }
}

/** 对不上的地方：事还没发生就有人知道了、在自己不在场的戏里知道的、没定发生在哪一场、谁都不知道 */
export function threadProblems(play: Screenplay): string[] {
  const order = new Map(play.scenes.map((s, i) => [s.id, i]))
  const name = (id: string) => play.characters.find((c) => c.id === id)?.name.trim() ?? id
  const out: string[] = []
  for (const e of play.events ?? []) {
    const text = `「${e.text.trim()}」`
    const at = e.scene ? order.get(e.scene) : undefined
    if (at === undefined) out.push(`${text}还没定发生在哪一场`)
    if (!e.learns?.length) out.push(`${text}还没有人知道`)
    for (const l of e.learns ?? []) {
      const when = order.get(l.scene)
      if (when === undefined) continue
      if (at !== undefined && when < at)
        out.push(`${text}第 ${at + 1} 场才发生，${name(l.character)}在第 ${when + 1} 场就知道了`)
      if (!play.scenes[when].present?.includes(l.character))
        out.push(`${name(l.character)}在第 ${when + 1} 场知道了${text}，可他不在这场戏里`)
    }
  }
  return out
}

/** 新记一件事：发生在这一场，在场的人默认都当场知道（写作者再把没看见的人去掉） */
export function newEvent(
  play: Screenplay,
  scene: ScreenScene | undefined,
  text: string
): ScreenEvent {
  let n = (play.events?.length ?? 0) + 1
  while (play.events?.some((e) => e.id === `e${n}`)) n++
  return {
    id: `e${n}`,
    text,
    ...(scene && {
      scene: scene.id,
      learns: (scene.present ?? [])
        .filter((id) => play.characters.some((c) => c.id === id))
        .map((character) => ({ character, scene: scene.id })),
    }),
  }
}

/** 人物或场次删掉以后，事里指着它们的地方跟着清掉（不然存不上）。改了返回 true */
export function pruneEvents(play: Screenplay): boolean {
  if (!play.events) return false
  const before = JSON.stringify(play.events)
  const scenes = new Set(play.scenes.map((s) => s.id))
  const people = new Set(play.characters.map((c) => c.id))
  for (const e of play.events) {
    if (e.scene && !scenes.has(e.scene)) delete e.scene
    if (e.learns) {
      e.learns = e.learns.filter((l) => people.has(l.character) && scenes.has(l.scene))
      if (!e.learns.length) delete e.learns
    }
  }
  if (!play.events.length) delete play.events
  return JSON.stringify(play.events ?? []) !== before
}

export interface GraphNode {
  id: string
  kind: 'character' | 'event'
  label: string
  x: number
  y: number
  /** 人物：出了几场；事：几个人知道 */
  weight: number
}
export interface GraphEdge {
  from: string
  to: string
  kind: 'together' | 'witness' | 'told'
  /** together：同场的场数 */
  weight: number
}
export interface Graph {
  size: number
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** 关系图：人物排在外圈（没出过场的不画），事排在里圈，靠近知道它的人。位置是算出来的，每次一样 */
export function graph(play: Screenplay, size = 640): Graph {
  const people = play.characters.filter((c) => play.scenes.some((s) => s.present?.includes(c.id)))
  const centre = size / 2
  const nodes: GraphNode[] = []
  const at = new Map<string, { x: number; y: number }>()
  people.forEach((c, i) => {
    const a = (i / Math.max(1, people.length)) * Math.PI * 2 - Math.PI / 2
    const p = { x: centre + Math.cos(a) * size * 0.43, y: centre + Math.sin(a) * size * 0.43 }
    at.set(c.id, p)
    nodes.push({
      id: c.id,
      kind: 'character',
      label: c.name.trim(),
      ...p,
      weight: play.scenes.filter((s) => s.present?.includes(c.id)).length,
    })
  })
  const edges: GraphEdge[] = []
  for (let i = 0; i < people.length; i++)
    for (let j = i + 1; j < people.length; j++) {
      const shared = play.scenes.filter(
        (s) => s.present?.includes(people[i].id) && s.present?.includes(people[j].id)
      ).length
      if (shared)
        edges.push({ from: people[i].id, to: people[j].id, kind: 'together', weight: shared })
    }
  const events = play.events ?? []
  events.forEach((e, i) => {
    const knowers = (e.learns ?? []).filter((l) => at.has(l.character))
    // 事按次序排在中间：六件以内一列，多了左右两列，免得叠在一起
    const columns = events.length > 6 ? 2 : 1
    const rows = Math.ceil(events.length / columns)
    const x = centre + (columns === 1 ? 0 : (i % 2 ? 1 : -1) * size * 0.13)
    const y = centre + ((Math.floor(i / columns) + 0.5) / rows - 0.5) * size * 0.5
    nodes.push({ id: e.id, kind: 'event', label: e.text.trim(), x, y, weight: knowers.length })
    for (const l of knowers)
      edges.push({
        from: l.character,
        to: e.id,
        kind: l.scene === e.scene ? 'witness' : 'told',
        weight: 1,
      })
  })
  return { size, nodes, edges }
}
