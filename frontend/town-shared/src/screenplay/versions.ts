// 留的稿：某一刻整份剧本的原样（管理服务存在 screenplays/<编号>/versions/）。模型给的东西每次不一样，
// 退回去只能靠留下的这一份。这里只管一件事：两份剧本差在哪，用写作者的话说（versionDiff），
// 给「稿本」那一页和撤回前的提示用。留、回去、另写一份都是管理服务的事。
import type { ScreenScene, Screenplay } from './types.ts'
import { $t } from '../i18n.ts'

export interface VersionRow {
  id: string
  /** 留的时刻（毫秒） */
  at: number
  /** 为什么留 */
  label: string
  /** 程序替写作者留的（采纳大改动之前、回到早先一稿之前） */
  auto: boolean
  title: string
  scenes: number
}

const pages = (s: ScreenScene) =>
  JSON.stringify((s.elements ?? []).map((e) => [e.kind, e.text, e.alts ?? []]))
const setup = (s: ScreenScene) =>
  JSON.stringify([
    s.setting,
    s.location ?? '',
    s.time ?? '',
    s.present ?? [],
    s.given ?? [],
    s.direction ?? '',
  ])

/** 从 then 那一稿到 now 这一份变了什么：一句一条，没变就是空的 */
export function versionDiff(then: Screenplay, now: Screenplay): string[] {
  const out: string[] = []
  const count = (n: number, text: string) => n && out.push(text.replace('N', String(n)))
  if (then.title !== now.title) out.push($t`剧名从《${then.title}》改成《${now.title}》`)
  const was = new Map(then.scenes.map((s) => [s.id, s]))
  const kept = now.scenes.filter((s) => was.has(s.id))
  count(now.scenes.length - kept.length, $t('多了 N 场'))
  count(then.scenes.length - kept.length, $t('少了 N 场'))
  const order = (list: ScreenScene[], other: { has(id: string): boolean }) =>
    list
      .filter((s) => other.has(s.id))
      .map((s) => s.id)
      .join(' ')
  if (order(then.scenes, new Set(kept.map((s) => s.id))) !== order(now.scenes, was))
    out.push($t('场次的先后变了'))
  const changed = (same: (a: ScreenScene, b: ScreenScene) => boolean) =>
    kept.filter((s) => !same(was.get(s.id)!, s)).length
  count(
    changed((a, b) => (a.synopsis ?? '') === (b.synopsis ?? '')),
    $t('N 场的梗概改了')
  )
  count(
    changed((a, b) => pages(a) === pages(b)),
    $t('N 场的正文改了')
  )
  count(
    changed((a, b) => setup(a) === setup(b)),
    $t('N 场的场景头、在场的人或各人的打算改了')
  )
  count(
    changed((a, b) => (a.line ?? '') === (b.line ?? '')),
    $t('N 场的故事线标得不一样')
  )
  const people = new Set(then.characters.map((c) => c.id))
  const stay = now.characters.filter((c) => people.has(c.id))
  count(now.characters.length - stay.length, $t('多了 N 个人物'))
  count(then.characters.length - stay.length, $t('少了 N 个人物'))
  const brief = (c: object) => JSON.stringify(c)
  count(
    stay.filter((c) => brief(c) !== brief(then.characters.find((x) => x.id === c.id)!)).length,
    $t('N 个人物的设定改了')
  )
  if (JSON.stringify(then.locations) !== JSON.stringify(now.locations)) out.push($t('地点改了'))
  if (JSON.stringify(then.events ?? []) !== JSON.stringify(now.events ?? []))
    out.push(
      $t`关键的事从 ${then.events?.length ?? 0} 件变成 ${now.events?.length ?? 0} 件，或者谁知道的改了`
    )
  if (
    JSON.stringify([then.chronology ?? [], then.dream ?? []]) !==
    JSON.stringify([now.chronology ?? [], now.dream ?? []])
  )
    out.push($t('故事时间或梦的次序改了'))
  if (
    [then.logline, then.premise, then.direction, then.map].join('\n') !==
    [now.logline, now.premise, now.direction, now.map].join('\n')
  )
    out.push($t('梗概、前情或给整部戏的话改了'))
  return out
}
