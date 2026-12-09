// 片场的音乐：排戏时不抢戏，交给天气和时段；收的时候响一下公告的短提示。
import type { GameModeMusic } from '.'

export const screenplayMusic: GameModeMusic<'screenplay'> = {
  order: [],
  quietDeaths: true,
  cell() {
    return null
  },
  sting(view, before) {
    return view.ended && !before.ended ? 'tide-announce' : null
  },
}
