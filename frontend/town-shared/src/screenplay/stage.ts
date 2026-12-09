// 排演一场戏要交给世界的东西：从剧本里摘出这一场（片场玩法的 scene），和把临时世界摆好的开局计划
// （世界观、在场角色照剧本的人设入住、打开片场）。只是换个形状，不读写别处；编剧室的排演台
// （town-2d 的 studio/stage.ts）拿它去开世界。
import type {
  ModelChoice,
  PrefabSetupPlan,
  PrefabSetupStep,
  StageLine,
  StagePart,
  StagePlay,
  StageScene,
} from '../protocol.ts'
import {
  cueName,
  headingText,
  type ScreenCharacter,
  type ScreenEvent,
  type ScreenScene,
  type Screenplay,
} from './types.ts'
import { $t } from '../i18n.ts'

/** 一场戏最少、最多在场几个人（和内核的片场一致） */
export const STAGE_CAST = { min: 2, max: 8 }
export const STAGE_LINES = { default: 24, max: 120 }
/** 角色没指定长相模板时按出场顺序借用的村民模板：只借长相，人设全用剧本里写的 */
const TEMPLATES = [
  'builtin_ashu',
  'builtin_xiaohe',
  'builtin_finn',
  'builtin_luna',
  'builtin_stone',
  'builtin_mira',
  'builtin_noah',
  'builtin_tan',
]

const joined = (...parts: (string | undefined)[]) =>
  parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join('\n')

/** 这场戏在场的角色，按剧本里写的出场顺序；剧本里已经删掉的人不算 */
export function stageCast(play: Screenplay, scene: ScreenScene): ScreenCharacter[] {
  return (scene.present ?? [])
    .map((id) => play.characters.find((c) => c.id === id))
    .filter((c): c is ScreenCharacter => !!c)
}

/** 这场戏现在能不能排；不能时说为什么 */
export function stageProblem(
  play: Screenplay,
  scene: ScreenScene,
  how: StagePlay = 'improv'
): string | null {
  const cast = stageCast(play, scene)
  if (cast.length < STAGE_CAST.min) return $t('这场戏要有两个以上在场的角色才能排')
  if (cast.length > STAGE_CAST.max) return $t`一场戏最多排 ${STAGE_CAST.max} 个在场的角色`
  if (new Set(cast.map((c) => c.name.trim())).size !== cast.length)
    return $t('在场的角色里有重名的')
  if (cast.some((c) => !c.name.trim())) return $t('在场的角色里有没起名字的')
  if (how !== 'improv' && !stageScript(play, scene).length) return $t('排练和围读要先有写好的对白')
  return null
}

/** 这一条排演怎么排 */
export interface StageOptions {
  model?: ModelChoice
  maxLines?: number
  play?: StagePlay
  /** 只给这一条的要求（「再来一条，这回……」），不进剧本 */
  note?: string
  /** 「怎么演」那一段（设定里改过的） */
  craft?: string
  /** 不照剧本现拼，直接演这一份（「换个试法」改过的那场戏） */
  scene?: StageScene
}

/** 「到这场戏为止知道的」最多带这么多字：放不下时留靠后的 */
const SO_FAR_CHARS = 1500

/** 这场戏里写好的对白，按次序：只算在场的人说的，括注并在话前面 */
export function stageScript(play: Screenplay, scene: ScreenScene): StageLine[] {
  const cast = stageCast(play, scene)
  const lines: StageLine[] = []
  let speaker: ScreenCharacter | undefined
  let aside = ''
  for (const e of scene.elements ?? []) {
    if (e.kind === 'character') {
      const name = cueName(e.text)
      speaker = cast.find((c) => c.name.trim() === name)
      aside = ''
    } else if (e.kind === 'parenthetical') {
      aside = e.text.trim().replace(/^[（(]|[)）]$/g, '')
    } else if (e.kind === 'dialogue') {
      const text = e.text.trim()
      if (speaker && text)
        lines.push({ name: speaker.name.trim(), text: (aside ? `（${aside}）` : '') + text })
      aside = ''
    } else if (e.kind !== 'note') speaker = undefined
  }
  return lines
}

/** 到这场戏为止这个人经历过什么：前面他在场的每一场戏的梗概。没有就是空的 */
export function soFar(play: Screenplay, scene: ScreenScene, character: string): string {
  const at = play.scenes.indexOf(scene)
  const lines = play.scenes
    .slice(0, Math.max(at, 0))
    .map((s, i) => ({ s, n: i + 1 }))
    .filter(({ s }) => s.present?.includes(character) && s.synopsis?.trim())
    .map(({ s, n }) => $t`第 ${n} 场（${headingText(play, s)}）：${s.synopsis!.trim()}`)
  let text = lines.join('\n')
  while (text.length > SO_FAR_CHARS && lines.length > 1) {
    lines.shift()
    text = lines.join('\n')
  }
  // 脉络里记着他在前面哪一场知道了哪些关键的事：单列出来，比梗概靠得住
  const facts = knownEvents(play, at, character).map((e) => e.text.trim())
  return joined(
    text.slice(-SO_FAR_CHARS),
    facts.length ? $t`已经知道的事：${facts.join($t('；'))}` : ''
  )
}

/** 照一份场次编号的单子排场次：单子上有的照单子，没列的照剧本次序跟在后面 */
export function listedScenes(play: Screenplay, ids: string[] | undefined): ScreenScene[] {
  if (!ids?.length) return play.scenes
  const listed = ids
    .map((id) => play.scenes.find((s) => s.id === id))
    .filter((s): s is ScreenScene => !!s)
  return [...listed, ...play.scenes.filter((s) => !listed.includes(s))]
}

/** 故事里真正的先后：剧本不照时间讲（倒叙、插叙）时写作者另排的，没排就是剧本的次序 */
export const storyOrder = (play: Screenplay) => listedScenes(play, play.chronology)

/** 进第 at 场（剧本里从 0 数）之前，这个人已经知道的关键的事：在故事时间更早的场次里知道的 */
export function knownEvents(play: Screenplay, at: number, character: string): ScreenEvent[] {
  const order = new Map(storyOrder(play).map((s, i) => [s.id, i]))
  const now = order.get(play.scenes[at]?.id ?? '') ?? at
  return (play.events ?? []).filter((e) =>
    e.learns?.some((l) => l.character === character && (order.get(l.scene) ?? Infinity) < now)
  )
}

/** 这个人进这场戏时知道的：写作者自己写了就用他写的，否则照前面的戏算 */
export function knownBy(play: Screenplay, scene: ScreenScene, character: string): string {
  const g = scene.given?.find((g) => g.character === character)
  return (g?.knows_edited && g.knows?.trim()) || soFar(play, scene, character)
}

/** 从剧本里摘出这一场：处境、导演的话、每个在场角色自己的那一份 */
export function stageScene(play: Screenplay, scene: ScreenScene, o: StageOptions = {}): StageScene {
  const location = play.locations.find((l) => l.id === scene.location)
  const part = (c: ScreenCharacter): StagePart => {
    const g = scene.given?.find((g) => g.character === c.id)
    const text = (key: 'wants' | 'obstacle' | 'hides' | 'enters') => {
      const value = g?.[key]?.trim()
      return value ? { [key]: value } : {}
    }
    const direction = joined(c.direction, g?.direction)
    const knows = knownBy(play, scene, c.id)
    return {
      name: c.name.trim(),
      ...text('wants'),
      ...text('obstacle'),
      ...text('hides'),
      ...text('enters'),
      ...(knows && { knows }),
      ...(direction && { direction }),
    }
  }
  const direction = joined(
    play.direction,
    scene.direction,
    o.note?.trim() && $t`这一条的要求：${o.note.trim()}`,
    (foreign(play) || undefined) &&
      'The script is not written in Chinese. Write everything in the language of the script: what you say, the bracketed action, and your private thoughts too.'
  )
  const place = (location?.place ?? location?.name)?.trim()
  const play_ = o.play ?? 'improv'
  return {
    title: play.title.trim() || $t('未命名'),
    heading: headingText(play, scene) || $t('一场戏'),
    ...(place && { place }),
    ...(scene.synopsis?.trim() && { synopsis: scene.synopsis.trim() }),
    ...(direction && { direction }),
    cast: stageCast(play, scene).map(part),
    ...(play_ === 'improv'
      ? o.maxLines && { max_lines: o.maxLines }
      : { play: play_, script: stageScript(play, scene) }),
    ...(o.craft?.trim() && { craft: o.craft.trim() }),
  }
}

const PART_WORD = {
  wants: $t('想要'),
  obstacle: $t('挡着他的'),
  hides: $t('瞒着'),
  enters: $t('怎么进来'),
  knows: $t('知道的'),
  direction: $t('给他的话'),
} as const

/** 两条排演带的设置差在哪（给「和上一条比」看）：只说哪一栏变了 */
export function stageDiff(now: StageScene | undefined, before: StageScene | undefined): string[] {
  if (!now || !before) return []
  const changed: string[] = []
  const differs = (a: unknown, b: unknown) => JSON.stringify(a ?? '') !== JSON.stringify(b ?? '')
  // 句数上限只在即兴里算数，写好的对白只在排练和围读里用到：换了排法就不再重复报这两样
  const same = (now.play ?? 'improv') === (before.play ?? 'improv')
  if (!same) changed.push($t('排法'))
  if (same && differs(now.max_lines, before.max_lines)) changed.push($t('句数上限'))
  if (differs(now.synopsis, before.synopsis)) changed.push($t('梗概'))
  if (differs(now.direction, before.direction)) changed.push($t('导演的要求'))
  if (same && differs(now.script, before.script)) changed.push($t('写好的对白'))
  if (differs(now.craft, before.craft)) changed.push($t('怎么演'))
  if (differs(now.place, before.place)) changed.push($t('地点'))
  const names = (s: StageScene) => s.cast.map((p) => p.name)
  if (differs(names(now), names(before))) changed.push($t('在场的人'))
  for (const part of now.cast) {
    const old = before.cast.find((p) => p.name === part.name)
    if (!old) continue
    for (const key of Object.keys(PART_WORD) as (keyof typeof PART_WORD)[])
      if (differs(part[key], old[key])) changed.push(`${part.name}${PART_WORD[key]}`)
  }
  return changed
}

const clip = (text: string, max: number) => {
  const chars = Array.from(text.trim())
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('')
}

/** 文稿不是用中文写的（看梗概和正文，不看界面的语言）：排演时请角色照文稿的语言说话 */
function foreign(play: Screenplay): boolean {
  const text = play.scenes
    .map((s) => (s.synopsis ?? '') + (s.elements ?? []).map((e) => e.text).join(''))
    .join('')
  const han = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  return letters > 0 && han * 5 < letters
}

/** 把临时世界摆好的开局计划：世界观、关掉饥渴困、在场角色入住、打开片场 */
export function stagePlan(
  play: Screenplay,
  scene: ScreenScene,
  o: StageOptions = {}
): PrefabSetupPlan {
  const cast = stageCast(play, scene)
  // 围读不问模型：入住时不带模型
  const models = cast.map((c) => (o.play === 'read' ? null : (c.model ?? o.model ?? null)))
  const premise = joined(play.logline, play.premise)
  const steps: PrefabSetupStep[] = [
    {
      kind: 'worldview',
      text:
        $t`这里在排《${play.title.trim() || $t('未命名')}》里的一场戏，镇上的人都是戏里的角色。` +
        (premise ? `\n${premise}` : ''),
    },
    {
      kind: 'physiology',
      switches: { fullness: false, energy: false, water: false, health: false, weather: false },
    },
    ...cast.map((c, i): PrefabSetupStep => {
      const model = models[i]
      return {
        kind: 'join',
        template_id: c.template || TEMPLATES[i % TEMPLATES.length],
        ...(model && { model }),
        persona: {
          name: c.name.trim(),
          age: c.age ?? '',
          gender: c.gender ?? '',
          // 入住时一句话介绍最多 80 字（host::library）；英文的介绍容易超，超了截掉，不让整条排演开不了
          intro: clip(c.intro ?? '', 80),
          tags: c.tags ?? [],
          personality: c.personality ?? '',
          speech: c.speech ?? '',
          background: c.background ?? '',
          situation: premise,
          drives: c.drives ?? '',
          interests: '',
          occupation: c.occupation ?? '',
        },
      }
    }),
    {
      kind: 'game_mode',
      choice: { kind: 'screenplay', scene: o.scene ?? stageScene(play, scene, o) },
    },
  ]
  return {
    prefab: 'screenplay',
    selection: { players: cast.length, models, needs: false, picks: [], seeds: [] },
    steps,
  }
}
