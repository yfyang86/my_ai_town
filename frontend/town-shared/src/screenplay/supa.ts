// Supa：把一部戏换个讲法，或者照现在的讲法收拾。能动两样——故事线（几条线怎么分、场次照什么先后讲）
// 和叙述（一场戏的正文用谁的口气讲）。讲法的名单在这里；模型的提议由管理服务理成合规的形状
// （agent 的 supa.rs），这里只管给写作者看差别（linesPreview、dialogueKept）和点了以后换进剧本
// （applyLines、applyNarration）。不点就什么都不动。
import { storyOrder } from './stage.ts'
import {
  freshId,
  newScene,
  type ScreenElement,
  type ScreenScene,
  type Screenplay,
} from './types.ts'
import { $t } from '../i18n.ts'

export type SupaTarget = 'storylines' | 'narration'
export type SupaMode = 'polish' | 'refactor'
export interface SupaStyle {
  id: string
  label: string
  hint: string
  /** 叙述：要不要指定由谁来讲 */
  narrator?: boolean
}

export const SUPA_STYLES: Record<SupaTarget, SupaStyle[]> = {
  storylines: [
    {
      id: 'interweave',
      label: $t('交织'),
      hint: $t('几条线各有各的人和目的，靠同一件东西或同一场意外一次次撞在一起（《偷拐抢骗》）'),
    },
    {
      id: 'parallel',
      label: $t('平行'),
      hint: $t('几条线并排发生、互相不知道，交替着讲，最后才碰头（《两杆大烟枪》）'),
    },
    { id: 'reverse', label: $t('倒叙'), hint: $t('从结局讲起，一场一场往回走（《记忆碎片》）') },
    { id: 'frame', label: $t('套层'), hint: $t('有人在事后讲这个故事，头尾各添一场讲述的戏') },
    {
      id: 'rashomon',
      label: $t('多视角'),
      hint: $t('同一件事各人讲一遍，说法对不上（《罗生门》）'),
    },
    { id: 'linear', label: $t('拉直'), hint: $t('照事情真正的先后讲，一条线到底') },
  ],
  narration: [
    {
      id: 'first',
      label: $t('第一人称'),
      hint: $t('由一个角色当旁白，用「我」讲，只讲他看得见、想得到的'),
      narrator: true,
    },
    {
      id: 'second',
      label: $t('第二人称'),
      hint: $t('动作行对着「你」写：你推开门，你没有回头'),
      narrator: true,
    },
    {
      id: 'third',
      label: $t('旁观'),
      hint: $t('只写看得见、听得见的，不进任何人的心里，不要旁白'),
    },
    {
      id: 'unreliable',
      label: $t('不可靠的叙述者'),
      hint: $t('旁白往对自己有利的方向说，和画面对不上'),
      narrator: true,
    },
    { id: 'none', label: $t('不要旁白'), hint: $t('去掉旁白，把它交代的事改成看得见的东西') },
  ],
}

/** 模型排的故事线：scenes 照新的先后；有 id 的是原来的场次，没有的是新添的一场 */
export interface LinesProposal {
  lines: { name: string; about: string }[]
  scenes: { id?: string; line?: string; synopsis?: string; present?: string[] }[]
  notes: string
  model?: string
}

export interface LinesPreview {
  rows: {
    /** 原来是第几场；新添的没有 */
    was?: number
    scene?: ScreenScene
    line: string
    /** 提议的梗概（没改就是原来的） */
    synopsis: string
    rewritten: boolean
    moved: boolean
  }[]
  moved: number
  added: number
  rewritten: number
}

/** 提议和手上的剧本差在哪：哪几场挪了地方、添了几场、改了几场的梗概 */
export function linesPreview(play: Screenplay, proposal: LinesProposal): LinesPreview {
  // 挪没挪：先后没变的最长的那一串算没动，其余的算挪了（两场对调只算挪了一场）
  const was = proposal.scenes
    .map((s) => play.scenes.findIndex((x) => x.id === s.id))
    .filter((i) => i >= 0)
  const best = was.map(() => 1)
  const from = was.map(() => -1)
  for (let i = 0; i < was.length; i++)
    for (let j = 0; j < i; j++)
      if (was[j] < was[i] && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1
        from[i] = j
      }
  const still = new Set<number>()
  for (let i = best.indexOf(Math.max(0, ...best)); i >= 0; i = from[i]) still.add(was[i])
  const rows = proposal.scenes.map((p) => {
    const was = p.id ? play.scenes.findIndex((s) => s.id === p.id) : -1
    const scene = was >= 0 ? play.scenes[was] : undefined
    return {
      ...(scene && { was: was + 1, scene }),
      line: p.line ?? '',
      synopsis: p.synopsis ?? scene?.synopsis?.trim() ?? '',
      rewritten: !!scene && !!p.synopsis,
      moved: !!scene && !still.has(was),
    }
  })
  return {
    rows,
    moved: rows.filter((r) => r.moved).length,
    added: rows.filter((r) => !r.scene).length,
    rewritten: rows.filter((r) => r.rewritten).length,
  }
}

/**
 * 把提议换进剧本。故事线的名字总是标上；order 为 true 时照提议的先后重排、把新添的场次加进来，
 * synopses 为 true 时连改过的梗概一起换。重排前故事里真正的先后记进 chronology（拉直例外：
 * 拉直以后剧本的次序就是故事时间），这样脉络图和「已经知道的事」还照原来的时间算。
 */
export function applyLines(
  play: Screenplay,
  proposal: LinesProposal,
  take: { order: boolean; synopses: boolean; style?: string }
): void {
  const story = storyOrder(play).map((s) => s.id)
  const next: ScreenScene[] = []
  for (const p of proposal.scenes) {
    let scene = p.id ? play.scenes.find((s) => s.id === p.id) : undefined
    if (!scene) {
      if (p.id || !take.order) continue
      scene = newScene(freshId('s', [...play.scenes, ...next]))
      scene.synopsis = p.synopsis ?? ''
      const present = (p.present ?? []).filter((id) => play.characters.some((c) => c.id === id))
      if (present.length) scene.present = present
    } else if (take.synopses && p.synopsis) scene.synopsis = p.synopsis
    if (p.line) scene.line = p.line
    next.push(scene)
  }
  if (!take.order) return
  // 提议里没提到的场次不丢：照原来的先后跟在后面
  next.push(...play.scenes.filter((s) => !next.includes(s)))
  const reordered = next.some((s, i) => play.scenes[i] !== s)
  play.scenes = next
  if (take.style === 'linear') delete play.chronology
  else if (reordered && !play.chronology?.length) play.chronology = story
}

/** 剧本里现在有哪几条故事线（照第一次出现的先后） */
export function lineNames(play: Screenplay): string[] {
  return [...new Set(play.scenes.map((s) => s.line?.trim() ?? '').filter(Boolean))]
}

/** 人物之间说的对白（不算旁白）：照先后列出来 */
function spoken(elements: ScreenElement[]): string[] {
  const out: string[] = []
  let voiceOver = false
  for (const e of elements) {
    if (e.kind === 'character' || e.kind === 'action') voiceOver = false
    else if (e.kind === 'parenthetical') voiceOver = /旁白|V\.?O\.?/i.test(e.text)
    else if (e.kind === 'dialogue' && !voiceOver) out.push(e.text.trim())
  }
  return out
}

/** 改叙述不许动对白：原来的几句里有几句原样留着、次序对不对 */
export function dialogueKept(
  before: ScreenElement[],
  after: ScreenElement[]
): { total: number; kept: number; inOrder: boolean } {
  const was = spoken(before)
  const now = spoken(after)
  const kept = was.filter((line) => now.includes(line))
  return {
    total: was.length,
    kept: kept.length,
    inOrder: kept.join('\n') === now.filter((line) => was.includes(line)).join('\n'),
  }
}

/** 把改好的正文换进这场戏，原来留着的另外几种说法跟着同一句对白走。返回原来的正文（撤回用） */
export function applyNarration(scene: ScreenScene, elements: ScreenElement[]): ScreenElement[] {
  const before = scene.elements ?? []
  const alts = new Map(
    before
      .filter((e) => e.kind === 'dialogue' && e.alts?.length)
      .map((e) => [e.text.trim(), e.alts!])
  )
  scene.elements = elements.map((e) => {
    const kept = e.kind === 'dialogue' ? alts.get(e.text.trim()) : undefined
    return { kind: e.kind, text: e.text, ...(kept && { alts: kept }) }
  })
  return before
}
