// 从排演里往剧本收东西：一条排演的话排成剧本的段落、一句话收成某句对白的另一种说法、把一场戏换个试法
// 再排几条（改的是交给片场的那一份，不是剧本）、排之前估一估要花多少。只是换形状和算数，不读写别处；
// 编剧室的排演台（town-2d 的 studio/harvest.ts）拿它去改写作者手上的剧本——写作者点了才改。
import type { StageScene } from '../protocol.ts'
import { stageCast } from './stage.ts'
import { cueName, type ScreenElement, type ScreenScene, type Screenplay } from './types.ts'
import { $t } from '../i18n.ts'

/** 一句排出来的话 */
export interface SpokenLine {
  name: string
  text: string
  exit?: boolean
  /** 开口之前心里想的（那个世界的想法记录里配上的） */
  thought?: string
}

/** 括注最多这么长；再长就是一段动作，另起一行 */
const ASIDE_CHARS = 16

/** 话前面括号里写的动作或语气，和后面真正说的 */
export function splitLine(text: string): { aside: string; text: string } {
  const m = /^\s*[（(]([^（）()]*)[）)]\s*/.exec(text)
  if (!m) return { aside: '', text: text.trim() }
  return { aside: m[1].trim(), text: text.slice(m[0].length).trim() }
}

/** 几句排出来的话 → 剧本的段落：人物、括注（长的改成动作）、对白；下场记成一行动作 */
export function takeElements(lines: SpokenLine[]): ScreenElement[] {
  const out: ScreenElement[] = []
  for (const l of lines) {
    const name = l.name.trim()
    if (l.exit) {
      out.push({ kind: 'action', text: $t`${name}下。` })
      continue
    }
    const { aside, text } = splitLine(l.text)
    if (!text) {
      if (aside) out.push({ kind: 'action', text: $t`${name}${aside}。` })
      continue
    }
    if (aside.length > ASIDE_CHARS) out.push({ kind: 'action', text: $t`${name}${aside}。` })
    out.push({ kind: 'character', text: name })
    if (aside && aside.length <= ASIDE_CHARS) out.push({ kind: 'parenthetical', text: aside })
    out.push({ kind: 'dialogue', text })
  }
  return out
}

/** 这场戏里写好的每句对白在正文的第几段、谁说的（次序和 stageScript 一致：只算在场的人） */
export function dialogueSlots(
  play: Screenplay,
  scene: ScreenScene
): { index: number; name: string; text: string }[] {
  const cast = stageCast(play, scene)
  const slots: { index: number; name: string; text: string }[] = []
  let speaker = ''
  ;(scene.elements ?? []).forEach((e, index) => {
    if (e.kind === 'character') {
      const name = cueName(e.text)
      speaker = cast.some((c) => c.name.trim() === name) ? name : ''
    } else if (e.kind === 'dialogue') {
      if (speaker && e.text.trim()) slots.push({ index, name: speaker, text: e.text.trim() })
    } else if (e.kind !== 'parenthetical' && e.kind !== 'note') speaker = ''
  })
  return slots
}

/** 把一句话记成第 index 段对白的另一种说法；已经有了、或和原句一样就不记。改了返回 true */
export function addAlt(scene: ScreenScene, index: number, text: string): boolean {
  const e = scene.elements?.[index]
  const said = splitLine(text).text
  if (!e || e.kind !== 'dialogue' || !said || e.text.trim() === said) return false
  if (e.alts?.includes(said)) return false
  e.alts = [...(e.alts ?? []), said]
  return true
}

/** 一种试法：只改交给片场的那一份 */
export interface WhatIf {
  id: string
  label: string
  scene: StageScene
}

const withNote = (scene: StageScene, note: string): StageScene => ({
  ...scene,
  direction: [scene.direction?.trim(), $t`这一条的要求：${note}`].filter(Boolean).join('\n'),
})

/** 这场戏可以换哪几种试法：谁先开口、把挡着的事加重、瞒着的事让另一个人早知道、把瞒着的事换给别人。
 *  哪一种用得上要看这场戏写了什么（没人瞒着什么就没有后两种） */
export function whatIfs(base: StageScene): WhatIf[] {
  const out: WhatIf[] = []
  const cast = base.cast
  const patch = (at: number, part: Partial<StageScene['cast'][number]>): StageScene['cast'] =>
    cast.map((p, i) => (i === at ? { ...p, ...part } : p))
  if (base.play !== 'rehearse' && base.play !== 'read') {
    const second = cast[1]
    if (second)
      out.push({
        id: 'first',
        label: $t`${second.name}先开口`,
        scene: withNote(base, $t`这回${second.name}先开口，别人等他说完再接`),
      })
  }
  const blocked = cast.findIndex((p) => p.obstacle?.trim())
  if (blocked >= 0)
    out.push({
      id: 'harder',
      label: $t`${cast[blocked].name}没有退路`,
      scene: {
        ...base,
        cast: patch(blocked, {
          obstacle: $t`${cast[blocked].obstacle!.trim()}——而且这回没有退路：今天办不成就再没机会。`,
        }),
      },
    })
  const hider = cast.findIndex((p) => p.hides?.trim())
  const other = cast.findIndex((_, i) => i !== hider)
  if (hider >= 0 && other >= 0) {
    const secret = cast[hider].hides!.trim()
    out.push({
      id: 'known',
      label: $t`${cast[other].name}早就知道${cast[hider].name}瞒着的事`,
      scene: {
        ...base,
        cast: patch(other, {
          knows: [cast[other].knows?.trim(), $t`你已经知道${cast[hider].name}瞒着的事：${secret}`]
            .filter(Boolean)
            .join('\n'),
        }),
      },
    })
    out.push({
      id: 'swap',
      label: $t`瞒着的事换给${cast[other].name}`,
      scene: {
        ...base,
        cast: cast.map((p, i) => {
          if (i === hider) {
            const { hides: _, ...rest } = p
            return cast[other].hides?.trim() ? { ...rest, hides: cast[other].hides } : rest
          }
          return i === other ? { ...p, hides: secret } : p
        }),
      },
    })
  }
  return out
}

/** 实测一句话连带轮空大约花这么多 token（deepseek-flash，四个人的一场戏）；人多题面长，按人数再加 */
const TOKENS_PER_LINE = 4500
const TOKENS_PER_LINE_PER_ACTOR = 250

/** 排这一条大约要花多少 token：即兴按句数上限算（多半到不了），排练按写好的句数，围读不花 */
export function estimateTokens(scene: StageScene, maxLines: number): number {
  if (scene.play === 'read') return 0
  const lines = scene.play === 'rehearse' ? (scene.script?.length ?? 0) : maxLines
  return lines * (TOKENS_PER_LINE + TOKENS_PER_LINE_PER_ACTOR * scene.cast.length)
}

/** 预算里排得下前几种试法：一条一条加，放不下就停（硬上限，不超） */
export function withinBudget(costs: number[], budget: number): number {
  let spent = 0
  let n = 0
  for (const c of costs) {
    if (spent + c > budget) break
    spent += c
    n++
  }
  return n
}
