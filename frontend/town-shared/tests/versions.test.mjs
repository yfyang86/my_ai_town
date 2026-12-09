import test from 'node:test'
import assert from 'node:assert/strict'
import { versionDiff } from '../src/screenplay/versions.ts'

test("the difference between a kept version and the script now is told in the writer's words", () => {
  const then = {
    version: 1,
    id: 'p',
    title: '夜班',
    characters: [{ id: 'c1', name: '周伯' }],
    locations: [],
    scenes: [
      { id: 's1', setting: 'int', status: 'outline', synopsis: '发现箱子。', present: ['c1'] },
      { id: 's2', setting: 'ext', status: 'outline', synopsis: '林婶来了。' },
      { id: 's3', setting: 'ext', status: 'outline' },
    ],
    updated_at: 1,
  }
  assert.deepEqual(versionDiff(then, structuredClone(then)), [])
  const now = structuredClone(then)
  now.updated_at = 9
  now.scenes = [now.scenes[1], now.scenes[0], { id: 's4', setting: 'int', status: 'outline' }]
  now.scenes[0].line = '货'
  now.scenes[1].synopsis = '周伯摸到一只箱子。'
  now.scenes[1].elements = [{ kind: 'action', text: '舱底很暗。' }]
  now.characters.push({ id: 'c2', name: '阿潮' })
  now.events = [{ id: 'e1', text: '箱子藏进船舱' }]
  now.chronology = ['s1', 's2']
  assert.deepEqual(versionDiff(then, now), [
    '多了 1 场',
    '少了 1 场',
    '场次的先后变了',
    '1 场的梗概改了',
    '1 场的正文改了',
    '1 场的故事线标得不一样',
    '多了 1 个人物',
    '关键的事从 0 件变成 1 件，或者谁知道的改了',
    '故事时间或梦的次序改了',
  ])
})
