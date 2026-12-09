// 报表：这出戏一场一场、一个人一个人数下来是什么样——写了多少、排过几条、留了什么、哪里还空着。
// 数数的规则在 town-shared 的 screenplay/report.ts；这里只管取排演的记录和画两张表。点一行回到那场戏或那个人。
import { button, el } from 'town-shared/dom'
import { characterRows, minutes, sceneRows, type TakeBrief } from 'town-shared/screenplay/report'
import { STATUS_WORD } from 'town-shared/screenplay/types'
import { api } from '../launcher/api'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

export function createReport(store: Store, close: () => void) {
  const root = el('section', '', 'sp-report')
  let takes: TakeBrief[] = []

  function table(head: string[], rows: (string | HTMLElement)[][], open: (i: number) => void) {
    const t = el('table')
    const top = el('tr')
    for (const h of head) top.append(el('th', h))
    t.append(top)
    rows.forEach((cells, i) => {
      const tr = el('tr')
      tr.onclick = () => open(i)
      for (const c of cells) {
        const td = el('td')
        td.append(c)
        tr.append(td)
      }
      t.append(tr)
    })
    return t
  }

  function render() {
    const scenes = sceneRows(store.play, takes)
    const people = characterRows(store.play, takes)
    const written = scenes.filter((s) => s.lines).length
    const tokens = scenes.reduce((n, s) => n + s.tokens, 0)
    const gaps = scenes.filter((s) => s.gaps.length).length
    const summary = [
      $t`${scenes.length} 场，${written} 场写了对白`,
      $t`对白 ${scenes.reduce((n, s) => n + s.lines, 0)} 句`,
      $t`按字数估约 ${minutes(scenes)} 分钟`,
      $t`排过 ${scenes.reduce((n, s) => n + s.takes, 0)} 条`,
      tokens ? $t`排演共花 ${Math.round(tokens / 1000)}k tokens` : '',
      gaps ? $t`${gaps} 场还有要补的` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const head = el('div', '', 'sp-report-head')
    head.append(el('h2', $t`${store.play.title} · 报表`), button($t('回到正文'), close))
    root.replaceChildren(
      head,
      el('p', summary, 'sp-hint'),
      el('h3', $t('场次')),
      table(
        [
          $t('场'),
          $t('场景'),
          $t('状态'),
          $t('在场'),
          $t('对白'),
          $t('另一种说法'),
          $t('排演'),
          '★',
          $t('要补的'),
        ],
        scenes.map((s) => [
          String(s.n),
          s.heading,
          STATUS_WORD[s.status],
          s.cast.join($t('、')),
          s.lines ? $t`${s.lines} 句 · ${s.dialogueChars} 字` : '—',
          s.alts ? String(s.alts) : '',
          s.takes ? $t`${s.takes} 条${s.tokens ? ` · ${Math.round(s.tokens / 1000)}k` : ''}` : '',
          s.stars ? String(s.stars) : '',
          s.gaps.join($t('；')),
        ]),
        (i) => {
          store.select({ kind: 'scene', id: scenes[i].id })
          close()
        }
      ),
      el('h3', $t('人物')),
      table(
        [$t('人物'), $t('出场'), $t('对白'), $t('戏份'), $t('排演里说过'), $t('没写想要什么的场')],
        people.map((p) => [
          p.name,
          p.scenes.length
            ? $t`${p.scenes.length} 场（${p.scenes.join($t('、'))}）`
            : $t('没出过场'),
          p.lines ? $t`${p.lines} 句 · ${p.chars} 字` : '—',
          p.share ? `${p.share}%` : '',
          p.spoken ? $t`${p.spoken} 句` : '',
          p.noWants.join($t('、')),
        ]),
        (i) => {
          store.select({ kind: 'character', id: people[i].id })
          close()
        }
      )
    )
  }

  return {
    el: root,
    /** 打开报表：先照手上的剧本画，排演的记录取回来再补上 */
    async show() {
      render()
      try {
        takes = (await api<{ takes: TakeBrief[] }>(`/screenplays/${store.play.id}/takes`)).takes
      } catch {
        takes = []
      }
      render()
    },
    render,
  }
}
