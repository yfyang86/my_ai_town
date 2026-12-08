import test from 'node:test'
import assert from 'node:assert/strict'
import { stagePlan, stageProblem } from '../src/screenplay/stage.ts'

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
})
