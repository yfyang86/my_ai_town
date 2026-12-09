// 右边一栏：选中的东西的细目。一场戏——谁在场、各人带着什么进来、给这场戏的话；
// 一个人物——人设（可以让模型按一句话补全）；一个地点——对上地图上的哪里；没选时是整部戏的设置。
import { button, el } from 'town-shared/dom'
import { errorText } from 'town-shared/format'
import {
  STATUS_WORD,
  cueName,
  headingText,
  syncPresent,
  type ScreenCharacter,
  type ScreenGiven,
  type ScreenLocation,
  type ScreenScene,
  type ScreenSceneStatus,
} from 'town-shared/screenplay/types'
import { soFar } from 'town-shared/screenplay/stage'
import { api } from '../launcher/api'
import type { Store } from './store'
import { $t } from 'town-shared/i18n'

export interface MapChoice {
  id: string
  name: string
}

export function createInspector(
  store: Store,
  d: {
    maps: () => MapChoice[]
    /** 选中的地图上有名字的地点 */
    places: () => string[]
    mapChanged: () => void
    /** 一场戏的细目下面再接什么（排演台从这里进来） */
    sceneExtras?: (scene: ScreenScene) => HTMLElement[]
  }
) {
  const root = el('aside', '', 'sp-side')
  let busy = ''

  function field(
    label: string,
    value: string,
    set: (v: string) => void,
    o: { long?: boolean; hint?: string; disabled?: boolean; structure?: boolean } = {}
  ) {
    const input = o.long ? el('textarea') : el('input')
    input.value = value
    if (o.hint) input.placeholder = o.hint
    input.disabled = !!o.disabled
    if (o.long) (input as HTMLTextAreaElement).rows = 2
    input.oninput = () => {
      set(input.value)
      store.touch()
    }
    // 名字这类别处也显示的：离开输入框时各栏重画
    if (o.structure) input.onchange = () => store.touch(true)
    const line = el('label', '', o.long ? 'sp-field long' : 'sp-field')
    line.append(el('span', label), input)
    return line
  }

  function select(
    label: string,
    value: string,
    options: [string, string][],
    set: (v: string) => void
  ) {
    const input = el('select')
    for (const [id, name] of options) {
      const o = el('option', name)
      o.value = id
      input.append(o)
    }
    input.value = value
    input.onchange = () => {
      set(input.value)
      store.touch(true)
    }
    const line = el('label', '', 'sp-field')
    line.append(el('span', label), input)
    return line
  }

  function sceneView(scene: ScreenScene) {
    const play = store.play
    const number = play.scenes.indexOf(scene) + 1
    const locked = scene.status === 'locked'
    const nodes: HTMLElement[] = [
      el('h2', $t`第 ${number} 场`),
      el('p', headingText(play, scene) || $t('还没写场景头'), 'sp-side-sub'),
      select(
        $t('进度'),
        scene.status,
        Object.entries(STATUS_WORD) as [string, string][],
        (v) => (scene.status = v as ScreenSceneStatus)
      ),
      field(
        $t('故事线'),
        scene.line ?? '',
        (v) => {
          if (v.trim()) scene.line = v.trim().slice(0, 24)
          else delete scene.line
        },
        { hint: $t('几条线穿插时给这场戏标一条（可以不填）'), structure: true }
      ),
    ]
    const present = el('div', '', 'sp-present')
    for (const c of play.characters) {
      const on = scene.present?.includes(c.id) ?? false
      const chip = button(c.name, () => {
        const set = new Set(scene.present ?? [])
        if (on) set.delete(c.id)
        else set.add(c.id)
        scene.present = play.characters.filter((x) => set.has(x.id)).map((x) => x.id)
        if (on) scene.given = (scene.given ?? []).filter((g) => g.character !== c.id)
        store.touch(true)
      })
      chip.setAttribute('aria-pressed', String(on))
      chip.disabled = locked
      present.append(chip)
    }
    nodes.push(el('h3', $t('谁在场')), present)
    if (!play.characters.length)
      nodes.push(el('p', $t('还没有人物。在正文里写一个人物行，或到左边「人物」里加。'), 'sp-hint'))
    for (const id of scene.present ?? []) {
      const c = play.characters.find((x) => x.id === id)
      if (!c) continue
      let given = scene.given?.find((g) => g.character === id)
      const ensure = (): ScreenGiven => {
        if (!given) {
          given = { character: id }
          scene.given = [...(scene.given ?? []), given]
        }
        return given
      }
      const box = el('details', '', 'sp-given')
      box.open = !!(given?.wants || given?.obstacle || given?.hides)
      const summary = el('summary')
      summary.append(el('b', c.name), el('span', given?.wants ?? $t('带着什么进这场戏')))
      box.append(
        summary,
        field($t('想要'), given?.wants ?? '', (v) => (ensure().wants = v), {
          long: true,
          hint: $t('这场戏里做得到、看得见的事'),
          disabled: locked,
        }),
        field($t('挡着他的'), given?.obstacle ?? '', (v) => (ensure().obstacle = v), {
          long: true,
          disabled: locked,
        }),
        field($t('瞒着'), given?.hides ?? '', (v) => (ensure().hides = v), {
          long: true,
          disabled: locked,
        }),
        field($t('怎么进来'), given?.enters ?? '', (v) => (ensure().enters = v), {
          hint: $t('已经在场、推门进来……'),
          disabled: locked,
        }),
        field($t('给他的话'), given?.direction ?? '', (v) => (ensure().direction = v), {
          long: true,
          hint: $t('这场戏里只对他说的：别先服软、一直看着门'),
          disabled: locked,
        })
      )
      // 到这场戏为止他知道什么：默认照前面他在场的戏的梗概算，写作者改了就用改的
      const auto = soFar(play, scene, id)
      const edited = !!given?.knows_edited
      const knows = field(
        $t('知道的'),
        edited ? (given?.knows ?? '') : auto,
        (v) => {
          const g = ensure()
          g.knows = v
          g.knows_edited = true
        },
        { long: true, hint: $t('到这场戏为止他经历过、听说过什么'), disabled: locked }
      )
      const about = el(
        'p',
        edited
          ? $t('你改过这一栏。')
          : auto
            ? $t('照前面他在场的戏算出来的；改了就用你写的。')
            : $t('前面没有他在场的戏。'),
        'sp-hint'
      )
      if (edited && !locked)
        about.append(
          button($t('照前面的戏重算'), () => {
            const g = ensure()
            delete g.knows
            delete g.knows_edited
            store.touch(true)
          })
        )
      box.append(knows, about)
      nodes.push(box)
    }
    nodes.push(
      el('h3', $t('给这场戏的话')),
      field('', scene.direction ?? '', (v) => (scene.direction = v), {
        long: true,
        hint: $t('调子、节奏、要避开的东西。只给演的人看，不进正文'),
      })
    )
    nodes.push(...(d.sceneExtras?.(scene) ?? []))
    const tools = el('div', '', 'sp-side-tools')
    tools.append(
      button($t('上移'), () => move(scene, -1)),
      button($t('下移'), () => move(scene, 1)),
      button(
        $t('删掉这一场'),
        () => {
          if (!confirm($t`删掉第 ${number} 场？正文和各人的设定一起删。`)) return
          const at = play.scenes.indexOf(scene)
          play.scenes.splice(at, 1)
          const next = play.scenes[Math.min(at, play.scenes.length - 1)]
          store.selection = next ? { kind: 'scene', id: next.id } : { kind: 'play' }
          store.touch(true)
        },
        'danger'
      )
    )
    nodes.push(tools)
    return nodes
  }

  function move(scene: ScreenScene, step: number) {
    const scenes = store.play.scenes
    const at = scenes.indexOf(scene)
    const to = at + step
    if (to < 0 || to >= scenes.length) return
    scenes.splice(to, 0, scenes.splice(at, 1)[0])
    store.touch(true)
  }

  function rename(c: ScreenCharacter, name: string) {
    const old = c.name
    c.name = name
    // 正文里他的人物行跟着改
    for (const s of store.play.scenes)
      for (const e of s.elements ?? [])
        if (e.kind === 'character' && cueName(e.text) === old) e.text = e.text.replace(old, name)
  }

  function characterView(c: ScreenCharacter) {
    const play = store.play
    const nodes: HTMLElement[] = [
      el('h2', c.name),
      field($t('名字'), c.name, (v) => v.trim() && rename(c, v.trim()), { structure: true }),
      field($t('一句话简介'), c.intro ?? '', (v) => (c.intro = v), { structure: true }),
    ]
    const fill = button(busy === c.id ? $t('模型在写…') : $t('让模型按简介补全人设'), async () => {
      const brief = [c.name, c.intro, c.occupation].filter(Boolean).join($t('，'))
      busy = c.id
      render()
      try {
        const reply = await api<{ fields: Record<string, unknown> }>('/prompts/character', {
          brief,
        })
        const f = reply.fields
        const text = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '')
        c.age ||= text('age')
        c.gender ||= text('gender')
        c.occupation ||= text('occupation')
        c.personality ||= text('personality')
        c.speech ||= text('speech')
        c.background ||= text('background')
        c.drives ||= text('drives')
        if (!c.tags?.length && Array.isArray(f.tags)) c.tags = f.tags.map(String).slice(0, 8)
        store.touch(true)
      } catch (error) {
        alert($t('没写成：') + errorText(error))
      } finally {
        busy = ''
        render()
      }
    })
    fill.disabled = !!busy
    fill.title = $t('只填还空着的项，写过的不动')
    nodes.push(
      fill,
      field($t('年龄'), c.age ?? '', (v) => (c.age = v)),
      field($t('性别'), c.gender ?? '', (v) => (c.gender = v)),
      field($t('职业'), c.occupation ?? '', (v) => (c.occupation = v)),
      field($t('性格'), c.personality ?? '', (v) => (c.personality = v), { long: true }),
      field($t('说话方式'), c.speech ?? '', (v) => (c.speech = v), { long: true }),
      field($t('经历'), c.background ?? '', (v) => (c.background = v), { long: true }),
      field($t('整部戏里想要什么'), c.drives ?? '', (v) => (c.drives = v), { long: true }),
      field($t('性格词'), (c.tags ?? []).join($t('、')), (v) => {
        c.tags = v
          .split(/[\s,，、]+/)
          .filter(Boolean)
          .slice(0, 8)
      }),
      el('h3', $t('给这个人物的话')),
      field('', c.direction ?? '', (v) => (c.direction = v), {
        long: true,
        hint: $t('每场戏都带着：怎么演这个人'),
      })
    )
    const used = play.scenes.filter((s) => s.present?.includes(c.id)).length
    const tools = el('div', '', 'sp-side-tools')
    tools.append(
      button(
        $t('删掉这个人物'),
        () => {
          if (
            !confirm(
              used
                ? $t`${c.name}在 ${used} 场戏里，删掉后这些戏里不再有他的设定（正文不动）。`
                : $t`删掉${c.name}？`
            )
          )
            return
          play.characters = play.characters.filter((x) => x.id !== c.id)
          for (const s of play.scenes) {
            s.present = (s.present ?? []).filter((id) => id !== c.id)
            s.given = (s.given ?? []).filter((g) => g.character !== c.id)
          }
          store.selection = { kind: 'play' }
          store.touch(true)
        },
        'danger'
      )
    )
    nodes.push(tools)
    return nodes
  }

  function locationView(l: ScreenLocation) {
    const play = store.play
    const places = d.places()
    const nodes: HTMLElement[] = [
      el('h2', l.name),
      field($t('名字'), l.name, (v) => v.trim() && (l.name = v.trim()), { structure: true }),
    ]
    if (!play.map)
      nodes.push(el('p', $t('先在「剧本设置」里选一张排演用的地图，才能把地点对上去。'), 'sp-hint'))
    else {
      const guess = places.find((p) => p.includes(l.name) || l.name.includes(p))
      nodes.push(
        select(
          $t('地图上的哪里'),
          l.place ?? '',
          [
            ['', guess ? $t`按名字找（${guess}）` : $t('还没对上')],
            ...places.map((p): [string, string] => [p, p]),
          ],
          (v) => {
            if (v) l.place = v
            else delete l.place
          }
        )
      )
    }
    const used = play.scenes.filter((s) => s.location === l.id).length
    const tools = el('div', '', 'sp-side-tools')
    tools.append(
      button(
        $t('删掉这个地点'),
        () => {
          if (used && !confirm($t`${used} 场戏在这里，删掉后它们的地点空着。`)) return
          play.locations = play.locations.filter((x) => x.id !== l.id)
          for (const s of play.scenes) if (s.location === l.id) delete s.location
          store.selection = { kind: 'play' }
          store.touch(true)
        },
        'danger'
      )
    )
    nodes.push(tools)
    return nodes
  }

  function playView() {
    const play = store.play
    return [
      el('h2', $t('剧本设置')),
      field($t('剧名'), play.title, (v) => v.trim() && (play.title = v.trim()), {
        structure: true,
      }),
      field($t('一句话梗概'), play.logline ?? '', (v) => (play.logline = v), { long: true }),
      field($t('前情'), play.premise ?? '', (v) => (play.premise = v), {
        long: true,
        hint: $t('开场前所有人物都知道的事'),
      }),
      el('h3', $t('给整部戏的话')),
      field('', play.direction ?? '', (v) => (play.direction = v), {
        long: true,
        hint: $t('调子、年代、说话的分寸。排演时每个人物都带着'),
      }),
      el('h3', $t('排演用的地图')),
      (() => {
        const line = select(
          '',
          play.map ?? '',
          [['', $t('还没选')], ...d.maps().map((m): [string, string] => [m.id, m.name])],
          (v) => {
            if (v) play.map = v
            else delete play.map
            d.mapChanged()
          }
        )
        return line
      })(),
      el('p', $t('排演在这张地图上搭一个临时的世界，不动这个小镇自己的存档。'), 'sp-hint'),
    ]
  }

  function render() {
    const s = store.selection
    const play = store.play
    const scene = s.kind === 'scene' ? play.scenes.find((x) => x.id === s.id) : undefined
    const character =
      s.kind === 'character' ? play.characters.find((x) => x.id === s.id) : undefined
    const location = s.kind === 'location' ? play.locations.find((x) => x.id === s.id) : undefined
    if (scene) syncPresent(play, scene)
    const scroll = root.scrollTop
    // 重画前后焦点留在同一个输入框上（离开一个框触发重画时，刚进的下一个框不能丢）
    const inputs = () => [...root.querySelectorAll<HTMLElement>('input, textarea, select')]
    const focused = inputs().indexOf(document.activeElement as HTMLElement)
    root.replaceChildren(
      ...(scene
        ? sceneView(scene)
        : character
          ? characterView(character)
          : location
            ? locationView(location)
            : playView())
    )
    root.scrollTop = scroll
    if (focused >= 0) inputs()[focused]?.focus()
  }

  return { el: root, render }
}
