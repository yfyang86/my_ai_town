// 排演一场戏要交给世界的东西：从剧本里摘出这一场（片场玩法的 scene），和把临时世界摆好的开局计划
// （世界观、在场角色照剧本的人设入住、打开片场）。只是换个形状，不读写别处；编剧室的排演台
// （town-2d 的 studio/stage.ts）拿它去开世界。
import type {
  ModelChoice,
  PrefabSetupPlan,
  PrefabSetupStep,
  StagePart,
  StageScene,
} from '../protocol.ts'
import { headingText, type ScreenCharacter, type ScreenScene, type Screenplay } from './types.ts'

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
export function stageProblem(play: Screenplay, scene: ScreenScene): string | null {
  const cast = stageCast(play, scene)
  if (cast.length < STAGE_CAST.min) return '这场戏要有两个以上在场的角色才能排'
  if (cast.length > STAGE_CAST.max) return `一场戏最多排 ${STAGE_CAST.max} 个在场的角色`
  if (new Set(cast.map((c) => c.name.trim())).size !== cast.length) return '在场的角色里有重名的'
  if (cast.some((c) => !c.name.trim())) return '在场的角色里有没起名字的'
  return null
}

/** 从剧本里摘出这一场：处境、导演的话、每个在场角色自己的那一份 */
export function stageScene(play: Screenplay, scene: ScreenScene, maxLines?: number): StageScene {
  const location = play.locations.find((l) => l.id === scene.location)
  const part = (c: ScreenCharacter): StagePart => {
    const g = scene.given?.find((g) => g.character === c.id)
    const text = (key: 'wants' | 'obstacle' | 'hides' | 'enters' | 'knows') => {
      const value = g?.[key]?.trim()
      return value ? { [key]: value } : {}
    }
    const direction = joined(c.direction, g?.direction)
    return {
      name: c.name.trim(),
      ...text('wants'),
      ...text('obstacle'),
      ...text('hides'),
      ...text('enters'),
      ...text('knows'),
      ...(direction && { direction }),
    }
  }
  const direction = joined(play.direction, scene.direction)
  const place = (location?.place ?? location?.name)?.trim()
  return {
    title: play.title.trim() || '未命名',
    heading: headingText(play, scene) || '一场戏',
    ...(place && { place }),
    ...(scene.synopsis?.trim() && { synopsis: scene.synopsis.trim() }),
    ...(direction && { direction }),
    cast: stageCast(play, scene).map(part),
    ...(maxLines && { max_lines: maxLines }),
  }
}

/** 把临时世界摆好的开局计划：世界观、关掉饥渴困、在场角色入住、打开片场 */
export function stagePlan(
  play: Screenplay,
  scene: ScreenScene,
  o: { model?: ModelChoice; maxLines?: number } = {}
): PrefabSetupPlan {
  const cast = stageCast(play, scene)
  const models = cast.map((c) => c.model ?? o.model ?? null)
  const premise = joined(play.logline, play.premise)
  const steps: PrefabSetupStep[] = [
    {
      kind: 'worldview',
      text:
        `这里在排《${play.title.trim() || '未命名'}》里的一场戏，镇上的人都是戏里的角色。` +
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
          intro: c.intro ?? '',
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
      choice: { kind: 'screenplay', scene: stageScene(play, scene, o.maxLines) },
    },
  ]
  return {
    prefab: 'screenplay',
    selection: { players: cast.length, models, needs: false, picks: [], seeds: [] },
    steps,
  }
}
