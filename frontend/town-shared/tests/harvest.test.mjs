import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addAlt,
  dialogueSlots,
  estimateTokens,
  takeElements,
  whatIfs,
  withinBudget,
} from '../src/screenplay/harvest.ts'

test('lines from a take go back into the script only in script shape', () => {
  // 排出来的话 → 段落：短括号是括注，长的是动作，下场是一行动作
  assert.deepEqual(
    takeElements([
      { name: '阿塔', text: '（压着火）刀借我一晚。' },
      { name: '老镇', text: '（把刀从案上拿起来，慢慢收进柜子里，上了锁）不借。' },
      { name: '阿塔', text: '走了。', exit: true },
    ]),
    [
      { kind: 'character', text: '阿塔' },
      { kind: 'parenthetical', text: '压着火' },
      { kind: 'dialogue', text: '刀借我一晚。' },
      { kind: 'action', text: '老镇把刀从案上拿起来，慢慢收进柜子里，上了锁。' },
      { kind: 'character', text: '老镇' },
      { kind: 'dialogue', text: '不借。' },
      { kind: 'action', text: '阿塔下。' },
    ]
  )
  // 另一种说法挂在写好的那句下面：不重复，不收和原句一样的
  const play = {
    version: 1,
    id: 'p',
    title: '借刀',
    characters: [
      { id: 'c1', name: '阿塔' },
      { id: 'c2', name: '老镇' },
    ],
    locations: [],
    scenes: [
      {
        id: 's1',
        setting: 'int',
        status: 'drafted',
        present: ['c1', 'c2'],
        elements: [
          { kind: 'action', text: '夜。' },
          { kind: 'character', text: '阿塔' },
          { kind: 'dialogue', text: '借刀。' },
          { kind: 'character', text: '路人' },
          { kind: 'dialogue', text: '不算。' },
        ],
      },
    ],
    updated_at: 0,
  }
  const scene = play.scenes[0]
  assert.deepEqual(dialogueSlots(play, scene), [{ index: 2, name: '阿塔', text: '借刀。' }])
  assert.equal(addAlt(scene, 2, '（低声）刀借我一晚。'), true)
  assert.equal(addAlt(scene, 2, '刀借我一晚。'), false)
  assert.equal(addAlt(scene, 2, '借刀。'), false)
  assert.deepEqual(scene.elements[2].alts, ['刀借我一晚。'])
})

test('what-ifs change only what the stage is given, and a batch stops at the budget', () => {
  const base = {
    title: '借刀',
    heading: '内景 · 客栈 · 夜',
    synopsis: '',
    direction: '少说废话',
    cast: [
      { name: '阿塔', wants: '借到刀', obstacle: '老镇不肯', hides: '拿去还债' },
      { name: '老镇', wants: '留着刀' },
    ],
  }
  const frozen = JSON.stringify(base)
  const tries = whatIfs(base)
  assert.deepEqual(
    tries.map((t) => t.id),
    ['first', 'harder', 'known', 'swap']
  )
  assert.equal(JSON.stringify(base), frozen)
  const by = Object.fromEntries(tries.map((t) => [t.id, t.scene]))
  assert.match(by.first.direction, /少说废话\n这一条的要求：这回老镇先开口/)
  assert.match(by.harder.cast[0].obstacle, /^老镇不肯——而且这回没有退路/)
  assert.equal(by.known.cast[1].knows, '你已经知道阿塔瞒着的事：拿去还债')
  assert.equal(by.swap.cast[0].hides, undefined)
  assert.equal(by.swap.cast[1].hides, '拿去还债')
  // 没人瞒着什么：没有后两种；排练不换谁先开口
  assert.deepEqual(
    whatIfs({ ...base, play: 'rehearse', cast: [{ name: '甲' }, { name: '乙' }] }),
    []
  )
  // 估算：即兴按上限，围读不花；预算是硬上限
  assert.equal(estimateTokens(base, 10), 50000)
  assert.equal(estimateTokens({ ...base, play: 'read' }, 10), 0)
  assert.equal(withinBudget([50000, 50000, 50000], 120000), 2)
  assert.equal(withinBudget([50000], 10000), 0)
})
