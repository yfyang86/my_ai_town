import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { $t } from '../src/i18n.ts'
import en from '../src/i18n/en.ts'

const frontend = join(import.meta.dirname, '../..')
const ts = createRequire(join(frontend, 'town-2d/package.json'))('typescript')

/** 代码里用 $t 包着的原文（带变量的写成 {0}、{1}） */
function wrapped(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const keys = []
  const visit = (node) => {
    const named = (n) => n.expression?.getText() === '$t' || n.tag?.getText() === '$t'
    if (ts.isCallExpression(node) && named(node) && ts.isStringLiteralLike(node.arguments[0]))
      keys.push(node.arguments[0].text)
    if (ts.isTaggedTemplateExpression(node) && named(node)) {
      const t = node.template
      keys.push(
        ts.isNoSubstitutionTemplateLiteral(t)
          ? t.text
          : t.head.text + t.templateSpans.map((s, i) => `{${i}}` + s.literal.text).join('')
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return keys
}

const sources = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.ts') && !f.parentPath.includes('i18n'))
    .map((f) => join(f.parentPath, f.name))

test('every string the interface wraps has an English line with the same blanks', () => {
  const blanks = (text) => [...new Set(text.match(/\{\d+\}/g))].sort().join()
  const problems = []
  for (const file of [
    ...sources(join(frontend, 'town-shared/src')),
    ...sources(join(frontend, 'town-2d/src')),
  ])
    for (const key of wrapped(file)) {
      if (!/[　-〿一-鿿＀-￯]/.test(key)) continue
      if (en[key] === undefined) problems.push(`no English for ${JSON.stringify(key)} (${file})`)
      else if (blanks(en[key]) !== blanks(key))
        problems.push(`blanks differ in ${JSON.stringify(key)}`)
    }
  assert.deepEqual(problems, [])
  // 不在浏览器里一律是中文：原文原样出来，变量填进去
  const n = 3
  assert.equal($t`第 ${n} 场`, '第 3 场')
  assert.equal($t('留一稿'), '留一稿')
})
