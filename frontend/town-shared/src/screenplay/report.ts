// 剧本的两张报表：一场一场的（谁在场、写了多少、排过几条、留了什么），和一个人一个人的（出了几场、
// 多少句、占多少戏份、哪场戏里还没写他想要什么）。只是数数，不读写别处；编剧室的报表页
// （town-2d 的 studio/report.ts）拿它去画。
import { stageCast } from './stage.ts'
import { cueName, headingText, type ScreenScene, type Screenplay } from './types.ts'
import { $t } from '../i18n.ts'

/** 报表用得上的一条排演 */
export interface TakeBrief {
  scene: string
  stars?: number[]
  result?: {
    lines: { name: string; exit?: boolean }[]
    usage?: { calls: number; tokens: number }
  }
}

export interface SceneRow {
  n: number
  id: string
  heading: string
  status: ScreenScene['status']
  cast: string[]
  /** 写好的对白几句、几个字；动作几个字 */
  lines: number
  dialogueChars: number
  actionChars: number
  /** 留下的另外几种说法 */
  alts: number
  takes: number
  stars: number
  tokens: number
  /** 排之前要补的：在场不够两个人、谁还没写想要什么 */
  gaps: string[]
}

export interface CharacterRow {
  id: string
  name: string
  /** 在场的是第几场 */
  scenes: number[]
  lines: number
  chars: number
  /** 他的对白占全剧对白的百分之几（按字数） */
  share: number
  /** 排演里说过几句 */
  spoken: number
  /** 在场却没写想要什么的是第几场 */
  noWants: number[]
}

const size = (text: string) => [...text.replace(/\s/g, '')].length

/** 每场戏里每个人写好的对白：句数和字数 */
function spoken(scene: ScreenScene): Map<string, { lines: number; chars: number }> {
  const by = new Map<string, { lines: number; chars: number }>()
  let speaker = ''
  for (const e of scene.elements ?? []) {
    if (e.kind === 'character') speaker = cueName(e.text)
    else if (e.kind === 'dialogue' && speaker && e.text.trim()) {
      const row = by.get(speaker) ?? { lines: 0, chars: 0 }
      row.lines++
      row.chars += size(e.text)
      by.set(speaker, row)
    } else if (e.kind === 'action' || e.kind === 'transition') speaker = ''
  }
  return by
}

export function sceneRows(play: Screenplay, takes: TakeBrief[]): SceneRow[] {
  return play.scenes.map((scene, i) => {
    const cast = stageCast(play, scene)
    const said = [...spoken(scene).values()]
    const mine = takes.filter((t) => t.scene === scene.id)
    const gaps: string[] = []
    if (cast.length < 2) gaps.push($t('在场不到两个人'))
    const blank = cast.filter((c) => !scene.given?.find((g) => g.character === c.id)?.wants?.trim())
    if (blank.length) gaps.push($t`没写想要什么：${blank.map((c) => c.name).join($t('、'))}`)
    if (!scene.location) gaps.push($t('没定地点'))
    return {
      n: i + 1,
      id: scene.id,
      heading: headingText(play, scene),
      status: scene.status,
      cast: cast.map((c) => c.name),
      lines: said.reduce((n, r) => n + r.lines, 0),
      dialogueChars: said.reduce((n, r) => n + r.chars, 0),
      actionChars: (scene.elements ?? [])
        .filter((e) => e.kind === 'action')
        .reduce((n, e) => n + size(e.text), 0),
      alts: (scene.elements ?? []).reduce((n, e) => n + (e.alts?.length ?? 0), 0),
      takes: mine.length,
      stars: mine.reduce((n, t) => n + (t.stars?.length ?? 0), 0),
      tokens: mine.reduce((n, t) => n + (t.result?.usage?.tokens ?? 0), 0),
      gaps,
    }
  })
}

export function characterRows(play: Screenplay, takes: TakeBrief[]): CharacterRow[] {
  const perScene = play.scenes.map(spoken)
  const total = perScene.reduce((n, by) => n + [...by.values()].reduce((m, r) => m + r.chars, 0), 0)
  return play.characters.map((c) => {
    const name = c.name.trim()
    const scenes: number[] = []
    const noWants: number[] = []
    let lines = 0
    let chars = 0
    play.scenes.forEach((scene, i) => {
      if (scene.present?.includes(c.id)) {
        scenes.push(i + 1)
        if (!scene.given?.find((g) => g.character === c.id)?.wants?.trim()) noWants.push(i + 1)
      }
      const row = perScene[i].get(name)
      if (row) {
        lines += row.lines
        chars += row.chars
      }
    })
    return {
      id: c.id,
      name,
      scenes,
      lines,
      chars,
      share: total ? Math.round((chars / total) * 100) : 0,
      spoken: takes.reduce(
        (n, t) => n + (t.result?.lines.filter((l) => !l.exit && l.name === name).length ?? 0),
        0
      ),
      noWants,
    }
  })
}

/** 念对白一秒大约四个字，动作一秒大约六个字：按字数估这出戏演多久（分钟） */
export function minutes(rows: SceneRow[]): number {
  const seconds = rows.reduce((n, r) => n + r.dialogueChars / 4 + r.actionChars / 6, 0)
  return Math.round(seconds / 60)
}
