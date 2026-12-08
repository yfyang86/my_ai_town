import test from 'node:test'
import assert from 'node:assert/strict'
import { knownEvents, soFar } from '../src/screenplay/stage.ts'
import {
  dreamPreset,
  graph,
  happened,
  moveScene,
  newEvent,
  pruneEvents,
  sceneOrder,
  threadProblems,
  timeline,
} from '../src/screenplay/threads.ts'

test('key events track who knows what by which scene, and feed what a character brings on stage', () => {
  const play = {
    version: 1,
    id: 'p',
    title: '夜班',
    characters: [
      { id: 'c1', name: '周伯' },
      { id: 'c2', name: '阿潮' },
      { id: 'c3', name: '林婶' },
      { id: 'c4', name: '没出场的人' },
    ],
    locations: [],
    scenes: [
      {
        id: 's1',
        setting: 'int',
        status: 'outline',
        present: ['c1', 'c2'],
        synopsis: '周伯发现箱子。',
        given: [{ character: 'c2', wants: '拖到开船', hides: '货是林婶的' }],
      },
      { id: 's2', setting: 'ext', status: 'outline', present: ['c1', 'c3'] },
      { id: 's3', setting: 'ext', status: 'outline', present: ['c1', 'c2', 'c3'] },
    ],
    events: [
      {
        id: 'e1',
        text: '阿潮把箱子藏进船舱',
        scene: 's1',
        learns: [
          { character: 'c2', scene: 's1' },
          { character: 'c1', scene: 's1' },
          { character: 'c3', scene: 's2' },
        ],
      },
    ],
    updated_at: 0,
  }
  const t = timeline(play)
  assert.deepEqual(
    t.scenes.map((s) => s.events.length),
    [1, 0, 0]
  )
  const cell = (who, scene) => t.rows[who].cells[scene]
  assert.deepEqual(
    { ...cell(1, 0), learns: cell(1, 0).learns.map((e) => e.id) },
    { present: true, wants: '拖到开船', hides: '货是林婶的', learns: ['e1'], known: 0 }
  )
  // 林婶第 2 场才听说：进第 2 场时还不知道，进第 3 场时知道了
  assert.deepEqual([cell(2, 1).known, cell(2, 2).known], [0, 1])
  assert.deepEqual(threadProblems(play), [])
  // 带上台的「知道的」里有这件事
  assert.equal(
    soFar(play, play.scenes[2], 'c1'),
    '第 1 场（内景）：周伯发现箱子。\n已经知道的事：阿潮把箱子藏进船舱'
  )
  assert.equal(soFar(play, play.scenes[1], 'c3'), '')

  // 新记的事：发生的那场在场的人默认当场知道
  const made = newEvent(play, play.scenes[2], '海关的船靠岸')
  assert.deepEqual(made, {
    id: 'e2',
    text: '海关的船靠岸',
    scene: 's3',
    learns: ['c1', 'c2', 'c3'].map((character) => ({ character, scene: 's3' })),
  })
  // 对不上的：事前就知道、不在场却知道、没定哪一场、没人知道
  play.events.push(
    { id: 'e2', text: '林婶的儿子欠了债', scene: 's3', learns: [{ character: 'c2', scene: 's2' }] },
    { id: 'e3', text: '还没想好的事' }
  )
  assert.deepEqual(threadProblems(play), [
    '「林婶的儿子欠了债」第 3 场才发生，阿潮在第 2 场就知道了',
    '阿潮在第 2 场知道了「林婶的儿子欠了债」，可他不在这场戏里',
    '「还没想好的事」还没定发生在哪一场',
    '「还没想好的事」还没有人知道',
  ])

  // 关系图：没出过场的人不画；同场几次线就多粗；当场知道和后来知道是两种线
  const g = graph(play)
  assert.deepEqual(g.nodes.map((n) => [n.kind, n.label, n.weight]).slice(0, 4), [
    ['character', '周伯', 3],
    ['character', '阿潮', 2],
    ['character', '林婶', 2],
    ['event', '阿潮把箱子藏进船舱', 3],
  ])
  const edge = (from, to) => g.edges.find((e) => e.from === from && e.to === to)
  assert.deepEqual(
    [edge('c1', 'c2').weight, edge('c1', 'c3').weight, edge('c2', 'c3').weight],
    [2, 2, 1]
  )
  assert.deepEqual([edge('c1', 'e1').kind, edge('c3', 'e1').kind], ['witness', 'told'])
  assert.ok(g.nodes.every((n) => n.x > 0 && n.x < g.size && n.y > 0 && n.y < g.size))

  // 只看一段：点不挪地方，这一段里没出场的人、没动静的事标成 off，线只数这一段的
  const part = graph(play, 640, [play.scenes[0]])
  assert.deepEqual(
    part.nodes.map((n) => [
      n.label,
      n.weight,
      !!n.off,
      n.x === g.nodes.find((m) => m.id === n.id).x,
    ]),
    [
      ['周伯', 1, false, true],
      ['阿潮', 1, false, true],
      ['林婶', 0, true, true],
      ['阿潮把箱子藏进船舱', 2, false, true],
      ['林婶的儿子欠了债', 0, true, true],
      ['还没想好的事', 0, true, true],
    ]
  )
  assert.deepEqual(
    part.edges.map((e) => [e.from, e.to, e.kind]),
    [
      ['c1', 'c2', 'together'],
      ['c2', 'e1', 'witness'],
      ['c1', 'e1', 'witness'],
    ]
  )

  // 三种排法：剧本次序、故事时间（没排就是剧本次序）、梦的次序（没排先两头交错）
  const ids = (order) => sceneOrder(play, order).map((s) => s.id)
  assert.deepEqual(
    [ids('cut'), ids('story'), ids('dream')],
    [
      ['s1', 's2', 's3'],
      ['s1', 's2', 's3'],
      ['s3', 's1', 's2'],
    ]
  )
  assert.deepEqual(dreamPreset(play, 'reverse'), ['s3', 's2', 's1'])
  assert.deepEqual([...dreamPreset(play, 'shuffle')].sort(), ['s1', 's2', 's3'])
  // 这一段里发生了什么：第 2 场没有新的事，可林婶是在这一场听说的
  assert.deepEqual(
    happened(play, sceneOrder(play, 'cut').slice(0, 2)).map((h) => [
      h.n,
      h.events.map((e) => e.id),
      h.told.map((t) => [t.character, t.event.id]),
    ]),
    [
      [1, ['e1'], []],
      [
        2,
        [],
        [
          ['c3', 'e1'],
          ['c2', 'e2'],
        ],
      ],
    ]
  )
  // 剧本其实是倒叙：第 3 场在故事里最早。周伯进第 1 场时已经知道第 3 场里知道的事，
  // 进第 3 场时什么都还不知道；「事前就知道」也照故事时间算
  assert.equal(moveScene(play, 'story', 's3', -1), true)
  assert.equal(moveScene(play, 'story', 's3', -1), true)
  assert.equal(moveScene(play, 'story', 's3', -1), false)
  assert.deepEqual(play.chronology, ['s3', 's1', 's2'])
  play.events.push({
    id: 'e4',
    text: '码头要拆',
    scene: 's3',
    learns: [{ character: 'c1', scene: 's3' }],
  })
  assert.deepEqual(
    [knownEvents(play, 0, 'c1'), knownEvents(play, 2, 'c1')].map((list) => list.map((e) => e.id)),
    [['e4'], []]
  )
  assert.ok(!threadProblems(play).some((p) => p.includes('才发生')))
  play.events.pop()
  delete play.chronology
  play.dream = ['s3', 's2', 's1']

  // 删了场次和人物：指着它们的地方跟着清掉，事本身留着
  play.scenes.pop()
  play.characters.splice(2, 1)
  assert.equal(pruneEvents(play), true)
  assert.deepEqual(play.events[0].learns, [
    { character: 'c2', scene: 's1' },
    { character: 'c1', scene: 's1' },
  ])
  assert.deepEqual(play.events[1], {
    id: 'e2',
    text: '林婶的儿子欠了债',
    learns: [{ character: 'c2', scene: 's2' }],
  })
  assert.equal(pruneEvents(play), false)
})
