// 界面的语言：中文是原文，英文是照原文查的译文。代码里要给人看的字用 $t 包起来——
// $t('留一稿')，或者带变量的 $t`第 ${n} 场`（查的时候变量的位置写成 {0}、{1}：'第 {0} 场' → 'Scene {0}'）。
// 中文界面原样返回；英文界面查 i18n/en/ 里的表，查不到的先显示中文原文（没译完的页面还能用）。
// 语言在页面载入时定一次（记在这台设备上；没选过就看浏览器的语言），换语言就重新载入，
// 所以写在模块顶上的常量也是对的。不在浏览器里（测试）一律是中文。
// 只管界面上的字：剧本的内容、模型说的话、服务端回的字不归这里。
import en from './i18n/en.ts'

export type Lang = 'zh' | 'en'
export const LANGS: [Lang, string][] = [
  ['zh', '中文'],
  ['en', 'English'],
]
const KEY = 'town.lang'

function detect(): Lang {
  if (typeof document === 'undefined') return 'zh'
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch {
    // 存不了就看浏览器的
  }
  return /^zh\b/i.test(navigator.language || 'zh') ? 'zh' : 'en'
}

export const lang: Lang = detect()
if (typeof document !== 'undefined') document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'

/** 日期、数字照这个地方的习惯写 */
export const locale = lang === 'zh' ? 'zh-CN' : 'en-US'

const table: Record<string, string> = lang === 'en' ? en : {}
/** 英文界面上查不到译文的原文（开发时在控制台看 `__missingTranslations`） */
const missing = new Set<string>()
if (typeof window !== 'undefined')
  (window as unknown as { __missingTranslations: Set<string> }).__missingTranslations = missing

function look(key: string): string {
  if (lang === 'zh') return key
  const found = table[key]
  if (found !== undefined) return found
  if (/[　-〿一-鿿＀-￯]/.test(key)) missing.add(key)
  return key
}

export function $t(text: string): string
export function $t(parts: TemplateStringsArray, ...values: unknown[]): string
export function $t(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === 'string') return look(text)
  const key = text.reduce((all, part, i) => all + (i ? `{${i - 1}}` : '') + part, '')
  return look(key).replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)] ?? ''))
}

/** 页面文件（.html）里写死的字：载入时照表换一遍。脚本画出来的不归这里，它们自己用 $t */
function translatePage() {
  document.title = look(document.title)
  translateTree(document.body)
}

/** 一段写死的页面骨架（innerHTML 放进去的模板）照表换一遍；中文界面什么都不做 */
export function translateTree(root: Element | DocumentFragment) {
  if (lang === 'zh') return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    const core = text.trim()
    if (core) node.nodeValue = text.replace(core, look(core.replace(/\s+/g, ' ')))
  }
  for (const name of ['title', 'aria-label', 'placeholder', 'alt', 'data-hint'])
    for (const node of root.querySelectorAll(`[${name}]`))
      node.setAttribute(name, look(node.getAttribute(name) ?? ''))
}
if (lang !== 'zh' && typeof document !== 'undefined') translatePage()

/** 换语言：记下来，重新载入这一页 */
export function setLang(next: Lang) {
  if (next === lang) return
  try {
    localStorage.setItem(KEY, next)
  } catch {
    return
  }
  location.reload()
}

/** 换语言的下拉框，各页放在自己的角上 */
export function langSwitch(): HTMLSelectElement {
  const pick = document.createElement('select')
  pick.className = 'lang-switch'
  pick.title = 'Language / 语言'
  for (const [id, name] of LANGS) {
    const option = document.createElement('option')
    option.value = id
    option.textContent = name
    pick.append(option)
  }
  pick.value = lang
  pick.onchange = () => setLang(pick.value as Lang)
  return pick
}
