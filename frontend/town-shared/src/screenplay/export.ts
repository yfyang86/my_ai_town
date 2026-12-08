// 剧本往外交的两种样子：Final Draft 的 .fdx（别的剧本软件读得了的 XML），和一页可以打印成 PDF 的
// 排好版的网页。两种都只带正文——场景头、动作、人物、括注、对白、转场；各人的设定、给演员的话、
// 另外几种说法和批注留在编剧室文件里。Fountain 进出在 fountain.ts。
import {
  headingText,
  locationName,
  type ScreenElement,
  type ScreenScene,
  type ScreenSetting,
  type Screenplay,
} from './types.ts'

const SETTING_EN: Record<ScreenSetting, string> = {
  int: 'INT.',
  ext: 'EXT.',
  int_ext: 'INT./EXT.',
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Final Draft 里段落的种类名 */
const FDX_TYPE: Partial<Record<ScreenElement['kind'], string>> = {
  action: 'Action',
  character: 'Character',
  parenthetical: 'Parenthetical',
  dialogue: 'Dialogue',
  transition: 'Transition',
}

/** 场景头：Final Draft 那边照 INT./EXT. 地点 - 时间 认 */
const fdxHeading = (play: Screenplay, scene: ScreenScene) =>
  [SETTING_EN[scene.setting], [locationName(play, scene), scene.time].filter(Boolean).join(' - ')]
    .join(' ')
    .trim()

/** 写出去的正文段落：批注不带；没有人物行的对白和括注当动作写，别丢 */
function scriptElements(scene: ScreenScene): { type: string; text: string }[] {
  const out: { type: string; text: string }[] = []
  let speaker = false
  for (const e of scene.elements ?? []) {
    const text = e.text.trim()
    const type = FDX_TYPE[e.kind]
    if (!type || !text) continue
    if (e.kind === 'character') speaker = true
    else if (e.kind === 'action' || e.kind === 'transition') speaker = false
    const orphan = (e.kind === 'dialogue' || e.kind === 'parenthetical') && !speaker
    out.push({
      type: orphan ? 'Action' : type,
      text: e.kind === 'parenthetical' && !orphan ? `(${text})` : text,
    })
  }
  return out
}

/** 剧本 → Final Draft XML（.fdx） */
export function toFdx(play: Screenplay): string {
  const paragraph = (type: string, text: string) =>
    `    <Paragraph Type="${type}">\n      <Text>${escapeXml(text)}</Text>\n    </Paragraph>`
  const body: string[] = []
  for (const scene of play.scenes) {
    body.push(paragraph('Scene Heading', fdxHeading(play, scene)))
    for (const e of scriptElements(scene)) body.push(paragraph(e.type, e.text))
  }
  const title = [play.title, play.logline]
    .filter((t): t is string => !!t?.trim())
    .map(
      (t) =>
        `      <Paragraph Alignment="Center">\n        <Text>${escapeXml(t.trim())}</Text>\n      </Paragraph>`
    )
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="1">',
    '  <Content>',
    ...body,
    '  </Content>',
    '  <TitlePage>',
    '    <Content>',
    ...title,
    '    </Content>',
    '  </TitlePage>',
    '</FinalDraft>',
    '',
  ].join('\n')
}

const escapeHtml = (text: string) => escapeXml(text).replace(/\n/g, '<br>')

/** 打印用的版式：剧本纸的边距和缩进，一场戏尽量不从场景头后面断页 */
const PRINT_CSS = `
@page { size: A4; margin: 25mm 25mm 25mm 38mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff;
  font: 12pt/1.35 "Courier Prime", "Courier New", "Songti SC", "SimSun", "Noto Serif CJK SC", serif; }
main { max-width: 150mm; margin: 0 auto; padding: 12mm 0; }
.title { min-height: 230mm; display: flex; flex-direction: column; justify-content: center;
  text-align: center; page-break-after: always; }
.title h1 { font-size: 18pt; margin: 0 0 8mm; }
.title p { margin: 0; }
p { margin: 0 0 1em; white-space: pre-wrap; }
.heading { font-weight: bold; margin-top: 2em; page-break-after: avoid; }
.character { margin: 1em 0 0 37%; page-break-after: avoid; }
.parenthetical { margin: 0 20% 0 28%; page-break-after: avoid; }
.dialogue { margin: 0 14% 1em 18%; }
.transition { text-align: right; }
@media screen { body { background: #e9e9e4; } main { background: #fff; padding: 20mm; margin: 10mm auto;
  box-shadow: 0 1px 6px rgba(0,0,0,.2); max-width: 190mm; } }
`

/** 剧本 → 一页排好版的网页：打开后用浏览器的打印存成 PDF */
export function toPrintHtml(play: Screenplay): string {
  const rows: string[] = []
  play.scenes.forEach((scene, i) => {
    rows.push(`<p class="heading">${i + 1}　${escapeHtml(headingText(play, scene))}</p>`)
    for (const e of scriptElements(scene))
      rows.push(`<p class="${e.type.toLowerCase()}">${escapeHtml(e.text)}</p>`)
  })
  const logline = play.logline?.trim() ? `<p>${escapeHtml(play.logline.trim())}</p>` : ''
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${escapeHtml(play.title)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<main>
<section class="title"><h1>${escapeHtml(play.title)}</h1>${logline}</section>
${rows.join('\n')}
</main>
</body>
</html>
`
}
