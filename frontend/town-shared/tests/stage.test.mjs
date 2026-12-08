import test from 'node:test'
import assert from 'node:assert/strict'
import { stageDiff, stagePlan, stageProblem, stageScene } from '../src/screenplay/stage.ts'

test('a scene becomes a setup plan that carries only what each character brings in', () => {
  const play = {
    version: 1,
    id: 'p1',
    title: '借刀',
    premise: '镇上只有一把好刀。',
    direction: '少说废话',
    characters: [
      { id: 'c1', name: '阿塔', drives: '还债', direction: '别先服软' },
      { id: 'c2', name: '老镇', template: 'builtin_tan' },
      { id: 'c3', name: '路人' },
    ],
    locations: [{ id: 'l1', name: '客栈大堂', place: '客栈' }],
    scenes: [
      {
        id: 's1',
        setting: 'int',
        location: 'l1',
        time: '夜',
        synopsis: '阿塔来借刀。',
        present: ['c1', 'c2', 'gone'],
        given: [{ character: 'c1', wants: '借到刀', hides: '拿去还债', direction: '压着火' }],
        direction: '压着火气说话',
        status: 'drafted',
      },
      { id: 's2', setting: 'ext', present: ['c3'], status: 'outline' },
    ],
  }
  const model = { provider: 'p', model: 'm' }
  const plan = stagePlan(play, play.scenes[0], { model, maxLines: 12 })
  assert.deepEqual(
    plan.steps.map((s) => s.kind),
    ['worldview', 'physiology', 'join', 'join', 'game_mode']
  )
  assert.deepEqual(plan.selection.models, [model, model])
  const joins = plan.steps.filter((s) => s.kind === 'join')
  assert.equal(joins[0].persona.name, '阿塔')
  assert.equal(joins[1].template_id, 'builtin_tan')
  const { scene } = plan.steps.at(-1).choice
  assert.equal(scene.place, '客栈')
  assert.equal(scene.max_lines, 12)
  assert.equal(scene.direction, '少说废话\n压着火气说话')
  assert.deepEqual(scene.cast, [
    { name: '阿塔', wants: '借到刀', hides: '拿去还债', direction: '别先服软\n压着火' },
    { name: '老镇' },
  ])
  assert.equal(stageProblem(play, play.scenes[0]), null)
  assert.match(stageProblem(play, play.scenes[1]), /两个以上/)

  // 写好的对白只算在场的人说的，括注并在话前面；没对白的戏不能排练
  play.scenes.unshift({
    id: 's0',
    setting: 'ext',
    synopsis: '阿塔被债主堵在门口。',
    present: ['c1'],
    status: 'drafted',
  })
  const scene1 = play.scenes[1]
  scene1.elements = [
    { kind: 'action', text: '灯只留了一盏。' },
    { kind: 'character', text: '阿塔' },
    { kind: 'parenthetical', text: '（压着嗓子）' },
    { kind: 'dialogue', text: '刀借我用一晚。' },
    { kind: 'character', text: '路人' },
    { kind: 'dialogue', text: '借过。' },
    { kind: 'character', text: '老镇 (V.O.)' },
    { kind: 'dialogue', text: '不借。' },
  ]
  const rehearsal = stageScene(play, scene1, { play: 'rehearse', note: '这回阿塔先服软' })
  assert.deepEqual(rehearsal.script, [
    { name: '阿塔', text: '（压着嗓子）刀借我用一晚。' },
    { name: '老镇', text: '不借。' },
  ])
  assert.equal(rehearsal.max_lines, undefined)
  assert.match(rehearsal.direction, /这一条的要求：这回阿塔先服软$/)
  assert.match(stageProblem(play, play.scenes[0], 'read') ?? '', /两个以上/)
  // 到这场戏为止知道的：前面他在场的戏的梗概；写作者改过就用改的
  assert.equal(rehearsal.cast[0].knows, '第 1 场（外景）：阿塔被债主堵在门口。')
  assert.equal(rehearsal.cast[1].knows, undefined)
  scene1.given[0].knows = '债主今晚还会来'
  scene1.given[0].knows_edited = true
  const edited = stageScene(play, scene1, { maxLines: 12 })
  assert.equal(edited.cast[0].knows, '债主今晚还会来')
  assert.deepEqual(stageDiff(edited, rehearsal), ['排法', '导演的要求', '阿塔知道的'])
  // 围读不带模型
  assert.deepEqual(stagePlan(play, scene1, { model, play: 'read' }).selection.models, [null, null])
})
