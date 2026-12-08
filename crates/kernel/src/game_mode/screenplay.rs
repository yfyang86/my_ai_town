//! 片场：编剧室排一场戏。开局带进来这一场的数据（谁在场、各自要什么、导演怎么说），片场把在场的人
//! 放到一处、直接开一场交谈——戏就是这场交谈，谁说完轮到谁照交谈的规矩走（interactions/chat.rs），
//! 每个人轮到时另外看得到自己在这场戏里的处境（`chat_note`）。片场自己只管三件事：开拍时把人摆好，
//! 看着什么时候该收（一圈没人接话、人走得只剩一个、说到句数上限、导演喊停），收了以后不让人再做别的。
//! 一场戏不由哪个角色宣布结束。
use super::Rules;
use crate::activity::Activity;
use crate::error::{KernelError, Result};
use crate::World;
use protocol::{
    ActionDraft, At, ChatEntryKind, EventInfo, FactKind, GameModeAction, GameModeContext,
    GameModeView, InteractionStatus, Locus, ScreenplayContext, ScreenplayView, StageEnding,
    StagePart, StageScene, STAGE_CAST_MAX, STAGE_LINES, STAGE_LINES_MAX,
};
use serde::{Deserialize, Serialize};

/// 隔多久看一眼该不该收（分钟）
const WATCH_MINUTES: f64 = 0.25;
/// 一栏文字最多多少字
const TEXT_MAX: usize = 2000;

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
        if [
            &scene.title,
            &scene.heading,
            &scene.synopsis,
            &scene.direction,
        ]
        .into_iter()
        .any(|t| long(t))
            || scene.cast.iter().any(|p| {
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
            })
        {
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
        })
    }

    fn max_lines(&self) -> u32 {
        self.scene.max_lines.unwrap_or(STAGE_LINES)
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
        self.chat = Some(chat);
        self.say(
            world,
            format!("【片场】开拍：{}", self.scene.heading.trim()),
        );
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
        };
        self.say(world, format!("【片场】收：{how}"));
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
        let Some(chat) = self.chat.clone() else {
            self.stage(world);
            return;
        };
        let now = world.minutes();
        let (running, quiet) = world.interactions.get(&chat).map_or((false, false), |i| {
            (
                i.status == InteractionStatus::Running,
                // 一圈下来人人都只听：交谈把下一轮推到了以后
                i.chat.as_ref().is_some_and(|c| c.resume_at > now),
            )
        });
        if !running {
            self.end(world, StageEnding::Exits);
        } else if self.lines(world) >= self.max_lines() {
            self.end(world, StageEnding::Cap);
        } else if quiet {
            self.end(world, StageEnding::Silence);
        }
    }

    fn view(&self, world: &World) -> GameModeView {
        let item = self
            .chat
            .as_deref()
            .and_then(|id| world.interactions.get(id));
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
                .and_then(|c| c.turn_queue.first().cloned()),
            ended: self.ended,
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

    fn chat_note(&self, _world: &World, actor: &str) -> Option<String> {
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
        lines.push(
            "怎么演：这是戏，不是日常闲聊。轮到你时用 say 说角色此刻会说的一句话（一两句，口语；\
             要带动作就写在括号里），对着谁说就填 to；这一刻角色不会开口就 listen，让别人先说；\
             角色要下场时用 leave，带一句下场的话。为你要的东西去争，别急着把话说尽，也别替别人说话；\
             不提议别的活动，不提这是在演戏。"
                .into(),
        );
        Some(lines.join("\n"))
    }

    fn judge(&self, _world: &World, actor: &str, _draft: &ActionDraft) -> Result<()> {
        if self.part_of(actor).is_some() {
            return Err(bad("你在片场：戏里只说话，戏外原地等着，不做别的事"));
        }
        Ok(())
    }

    fn control(&mut self, world: &mut World, action: &GameModeAction) -> Result<String> {
        match action.action.as_str() {
            "cut" => {
                if self.ended.is_some() {
                    return Err(bad("这场戏已经收了"));
                }
                self.end(world, StageEnding::Cut);
                Ok("停。这场戏收了".into())
            }
            other => Err(bad(format!("片场没有「{other}」这个指令"))),
        }
    }
}
