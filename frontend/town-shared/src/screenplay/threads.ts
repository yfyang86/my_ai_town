// 脉络：把剧本摊开成两张图给写作者对账。时间线——每个人一行、每场戏一列：在不在场、这场里想要什么、
// 瞒着什么、在这一场知道了哪件关键的事、进这场戏时已经知道几件；关系图——人物和关键的事是点，
// 同场过的人连线（同场越多越粗），人和他知道的事连线（当场知道的实线，后来才知道的虚线）。
// 关键的事是剧本里写作者记下的（Screenplay.events）；这里只是数和摆，不读写别处，
// 编剧室的脉络页（town-2d 的 studio/threads.ts）拿它去画。
// 场次有三种排法：故事时间（事情真正的先后，Screenplay.chronology）、剧本次序（剪出来的样子）、
// 梦的次序（写作者另排的放法，Screenplay.dream）。关系图可以只看其中一段，也可以照一种排法一场场重放。
import { knownEvents, listedScenes, storyOrder } from './stage.ts'
import type { ScreenEvent, ScreenScene, Screenplay } from './types.ts'
import { $t } from '../i18n.ts'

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
  // 先后照故事时间比，场次还是报剧本里的第几场
  const story = new Map(storyOrder(play).map((s, i) => [s.id, i]))
  const name = (id: string) => play.characters.find((c) => c.id === id)?.name.trim() ?? id
  const out: string[] = []
  for (const e of play.events ?? []) {
    const text = $t`「${e.text.trim()}」`
    const at = e.scene ? order.get(e.scene) : undefined
    if (at === undefined) out.push($t`${text}还没定发生在哪一场`)
    if (!e.learns?.length) out.push($t`${text}还没有人知道`)
    for (const l of e.learns ?? []) {
      const when = order.get(l.scene)
      if (when === undefined) continue
      if (at !== undefined && story.get(l.scene)! < story.get(e.scene!)!)
        out.push($t`${text}第 ${at + 1} 场才发生，${name(l.character)}在第 ${when + 1} 场就知道了`)
      if (!play.scenes[when].present?.includes(l.character))
        out.push($t`${name(l.character)}在第 ${when + 1} 场知道了${text}，可他不在这场戏里`)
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
  const scenes = new Set(play.scenes.map((s) => s.id))
  let pruned = false
  for (const key of ['chronology', 'dream'] as const) {
    const kept = play[key]?.filter((id) => scenes.has(id))
    if (kept && kept.length !== play[key]!.length) pruned = true
    if (kept?.length) play[key] = kept
    else delete play[key]
  }
  if (!play.events) return pruned
  const before = JSON.stringify(play.events)
  const people = new Set(play.characters.map((c) => c.id))
  for (const e of play.events) {
    if (e.scene && !scenes.has(e.scene)) delete e.scene
    if (e.learns) {
      e.learns = e.learns.filter((l) => people.has(l.character) && scenes.has(l.scene))
      if (!e.learns.length) delete e.learns
    }
  }
  if (!play.events.length) delete play.events
  return pruned || JSON.stringify(play.events ?? []) !== before
}

export interface GraphNode {
  id: string
  kind: 'character' | 'event'
  label: string
  x: number
  y: number
  /** 人物：出了几场；事：几个人知道 */
  weight: number
  /** 只看一段时：这个人在这一段里没出场、这件事在这一段里没发生也没人知道 */
  off?: boolean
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
export function graph(play: Screenplay, size = 640, range?: ScreenScene[]): Graph {
  // 位置照整部戏算，只看一段时点不挪地方；数只数这一段里的
  const people = play.characters.filter((c) => play.scenes.some((s) => s.present?.includes(c.id)))
  const scenes = range ?? play.scenes
  const within = new Set(scenes.map((s) => s.id))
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
      weight: scenes.filter((s) => s.present?.includes(c.id)).length,
      ...(!scenes.some((s) => s.present?.includes(c.id)) && { off: true }),
    })
  })
  const edges: GraphEdge[] = []
  for (let i = 0; i < people.length; i++)
    for (let j = i + 1; j < people.length; j++) {
      const shared = scenes.filter(
        (s) => s.present?.includes(people[i].id) && s.present?.includes(people[j].id)
      ).length
      if (shared)
        edges.push({ from: people[i].id, to: people[j].id, kind: 'together', weight: shared })
    }
  const events = play.events ?? []
  events.forEach((e, i) => {
    const knowers = (e.learns ?? []).filter((l) => at.has(l.character) && within.has(l.scene))
    // 事按次序排在中间：六件以内一列，多了左右两列，免得叠在一起
    const columns = events.length > 6 ? 2 : 1
    const rows = Math.ceil(events.length / columns)
    const x = centre + (columns === 1 ? 0 : (i % 2 ? 1 : -1) * size * 0.13)
    const y = centre + ((Math.floor(i / columns) + 0.5) / rows - 0.5) * size * 0.5
    nodes.push({
      id: e.id,
      kind: 'event',
      label: e.text.trim(),
      x,
      y,
      weight: knowers.length,
      ...(!knowers.length && !(e.scene && within.has(e.scene)) && { off: true }),
    })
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

export type SceneOrder = 'story' | 'cut' | 'dream'
export type DreamPreset = 'reverse' | 'braid' | 'shuffle'

/** 梦的次序的几种起手：倒着放、从结尾和开头两头往中间交错、打散（同一部戏每次打散得一样） */
export function dreamPreset(play: Screenplay, preset: DreamPreset): string[] {
  const story = storyOrder(play).map((s) => s.id)
  if (preset === 'reverse') return story.reverse()
  if (preset === 'braid') {
    const out: string[] = []
    for (let i = 0, j = story.length - 1; i <= j; i++, j--) {
      out.push(story[j])
      if (i < j) out.push(story[i])
    }
    return out
  }
  let seed = [...play.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, story.length + 7)
  for (let i = story.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[story[i], story[j]] = [story[j], story[i]]
  }
  return story
}

/** 照一种排法排场次。梦的次序还没排过时先两头交错着放 */
export function sceneOrder(play: Screenplay, order: SceneOrder): ScreenScene[] {
  if (order === 'cut') return play.scenes
  if (order === 'story') return storyOrder(play)
  return listedScenes(play, play.dream?.length ? play.dream : dreamPreset(play, 'braid'))
}

/** 把一场戏在故事时间或梦的次序里挪一格（第一次挪时把整份次序记进剧本）。挪了返回 true */
export function moveScene(
  play: Screenplay,
  order: 'story' | 'dream',
  scene: string,
  by: -1 | 1
): boolean {
  const ids = sceneOrder(play, order).map((s) => s.id)
  const from = ids.indexOf(scene)
  const to = from + by
  if (from < 0 || to < 0 || to >= ids.length) return false
  ;[ids[from], ids[to]] = [ids[to], ids[from]]
  play[order === 'story' ? 'chronology' : 'dream'] = ids
  return true
}

export interface Happening {
  scene: ScreenScene
  /** 剧本里的第几场 */
  n: number
  /** 这一场发生的事 */
  events: ScreenEvent[]
  /** 这一场里谁知道了哪件别处发生的事（或者事后才知道的） */
  told: { character: string; event: ScreenEvent }[]
}

/** 这一段里发生了什么：照给的次序一场一场列，发生的事和谁在这一场才知道了什么 */
export function happened(play: Screenplay, scenes: ScreenScene[]): Happening[] {
  const events = play.events ?? []
  return scenes.map((scene) => ({
    scene,
    n: play.scenes.indexOf(scene) + 1,
    events: events.filter((e) => e.scene === scene.id),
    told: events.flatMap((event) =>
      event.scene === scene.id
        ? []
        : (event.learns ?? [])
            .filter((l) => l.scene === scene.id)
            .map((l) => ({ character: l.character, event }))
    ),
  }))
}
