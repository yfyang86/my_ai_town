import type { SettingsPage } from '../settingsCenter'
import { el } from '../dom'
import { isTouch } from '../platform'
import { settingRow, switchControl } from './controls'
import type { MusicControls } from '../audio/music'
import { musicVolumeControl } from '../audio/player'
import { $t } from '../i18n.ts'

// 声音与按键：音乐/音效开关和菜单里的两个开关是同一个状态（走同一份 localStorage），
// HD-2D 按键说明是静态内容，不需要保存；触屏上换成手势和屏幕按钮的说明。

type Keys = [keys: string, action: string][]

const KEYS_2D: [string, Keys][] = [
  [
    $t('看小镇时'),
    [
      [$t('<kbd>空格</kbd>'), $t('暂停 / 继续')],
      [$t('左键拖动 · 滚轮'), $t('移动地图 · 缩放')],
      [$t('右键拖动'), $t('调整俯角')],
      [$t('点村民 · 再点一次'), $t('脚下出现说话、跟随等按钮 · 打开角色卡')],
      [
        $t('点左上角的头像 · <kbd>1</kbd>–<kbd>9</kbd>'),
        $t('镜头过去，打开他的角色卡；悬停头像看近况'),
      ],
      [$t('点空地'), $t('取消选中')],
    ],
  ],
  [
    $t('操控化身时'),
    [
      [$t('点地面 · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>'), $t('走路')],
      ['<kbd>E</kbd> · <kbd>Tab</kbd>', $t('和提示的对象互动 · 换一个对象')],
      ['<kbd>B</kbd> · <kbd>Esc</kbd>', $t('背包 · 收起面板')],
      ['<kbd>F</kbd>', $t('对身边的人施展神力（先点左上角的「世界观」，在规则里打开化身神力）')],
    ],
  ],
]

/** 触屏上的操作说明：没有键盘和鼠标右键 */
const TOUCH_2D: [string, Keys][] = [
  [
    $t('看小镇时'),
    [
      [$t('点左上角的 ▶'), $t('开始 / 暂停')],
      [$t('单指拖动 · 两指缩放'), $t('移动地图 · 缩放')],
      [$t('两指一起上下拖'), $t('调整俯角')],
      [$t('点村民 · 点「资料」'), $t('脚下出现说话、跟随等按钮 · 打开角色卡；左右滑卡片换人')],
      [$t('点左上角的头像'), $t('镜头过去，打开他的角色卡')],
      [$t('点空地'), $t('取消选中')],
    ],
  ],
  [
    $t('操控化身时'),
    [
      [$t('左下摇杆 · 点地面'), $t('走路')],
      [$t('右下主按钮 · 换目标'), $t('和提示的对象互动 · 换一个对象')],
      [$t('背包 · 返回键'), $t('背包 · 收起面板')],
      [
        $t('操作条上的「神力」'),
        $t('对身边的人施展神力（先点左上角的「世界观」，在规则里打开化身神力）'),
      ],
    ],
  ],
]

/** 一个声音开关：菜单里的开关与这一页改的是同一个状态 */
interface SoundSwitch {
  enabled(): boolean
  toggle(): void
}

export function createSoundPage(
  game: boolean,
  audio: { music: MusicControls; story: SoundSwitch; effects: SoundSwitch }
): SettingsPage {
  const page = el('section', '', 'spage')
  page.append(el('h2', $t('声音与按键')))
  const rows = el('div', '', 'set-rows')
  const toggles = (
    [
      [audio.music, $t('音乐'), $t('自动配乐随小镇、天气和剧情变化；在音乐播放器中也可手选曲目')],
      [
        audio.story,
        $t('剧情音乐'),
        $t('有人去世、遇害、健康危重、缺吃少喝时换上相应的曲子；关掉后不因这些换曲'),
      ],
      [audio.effects, $t('音效'), $t('脚步声、下雨与环境氛围声')],
    ] as const
  ).map(([sound, label, description]) => {
    const control = switchControl(label, () => {
      sound.toggle()
      sync()
    })
    if (sound === audio.music) control.el.setAttribute('data-music-control', '')
    rows.append(settingRow(label, description, control.el))
    return { control, on: sound.enabled }
  })
  const volume = musicVolumeControl(audio.music)
  rows.append(settingRow($t('音乐音量'), $t('即时生效，记住这台设备的音量；0% 为静音'), volume.el))
  page.append(rows)
  const keys = isTouch() ? TOUCH_2D : KEYS_2D
  for (const [caption, list] of keys) {
    page.append(el('h3', caption, 'section-caption'))
    const grid = el('div', '', 'set-keys')
    grid.innerHTML = list.map(([k, action]) => `<span>${k}</span><span>${action}</span>`).join('')
    page.append(grid)
  }
  const sync = () => {
    for (const toggle of toggles) toggle.control.set(toggle.on())
    volume.sync(audio.music.state().volume)
  }
  const unsubscribe = audio.music.subscribe(sync)
  window.addEventListener('pagehide', unsubscribe, { once: true })
  return {
    id: 'sound',
    group: 'game',
    navLabel: $t('声音与按键'),
    title: $t('声音与按键'),
    el: page,
    isDirty: () => false,
    save: () => {},
    discard: () => {},
    onShow: sync,
  }
}
