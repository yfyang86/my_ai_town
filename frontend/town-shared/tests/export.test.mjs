import test from 'node:test'
import assert from 'node:assert/strict'
import { toFdx, toPrintHtml } from '../src/screenplay/export.ts'
import { characterRows, minutes, sceneRows } from '../src/screenplay/report.ts'

const play = {
  version: 1,
  id: 'p',
  title: '借刀 <一>',
  logline: '镇上只有一把好刀。',
  characters: [
    { id: 'c1', name: '阿塔' },
    { id: 'c2', name: '老镇' },
    { id: 'c3', name: '路人' },
  ],
  locations: [{ id: 'l1', name: '客栈' }],
  scenes: [
    {
      id: 's1',
      setting: 'int',
      location: 'l1',
      time: '夜',
      status: 'drafted',
      present: ['c1', 'c2'],
      given: [{ character: 'c1', wants: '借到刀' }],
      elements: [
        { kind: 'action', text: '夜。灯快灭了。' },
        { kind: 'character', text: '阿塔' },
        { kind: 'parenthetical', text: '压着火' },
        { kind: 'dialogue', text: '刀借我一晚 & 明早还。', alts: ['借刀。'] },
        { kind: 'note', text: '这里再想想' },
        { kind: 'character', text: '老镇' },
        { kind: 'dialogue', text: '不借。' },
        { kind: 'transition', text: '切至：' },
      ],
    },
    { id: 's2', setting: 'ext', status: 'outline', present: ['c3'] },
  ],
  updated_at: 0,
}

test('the script leaves as Final Draft XML and as a print page, script only', () => {
  const fdx = toFdx(play)
  const types = [...fdx.matchAll(/<Paragraph Type="([^"]+)">\s*<Text>([^<]*)<\/Text>/g)].map(
    (m) => [m[1], m[2]]
  )
  assert.deepEqual(types, [
    ['Scene Heading', 'INT. 客栈 - 夜'],
    ['Action', '夜。灯快灭了。'],
    ['Character', '阿塔'],
    ['Parenthetical', '(压着火)'],
    ['Dialogue', '刀借我一晚 &amp; 明早还。'],
    ['Character', '老镇'],
    ['Dialogue', '不借。'],
    ['Transition', '切至：'],
    ['Scene Heading', 'EXT.'],
  ])
  assert.match(fdx, /^<\?xml version="1.0"/)
  assert.match(fdx, /<TitlePage>[\s\S]*借刀 &lt;一&gt;/)
  // 批注、另一种说法、各人的设定都不出去
  assert.doesNotMatch(fdx, /再想想|借刀。|借到刀/)
  const html = toPrintHtml(play)
  assert.match(html, /<p class="heading">1　内景 · 客栈 · 夜<\/p>/)
  assert.match(
    html,
    /<p class="parenthetical">\(压着火\)<\/p>\n<p class="dialogue">刀借我一晚 &amp; 明早还。<\/p>/
  )
  assert.doesNotMatch(html, /再想想|<script/)
})

test('reports count what is written, what was played and what is still missing', () => {
  const takes = [
    {
      scene: 's1',
      stars: [0, 2],
      result: {
        lines: [{ name: '阿塔' }, { name: '老镇' }, { name: '阿塔' }, { name: '阿塔', exit: true }],
        usage: { calls: 4, tokens: 20000 },
      },
    },
    { scene: 's1' },
  ]
  const scenes = sceneRows(play, takes)
  assert.deepEqual(
    { ...scenes[0], heading: undefined },
    {
      n: 1,
      id: 's1',
      heading: undefined,
      status: 'drafted',
      cast: ['阿塔', '老镇'],
      lines: 2,
      dialogueChars: 13,
      actionChars: 7,
      alts: 1,
      takes: 2,
      stars: 2,
      tokens: 20000,
      gaps: ['没写想要什么：老镇'],
    }
  )
  assert.deepEqual(scenes[1].gaps, ['在场不到两个人', '没写想要什么：路人', '没定地点'])
  const people = characterRows(play, takes)
  assert.deepEqual(people[0], {
    id: 'c1',
    name: '阿塔',
    scenes: [1],
    lines: 1,
    chars: 10,
    share: 77,
    spoken: 2,
    noWants: [],
  })
  assert.deepEqual(people[1].noWants, [1])
  assert.equal(people[2].lines, 0)
  assert.equal(minutes(scenes), 0)
})
