import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFountain, toFountain } from '../src/screenplay/fountain.ts'

const ZH = `标题：茶馆今晚
梗概：一纸合同摆上了桌。

内景 沈家茶馆 夜

= 周启明带着合同上门。

打烊前，灯只留了一盏。

沈青：合同摆这儿了，我一个字还没看到。
沈岩（赔笑）：姐，坐下说。

第 2 场 外景 · 后巷 · 清晨

沈岩一个人蹲在墙根。
`

const EN = `Title: Tonight at the Teahouse

INT. TEAHOUSE - NIGHT

= The contract lands on the table.

[[导演：冷一点]]

One lamp is left on.

QING
(without looking up)
I haven't read a word of it.
Not one.

YAN (O.S.)
Sit down, sis.

[[check the debt figure]]

CUT TO:

EXT. BACK ALLEY - DAWN

!INT. is not a heading here.

> 淡出
`

test('a script survives Fountain out and back with every element, in Chinese and in English', () => {
  for (const source of [ZH, EN]) {
    const first = parseFountain(source, 'sp-test')
    const again = parseFountain(toFountain(first), 'sp-test')
    assert.deepEqual(again, first)
  }
  const zh = parseFountain(ZH, 'sp-test')
  assert.equal(zh.title, '茶馆今晚')
  assert.deepEqual(
    zh.scenes.map((s) => [s.setting, zh.locations.find((l) => l.id === s.location)?.name, s.time]),
    [
      ['int', '沈家茶馆', '夜'],
      ['ext', '后巷', '清晨'],
    ]
  )
  assert.deepEqual(
    zh.scenes[0].elements.map((e) => e.kind),
    ['action', 'character', 'dialogue', 'character', 'parenthetical', 'dialogue']
  )
  assert.deepEqual(zh.scenes[0].present, ['c1', 'c2'])
  const en = parseFountain(EN, 'sp-test')
  assert.equal(en.scenes[0].direction, '冷一点')
  assert.deepEqual(
    en.scenes[0].elements.map((e) => e.kind),
    [
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'character',
      'dialogue',
      'note',
      'transition',
    ]
  )
  assert.equal(en.scenes[0].elements[3].text, "I haven't read a word of it.\nNot one.")
  assert.deepEqual(
    en.characters.map((c) => c.name),
    ['QING', 'YAN']
  )
  assert.deepEqual(en.scenes[1].elements, [
    { kind: 'action', text: 'INT. is not a heading here.' },
    { kind: 'transition', text: '淡出' },
  ])
})
