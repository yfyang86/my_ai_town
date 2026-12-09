import type * as THREE from 'three'
import type { GameModeView, ScreenplayView, StageEnding } from 'town-shared/protocol'
import { el } from 'town-shared/dom'
import type { GameModeLook } from '.'
import './screenplay.css'
import { $t } from 'town-shared/i18n'

// 片场的画面：不改着色，地图顶上一条场记板——剧本名、场景标题、说了几句，收了写怎么收的。
// 台词本身照平常的交谈画在人头顶；编剧室自己那一页另有一栏逐句的记录（studio/stage.ts）。

export const STAGE_ENDING: Record<StageEnding, string> = {
  silence: $t('没人再接话'),
  exits: $t('人都下场了'),
  cap: $t('说到了句数上限'),
  cut: $t('导演喊停'),
  script: $t('写好的台词走完了'),
}

export class ScreenplayLook implements GameModeLook {
  readonly waterAnywhere = false
  private layer: HTMLElement | null = null
  private view: ScreenplayView | null = null

  shadeGround(_material: THREE.Material, _surface: 'land' | 'sea') {}
  shadeStanding(_material: THREE.Material, _who: 'thing' | 'villager') {}

  mount(layer: HTMLElement) {
    this.layer = el('div', '', 'sp-slate')
    this.layer.hidden = true
    layer.append(this.layer)
  }

  apply(view: GameModeView | null) {
    this.view = view?.kind === 'screenplay' ? view : null
    const root = this.layer
    if (!root) return
    const v = this.view
    root.hidden = !v
    root.replaceChildren()
    if (!v) return
    root.append(
      el('b', $t`片场 · ${v.title}`),
      el('span', v.heading),
      el(
        'span',
        v.ended
          ? $t`收：${STAGE_ENDING[v.ended]}（${v.lines} 句）`
          : $t`${v.lines} / ${v.max_lines} 句`,
        v.ended ? 'sp-ended' : ''
      )
    )
  }
}
