// 在页面里重放编剧室的一条排演：game.html?map=studio-stage&replay=1&take=<剧本编号>/<排演编号>。
// 录像（那个临时世界发给页面的广播）从管理服务取来，照真实时间放一遍——不开世界、不调模型；
// 画面还是重演模式那一套（boot.ts），这里只多一条放映条：放/停、从头、快慢、放到哪了。
import { button, el } from 'town-shared/dom'
import { api } from '../launcher/api'
import { startReplay, type ReplayInput } from './boot'
import { $t } from 'town-shared/i18n'

interface Recording {
  header: { started_at: number; ended_at?: number | null }
  map: ReplayInput['map']
  segments: string[]
}

const SPEEDS = [1, 2, 4]
/** 镜头取多宽的一块地（米）：一场戏的人站得下，脸也看得清 */
const STAGE_METRES = 60
const clockText = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export async function playTake(id: string, take: string) {
  const [play, takeId] = take.split('/')
  const starting = startReplay(id)
  const recording = await api<Recording>(`/screenplays/${play}/takes/${takeId}/recording`)
  // 每行的 t 是离这一卷开头的毫秒：第一行在哪就从哪放
  const first = recording.segments[0]?.split('\n', 1)[0]
  const start = first ? ((JSON.parse(first) as { t?: number }).t ?? 0) : 0
  const length = Math.max(1000, (recording.header.ended_at ?? 0) - recording.header.started_at)
  window.__replay!.provide({
    name: $t('排演重放'),
    map: recording.map,
    segments: recording.segments,
    start,
  })
  await starting
  // 机位的宽度按地图单位算：一米合多少单位写在地图里（和拍摄工具同一个换算）
  const metre = recording.map.spatial?.svg_units_per_metre ?? 12
  const director = window.director!
  director.ui({ clean: true })
  // 镜头对着戏：录像开头人还没进场，等第一个人画出来了就跟住他
  let aimed = false
  const aim = () => {
    const lead = director.residents()[0]
    if (!lead || !director.position(lead.id)) return
    director.camera({ follow: lead.id, width: STAGE_METRES * metre })
    aimed = true
  }

  let playing = true
  let speed = 0
  let last = performance.now()
  const bar = el('div', '', 'take-replay-bar')
  const toggle = button($t('停'), () => {
    playing = !playing
    toggle.textContent = playing ? $t('停') : $t('放')
  })
  const again = button($t('从头'), () => {
    aimed = false
    director.seek(start)
    playing = true
    toggle.textContent = $t('停')
  })
  const pace = button('×1', () => {
    speed = (speed + 1) % SPEEDS.length
    pace.textContent = `×${SPEEDS[speed]}`
  })
  const at = el('span', '')
  bar.append(toggle, again, pace, at)
  document.body.append(bar)
  const frame = (now: number) => {
    // 画得慢的机器上一帧隔得久：照实际过去的时间放，只防切走标签页回来时一下子跳完
    const passed = Math.min(1000, now - last)
    last = now
    if (!aimed) aim()
    if (playing) {
      if (director.time() - start >= length) {
        playing = false
        toggle.textContent = $t('放')
      } else director.play(passed * SPEEDS[speed])
    }
    at.textContent = `${clockText(director.time() - start)} / ${clockText(length)}`
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
