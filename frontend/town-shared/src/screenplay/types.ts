// 编剧室的剧本：和 crates/protocol/src/screenplay.rs 同一个形状（管理服务照那边查）。
// 剧本是「正本」，写作者自己的文稿；排演出来的东西只有采纳了才进这里。
import type { ModelChoice } from '../protocol'
import { $t } from '../i18n.ts'

export const SCREENPLAY_VERSION = 1

export type ScreenSetting = 'int' | 'ext' | 'int_ext'
export type ScreenSceneStatus = 'outline' | 'drafted' | 'played' | 'locked'
export type ScreenElementKind =
  'action' | 'character' | 'parenthetical' | 'dialogue' | 'transition' | 'note'

export interface ScreenElement {
  kind: ScreenElementKind
  text: string
  /** 这句对白的另外几种说法（从排演里留下的） */
  alts?: string[]
}
export interface ScreenCharacter {
  id: string
  name: string
  intro?: string
  age?: string
  gender?: string
  occupation?: string
  personality?: string
  speech?: string
  background?: string
  drives?: string
  tags?: string[]
  template?: string
  model?: ModelChoice
  direction?: string
}
export interface ScreenLocation {
  id: string
  name: string
  /** 地图上的地点名 */
  place?: string
}
export interface ScreenGiven {
  character: string
  wants?: string
  obstacle?: string
  hides?: string
  enters?: string
  direction?: string
  knows?: string
  knows_edited?: boolean
}
export interface ScreenScene {
  id: string
  setting: ScreenSetting
  location?: string
  time?: string
  synopsis?: string
  /** 属于哪条故事线（写作者起的名字），不分线就没有 */
  line?: string
  present?: string[]
  given?: ScreenGiven[]
  elements?: ScreenElement[]
  direction?: string
  status: ScreenSceneStatus
}
export interface Screenplay {
  version: number
  id: string
  title: string
  logline?: string
  premise?: string
  direction?: string
  map?: string
  characters: ScreenCharacter[]
  locations: ScreenLocation[]
  scenes: ScreenScene[]
  /** 关键的事：发生在哪一场、谁在哪一场知道的 */
  events?: ScreenEvent[]
  /** 故事里真正的先后（场次编号）；没有就是剧本的次序 */
  chronology?: string[]
  /** 写作者另排的一种放法（梦的次序），只给脉络图重放用 */
  dream?: string[]
  updated_at: number
}
/** 一件关键的事；scene 是发生的那一场（还没定就不写），learns 是谁在哪一场知道的（写作者定的） */
export interface ScreenEvent {
  id: string
  text: string
  scene?: string
  learns?: { character: string; scene: string }[]
}
export interface ScreenplayRow {
  id: string
  title: string
  logline: string
  scenes: number
  characters: number
  updated_at: number
}

export const SETTING_WORD: Record<ScreenSetting, string> = {
  int: $t('内景'),
  ext: $t('外景'),
  int_ext: $t('内外景'),
}
export const STATUS_WORD: Record<ScreenSceneStatus, string> = {
  outline: $t('大纲'),
  drafted: $t('写了'),
  played: $t('排过'),
  locked: $t('定稿'),
}
export const ELEMENT_WORD: Record<ScreenElementKind, string> = {
  action: $t('动作'),
  character: $t('人物'),
  parenthetical: $t('括注'),
  dialogue: $t('对白'),
  transition: $t('转场'),
  note: $t('批注'),
}
export const ELEMENT_KINDS = Object.keys(ELEMENT_WORD) as ScreenElementKind[]

/** 没用过的编号：前缀加数字 */
export function freshId(prefix: string, taken: Iterable<{ id: string }>): string {
  const used = new Set([...taken].map((x) => x.id))
  for (let n = used.size + 1; ; n++) if (!used.has(prefix + n)) return prefix + n
}

export function newScreenplay(id: string, title = $t('未命名剧本')): Screenplay {
  return {
    version: SCREENPLAY_VERSION,
    id,
    title,
    characters: [],
    locations: [],
    scenes: [newScene('s1')],
    updated_at: 0,
  }
}

export function newScene(id: string): ScreenScene {
  return { id, setting: 'int', status: 'outline', elements: [] }
}

export const locationName = (play: Screenplay, scene: ScreenScene) =>
  play.locations.find((l) => l.id === scene.location)?.name ?? ''

/** 场景头：内景 · 茶馆 · 夜 */
export function headingText(play: Screenplay, scene: ScreenScene): string {
  return [SETTING_WORD[scene.setting], locationName(play, scene), scene.time]
    .filter(Boolean)
    .join(' · ')
}

/** 人物提示行里的名字：去掉 (V.O.)、（画外音）这类后缀 */
export const cueName = (text: string) =>
  text
    .replace(/[（(][^（()）]*[)）]\s*$/, '')
    .replace(/\^$/, '')
    .trim()

/** 按名字找人物；没有就加一个 */
export function characterByName(play: Screenplay, name: string, create = false) {
  const found = play.characters.find((c) => c.name === name)
  if (found || !create || !name) return found
  const made: ScreenCharacter = { id: freshId('c', play.characters), name }
  play.characters.push(made)
  return made
}

/** 按名字找地点；没有就加一个 */
export function locationByName(play: Screenplay, name: string, create = false) {
  const found = play.locations.find((l) => l.name === name)
  if (found || !create || !name) return found
  const made: ScreenLocation = { id: freshId('l', play.locations), name }
  play.locations.push(made)
  return made
}

/** 这场戏里说了话的人都算在场（写作者手动勾的保留） */
export function syncPresent(play: Screenplay, scene: ScreenScene) {
  const present = new Set(scene.present ?? [])
  for (const e of scene.elements ?? [])
    if (e.kind === 'character') {
      const c = characterByName(play, cueName(e.text))
      if (c) present.add(c.id)
    }
  scene.present = play.characters.filter((c) => present.has(c.id)).map((c) => c.id)
}

/** 对白的字数（人物报表、估价用） */
export function dialogueChars(scene: ScreenScene): number {
  return (scene.elements ?? [])
    .filter((e) => e.kind === 'dialogue')
    .reduce((n, e) => n + e.text.length, 0)
}
