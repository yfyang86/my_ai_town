//! 片场：编剧室排一场戏。开局带进来这一场的数据（谁在场、各自要什么、导演怎么说），片场把在场的人
//! 放到一处、直接开一场交谈——戏就是这场交谈，谁说完轮到谁照交谈的规矩走（interactions/chat.rs），
//! 每个人轮到时另外看得到自己在这场戏里的处境（`chat_note`）。片场自己只管这几件事：
//! - 开拍时把人摆好；
//! - 看着什么时候该收：一圈没人接话、人走得只剩一个、说到句数上限、导演喊停、写好的台词走完；
//! - 三种排法：即兴（各人照处境自己说）、排练（照写好的台词的次序，每句归谁就把发言权交给谁，
//!   用自己的口气说那句的意思）、围读（片场把写好的台词原样念一遍，不问模型）；
//! - 导演在排的过程中说的话（给所有人或某一个人）和点名（让谁现在说）。
//!
//! 一场戏不由哪个角色宣布结束；收了以后在场的人不再做别的。
use super::Rules;
use crate::activity::Activity;
use crate::error::{KernelError, Result};
use crate::World;
use protocol::{
    ActionDraft, At, ChatEntryKind, EventInfo, FactKind, GameModeAction, GameModeContext,
    GameModeView, InteractionStatus, Locus, ScreenplayContext, ScreenplayView, StageEnding,
    StageNote, StagePart, StagePlay, StageScene, STAGE_CAST_MAX, STAGE_LINES, STAGE_LINES_MAX,
    STAGE_NOTES_MAX, STAGE_SCRIPT_MAX,
};
use serde::{Deserialize, Serialize};

/// 隔多久看一眼该不该收（分钟）
const WATCH_MINUTES: f64 = 0.25;
/// 围读时一句和下一句之间隔多久（分钟）
const READ_MINUTES: f64 = 0.5;
/// 一栏文字最多多少字
const TEXT_MAX: usize = 2000;
/// 排练时轮到的人这么多次没开口，片场就替他把写好的那句念出来（等得越久越费时间和调用）
const REHEARSE_PASSES: u32 = 1;
/// 给一个人看的导演的话：只带最近这么多条
const NOTES_SHOWN: usize = 3;
/// 没带「怎么演」时用的那一段
pub(super) const CRAFT: &str =
    "怎么演：这是戏，不是日常闲聊。轮到你时用 say 说角色此刻会说的一句话（一两句，口语；\
要带动作就写在括号里），对着谁说就填 to；这一刻角色不会开口就 listen，让别人先说；\
角色要下场时用 leave，带一句下场的话。为你要的东西去争，别急着把话说尽，也别替别人说话；\
不提议别的活动，不提这是在演戏。\
调用之前先写一行「心里：……」，是角色这一刻没说出口的念头（别人听不见，不要照抄台词）。";

fn bad(text: impl Into<String>) -> KernelError {
    KernelError::action(text)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Screenplay {
    seed: u32,
    scene: StageScene,
    /// 在场角色的村民编号，和 scene.cast 一一对应
    cast: Vec<String>,
    /// 在哪个处所演
    place: String,
    /// 这场戏对应的交谈；开拍（第一次结算）时才有
    #[serde(default, skip_serializing_if = "Option::is_none")]
    chat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ended: Option<StageEnding>,
    /// 写好的台词各归谁（村民编号），和 scene.script 一一对应；即兴时是空的
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    cues: Vec<String>,
    /// 排练：同一句已经把发言权交回去几次了（句序，次数）
    #[serde(default)]
    stalled: (u32, u32),
    /// 围读：下一句什么时候念
    #[serde(default)]
    read_at: f64,
    /// 导演说过的话
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    notes: Vec<StageNote>,
}

impl Screenplay {
    pub(super) fn open(world: &World, seed: u32, scene: &StageScene) -> Result<Self> {
        if !(2..=STAGE_CAST_MAX).contains(&scene.cast.len()) {
            return Err(bad(format!(
                "一场戏要 2 到 {STAGE_CAST_MAX} 个在场的角色，这一场有 {} 个",
                scene.cast.len()
            )));
        }
        if scene
            .max_lines
            .is_some_and(|n| n == 0 || n > STAGE_LINES_MAX)
        {
            return Err(bad(format!("句数上限须在 1 到 {STAGE_LINES_MAX} 之间")));
        }
        let long = |text: &str| text.chars().count() > TEXT_MAX;
        let shared = [
            &scene.title,
            &scene.heading,
            &scene.synopsis,
            &scene.direction,
            &scene.craft,
        ];
        let own = |p: &StagePart| {
            [
                &p.wants,
                &p.obstacle,
                &p.hides,
                &p.enters,
                &p.direction,
                &p.knows,
            ]
            .into_iter()
            .any(|t| long(t))
        };
        if shared.into_iter().any(|t| long(t)) || scene.cast.iter().any(own) {
            return Err(bad(format!("这场戏有一栏超过了 {TEXT_MAX} 字")));
        }
        let mut cast = Vec::new();
        for part in &scene.cast {
            let name = part.name.trim();
            let id = world
                .actors
                .iter()
                .find(|(_, a)| {
                    !a.is_avatar() && a.present() && !a.needs.body.dead && a.name == name
                })
                .map(|(id, _)| id.clone())
                .ok_or_else(|| bad(format!("「{name}」不在镇上，这场戏开不了")))?;
            if cast.contains(&id) {
                return Err(bad(format!("「{name}」在这场戏里出现了两次")));
            }
            cast.push(id);
        }
        let mut cues = Vec::new();
        if scene.play != StagePlay::Improv {
            if scene.script.is_empty() || scene.script.len() > STAGE_SCRIPT_MAX {
                return Err(bad(format!(
                    "排练和围读要先有写好的对白（最多 {STAGE_SCRIPT_MAX} 句）"
                )));
            }
            let max = crate::interactions::MESSAGE_MAX_CHARS;
            for line in &scene.script {
                let name = line.name.trim();
                let at = scene
                    .cast
                    .iter()
                    .position(|p| p.name.trim() == name)
                    .ok_or_else(|| bad(format!("对白里的「{name}」不在这场戏里")))?;
                if line.text.trim().is_empty() || line.text.chars().count() > max {
                    return Err(bad(format!("「{name}」有一句对白是空的或超过了 {max} 字")));
                }
                cues.push(cast[at].clone());
            }
        }
        let stageable = |locale: &str| world.topo.default_station.contains_key(locale);
        let wanted = scene
            .place
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty());
        let place = wanted
            .and_then(|key| {
                world
                    .topo
                    .locales
                    .values()
                    .find(|l| l.id == key && stageable(&l.id))
                    .or_else(|| {
                        world
                            .topo
                            .locales
                            .values()
                            .find(|l| l.name.contains(key) && stageable(&l.id))
                    })
                    .map(|l| l.id.clone())
            })
            .or_else(|| {
                cast.iter()
                    .map(|id| world.actors[id].locus.locale.clone())
                    .find(|l| stageable(l))
            })
            .ok_or_else(|| bad("找不到能站人的地方来演这场戏"))?;
        Ok(Self {
            seed,
            scene: scene.clone(),
            cast,
            place,
            chat: None,
            ended: None,
            cues,
            stalled: (0, 0),
            read_at: 0.0,
            notes: Vec::new(),
        })
    }

    fn max_lines(&self) -> u32 {
        match self.scene.play {
            StagePlay::Improv => self.scene.max_lines.unwrap_or(STAGE_LINES),
            _ => self.cues.len() as u32,
        }
    }

    fn part_of(&self, actor: &str) -> Option<&StagePart> {
        self.cast
            .iter()
            .position(|id| id == actor)
            .map(|i| &self.scene.cast[i])
    }

    fn lines(&self, world: &World) -> u32 {
        self.chat
            .as_deref()
            .and_then(|id| world.interactions.get(id))
            .and_then(|i| i.chat.as_ref())
            .map_or(0, |c| {
                c.entries
                    .iter()
                    .filter(|e| e.kind == ChatEntryKind::Speech)
                    .count() as u32
            })
    }

    fn say(&self, world: &mut World, text: String) {
        let now = world.minutes();
        for id in &self.cast {
            world.actor_mut(id).journal.fact(
                now,
                FactKind::Observation,
                text.clone(),
                vec![format!("screenplay:{}", self.seed)],
                None,
                None,
            );
        }
        world.log(EventInfo::default(), text);
    }

    /// 开拍：把在场的人放到演这场戏的地方，手上的事都放下，直接开一场交谈。
    fn stage(&mut self, world: &mut World) {
        let now = world.minutes();
        let station = world.topo.default_station[&self.place].clone();
        for id in &self.cast {
            world.interrupt_actions(id, "开拍了");
            let a = world.actor_mut(id);
            a.plan.clear();
            a.free_walk = None;
            a.actions.bump_revision();
            a.locus = Locus {
                locale: self.place.clone(),
                at: At::Station {
                    station: station.clone(),
                },
            };
            a.current = Activity::waiting(id, now, self.place.clone());
        }
        let chat = format!("stage-{}", self.seed);
        world
            .interactions
            .convene(&mut world.actors, now, &chat, &self.cast, &self.place);
        if self.scene.play == StagePlay::Read {
            world.interactions.hold(&mut world.actors, now, &chat);
            self.read_at = now;
        }
        self.chat = Some(chat);
        self.say(
            world,
            format!("【片场】开拍：{}", self.scene.heading.trim()),
        );
        self.watch(world);
    }

    fn end(&mut self, world: &mut World, ending: StageEnding) {
        let now = world.minutes();
        if let Some(chat) = &self.chat {
            let running = world
                .interactions
                .get(chat)
                .is_some_and(|i| i.status == InteractionStatus::Running);
            if running {
                world
                    .interactions
                    .end_chat(&mut world.actors, now, chat, "这场戏收了");
            }
        }
        self.ended = Some(ending);
        let how = match ending {
            StageEnding::Silence => "没人再接话",
            StageEnding::Exits => "人都下场了",
            StageEnding::Cap => "说到了句数上限",
            StageEnding::Cut => "导演喊停",
            StageEnding::Script => "写好的台词走完了",
        };
        self.say(world, format!("【片场】收：{how}"));
    }

    /// 下了场的人、收了戏之后的所有人不再自己过日子：片场只排这一场戏，
    /// 戏外的每一次决策都是白花的模型调用。
    fn bench(&self, world: &mut World) {
        let on_stage = match (&self.chat, self.ended) {
            (Some(chat), None) => world
                .interactions
                .get(chat)
                .and_then(|i| i.chat.as_ref())
                .map(|c| c.members.clone())
                .unwrap_or_default(),
            _ => Default::default(),
        };
        for id in &self.cast {
            if !on_stage.contains(id.as_str()) {
                world.actor_mut(id).actions.agent_controlled = false;
            }
        }
    }

    /// 看一眼：该收就收；排练时把发言权交给下一句的人，围读时到点念下一句。
    fn watch(&mut self, world: &mut World) {
        if self.ended.is_some() {
            return;
        }
        let Some(chat) = self.chat.clone() else {
            return;
        };
        let now = world.minutes();
        let Some(state) = world
            .interactions
            .get(&chat)
            .filter(|i| i.status == InteractionStatus::Running)
            .and_then(|i| i.chat.as_ref())
        else {
            return self.end(world, StageEnding::Exits);
        };
        let quiet = state.resume_at > now;
        let head = state.turn_queue.first().cloned();
        let members = state.members.clone();
        let done = self.lines(world);
        match self.scene.play {
            StagePlay::Improv => {
                if done >= self.max_lines() {
                    self.end(world, StageEnding::Cap);
                } else if quiet {
                    self.end(world, StageEnding::Silence);
                }
            }
            StagePlay::Rehearse => {
                let Some(next) = self.cues.get(done as usize).cloned() else {
                    return self.end(world, StageEnding::Script);
                };
                if !members.contains(&next) {
                    // 这句的人已经下场了：片场不替不在场的人说话，戏到这里收
                    return self.end(world, StageEnding::Exits);
                }
                if head.as_deref() == Some(next.as_str()) && !quiet {
                    return;
                }
                // 轮到过他又转走了：他没开口。几次之后照写好的念，戏接着往下走
                if self.stalled.0 != done {
                    self.stalled = (done, 0);
                }
                self.stalled.1 += 1;
                if self.stalled.1 > REHEARSE_PASSES {
                    let line = self.scene.script[done as usize].text.clone();
                    world
                        .interactions
                        .voice(&mut world.actors, now, &chat, &next, &line);
                    return self.watch(world);
                }
                world
                    .interactions
                    .give_floor(&mut world.actors, now, &chat, &next);
            }
            StagePlay::Read => {
                if now < self.read_at {
                    return;
                }
                let Some(next) = self.cues.get(done as usize).cloned() else {
                    return self.end(world, StageEnding::Script);
                };
                let line = self.scene.script[done as usize].text.clone();
                world
                    .interactions
                    .voice(&mut world.actors, now, &chat, &next, &line);
                self.read_at = now + READ_MINUTES;
            }
        }
    }

    fn actor_named(&self, key: &str) -> Option<&String> {
        let key = key.trim();
        self.cast
            .iter()
            .zip(&self.scene.cast)
            .find(|(id, part)| id.as_str() == key || part.name.trim() == key)
            .map(|(id, _)| id)
    }
}

impl Rules for Screenplay {
    const ID: &'static str = "screenplay";

    fn boundary(&self, _world: &World) -> f64 {
        if self.ended.is_some() {
            f64::INFINITY
        } else {
            WATCH_MINUTES
        }
    }

    fn advance(&mut self, world: &mut World) {
        if self.ended.is_some() {
            return;
        }
        if self.chat.is_none() {
            self.stage(world);
        } else {
            self.watch(world);
        }
        self.bench(world);
    }

    fn after_chat(&mut self, world: &mut World) {
        self.watch(world);
        self.bench(world);
    }

    fn view(&self, world: &World) -> GameModeView {
        let item = self
            .chat
            .as_deref()
            .and_then(|id| world.interactions.get(id));
        let now = world.minutes();
        GameModeView::Screenplay(ScreenplayView {
            title: self.scene.title.clone(),
            heading: self.scene.heading.clone(),
            place: world.topo.locale_name(&self.place),
            cast: self.cast.clone(),
            chat: self.chat.clone(),
            lines: self.lines(world),
            max_lines: self.max_lines(),
            turn: item
                .filter(|i| i.status == InteractionStatus::Running)
                .and_then(|i| i.chat.as_ref())
                .filter(|c| c.resume_at <= now)
                .and_then(|c| c.turn_queue.first().cloned()),
            ended: self.ended,
            play: self.scene.play,
            notes: self.notes.clone(),
        })
    }

    fn context(&self, _world: &World, actor: &str) -> Option<GameModeContext> {
        self.part_of(actor)?;
        Some(GameModeContext::Screenplay(ScreenplayContext {
            scene: self.scene.heading.clone(),
            state: if self.ended.is_some() {
                "这场戏收了。原地等着，不用再做什么，也不用再找人说话。".into()
            } else {
                "马上开拍。原地等着，轮到你时再开口。".into()
            },
        }))
    }

    fn chat_note(&self, world: &World, actor: &str) -> Option<String> {
        let part = self.part_of(actor)?;
        if self.ended.is_some() {
            return None;
        }
        let scene = &self.scene;
        let mut lines = vec![format!(
            "你在演《{}》里的一场戏：{}。在场的人都是戏里的角色。",
            scene.title.trim(),
            scene.heading.trim()
        )];
        let mut push = |label: &str, text: &str| {
            let text = text.trim();
            if !text.is_empty() {
                lines.push(format!("{label}：{text}"));
            }
        };
        push("这场戏的处境", &scene.synopsis);
        push("到这场戏为止你知道的", &part.knows);
        push("你进场时", &part.enters);
        push("这场戏里你要的", &part.wants);
        push("挡着你的", &part.obstacle);
        push(
            "你不想让人知道的（不要直接说出来，让它影响你怎么说话）",
            &part.hides,
        );
        push("导演对这场戏的要求", &scene.direction);
        push("导演单独对你说", &part.direction);
        let mine: Vec<&StageNote> = self
            .notes
            .iter()
            .filter(|n| n.to.as_deref().is_none_or(|to| to == actor))
            .collect();
        for note in mine.iter().skip(mine.len().saturating_sub(NOTES_SHOWN)) {
            push(
                if note.to.is_some() {
                    "导演刚才单独对你说（照着调整）"
                } else {
                    "导演刚才对大家说（照着调整）"
                },
                &note.text,
            );
        }
        if scene.play == StagePlay::Rehearse {
            let done = self.lines(world) as usize;
            if self.cues.get(done).is_some_and(|id| id == actor) {
                push(
                    "这是排练。剧本里你现在这一句写的是（照这句的意思说：可以换成你自己的口气，\
                     让它更像你、更有劲，但这句话要办的事不能变，也不要多说到下一句去）",
                    &scene.script[done].text,
                );
            }
        }
        lines.push(if scene.craft.trim().is_empty() {
            CRAFT.into()
        } else {
            scene.craft.trim().into()
        });
        Some(lines.join("\n"))
    }

    fn judge(&self, _world: &World, actor: &str, _draft: &ActionDraft) -> Result<()> {
        if self.part_of(actor).is_some() {
            return Err(bad("你在片场：戏里只说话，戏外原地等着，不做别的事"));
        }
        Ok(())
    }

    fn control(&mut self, world: &mut World, action: &GameModeAction) -> Result<String> {
        if self.ended.is_some() {
            return Err(bad("这场戏已经收了"));
        }
        let target = match action.target.as_deref().map(str::trim) {
            Some(key) if !key.is_empty() => Some(
                self.actor_named(key)
                    .cloned()
                    .ok_or_else(|| bad(format!("这场戏里没有「{key}」")))?,
            ),
            _ => None,
        };
        match action.action.as_str() {
            "cut" => {
                self.end(world, StageEnding::Cut);
                Ok("停。这场戏收了".into())
            }
            // 导演的话：给所有人或某一个人，下一次轮到时他们就看得到
            "note" => {
                let text = action.text.as_deref().unwrap_or_default().trim();
                if text.is_empty() || text.chars().count() > TEXT_MAX {
                    return Err(bad(format!("导演的话不能是空的，也不能超过 {TEXT_MAX} 字")));
                }
                if self.notes.len() >= STAGE_NOTES_MAX {
                    return Err(bad(format!("一条排演里导演最多说 {STAGE_NOTES_MAX} 次")));
                }
                self.notes.push(StageNote {
                    to: target,
                    text: text.into(),
                    at_line: self.lines(world),
                });
                Ok("记下了，下一次轮到时他们会照着调整".into())
            }
            // 点名：让这个人现在说
            "cue" => {
                let who = target.ok_or_else(|| bad("点名要在 target 里写让谁说"))?;
                let chat = self.chat.clone().ok_or_else(|| bad("还没开拍"))?;
                if self.scene.play != StagePlay::Improv {
                    return Err(bad("排练和围读照写好的台词走，不点名"));
                }
                let now = world.minutes();
                world
                    .interactions
                    .give_floor(&mut world.actors, now, &chat, &who);
                Ok("轮到他了".into())
            }
            other => Err(bad(format!("片场没有「{other}」这个指令"))),
        }
    }
}
