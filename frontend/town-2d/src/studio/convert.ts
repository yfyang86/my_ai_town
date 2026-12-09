// 故事草稿（故事编辑器写的）和剧本的分场大纲互相换：故事模式演整个故事，编剧室一场一场写。
import type { MapEntry } from 'town-shared/mapDocument'
import type { StoryDraft } from 'town-shared/prefabs/scenario'
import { SCREENPLAY_VERSION, locationByName, type Screenplay } from 'town-shared/screenplay/types'
import { $t } from 'town-shared/i18n'

/** 故事草稿 → 分场大纲：一个节拍一场戏，梗概用节拍对所有人说的那段，各人带着自己的目标和秘密 */
export function fromStory(id: string, draft: StoryDraft, map?: string): Screenplay {
  const play: Screenplay = {
    version: SCREENPLAY_VERSION,
    id,
    title: draft.title,
    premise: draft.premise,
    ...(map && { map }),
    characters: draft.cast.map((c, i) => ({
      id: `c${i + 1}`,
      name: c.name,
      intro: c.intro,
      age: String(c.age ?? ''),
      gender: c.gender,
      occupation: c.occupation,
      personality: c.personality,
      speech: c.speech,
      background: c.background,
      drives: c.drives,
      tags: c.tags,
    })),
    locations: [],
    scenes: [],
    updated_at: 0,
  }
  for (const p of draft.places) locationByName(play, p.name, true)
  draft.beats.forEach((b, i) => {
    const seats = b.who?.length ? b.who : draft.cast.map((_, n) => n + 1)
    const present = seats
      .map((n) => `c${n}`)
      .filter((cid) => play.characters.some((c) => c.id === cid))
    const place = b.place ? locationByName(play, b.place, true) : undefined
    play.scenes.push({
      id: `s${i + 1}`,
      setting: 'int',
      ...(place && { location: place.id }),
      time: b.minute < 360 || b.minute >= 1140 ? $t('夜') : $t('日'),
      synopsis: [b.title, b.announce].filter(Boolean).join($t('：')),
      present,
      given: present.map((cid) => {
        const c = draft.cast[Number(cid.slice(1)) - 1]
        return { character: cid, wants: c.goal, ...(c.secret && { hides: c.secret }) }
      }),
      elements: [],
      ...(b.brief && { direction: b.brief }),
      status: 'outline',
    })
  })
  return play
}

/** 有故事草稿的小镇（故事编辑器建的） */
export const storyTowns = (maps: MapEntry[]) =>
  maps.filter((m) => (m as { creation?: { scenario?: StoryDraft } }).creation?.scenario)
