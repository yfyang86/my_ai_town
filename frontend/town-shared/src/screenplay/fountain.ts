// Fountain（剧本的纯文本格式，开放标准）和编剧室剧本互相转换。
// 读的时候另外认中文剧本常见的写法：「内景 茶馆 夜」「第 3 场」做场景头，「沈青：台词」「沈青（冷笑）：台词」做对白。
// 写出去用标准写法（INT. 地点 - 时间，中文名前加 @），别的剧本软件读得了。
// 只有剧本正文进出：各人带着什么进这场戏、给人物的话是编剧室自己的东西，换软件时不带走（下载编剧室文件才全）。
import {
  SCREENPLAY_VERSION,
  characterByName,
  cueName,
  freshId,
  locationByName,
  locationName,
  syncPresent,
  type ScreenElement,
  type ScreenScene,
  type ScreenSetting,
  type Screenplay,
} from './types.ts'

const HEADING_EN = /^(INT\.?\s*\/\s*EXT|I\s*\/\s*E|INT|EXT|EST)[.\s]\s*(.*)$/i
const HEADING_ZH =
  /^(?:第?\s*[0-9一二三四五六七八九十百]+\s*场?[\s.、:：·-]*)?(内外景|内景|外景|内|外)[\s.、:：·-]+(.*)$/
const SCENE_NO_ZH = /^第\s*[0-9一二三四五六七八九十百]+\s*场[\s.、:：·-]*(.*)$/
/** 「名字：台词」里不算人物的开头 */
const NOT_NAMES = new Set(['时间', '地点', '人物', '场景', '出场人物', '道具', '备注', '说明'])
const SPOKEN_ZH = /^([^\s：:（()）,，。.!！?？、]{1,12})(?:[（(]([^）)]*)[）)])?\s*[：:]\s*(.+)$/

function settingOf(word: string): ScreenSetting {
  const w = word.toUpperCase().replace(/\s/g, '')
  if (w === '内外景' || w.includes('/')) return 'int_ext'
  if (w === '外景' || w === '外' || w.startsWith('EXT')) return 'ext'
  return 'int'
}

/** 场景头里设置之后的部分拆成地点和时间：最后一段是时间 */
function placeAndTime(rest: string): [string, string] {
  const parts = rest
    .split(/\s+-\s+|\s*[·—－–]\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length <= 1) {
    // 中文常见「茶馆 夜」：空格隔开，最后一个短词当时间
    const words = rest.trim().split(/\s+/).filter(Boolean)
    if (words.length > 1 && !/^[\x00-\x7f]+$/.test(rest) && words[words.length - 1].length <= 3)
      return [words.slice(0, -1).join(' '), words[words.length - 1]]
    return [rest.trim(), '']
  }
  return [parts.slice(0, -1).join(' - '), parts[parts.length - 1]]
}

/** 一行字是不是场景头；是的话拆出内外景、地点、时间 */
export function parseHeading(
  line: string
): { setting: ScreenSetting; location: string; time: string } | null {
  if (line.startsWith('.') && !line.startsWith('..')) {
    const inner = line.slice(1).trim()
    return parseHeading(inner) ?? { setting: 'int', ...split(inner) }
  }
  const en = HEADING_EN.exec(line)
  if (en) return { setting: settingOf(en[1]), ...split(en[2]) }
  const zh = HEADING_ZH.exec(line)
  if (zh) return { setting: settingOf(zh[1]), ...split(zh[2]) }
  const numbered = SCENE_NO_ZH.exec(line)
  if (numbered) return { setting: 'int', ...split(numbered[1]) }
  return null
  function split(rest: string) {
    const [location, time] = placeAndTime(rest)
    return { location, time }
  }
}

const isUpperCue = (line: string) => {
  const name = cueName(line)
  return /[A-Z]/.test(name) && !/[a-z]/.test(name) && name.length <= 40
}

export function parseFountain(text: string, id: string): Screenplay {
  const play: Screenplay = {
    version: SCREENPLAY_VERSION,
    id,
    title: '',
    characters: [],
    locations: [],
    scenes: [],
    updated_at: 0,
  }
  let source = text
    .replace(/\r\n?/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^﻿/, '')
  // 标题页：开头连着的「键: 值」，到第一个空行为止
  const front = /^((?:[^\n:：]{1,20}[:：].*\n(?:[ \t]+.*\n)*)+)\n/.exec(source)
  if (
    front &&
    /^(title|标题|片名|剧名|credit|author|作者|logline|梗概|draft date|contact|source|notes)\s*[:：]/i.test(
      source
    )
  ) {
    for (const m of front[1].matchAll(/^([^\n:：]{1,20})[:：][ \t]*(.*(?:\n[ \t]+.*)*)/gm)) {
      const key = m[1].trim().toLowerCase()
      const value = m[2]
        .split('\n')
        .map((l) => l.trim().replace(/^_+|_+$|\*+/g, ''))
        .filter(Boolean)
        .join(' ')
      if (['title', '标题', '片名', '剧名'].includes(key)) play.title = value
      if (['logline', '梗概'].includes(key)) play.logline = value
      if (['premise', '前情'].includes(key)) play.premise = value
    }
    source = source.slice(front[0].length)
  }
  let scene: ScreenScene | null = null
  const open = (): ScreenScene => {
    if (!scene) {
      scene = { id: freshId('s', play.scenes), setting: 'int', status: 'drafted', elements: [] }
      play.scenes.push(scene)
    }
    return scene
  }
  const push = (e: ScreenElement) => open().elements!.push(e)
  const cue = (name: string) => {
    characterByName(play, cueName(name), true)
    push({ kind: 'character', text: name.trim() })
  }
  for (const block of source.split(/\n[ \t]*\n+/)) {
    const lines = block.split('\n').map((l) => l.trimEnd())
    while (lines.length && !lines[0].trim()) lines.shift()
    if (!lines.length) continue
    const first = lines[0].trim()
    const head = lines.length === 1 || !first.startsWith('.') ? parseHeading(first) : null
    if (head && (lines.length === 1 || /^(=|\[\[)/.test(lines[1].trim()))) {
      scene = {
        id: freshId('s', play.scenes),
        setting: head.setting,
        status: 'drafted',
        elements: [],
        ...(head.time && { time: head.time }),
      }
      const place = locationByName(play, head.location, true)
      if (place) scene.location = place.id
      play.scenes.push(scene)
      lines.shift()
      if (!lines.length) continue
    }
    const one = lines[0].trim()
    if (/^===+$/.test(one)) continue
    if (one.startsWith('= ') || one === '=') {
      const s = open()
      const synopsis = lines.map((l) => l.trim().replace(/^=\s*/, '')).join(' ')
      if (!s.synopsis && !s.elements!.length) s.synopsis = synopsis
      else push({ kind: 'note', text: synopsis })
      continue
    }
    if (one.startsWith('[[') && lines[lines.length - 1].trim().endsWith(']]')) {
      const note = lines.join('\n').trim().slice(2, -2).trim()
      const direction = /^导演[:：]\s*([\s\S]*)$/.exec(note)
      const s = open()
      if (direction && !s.direction) s.direction = direction[1]
      else push({ kind: 'note', text: note })
      continue
    }
    if (one.startsWith('#')) {
      push({ kind: 'note', text: one.replace(/^#+\s*/, '') })
      continue
    }
    if (one.startsWith('>') && !one.endsWith('<')) {
      push({ kind: 'transition', text: one.slice(1).trim() })
      continue
    }
    if (lines.length === 1 && /^[^a-z]*TO:$/.test(one) && /[A-Z]/.test(one)) {
      push({ kind: 'transition', text: one })
      continue
    }
    const forced = one.startsWith('@')
    if (lines.length > 1 && (forced || isUpperCue(one))) {
      cue(forced ? one.slice(1) : one)
      let speech: string[] = []
      const flush = () => {
        if (speech.length) push({ kind: 'dialogue', text: speech.join('\n') })
        speech = []
      }
      for (const raw of lines.slice(1)) {
        const l = raw.trim()
        if (/^[（(].*[)）]$/.test(l)) {
          flush()
          push({ kind: 'parenthetical', text: l.slice(1, -1).trim() })
        } else if (l) speech.push(l)
      }
      flush()
      continue
    }
    // 中文写法：一行一句「名字：台词」
    const spoken = lines.map((l) => SPOKEN_ZH.exec(l.trim()))
    if (spoken.every((m) => m && !NOT_NAMES.has(m[1]))) {
      for (const m of spoken) {
        cue(m![1])
        if (m![2]) push({ kind: 'parenthetical', text: m![2].trim() })
        push({ kind: 'dialogue', text: m![3].trim() })
      }
      continue
    }
    push({
      kind: 'action',
      text: lines
        .map((l) => l.replace(/^!/, ''))
        .join('\n')
        .trim(),
    })
  }
  if (!play.title) play.title = '导入的剧本'
  if (!play.scenes.length) open()
  for (const s of play.scenes) syncPresent(play, s)
  return play
}

const SETTING_EN: Record<ScreenSetting, string> = { int: 'INT.', ext: 'EXT.', int_ext: 'INT./EXT.' }

export function toFountain(play: Screenplay): string {
  const out: string[] = [`Title: ${play.title}`]
  if (play.logline) out.push(`Logline: ${play.logline.replace(/\n/g, ' ')}`)
  if (play.premise) out.push(`Premise: ${play.premise.replace(/\n/g, ' ')}`)
  out.push('')
  for (const scene of play.scenes) {
    const where = locationName(play, scene)
    out.push(
      [SETTING_EN[scene.setting], [where, scene.time].filter(Boolean).join(' - ')].join(' ').trim()
    )
    out.push('')
    if (scene.synopsis) out.push(`= ${scene.synopsis.replace(/\n/g, ' ')}`, '')
    if (scene.direction) out.push(`[[导演：${scene.direction}]]`, '')
    const elements = scene.elements ?? []
    for (let i = 0; i < elements.length; i++) {
      const e = elements[i]
      const text = e.text
      if (e.kind === 'character') {
        const plain = /[A-Z]/.test(text) && !/[a-z]/.test(text) && /^[\x20-\x7e]+$/.test(text)
        out.push(plain ? text : '@' + text)
        // 人物行下面紧跟括注和对白，中间不空行
        while (
          i + 1 < elements.length &&
          ['parenthetical', 'dialogue'].includes(elements[i + 1].kind)
        ) {
          const next = elements[++i]
          out.push(
            next.kind === 'parenthetical' ? `(${next.text})` : next.text.replace(/\n{2,}/g, '\n')
          )
        }
      } else if (e.kind === 'dialogue' || e.kind === 'parenthetical') {
        // 没有人物行的对白：按动作写出去，别丢
        out.push(e.kind === 'parenthetical' ? `(${text})` : text)
      } else if (e.kind === 'transition')
        out.push(/^[^a-z]*TO:$/.test(text) && /[A-Z]/.test(text) ? text : `> ${text}`)
      else if (e.kind === 'note') out.push(`[[${text}]]`)
      else out.push(needsForce(text) ? '!' + text : text)
      out.push('')
    }
  }
  return (
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  )
}

/** 动作行长得像别的东西（场景头、人物、对白写法）时前面加 !，读回来还是动作 */
function needsForce(text: string): boolean {
  const first = text.split('\n')[0].trim()
  return (
    !!parseHeading(first) ||
    first.startsWith('@') ||
    first.startsWith('>') ||
    first.startsWith('=') ||
    first.startsWith('#') ||
    first.startsWith('[[') ||
    (text.includes('\n') && isUpperCue(first)) ||
    text.split('\n').every((l) => SPOKEN_ZH.test(l.trim()))
  )
}
