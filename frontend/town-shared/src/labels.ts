// 协议枚举的展示文案。线上传枚举值，中文只在这里；任何页面都不拿中文做分支条件。
import type {
  AgentState,
  EvidenceSource,
  GoalStatus,
  InteractionStatus,
  MemoryKind,
  MemoryStatus,
  NoteStatus,
  PauseKind,
  RequestKind,
  RequestStatus,
  TemplateStatus,
} from './protocol'
import { $t } from './i18n.ts'

export const agentStateLabels: Record<AgentState, string> = {
  dead: $t('已死亡'),
  fault: $t('故障暂停'),
  budget: $t('额度用尽'),
  stale: $t('回复过时'),
  rescue: $t('需要救助'),
  chatting: $t('交谈中'),
  interacting: $t('互动中'),
  reflecting: $t('整理记忆'),
  thinking: $t('思考中'),
  acting: $t('行动中'),
  waiting: $t('等待中'),
  undecided: $t('待决定'),
  manual: $t('附身中'),
  unconfigured: $t('待设置'),
  no_model: $t('等模型'),
}

export const pauseKindLabels: Record<PauseKind, string> = {
  fault: $t('故障暂停'),
  budget: $t('额度用尽'),
  stale: $t('回复过时'),
  no_model: $t('等模型'),
}

export const requestKindLabels: Record<RequestKind, string> = {
  life: $t('生活决策'),
  reflection: $t('记忆整理'),
  chat: $t('交谈发言'),
}

export const requestStatusLabels: Record<RequestStatus, string> = {
  in_flight: $t('进行中'),
  adopted: $t('采纳'),
  format_retry: $t('格式重发'),
  outdated: $t('过时退回'),
  failed: $t('失败'),
  dropped: $t('重启丢弃'),
  controlled: $t('受控操作取消'),
}

export const templateStatusLabels: Record<TemplateStatus, string> = {
  available: $t('可以请'),
  joined: $t('已住在镇上'),
  archived: $t('已收起'),
}

export const goalStatusLabels: Record<GoalStatus, string> = {
  active: $t('进行中'),
  paused: $t('已暂停'),
  completed: $t('已完成'),
  abandoned: $t('已放弃'),
  failed: $t('失败'),
}

export const noteStatusLabels: Record<NoteStatus, string> = {
  candidate: $t('暂时的判断'),
  supported: $t('有多次经历支持'),
  rejected: $t('已被新证据否定'),
}

export const memoryKindLabels: Record<MemoryKind, string> = {
  episode: $t('经历'),
  recognition: $t('认识'),
  experience: $t('经验'),
  insight: $t('梦里想明白的'),
}

export const memorySourceLabels: Record<EvidenceSource, string> = {
  observed: $t('亲眼看到'),
  reported: $t('听别人说的'),
  inferred: $t('自己推测的'),
}

export const memoryStatusLabels: Record<MemoryStatus, string> = {
  active: $t('记着'),
  candidate: $t('还没确定'),
  superseded: $t('后来改了看法'),
}

export const interactionStatusLabels: Record<InteractionStatus, string> = {
  offered: $t('等待回应'),
  running: $t('进行中'),
  succeeded: $t('完成'),
  declined: $t('已拒绝'),
  cancelled: $t('已取消'),
  expired: $t('已过期'),
  interrupted: $t('已中断'),
}
