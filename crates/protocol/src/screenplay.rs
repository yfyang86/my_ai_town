//! 编剧室的剧本：写作者自己的文稿，不是存档也不走世界的协议。管理服务按这里的形状读写
//! （用户目录 screenplays/<编号>/screenplay.json），页面按同一形状编辑。
//! 剧本是「正本」：排演出来的东西只有写作者采纳了才进这里。
use crate::ModelChoice;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const SCREENPLAY_VERSION: u32 = 1;
pub const SCREEN_CHARACTERS_MAX: usize = 40;
pub const SCREEN_LOCATIONS_MAX: usize = 60;
pub const SCREEN_SCENES_MAX: usize = 200;
pub const SCREEN_ELEMENTS_MAX: usize = 400;
pub const SCREEN_EVENTS_MAX: usize = 200;
pub const SCREEN_LINE_CHARS: usize = 24;
const LINE: usize = 120;
const PARA: usize = 2000;
const ELEMENT: usize = 4000;

fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Screenplay {
    pub version: u32,
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub logline: String,
    /// 开场前大家都知道的前情
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub premise: String,
    /// 给整部戏的导演的话：调子、年代、说话的分寸
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
    /// 在哪张地图上排演（小镇编号）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map: Option<String>,
    #[serde(default)]
    pub characters: Vec<ScreenCharacter>,
    #[serde(default)]
    pub locations: Vec<ScreenLocation>,
    #[serde(default)]
    pub scenes: Vec<ScreenScene>,
    /// 关键的事：发生在哪一场、谁在哪一场知道的（脉络图和「到这场戏为止知道的」用）
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub events: Vec<ScreenEvent>,
    /// 故事里真正的先后（场次编号）：剧本不照时间讲的时候才有；没列的场次排在后面
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chronology: Vec<String>,
    /// 写作者另排的一种放法（梦的次序：倒着、交错、打散），只给脉络图重放用
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dream: Vec<String>,
    /// 上次保存的时刻（毫秒），管理服务填
    #[serde(default)]
    pub updated_at: u64,
}

/// 一件关键的事：一句话说清；发生在哪一场（还没定是空的）；谁在哪一场知道了它。
/// 「知道」是写作者定的，不从在场名单里猜：在场的人可以没看见，不在场的人可以后来听说。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenEvent {
    pub id: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub scene: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub learns: Vec<ScreenLearn>,
}

/// 这个人在这一场知道了那件事
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenLearn {
    pub character: String,
    pub scene: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenCharacter {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub intro: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub age: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub gender: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub occupation: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub personality: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub speech: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub background: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub drives: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// 长相照村民库里的哪个模板；不写时排演按次序配一个
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
    /// 这个人物用哪个模型演；不写用当前连着的
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<ModelChoice>,
    /// 给这个人物的导演的话，每场戏都带着
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenLocation {
    pub id: String,
    pub name: String,
    /// 地图上的哪个地点（名字）；不写时按名字里的字去找
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenSetting {
    #[default]
    Int,
    Ext,
    IntExt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenSceneStatus {
    #[default]
    Outline,
    Drafted,
    Played,
    Locked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScreenElementKind {
    Action,
    Character,
    Parenthetical,
    Dialogue,
    Transition,
    Note,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenElement {
    pub kind: ScreenElementKind,
    pub text: String,
    /// 这句对白的另外几种说法（从排演里留下的）
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alts: Vec<String>,
}

/// 一个人物进这场戏时带着什么：想要什么、被什么挡着、瞒着什么、怎么进来
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenGiven {
    pub character: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub wants: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub obstacle: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub hides: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub enters: String,
    /// 只给这场戏里这个人物的导演的话
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
    /// 到这场戏为止他知道的事（模型按前面的戏起草，写作者可以改）
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub knows: String,
    /// knows 是写作者改过的：前面的戏变了也不自动重写
    #[serde(default, skip_serializing_if = "is_false")]
    pub knows_edited: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenScene {
    pub id: String,
    #[serde(default)]
    pub setting: ScreenSetting,
    /// 地点的编号；还没定是空的
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub location: String,
    /// 日、夜、黄昏……照写作者写的
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub time: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub synopsis: String,
    /// 这场戏属于哪条故事线（写作者起的名字；几条线交织、平行时用，不分线就空着）
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub line: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub present: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub given: Vec<ScreenGiven>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub elements: Vec<ScreenElement>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
    #[serde(default)]
    pub status: ScreenSceneStatus,
}

fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

fn within(what: &str, text: &str, max: usize) -> Result<(), String> {
    if text.chars().count() > max {
        return Err(format!("{what}太长（最多 {max} 字）"));
    }
    Ok(())
}

fn unique<'a>(what: &str, ids: impl Iterator<Item = &'a str>) -> Result<BTreeSet<&'a str>, String> {
    let mut seen = BTreeSet::new();
    for id in ids {
        if !safe_id(id) {
            return Err(format!("{what}的编号「{id}」不合规矩"));
        }
        if !seen.insert(id) {
            return Err(format!("{what}的编号「{id}」重复了"));
        }
    }
    Ok(seen)
}

impl Screenplay {
    /// 查一遍：编号合规不重复、引用找得到、字数和条数在上限内。不合的说明原因，不悄悄改。
    pub fn validate(&self) -> Result<(), String> {
        if self.version != SCREENPLAY_VERSION {
            return Err(format!(
                "剧本是第 {} 版格式，这个应用只认第 {SCREENPLAY_VERSION} 版",
                self.version
            ));
        }
        if !safe_id(&self.id) {
            return Err("剧本编号不合规矩".into());
        }
        if self.title.trim().is_empty() {
            return Err("剧本要有名字".into());
        }
        within("剧名", &self.title, LINE)?;
        within("一句话梗概", &self.logline, PARA)?;
        within("前情", &self.premise, PARA)?;
        within("给整部戏的话", &self.direction, PARA)?;
        if self.characters.len() > SCREEN_CHARACTERS_MAX
            || self.locations.len() > SCREEN_LOCATIONS_MAX
            || self.scenes.len() > SCREEN_SCENES_MAX
        {
            return Err(format!(
                "人物最多 {SCREEN_CHARACTERS_MAX} 个、地点最多 {SCREEN_LOCATIONS_MAX} 个、场次最多 {SCREEN_SCENES_MAX} 场"
            ));
        }
        let characters = unique("人物", self.characters.iter().map(|c| c.id.as_str()))?;
        let locations = unique("地点", self.locations.iter().map(|l| l.id.as_str()))?;
        let scenes = unique("场次", self.scenes.iter().map(|s| s.id.as_str()))?;
        for (what, order) in [("故事时间", &self.chronology), ("梦的次序", &self.dream)] {
            let listed = unique(what, order.iter().map(String::as_str))?;
            if listed.iter().any(|id| !scenes.contains(id)) {
                return Err(format!("{what}里有找不到的场次"));
            }
        }
        if self.events.len() > SCREEN_EVENTS_MAX {
            return Err(format!("关键的事最多记 {SCREEN_EVENTS_MAX} 件"));
        }
        unique("关键的事", self.events.iter().map(|e| e.id.as_str()))?;
        for e in &self.events {
            if e.text.trim().is_empty() {
                return Err("关键的事要写一句是什么事".into());
            }
            within("关键的事", &e.text, PARA)?;
            if !e.scene.is_empty() && !scenes.contains(e.scene.as_str()) {
                return Err(format!("「{}」发生的那场戏找不到", e.text.trim()));
            }
            let who = unique(
                "知道这件事的人",
                e.learns.iter().map(|l| l.character.as_str()),
            )?;
            if who.iter().any(|id| !characters.contains(id))
                || e.learns.iter().any(|l| !scenes.contains(l.scene.as_str()))
            {
                return Err(format!("「{}」里有找不到的人或场次", e.text.trim()));
            }
        }
        for c in &self.characters {
            if c.name.trim().is_empty() {
                return Err("人物要有名字".into());
            }
            within("人物的名字", &c.name, 24)?;
            for (what, text) in [
                ("简介", &c.intro),
                ("性格", &c.personality),
                ("说话方式", &c.speech),
                ("经历", &c.background),
                ("想要什么", &c.drives),
                ("给人物的话", &c.direction),
            ] {
                within(what, text, PARA)?;
            }
            for text in [&c.age, &c.gender, &c.occupation] {
                within("人物的年龄、性别、职业", text, 40)?;
            }
            if c.tags.len() > 8 || c.tags.iter().any(|t| t.chars().count() > 12) {
                return Err("性格词最多 8 个，每个 12 字以内".into());
            }
        }
        for l in &self.locations {
            if l.name.trim().is_empty() {
                return Err("地点要有名字".into());
            }
            within("地点的名字", &l.name, 40)?;
        }
        for (n, s) in self.scenes.iter().enumerate() {
            let what = format!("第 {} 场", n + 1);
            if !s.location.is_empty() && !locations.contains(s.location.as_str()) {
                return Err(format!("{what}的地点找不到"));
            }
            within(&what, &s.time, 24)?;
            within(&what, &s.synopsis, PARA)?;
            within("故事线的名字", &s.line, SCREEN_LINE_CHARS)?;
            within(&what, &s.direction, PARA)?;
            if s.elements.len() > SCREEN_ELEMENTS_MAX {
                return Err(format!("{what}最多 {SCREEN_ELEMENTS_MAX} 段"));
            }
            let present = unique(&what, s.present.iter().map(String::as_str))?;
            if present.iter().any(|id| !characters.contains(id)) {
                return Err(format!("{what}里有不在人物表上的人"));
            }
            let given = unique(&what, s.given.iter().map(|g| g.character.as_str()))?;
            if given.iter().any(|id| !characters.contains(id)) {
                return Err(format!("{what}里有不在人物表上的人"));
            }
            for g in &s.given {
                for text in [&g.wants, &g.obstacle, &g.hides, &g.enters, &g.direction] {
                    within(&what, text, PARA)?;
                }
                within(&what, &g.knows, ELEMENT)?;
            }
            for e in &s.elements {
                within(&what, &e.text, ELEMENT)?;
                if e.alts.len() > 12 {
                    return Err(format!("{what}里一句对白最多留 12 种说法"));
                }
                for alt in &e.alts {
                    within(&what, alt, ELEMENT)?;
                }
            }
        }
        Ok(())
    }
}
