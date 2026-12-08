import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyLines,
  applyNarration,
  dialogueKept,
  lineNames,
  linesPreview,
} from '../src/screenplay/supa.ts'

const play = () => ({
  version: 1,
  id: 'p',
  title: '夜班',
  characters: [
    { id: 'c1', name: '周伯' },
    { id: 'c2', name: '阿潮' },
  ],
  locations: [],
  scenes: [
    { id: 's1', setting: 'int', status: 'outline', synopsis: '周伯发现箱子。', present: ['c1'] },
    { id: 's2', setting: 'int', status: 'outline', synopsis: '阿潮去找林婶。', present: ['c2'] },
    {
      id: 's3',
      setting: 'ext',
      status: 'outline',
      synopsis: '海关的船靠岸。',
      present: ['c1', 'c2'],
    },
  ],
  updated_at: 0,
})

test('a storyline proposal is previewed, then adopted in parts, keeping story time', () => {
  const p = play()
  const proposal = {
    lines: [
      { name: '码头', about: '周伯的最后一班' },
      { name: '货', about: '箱子是谁的' },
    ],
    scenes: [
      { id: 's3', line: '码头' },
      { synopsis: '多年后周伯讲起那一夜。', present: ['c1', 'c9'], line: '码头' },
      { id: 's1', line: '码头', synopsis: '周伯在舱底摸到一只没报关的箱子。' },
      { id: 's2', line: '货' },
    ],
    notes: '',
  }
  const view = linesPreview(p, proposal)
  assert.deepEqual(
    view.rows.map((r) => [r.was ?? 0, r.line, r.moved, r.rewritten]),
    [
      [3, '码头', true, false],
      [0, '码头', false, false],
      [1, '码头', false, true],
      [2, '货', false, false],
    ]
  )
  assert.deepEqual([view.moved, view.added, view.rewritten], [1, 1, 1])

  // 只标故事线：次序、梗概、场数都不动
  applyLines(p, proposal, { order: false, synopses: false })
  assert.deepEqual(
    p.scenes.map((s) => [s.id, s.line, s.synopsis]),
    [
      ['s1', '码头', '周伯发现箱子。'],
      ['s2', '货', '阿潮去找林婶。'],
      ['s3', '码头', '海关的船靠岸。'],
    ]
  )
  assert.deepEqual(lineNames(p), ['码头', '货'])
  assert.equal(p.chronology, undefined)

  // 全部采纳：照新次序排，新添的一场进来（指不到的人去掉），原来的先后记成故事时间
  applyLines(p, proposal, { order: true, synopses: true })
  assert.deepEqual(
    p.scenes.map((s) => [s.id, s.synopsis, s.present]),
    [
      ['s3', '海关的船靠岸。', ['c1', 'c2']],
      ['s4', '多年后周伯讲起那一夜。', ['c1']],
      ['s1', '周伯在舱底摸到一只没报关的箱子。', ['c1']],
      ['s2', '阿潮去找林婶。', ['c2']],
    ]
  )
  assert.deepEqual(p.chronology, ['s1', 's2', 's3'])
  // 拉直以后剧本的次序就是故事时间
  applyLines(
    p,
    { lines: [], scenes: [{ id: 's1' }, { id: 's2' }], notes: '' },
    { order: true, synopses: false, style: 'linear' }
  )
  assert.deepEqual(
    p.scenes.map((s) => s.id),
    ['s1', 's2', 's3', 's4']
  )
  assert.equal(p.chronology, undefined)
})

test('a narration rewrite must keep the spoken lines; adopting it carries alternatives along', () => {
  const scene = {
    id: 's1',
    setting: 'int',
    status: 'drafted',
    elements: [
      { kind: 'action', text: '舱底很暗。' },
      { kind: 'character', text: '周伯' },
      { kind: 'dialogue', text: '这箱子谁的？', alts: ['谁的箱子？'] },
      { kind: 'character', text: '阿潮' },
      { kind: 'dialogue', text: '我不知道。' },
    ],
  }
  const rewritten = [
    { kind: 'character', text: '周伯' },
    { kind: 'parenthetical', text: '旁白' },
    { kind: 'dialogue', text: '那天晚上我本来不该下舱。' },
    { kind: 'action', text: '你摸到一只箱子。' },
    { kind: 'character', text: '周伯' },
    { kind: 'dialogue', text: '这箱子谁的？' },
    { kind: 'character', text: '阿潮' },
    { kind: 'dialogue', text: '我不知道。' },
  ]
  assert.deepEqual(dialogueKept(scene.elements, rewritten), { total: 2, kept: 2, inOrder: true })
  assert.deepEqual(dialogueKept(scene.elements, rewritten.slice(0, 6)), {
    total: 2,
    kept: 1,
    inOrder: true,
  })
  const before = applyNarration(scene, rewritten)
  assert.equal(before.length, 5)
  assert.deepEqual(scene.elements[5], {
    kind: 'dialogue',
    text: '这箱子谁的？',
    alts: ['谁的箱子？'],
  })
  assert.equal(scene.elements[2].alts, undefined)
})
