//! 片场（编剧室排一场戏用的玩法）在线上的形状。一场戏是开局时带进来的数据：谁在场、各自要什么、
//! 导演怎么说。戏本身就是一场交谈——片场把在场的人放到一处、直接开聊，谁说完轮到谁照交谈的规矩走。
use serde::{Deserialize, Serialize};

/// 一场戏最多在场几个人、最多说多少句（没写上限时用 `STAGE_LINES`）
pub const STAGE_CAST_MAX: usize = 8;
pub const STAGE_LINES: u32 = 24;
pub const STAGE_LINES_MAX: u32 = 120;

/// 排的这一场戏。编剧室从剧本里摘出来，带进世界就不再回头读剧本。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StageScene {
    /// 剧本名
    pub title: String,
    /// 场景标题，如「内景 客栈大堂 夜」
    pub heading: String,
    /// 在地图上的哪个处所演（处所编号或名字）；不写、找不到时就在第一个角色所在的地方
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<String>,
    /// 这场戏讲什么：所有在场的人都知道的处境
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub synopsis: String,
    /// 导演对整场戏的要求（剧本的和这一场的合在一起）
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
    /// 在场的角色，按出场顺序；名字要和镇上的村民对得上
    pub cast: Vec<StagePart>,
    /// 最多说多少句就收
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_lines: Option<u32>,
}

/// 一个角色在这场戏里的处境：只有他自己看得到。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StagePart {
    pub name: String,
    /// 这场戏里他要什么
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub wants: String,
    /// 什么挡着他
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub obstacle: String,
    /// 他不想让人知道的
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub hides: String,
    /// 他带着什么进场（刚发生了什么、什么心情）
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub enters: String,
    /// 导演单独给他的话
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub direction: String,
    /// 到这场戏为止他知道的事
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub knows: String,
}

/// 一场戏怎么收的
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StageEnding {
    /// 一圈下来没人接话
    Silence,
    /// 人走得只剩一个
    Exits,
    /// 说到了句数上限
    Cap,
    /// 导演喊停
    Cut,
}

/// 名册里随时间广播的片场状态
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScreenplayView {
    pub title: String,
    pub heading: String,
    /// 在哪个处所演（处所名）
    pub place: String,
    /// 在场角色的村民编号，按出场顺序
    pub cast: Vec<String>,
    /// 这场戏对应的交谈；还没开拍时没有
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat: Option<String>,
    /// 说了多少句、最多多少句
    pub lines: u32,
    pub max_lines: u32,
    /// 此刻轮到谁（村民编号）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn: Option<String>,
    /// 收了：怎么收的
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended: Option<StageEnding>,
}

/// 给模型看的一栏：交谈之外（开拍前、收了之后）这个人知道自己在片场
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenplayContext {
    pub scene: String,
    pub state: String,
}
