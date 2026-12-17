// Complete 100 Three Kingdoms Generals (25 per faction: 16 UR, 36 SSR, 28 SR, 20 R),
// enemies, equipment, tightened stages/tower, and restrained weekly events.

export const FACTIONS = {
  qun: { id: "qun", name: "群雄", color: "#c084fc" },
  wei: { id: "wei", name: "魏国", color: "#60a5fa" },
  shu: { id: "shu", name: "蜀国", color: "#4ade80" },
  wu:  { id: "wu",  name: "吴国", color: "#fb7185" },
};

export const ROLES = {
  warrior: { id: "warrior", name: "狂战" },
  mage:    { id: "mage",    name: "法灵" },
  control: { id: "control", name: "控师" },
  support: { id: "support", name: "辅灵" },
};

export const RARITIES = {
  R:   { id: "R",   name: "良将", weight: 60,  shardReward: 10, sparkRefund: 20,  baseMult: 0.78, color: "#9ca3af" },
  SR:  { id: "SR",  name: "名将", weight: 30,  shardReward: 20, sparkRefund: 35,  baseMult: 0.96, color: "#38bdf8" },
  SSR: { id: "SSR", name: "神将", weight: 8.5, shardReward: 40, sparkRefund: 60,  baseMult: 1.18, color: "#f59e0b" },
  UR:  { id: "UR",  name: "无双", weight: 1.5, shardReward: 60, sparkRefund: 100, baseMult: 1.42, color: "#ef4444" },
};

export const EQUIP_SLOTS = [
  { id: "weapon", name: "神兵", stat: "atk", base: 18, growth: 12 },
  { id: "helmet", name: "战盔", stat: "hp",  base: 140, growth: 95 },
  { id: "armor",  name: "宝甲", stat: "def", base: 10, growth: 7 },
  { id: "core",   name: "兵符", stat: "spd", base: 6,  growth: 0.45 },
];

export const REFINE_STATS = [
  { id: "atkPct",    name: "攻击", unit: "%", min: 2, max: 18 },
  { id: "hpPct",     name: "生命", unit: "%", min: 2, max: 18 },
  { id: "armorPen",  name: "破甲", unit: "%", min: 3, max: 22 },
  { id: "dmgRed",    name: "减伤", unit: "%", min: 2, max: 16 },
  { id: "crit",      name: "暴击", unit: "%", min: 2, max: 16 },
  { id: "ctrlRes",   name: "免控", unit: "%", min: 3, max: 20 },
];

// Compact kit builder for the 76 additional generals so all 100 generals have distinct skills & combat mechanics
const ROLE_BASE = {
  warrior: { hp: 1540, atk: 182, def: 84, spd: 108, crit: 16, cdmg: 160, armorPen: 16, dmgRed: 12, ctrlHit: 8,  ctrlRes: 14 },
  mage:    { hp: 1380, atk: 188, def: 74, spd: 112, crit: 14, cdmg: 155, armorPen: 14, dmgRed: 8,  ctrlHit: 16, ctrlRes: 12 },
  control: { hp: 1320, atk: 150, def: 74, spd: 118, crit: 10, cdmg: 150, armorPen: 8,  dmgRed: 8,  ctrlHit: 26, ctrlRes: 10 },
  support: { hp: 1380, atk: 140, def: 78, spd: 114, crit: 9,  cdmg: 150, armorPen: 5,  dmgRed: 12, ctrlHit: 10, ctrlRes: 14 },
};
const RARITY_BASE_SCALE = { R: 0.84, SR: 0.94, SSR: 1.04, UR: 1.15 };

function mkGen([id, name, title, faction, role, rarity, quote, ultName, kit]) {
  const rb = ROLE_BASE[role];
  const rs = RARITY_BASE_SCALE[rarity];
  const base = {
    hp: Math.round(rb.hp * rs),
    atk: Math.round(rb.atk * rs),
    def: Math.round(rb.def * rs),
    spd: Math.round(rb.spd + (rarity === "UR" ? 8 : rarity === "SSR" ? 4 : 0) + (kit.spdDelta || 0)),
    crit: rb.crit + (kit.critBonus || 0),
    cdmg: rb.cdmg,
    armorPen: rb.armorPen + (kit.penBonus || 0),
    dmgRed: rb.dmgRed + (kit.redBonus || 0),
    ctrlHit: rb.ctrlHit + (kit.ctrlBonus || 0),
    ctrlRes: rb.ctrlRes,
  };

  const targetText = kit.ultMode === "all" ? "敌方全体"
    : kit.ultMode === "backRow" ? "敌方后排"
    : kit.ultMode === "frontRow" ? "敌方前排"
    : kit.ultMode === "lowestHp" ? "敌方血量最低目标"
    : kit.ultMode === "healAll" ? "我方全体"
    : "随机3名敌人";
  const multPct = Math.round((kit.ultMult || 1.7) * 100);
  const ccTxt = kit.cc ? `，并有${kit.ccChance || 45}%概率附加「${kit.cc === "freeze" ? "冰冻" : kit.cc === "stun" ? "眩晕" : "沉默"}」` : "";
  const dotTxt = kit.dot ? `，并附加「${kit.dot === "burn" ? "灼烧" : kit.dot === "poison" ? "剧毒" : "流血"}」` : "";
  const healTxt = kit.ultMode === "healAll" ? `回复${multPct}%攻击生命并提升全队攻防` : `造成${multPct}%攻击伤害${ccTxt}${dotTxt}`;

  const p1Name = `${name}锐气`;
  const p2Name = `${title}之势`;
  const p3Name = kit.lowHp ? "背水逆袭" : kit.onDeath ? "沙场遗计" : kit.onHit ? "铁血反制" : kit.perRound ? "越战越勇" : "无双觉醒";
  const p3Desc = kit.lowHp
    ? "血量首次低于35%时立刻回满怒气并大幅提升攻击与护盾。"
    : kit.onDeath
      ? "阵亡时触发终极遗计，重创或控制敌方全体并激励友军。"
      : kit.onHit
        ? "受到攻击时概率反击或反手控场，并回复自身生命。"
        : kit.perRound
          ? "每回合结束永久叠加攻击与减伤，越打越强。"
          : "大招暴击或击杀目标后追回怒气与生命，主宰战场。";

  return {
    id,
    name,
    title,
    faction,
    role,
    rarity,
    sprite: `sprites/generals/${id}.png`,
    quote,
    base,
    kit,
    skills: [
      { unlock: 1,   type: "ult",     name: ultName, desc: `对${targetText}${healTxt}。` },
      { unlock: 100, type: "passive", name: p1Name,  desc: `攻击+20%，生命+20%；普攻附带额外${kit.basicDot ? "持续伤害" : kit.basicCc ? "控制" : kit.basicRage ? "控怒" : "破甲"}效果。` },
      { unlock: 300, type: "passive", name: p2Name,  desc: `开场强化全队战意，自身减伤与暴击显著提升。` },
      { unlock: 700, type: "passive", name: p3Name,  desc: p3Desc },
    ],
  };
}

const CORE_24 = [
  // ==================== 群雄 首发6 ====================
  {
    id: "lubu", name: "吕布", title: "无双战神", faction: "qun", role: "warrior", rarity: "UR",
    sprite: "sprites/generals/lubu.png",
    quote: "人中吕布，马中赤兔，Token不熄，戟下无生！",
    base: { hp: 1680, atk: 215, def: 86, spd: 112, crit: 18, cdmg: 165, armorPen: 15, dmgRed: 8, ctrlHit: 5, ctrlRes: 15 },
    skills: [
      { unlock: 1,   type: "ult",     name: "魔神降世", desc: "对敌方全体造成195%攻击伤害，并有60%概率附加「流血」（每回合45%攻击伤害，2回合）。" },
      { unlock: 100, type: "passive", name: "无双乱舞", desc: "攻击+25%，暴击+15%，破甲+20%；普攻改为打击随机2名敌人并回复自身15%已损生命。" },
      { unlock: 300, type: "passive", name: "贪狼啸天", desc: "场上每有一名友军阵亡，自身永久提升35%攻击、20%暴击与15%减伤（可叠加）。" },
      { unlock: 700, type: "passive", name: "心魔狂暴", desc: "血量首次低于30%时触发心魔：立刻回满怒气、回复35%最大生命，攻击与防御永久+100%，技能附带35%吸血！" },
    ],
  },
  {
    id: "diaochan", name: "貂蝉", title: "闭月舞姬", faction: "qun", role: "support", rarity: "SSR",
    sprite: "sprites/generals/diaochan.png",
    quote: "一舞倾城，敌将怒气皆散。",
    base: { hp: 1320, atk: 148, def: 78, spd: 124, crit: 10, cdmg: 150, armorPen: 5, dmgRed: 10, ctrlHit: 20, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "闭月倾城", desc: "对随机3名敌人造成140%攻击伤害，65%概率减少目标40点怒气，并降低其20%攻击2回合。" },
      { unlock: 100, type: "passive", name: "霓裳护体", desc: "生命+20%，速度+18；普攻降低目标25点怒气。" },
      { unlock: 300, type: "passive", name: "离间魅影", desc: "攻击最高敌将每回合额外损失15点怒气。" },
      { unlock: 700, type: "passive", name: "花落断魂", desc: "阵亡时令敌方全体减少50点怒气，并使我方攻击最高武将回复60点怒气与25%攻击加成。" },
    ],
  },
  {
    id: "jiaxu", name: "贾诩", title: "乱武毒士", faction: "qun", role: "control", rarity: "SSR",
    sprite: "sprites/generals/jiaxu.png",
    quote: "算无遗策，步步皆毒。",
    base: { hp: 1360, atk: 162, def: 74, spd: 118, crit: 12, cdmg: 150, armorPen: 10, dmgRed: 8, ctrlHit: 22, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "毒烟蔽日", desc: "对全体敌人造成135%攻击伤害，附加「剧毒」并降低目标20%防御。" },
      { unlock: 100, type: "passive", name: "算尽天机", desc: "控制命中+20%，生命+15%；普攻降低目标30点怒气并附加剧毒。" },
      { unlock: 300, type: "passive", name: "帷幕深藏", desc: "减伤+15%，敌方处于中毒状态时受到的所有伤害提升12%。" },
      { unlock: 700, type: "passive", name: "遗计乱敌", desc: "阵亡时对敌方全体施加剧毒并降低敌方全体30%防御与30点怒气。" },
    ],
  },
  {
    id: "gongsunzan", name: "公孙瓒", title: "白马义从", faction: "qun", role: "support", rarity: "SSR",
    sprite: "sprites/generals/gongsunzan.png",
    quote: "白马银枪，为阵死战！",
    base: { hp: 1450, atk: 142, def: 85, spd: 114, crit: 10, cdmg: 150, armorPen: 8, dmgRed: 15, ctrlHit: 8, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "白马冲锋", desc: "对敌方前排造成175%攻击伤害，并使我方全体获得15%减伤2回合。" },
      { unlock: 100, type: "passive", name: "义从先登", desc: "开场令我方全体提升攻击与减伤（1级即可部分生效）。" },
      { unlock: 300, type: "passive", name: "铁骑护主", desc: "自身生命+25%，减伤+15%。" },
      { unlock: 700, type: "passive", name: "慷慨赴义", desc: "阵亡时永久激发白马战意：我方全体攻击+25%、暴击+15%、减伤+15%。" },
    ],
  },
  {
    id: "huatuo", name: "华佗", title: "青囊神医", faction: "qun", role: "support", rarity: "SR",
    sprite: "sprites/generals/huatuo.png",
    quote: "神医在侧，残血亦能翻盘。",
    base: { hp: 1380, atk: 128, def: 80, spd: 108, crit: 8, cdmg: 150, armorPen: 0, dmgRed: 12, ctrlHit: 5, ctrlRes: 15 },
    skills: [
      { unlock: 1,   type: "ult",     name: "青囊济世", desc: "为我方全体回复130%攻击的生命，并有60%概率驱散友方减益状态。" },
      { unlock: 100, type: "passive", name: "妙手回春", desc: "生命+20%，治疗效果+20%；普攻为生命最低友方回血。" },
      { unlock: 300, type: "passive", name: "五禽强体", desc: "减伤+15%，免控+15%。" },
      { unlock: 700, type: "passive", name: "医者仁心", desc: "阵亡时为我方全体回复200%攻击的生命，并赋予护盾。" },
    ],
  },
  {
    id: "zhangjiao", name: "张角", title: "大贤良师", faction: "qun", role: "mage", rarity: "R",
    sprite: "sprites/generals/zhangjiao.png",
    quote: "苍天已死，雷火当立！",
    base: { hp: 1150, atk: 145, def: 65, spd: 106, crit: 12, cdmg: 150, armorPen: 8, dmgRed: 5, ctrlHit: 18, ctrlRes: 5 },
    skills: [
      { unlock: 1,   type: "ult",     name: "五雷轰顶", desc: "对随机3名敌人造成145%攻击伤害，有35%概率使其「眩晕」1回合。" },
      { unlock: 100, type: "passive", name: "太平要术", desc: "攻击+15%，控制命中+15%。" },
      { unlock: 300, type: "passive", name: "黄天庇佑", desc: "生命+20%，受击有20%概率恢复30点怒气。" },
      { unlock: 700, type: "passive", name: "雷霆万钧", desc: "大招眩晕概率提升至55%，对眩晕目标额外造成30%伤害。" },
    ],
  },

  // ==================== 魏国 首发6 ====================
  {
    id: "simayi", name: "司马懿", title: "冢虎奇谋", faction: "wei", role: "mage", rarity: "UR",
    sprite: "sprites/generals/simayi.png",
    quote: "隐忍十回合，一击定江山。",
    base: { hp: 1640, atk: 204, def: 90, spd: 105, crit: 16, cdmg: 160, armorPen: 18, dmgRed: 14, ctrlHit: 10, ctrlRes: 18 },
    skills: [
      { unlock: 1,   type: "ult",     name: "幽冥鬼爪", desc: "对敌方全体造成175%攻击伤害，并回复造成伤害25%的生命。" },
      { unlock: 100, type: "passive", name: "狼顾之相", desc: "每回合结束永久增加18%攻击与5%减伤。" },
      { unlock: 300, type: "passive", name: "隐忍蓄势", desc: "任意友军释放大招时，司马懿自身攻击永久+12%并回复15点怒气。" },
      { unlock: 700, type: "passive", name: "冢虎天命", desc: "第4回合起破甲+40%、暴击+25%，大招附带真实伤害。" },
    ],
  },
  {
    id: "guojia", name: "郭嘉", title: "鬼才冰魂", faction: "wei", role: "control", rarity: "SSR",
    sprite: "sprites/generals/guojia.png",
    quote: "身虽早逝，寒冰足以封天。",
    base: { hp: 1290, atk: 158, def: 72, spd: 120, crit: 12, cdmg: 150, armorPen: 8, dmgRed: 6, ctrlHit: 28, ctrlRes: 8 },
    skills: [
      { unlock: 1,   type: "ult",     name: "极寒天妒", desc: "对敌方全体造成135%攻击伤害，并有35%基础概率「冰冻」目标2回合。" },
      { unlock: 100, type: "passive", name: "冰霜之躯", desc: "每次受到攻击时，有35%概率反手「冰冻」攻击者2回合！" },
      { unlock: 300, type: "passive", name: "奇谋先发", desc: "速度+20，攻击+15%，对被冰冻目标额外造成35%伤害。" },
      { unlock: 700, type: "passive", name: "遗计冰封", desc: "阵亡时对敌方全体造成120%伤害，并有65%概率「冰冻」敌方全体2回合！" },
    ],
  },
  {
    id: "caocao", name: "曹操", title: "魏武霸主", faction: "wei", role: "support", rarity: "SSR",
    sprite: "sprites/generals/caocao.png",
    quote: "宁教我负天下人，休教天下人负我！",
    base: { hp: 1540, atk: 156, def: 92, spd: 115, crit: 12, cdmg: 150, armorPen: 10, dmgRed: 16, ctrlHit: 10, ctrlRes: 15 },
    skills: [
      { unlock: 1,   type: "ult",     name: "乱世奸雄", desc: "对敌方全体造成140%攻击伤害，提升我方全体攻击与减伤并回怒20点。" },
      { unlock: 100, type: "passive", name: "魏王威仪", desc: "只要曹操存活，我方全体攻击+15%、减伤+10%。" },
      { unlock: 300, type: "passive", name: "治世之能", desc: "自身生命+25%，受击回复20%攻击生命。" },
      { unlock: 700, type: "passive", name: "挟天令诸", desc: "普攻为我方攻击最高角色增加35点怒气并附加15%破甲。" },
    ],
  },
  {
    id: "xiahoudun", name: "夏侯惇", title: "刚烈独眼", faction: "wei", role: "warrior", rarity: "SSR",
    sprite: "sprites/generals/xiahoudun.png",
    quote: "拔矢啖睛，有伤必报！",
    base: { hp: 1660, atk: 168, def: 98, spd: 102, crit: 14, cdmg: 155, armorPen: 14, dmgRed: 22, ctrlHit: 10, ctrlRes: 18 },
    skills: [
      { unlock: 1,   type: "ult",     name: "刚烈断魂", desc: "对敌方前排造成225%攻击伤害，获得护盾与减伤。" },
      { unlock: 100, type: "passive", name: "雪恨反击", desc: "受击立即反击造成95%攻击伤害并降低目标攻击。" },
      { unlock: 300, type: "passive", name: "独眼坚毅", desc: "生命+25%，减伤+15%，免控+20%。" },
      { unlock: 700, type: "passive", name: "不屈狂怒", desc: "每损失10%生命额外获得减伤与反击伤害。" },
    ],
  },
  {
    id: "caiwenji", name: "蔡文姬", title: "胡笳才女", faction: "wei", role: "control", rarity: "SR",
    sprite: "sprites/generals/caiwenji.png",
    quote: "琴音起处，寒霜凝结。",
    base: { hp: 1280, atk: 136, def: 72, spd: 126, crit: 8, cdmg: 150, armorPen: 5, dmgRed: 8, ctrlHit: 32, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "胡笳十八拍", desc: "对随机3名敌人造成130%攻击伤害，50%概率冰冻2回合，并为友军回血。" },
      { unlock: 100, type: "passive", name: "冰心琴弦", desc: "普攻优先攻击前排，55%高概率直接「冰冻」目标1回合！" },
      { unlock: 300, type: "passive", name: "悲愤余音", desc: "速度+25，控制命中+20%。" },
      { unlock: 700, type: "passive", name: "绝响凝霜", desc: "受击时有35%概率冻结攻击者1回合。" },
    ],
  },
  {
    id: "xuchu", name: "许褚", title: "虎痴卫士", faction: "wei", role: "warrior", rarity: "R",
    sprite: "sprites/generals/xuchu.png",
    quote: "谁敢动主公，先吃俺一锤！",
    base: { hp: 1520, atk: 135, def: 90, spd: 95, crit: 10, cdmg: 150, armorPen: 8, dmgRed: 18, ctrlHit: 16, ctrlRes: 12 },
    skills: [
      { unlock: 1,   type: "ult",     name: "猛虎重锤", desc: "对敌方前排单体造成240%攻击伤害，并有60%概率「眩晕」目标2回合。" },
      { unlock: 100, type: "passive", name: "裸衣血战", desc: "生命+25%，防御+20%。" },
      { unlock: 300, type: "passive", name: "虎痴之勇", desc: "减伤+15%，开场获得15%生命护盾。" },
      { unlock: 700, type: "passive", name: "重锤震荡", desc: "普攻也有30%概率使前排目标眩晕1回合。" },
    ],
  },

  // ==================== 蜀国 首发6 ====================
  {
    id: "zhugeliang", name: "诸葛亮", title: "卧龙天机", faction: "shu", role: "mage", rarity: "UR",
    sprite: "sprites/generals/zhugeliang.png",
    quote: "万事俱备，只欠东风——与亿万Token！",
    base: { hp: 1600, atk: 208, def: 84, spd: 122, crit: 16, cdmg: 160, armorPen: 16, dmgRed: 12, ctrlHit: 30, ctrlRes: 35 },
    skills: [
      { unlock: 1,   type: "ult",     name: "八卦天威", desc: "对敌方全体造成180%攻击伤害，概率附加「冰冻」「眩晕」「沉默」。" },
      { unlock: 100, type: "passive", name: "空城妙计", desc: "免控+35%，普攻改为打击全体并有18%概率随机控制！" },
      { unlock: 300, type: "passive", name: "奇门遁甲", desc: "每控制成功1名敌人回复自身15点怒气。" },
      { unlock: 700, type: "passive", name: "借东风", desc: "免疫控制时对敌方随机2人降下神雷并概率眩晕。" },
    ],
  },
  {
    id: "guanyu", name: "关羽", title: "武圣青龙", faction: "shu", role: "warrior", rarity: "SSR",
    sprite: "sprites/generals/guanyu.png",
    quote: "青龙偃月所指，莫敢不从！",
    base: { hp: 1580, atk: 196, def: 86, spd: 110, crit: 20, cdmg: 170, armorPen: 24, dmgRed: 10, ctrlHit: 5, ctrlRes: 20 },
    skills: [
      { unlock: 1,   type: "ult",     name: "青龙斩", desc: "对血量最低目标造成290%爆发伤害，无视部分防御。" },
      { unlock: 100, type: "passive", name: "武圣威名", desc: "攻击+25%，破甲+25%，暴击+15%。" },
      { unlock: 300, type: "passive", name: "单刀赴会", desc: "暴击时回复15%最大生命与25点怒气。" },
      { unlock: 700, type: "passive", name: "过关斩将", desc: "击杀敌人后立刻回满怒气并永久提升自身25%攻击！" },
    ],
  },
  {
    id: "zhaoyun", name: "赵云", title: "常山银龙", faction: "shu", role: "warrior", rarity: "SSR",
    sprite: "sprites/generals/zhaoyun.png",
    quote: "吾乃常山赵子龙，七进七出有何惧哉！",
    base: { hp: 1560, atk: 185, def: 85, spd: 119, crit: 18, cdmg: 160, armorPen: 22, dmgRed: 14, ctrlHit: 5, ctrlRes: 40 },
    skills: [
      { unlock: 1,   type: "ult",     name: "七探盘蛇", desc: "对随机3名敌人造成210%攻击伤害，自带高额破甲与暴击。" },
      { unlock: 100, type: "passive", name: "浑身是胆", desc: "免控+40%，受击有40%概率以100%攻击反击敌人。" },
      { unlock: 300, type: "passive", name: "龙胆破阵", desc: "血量每降低10%，破甲与减伤提升。" },
      { unlock: 700, type: "passive", name: "单骑救主", desc: "血量首次低于40%时净化控制、获35%护盾并攻击+40%。" },
    ],
  },
  {
    id: "zhangfei", name: "张飞", title: "燕人咆哮", faction: "shu", role: "control", rarity: "SR",
    sprite: "sprites/generals/zhangfei.png",
    quote: "燕人张飞在此，谁敢一战！",
    base: { hp: 1480, atk: 146, def: 82, spd: 113, crit: 10, cdmg: 150, armorPen: 10, dmgRed: 14, ctrlHit: 28, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "长坂咆哮", desc: "对敌方前排造成190%攻击伤害，65%概率「眩晕」目标2回合！" },
      { unlock: 100, type: "passive", name: "蛇矛连刺", desc: "普攻有40%概率「眩晕」目标1回合，并附加流血。" },
      { unlock: 300, type: "passive", name: "万人之敌", desc: "生命+20%，减伤+15%，控制命中+15%。" },
      { unlock: 700, type: "passive", name: "怒喝震胆", desc: "开场怒气+50，大招额外降低前排目标20%防御。" },
    ],
  },
  {
    id: "weiyan", name: "魏延", title: "狂骨奇兵", faction: "shu", role: "support", rarity: "SR",
    sprite: "sprites/generals/weiyan.png",
    quote: "只要我出手够慢，Boss永远放不出大招。",
    base: { hp: 1350, atk: 140, def: 78, spd: 78, crit: 10, cdmg: 150, armorPen: 12, dmgRed: 10, ctrlHit: 25, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "奇袭子午", desc: "对怒气最高的2名敌人造成180%攻击伤害，并吸取60点怒气。" },
      { unlock: 100, type: "passive", name: "狂骨截怒", desc: "普攻优先打击怒气最高敌人，85%概率清空目标怒气！" },
      { unlock: 300, type: "passive", name: "后发制人", desc: "自身生命+20%，减伤+15%。" },
      { unlock: 700, type: "passive", name: "孤军断后", desc: "阵亡时直接清空敌方攻击最高武将的全部怒气。" },
    ],
  },
  {
    id: "huangyueying", name: "黄月英", title: "木牛巧匠", faction: "shu", role: "support", rarity: "R",
    sprite: "sprites/generals/huangyueying.png",
    quote: "机关算尽，辅助主C暴击拉满！",
    base: { hp: 1220, atk: 132, def: 70, spd: 112, crit: 10, cdmg: 150, armorPen: 5, dmgRed: 8, ctrlHit: 10, ctrlRes: 10 },
    skills: [
      { unlock: 1,   type: "ult",     name: "木牛流马", desc: "群体回血并使攻击最高友军攻击+25%、暴击+20%。" },
      { unlock: 100, type: "passive", name: "机关巧术", desc: "速度+15，自身生命+20%。" },
      { unlock: 300, type: "passive", name: "工匠之心", desc: "我方全体破甲永久+10%。" },
      { unlock: 700, type: "passive", name: "奇械护主", desc: "开场为我方攻击最高武将提供25%最大生命护盾。" },
    ],
  },

  // ==================== 吴国 首发6 ====================
  {
    id: "sunce", name: "孙策", title: "江东小霸王", faction: "wu", role: "warrior", rarity: "UR",
    sprite: "sprites/generals/sunce.png",
    quote: "霸王枪出，格挡反击震江东！",
    base: { hp: 1760, atk: 192, def: 102, spd: 109, crit: 16, cdmg: 160, armorPen: 20, dmgRed: 26, ctrlHit: 10, ctrlRes: 20 },
    skills: [
      { unlock: 1,   type: "ult",     name: "霸王撼地", desc: "对敌方全体造成175%攻击伤害，附加灼烧，自身获减伤与护盾。" },
      { unlock: 100, type: "passive", name: "制霸江东", desc: "受击45%概率格挡触发真实反击并回血12%！" },
      { unlock: 300, type: "passive", name: "烈阳战意", desc: "格挡或释放大招永久叠加攻击与破甲。" },
      { unlock: 700, type: "passive", name: "小霸王无畏", desc: "反击伤害提升50%，残血自动回血。" },
    ],
  },
  {
    id: "zhouyu", name: "周瑜", title: "赤壁火神", faction: "wu", role: "mage", rarity: "SSR",
    sprite: "sprites/generals/zhouyu.png",
    quote: "火烧赤壁，万物皆燃为Token！",
    base: { hp: 1460, atk: 194, def: 78, spd: 117, crit: 15, cdmg: 160, armorPen: 16, dmgRed: 10, ctrlHit: 18, ctrlRes: 15 },
    skills: [
      { unlock: 1,   type: "ult",     name: "火烧连营", desc: "对敌方全体造成165%伤害，附加烈焰灼烧并引爆已有灼烧！" },
      { unlock: 100, type: "passive", name: "琴音烈焰", desc: "普攻打击前排并附加灼烧，对灼烧目标增伤30%。" },
      { unlock: 300, type: "passive", name: "江东儒将", desc: "敌方灼烧跳伤时周瑜自动回血。" },
      { unlock: 700, type: "passive", name: "焚天赤壁", desc: "开场即对敌方全体附加1层烈焰灼烧。" },
    ],
  },
  {
    id: "taishici", name: "太史慈", title: "神射叠攻", faction: "wu", role: "support", rarity: "SSR",
    sprite: "sprites/generals/taishici.png",
    quote: "箭无虚发，一箭更比一箭痛！",
    base: { hp: 1420, atk: 162, def: 78, spd: 116, crit: 14, cdmg: 155, armorPen: 12, dmgRed: 10, ctrlHit: 8, ctrlRes: 12 },
    skills: [
      { unlock: 1,   type: "ult",     name: "神亭乱射", desc: "对随机3名敌人造成170%攻击伤害，全队永久+12%攻击与+8%暴击！" },
      { unlock: 100, type: "passive", name: "百步穿杨", desc: "每次普攻使我方全体攻击永久+8%（最多15层）并回血！" },
      { unlock: 300, type: "passive", name: "东莱义士", desc: "普攻有35%概率附加「沉默」1回合。" },
      { unlock: 700, type: "passive", name: "连珠箭雨", desc: "普攻后50%概率追加一次普攻，加速全队叠攻！" },
    ],
  },
  {
    id: "ganning", name: "甘宁", title: "锦帆贼将", faction: "wu", role: "warrior", rarity: "SSR",
    sprite: "sprites/generals/ganning.png",
    quote: "百骑劫魏营，专切后排脆皮！",
    base: { hp: 1440, atk: 188, def: 76, spd: 128, crit: 22, cdmg: 165, armorPen: 20, dmgRed: 8, ctrlHit: 22, ctrlRes: 12 },
    skills: [
      { unlock: 1,   type: "ult",     name: "百骑劫营", desc: "优先锁定敌方后排造成240%攻击伤害，60%概率「沉默」2回合。" },
      { unlock: 100, type: "passive", name: "锦帆突袭", desc: "普攻优先攻击后排或血量最低敌人。" },
      { unlock: 300, type: "passive", name: "双刀疾风", desc: "破甲+20%，暴击时吸取25%生命。" },
      { unlock: 700, type: "passive", name: "夜袭斩首", desc: "首回合怒气+50，对沉默或残血目标伤害提升45%。" },
    ],
  },
  {
    id: "daqiao", name: "大乔", title: "国色天香", faction: "wu", role: "support", rarity: "SR",
    sprite: "sprites/generals/daqiao.png",
    quote: "轻摇玉扇，护我江东儿郎。",
    base: { hp: 1360, atk: 134, def: 78, spd: 114, crit: 8, cdmg: 150, armorPen: 0, dmgRed: 14, ctrlHit: 8, ctrlRes: 15 },
    skills: [
      { unlock: 1,   type: "ult",     name: "国色护佑", desc: "群体回复115%攻击生命，并提升全队减伤与攻击。" },
      { unlock: 100, type: "passive", name: "流风回雪", desc: "普攻为生命最低友军添加护盾。" },
      { unlock: 300, type: "passive", name: "吴苑佳人", desc: "每回合结束为攻击最高友军回怒10点。" },
      { unlock: 700, type: "passive", name: "并蒂之愿", desc: "友方受到致命伤害前触发1次急救回血（每场1次）。" },
    ],
  },
  {
    id: "chengpu", name: "程普", title: "江表老将", faction: "wu", role: "warrior", rarity: "R",
    sprite: "sprites/generals/chengpu.png",
    quote: "三朝老臣，稳守如山！",
    base: { hp: 1490, atk: 130, def: 88, spd: 98, crit: 8, cdmg: 150, armorPen: 8, dmgRed: 18, ctrlHit: 10, ctrlRes: 12 },
    skills: [
      { unlock: 1,   type: "ult",     name: "铁脊破阵", desc: "对敌方前排造成185%攻击伤害，附加灼烧并获护盾。" },
      { unlock: 100, type: "passive", name: "老成持重", desc: "生命+22%，减伤+14%。" },
      { unlock: 300, type: "passive", name: "赤壁护卫", desc: "普攻有50%概率附加灼烧2回合。" },
      { unlock: 700, type: "passive", name: "铁血丹心", desc: "受击回复8%最大生命（每回合最多2次）。" },
    ],
  },
];

// 76 additional generals across 魏/蜀/吴/群 (bringing total to 100 unique Three Kingdoms generals)
const EXTRA_76 = [
  // ==================== 群雄新增 19 (3 UR, 6 SSR, 6 SR, 4 R -> 群共 4 UR, 9 SSR, 7 SR, 5 R) ====================
  ["dongzhuo",    "董卓",   "西凉暴君", "qun", "warrior", "UR",  "酒池肉林，顺我者昌，逆我者亡！", "暴虐吞噬", { ultMode: "all", ultMult: 1.85, lifesteal: 30, dot: "bleed", lowHp: "berserk", redBonus: 12 }],
  ["yuanshao",    "袁绍",   "四世三公", "qun", "support", "UR",  "河北名门，号令群雄齐聚！", "名门号令", { ultMode: "all", ultMult: 1.55, teamAtk: 22, teamRage: 20, perRound: "teamAtk" }],
  ["zuoci",       "左慈",   "乌角仙人", "qun", "mage",    "UR",  "道法自然，幻化万千戏曹操。", "天遁幻雷", { ultMode: "all", ultMult: 1.80, cc: "silence", ccChance: 45, basicCc: "silence", onHit: "dodgeHeal" }],
  ["yuji",        "于吉",   "琅琊道尊", "qun", "control", "SSR", "太平清领，符水惑乱人心。", "符水迷魂", { ultMode: "all", ultMult: 1.45, dot: "poison", cc: "stun", ccChance: 40, onDeath: "aoePoison" }],
  ["lvlingqi",    "吕玲绮", "无双飞将", "qun", "warrior", "SSR", "继承父志，方天画戟再斩敌将！", "无双十字斩", { ultMode: "backRow", ultMult: 2.35, critBonus: 12, penBonus: 12, killReset: true }],
  ["chengong",    "陈宫",   "智囊公台", "qun", "control", "SSR", "明公虽勇，亦需我之奇谋。", "连环奇计", { ultMode: "random", ultMult: 1.65, rageDelta: -45, cc: "silence", ccChance: 50, basicRage: true }],
  ["yanliang",    "颜良",   "河北勇冠", "qun", "warrior", "SSR", "吾乃颜良，谁能挡我十合！", "孤军破阵", { ultMode: "frontRow", ultMult: 2.30, penBonus: 15, basicDot: "bleed" }],
  ["wenchou",     "文丑",   "河北悍将", "qun", "warrior", "SSR", "与颜良齐名，一枪刺穿敌阵！", "狂龙突刺", { ultMode: "lowestHp", ultMult: 2.55, critBonus: 14, onHit: "counter" }],
  ["gaoshun",     "高顺",   "陷阵统领", "qun", "warrior", "SSR", "所向无前，号曰陷阵营！", "陷阵冲锋", { ultMode: "frontRow", ultMult: 2.05, shieldPct: 28, redBonus: 16, onHit: "heal" }],
  ["huaxiong",    "华雄",   "汜水猛将", "qun", "warrior", "SR",  "汜水关前，谁敢出战！", "汜水狂劈", { ultMode: "frontRow", ultMult: 2.15, lowHp: "berserk" }],
  ["menghuo",     "孟获",   "南蛮霸王", "qun", "warrior", "SR",  "七擒七纵，南蛮战士永不倒下！", "蛮王咆哮", { ultMode: "all", ultMult: 1.60, shieldPct: 24, onHit: "heal", redBonus: 10 }],
  ["zhurong",     "祝融",   "火神后裔", "qun", "mage",    "SR",  "南蛮烈焰，焚尽一切敌寇！", "烈焰飞刀", { ultMode: "random", ultMult: 1.75, dot: "burn", basicDot: "burn" }],
  ["yuanshu",     "袁术",   "仲氏伪帝", "qun", "support", "SR",  "玉玺在手，天下财富归我！", "传国玉玺", { ultMode: "healAll", ultMult: 1.15, teamAtk: 16, shieldPct: 14 }],
  ["liru",        "李儒",   "鸩杀谋士", "qun", "control", "SR",  "一杯鸩酒，可定朝堂乾坤。", "鸩毒连环", { ultMode: "all", ultMult: 1.35, dot: "poison", rageDelta: -30, onDeath: "aoePoison" }],
  ["mateng",      "马腾",   "西凉老帅", "qun", "warrior", "SR",  "西凉铁骑，踏平关中！", "铁骑奔袭", { ultMode: "frontRow", ultMult: 1.95, teamAtk: 12 }],
  ["zhangbao",    "张宝",   "地公将军", "qun", "mage",    "R",   "地公符咒，落石轰鸣！", "地公落石", { ultMode: "random", ultMult: 1.50, cc: "stun", ccChance: 35 }],
  ["jiling",      "纪灵",   "三尖两刃", "qun", "warrior", "R",   "三尖刀出，百斤力沉！", "三尖猛斩", { ultMode: "frontRow", ultMult: 1.85, shieldPct: 16 }],
  ["panfeng",     "潘凤",   "无双上将", "qun", "warrior", "R",   "我有上将潘凤，可斩华雄！", "开山大斧", { ultMode: "frontRow", ultMult: 2.00, critBonus: 8 }],
  ["xingdaorong", "邢道荣", "零陵猛将", "qun", "warrior", "R",   "说出吾名，吓汝一跳！", "梨花开山斧", { ultMode: "frontRow", ultMult: 1.95, redBonus: 8 }],

  // ==================== 魏国新增 19 (3 UR, 6 SSR, 6 SR, 4 R -> 魏共 4 UR, 9 SSR, 7 SR, 5 R) ====================
  ["dianwei",     "典韦",   "古之恶来", "wei", "warrior", "UR",  "主公先走，恶来一人挡千军！", "恶来血戟", { ultMode: "frontRow", ultMult: 2.40, lifesteal: 25, onHit: "counter", lowHp: "berserk", redBonus: 14 }],
  ["zhangliao",   "张辽",   "威震逍遥", "wei", "warrior", "UR",  "逍遥津畔，八百破十万！", "逍遥突袭", { ultMode: "all", ultMult: 1.90, rageDelta: -35, critBonus: 15, killReset: true }],
  ["caopi",       "曹丕",   "魏文大帝", "wei", "control", "UR",  "九品中正，冰封天下叛逆。", "霸业冰封", { ultMode: "all", ultMult: 1.75, cc: "freeze", ccChance: 45, rageDelta: -30, perRound: "selfAtk" }],
  ["xunyu",       "荀彧",   "王佐之才", "wei", "support", "SSR", "驱虎吞狼，尽筹帷幄之中。", "王佐清香", { ultMode: "healAll", ultMult: 1.35, teamAtk: 18, teamRage: 25, onDeath: "teamRage" }],
  ["zhanghe",     "张郃",   "巧变名将", "wei", "warrior", "SSR", "用兵巧变，直取敌后命门！", "巧变疾风", { ultMode: "backRow", ultMult: 2.30, spdDelta: 14, critBonus: 12 }],
  ["xuhuang",     "徐晃",   "周亚夫风", "wei", "warrior", "SSR", "长驱直入，治军严如泰山！", "泰山压顶", { ultMode: "frontRow", ultMult: 2.20, penBonus: 18, cc: "stun", ccChance: 40 }],
  ["xiahouyuan",  "夏侯渊", "虎步关右", "wei", "warrior", "SSR", "三日五百，六日一千，疾射如雷！", "虎步连射", { ultMode: "backRow", ultMult: 2.25, spdDelta: 12, penBonus: 14 }],
  ["zhenji",      "甄姬",   "洛神凌波", "wei", "support", "SSR", "凌波微步，冰心护我魏军。", "洛水寒歌", { ultMode: "healAll", ultMult: 1.25, cc: "freeze", ccChance: 35, teamAtk: 15 }],
  ["pangde",      "庞德",   "抬棺决死", "wei", "warrior", "SSR", "抬棺出征，誓死不退半步！", "抬棺斩将", { ultMode: "lowestHp", ultMult: 2.50, lowHp: "berserk", penBonus: 15 }],
  ["caoren",      "曹仁",   "天人铁壁", "wei", "warrior", "SR",  "铁桶固守，樊城固若金汤！", "八门金锁", { ultMode: "frontRow", ultMult: 1.85, shieldPct: 32, redBonus: 16 }],
  ["yuejin",      "乐进",   "先登勇将", "wei", "warrior", "SR",  "每战先登，骁果无人能及！", "先登破城", { ultMode: "frontRow", ultMult: 2.05, spdDelta: 8 }],
  ["yujin",       "于禁",   "毅重将军", "wei", "control", "SR",  "军法如山，压制敌军攻势！", "毅重震慑", { ultMode: "frontRow", ultMult: 1.80, rageDelta: -40, redBonus: 10 }],
  ["lidian",      "李典",   "深明大义", "wei", "support", "SR",  "不念私怨，共助曹魏立功！", "长者之风", { ultMode: "all", ultMult: 1.45, teamAtk: 14, shieldPct: 15 }],
  ["chengyu",     "程昱",   "捧日智谋", "wei", "mage",    "SR",  "十面埋伏，火攻破敌！", "捧日烈谋", { ultMode: "random", ultMult: 1.75, dot: "burn", basicDot: "burn" }],
  ["dengai",      "邓艾",   "偷渡阴平", "wei", "warrior", "SR",  "奇兵天降，直捣成都腹地！", "阴平奇袭", { ultMode: "backRow", ultMult: 2.15, penBonus: 14 }],
  ["zhonghui",    "钟会",   "精炼谋臣", "wei", "mage",    "R",   "才思敏捷，算计敌阵破绽。", "精炼剑雨", { ultMode: "all", ultMult: 1.45, critBonus: 8 }],
  ["xunyou",      "荀攸",   "谋主奇策", "wei", "support", "R",   "十二奇策，步步克敌先机。", "十二奇策", { ultMode: "healAll", ultMult: 1.15, teamRage: 15 }],
  ["caohong",     "曹洪",   "福将护主", "wei", "warrior", "R",   "天下可无洪，不可无公！", "舍命护主", { ultMode: "frontRow", ultMult: 1.90, shieldPct: 20 }],
  ["manchong",    "满宠",   "合肥磐石", "wei", "control", "R",   "稳守合肥，水火不侵。", "磐石镇守", { ultMode: "frontRow", ultMult: 1.70, cc: "stun", ccChance: 40 }],

  // ==================== 蜀国新增 19 (3 UR, 6 SSR, 6 SR, 4 R -> 蜀共 4 UR, 9 SSR, 7 SR, 5 R) ====================
  ["liubei",      "刘备",   "昭烈仁皇", "shu", "support", "UR",  "桃园结义，仁德凝聚蜀汉英豪！", "仁德天下", { ultMode: "healAll", ultMult: 1.45, teamAtk: 25, teamRage: 25, perRound: "teamHeal" }],
  ["machao",      "马超",   "锦马超神", "shu", "warrior", "UR",  "西凉锦马超，一枪穿心破甲！", "铁骑绝尘", { ultMode: "frontRow", ultMult: 2.45, penBonus: 22, critBonus: 14, killReset: true }],
  ["jiangwei",    "姜维",   "幼麒继志", "shu", "mage",    "UR",  "九伐中原，继承丞相北伐遗志！", "天水麟火", { ultMode: "all", ultMult: 1.85, perRound: "selfAtk", cc: "silence", ccChance: 38 }],
  ["huangzhong",  "黄忠",   "老当益壮", "shu", "warrior", "SSR", "百步穿杨，老夫宝刀未老！", "定军百步箭", { ultMode: "backRow", ultMult: 2.45, critBonus: 20, penBonus: 16 }],
  ["pangtong",    "庞统",   "凤雏连环", "shu", "mage",    "SSR", "连环妙计，令敌阵同归于尽！", "凤雏连环", { ultMode: "all", ultMult: 1.65, dot: "burn", onDeath: "aoeBurn" }],
  ["fazheng",     "法正",   "奇谋翼侯", "shu", "control", "SSR", "恩怨分明，算计敌军绝无虚发！", "定军奇谋", { ultMode: "random", ultMult: 1.70, rageDelta: -45, cc: "stun", ccChance: 45 }],
  ["xushu",       "徐庶",   "元直剑侠", "shu", "control", "SSR", "破八门金锁，一剑封敌法门！", "八门破阵", { ultMode: "all", ultMult: 1.50, cc: "silence", ccChance: 48, basicCc: "silence" }],
  ["guanyinping", "关银屏", "虎女将门", "shu", "warrior", "SSR", "关家虎女，青龙刀法威震四方！", "虎女破阵", { ultMode: "frontRow", ultMult: 2.25, critBonus: 14, lifesteal: 20 }],
  ["zhangxingcai","张星彩", "敬哀护卫", "shu", "support", "SSR", "盾枪并举，护佑蜀汉主力输出！", "星彩护佑", { ultMode: "healAll", ultMult: 1.25, shieldPct: 22, teamAtk: 16 }],
  ["guanping",    "关平",   "坦之忠勇", "shu", "warrior", "SR",  "随父出征，挥刀斩敌绝不退缩！", "忠勇双斩", { ultMode: "frontRow", ultMult: 2.05, penBonus: 12 }],
  ["madai",       "马岱",   "平北骁将", "shu", "warrior", "SR",  "受丞相遗计，专斩反骨逆贼！", "潜行突袭", { ultMode: "backRow", ultMult: 2.15, critBonus: 12 }],
  ["yanyan",      "严颜",   "断头将军", "shu", "warrior", "SR",  "只有断头将军，没有投降将军！", "老将铁骨", { ultMode: "frontRow", ultMult: 1.90, redBonus: 14, shieldPct: 22 }],
  ["liaohua",     "廖化",   "蜀中先锋", "shu", "warrior", "SR",  "老当益壮，征战蜀汉始末！", "先锋直劈", { ultMode: "frontRow", ultMult: 1.95, onHit: "heal" }],
  ["zhoucang",    "周仓",   "扛刀护卫", "shu", "control", "SR",  "扛青龙刀随二爷征战天下！", "力撼山河", { ultMode: "frontRow", ultMult: 1.85, cc: "stun", ccChance: 48 }],
  ["shamoke",     "沙摩柯", "五溪蛮王", "shu", "warrior", "SR",  "五溪铁蒺藜，一击破甲！", "铁蒺藜锤", { ultMode: "random", ultMult: 1.85, dot: "bleed" }],
  ["liushan",     "刘禅",   "安乐公",   "shu", "support", "R",   "此间乐，全队减伤躺赢！", "乐不思蜀", { ultMode: "healAll", ultMult: 1.15, shieldPct: 20 }],
  ["jianyong",    "简雍",   "幽默使者", "shu", "support", "R",   "谈笑间化解战局危机。", "谈笑斡旋", { ultMode: "healAll", ultMult: 1.10, teamRage: 18 }],
  ["mizhu",       "糜竺",   "巨富财神", "shu", "support", "R",   "散尽家财，助主公招兵买马！", "重金犒军", { ultMode: "healAll", ultMult: 1.15, teamAtk: 14 }],
  ["sunqian",     "孙乾",   "忠义文臣", "shu", "control", "R",   "舌战群雄，打断敌将施法。", "忠言震慑", { ultMode: "random", ultMult: 1.40, cc: "silence", ccChance: 40 }],

  // ==================== 吴国新增 19 (3 UR, 6 SSR, 6 SR, 4 R -> 吴共 4 UR, 9 SSR, 7 SR, 5 R) ====================
  ["sunquan",     "孙权",   "紫髯碧眼", "wu",  "support", "UR",  "坐断东南，生子当如孙仲谋！", "帝王制衡", { ultMode: "all", ultMult: 1.70, teamAtk: 24, teamRage: 25, onHit: "heal" }],
  ["luxun",       "陆逊",   "火烧连营", "wu",  "mage",    "UR",  "夷陵七百里连营，一把天火烧尽！", "夷陵火海", { ultMode: "all", ultMult: 1.85, dot: "burn", basicDot: "burn", perRound: "selfAtk" }],
  ["lvmeng",      "吕蒙",   "白衣渡江", "wu",  "warrior", "UR",  "士别三日，刮目相看，直取残血！", "白衣奇袭", { ultMode: "lowestHp", ultMult: 2.75, critBonus: 18, killReset: true, cc: "silence", ccChance: 45 }],
  ["xiaoqiao",    "小乔",   "绝代天香", "wu",  "support", "SSR", "东风起时，令全队越战越勇。", "天香清风", { ultMode: "healAll", ultMult: 1.35, teamRage: 25, teamAtk: 16 }],
  ["sunshangxiang","孙尚香","弓腰姬",   "wu",  "warrior", "SSR", "剑眉弓腰，连弩箭雨横扫后排！", "枭姬乱射", { ultMode: "backRow", ultMult: 2.30, critBonus: 18, penBonus: 14 }],
  ["lusu",        "鲁肃",   "东吴大度", "wu",  "support", "SSR", "合纵连横，缔盟回血加怒！", "缔盟济世", { ultMode: "healAll", ultMult: 1.30, teamRage: 22, shieldPct: 18 }],
  ["huanggai",    "黄盖",   "苦肉老将", "wu",  "warrior", "SSR", "周瑜打黄盖，越挨打越凶猛！", "苦肉火船", { ultMode: "all", ultMult: 1.75, dot: "burn", lowHp: "berserk", onHit: "counter" }],
  ["lingtong",    "凌统",   "国士凌统", "wu",  "warrior", "SSR", "吴中豪杰，疾风双刃连斩！", "疾风双斩", { ultMode: "random", ultMult: 2.15, spdDelta: 12, critBonus: 12 }],
  ["zhoutai",     "周泰",   "历战创痕", "wu",  "warrior", "SSR", "身被数十创，死战护主不倒！", "血战不屈", { ultMode: "frontRow", ultMult: 2.10, shieldPct: 30, redBonus: 18, lowHp: "berserk" }],
  ["xusheng",     "徐盛",   "疑城破魏", "wu",  "warrior", "SR",  "百里疑城，烈焰御敌！", "疑城火阵", { ultMode: "frontRow", ultMult: 1.95, dot: "burn", shieldPct: 20 }],
  ["dingfeng",    "丁奉",   "雪中奋短兵","wu", "warrior", "SR",  "雪中短兵，寒光一闪斩敌首！", "短兵雪斩", { ultMode: "lowestHp", ultMult: 2.25, penBonus: 14 }],
  ["handang",     "韩当",   "石城老将", "wu",  "warrior", "SR",  "历经三代，长枪稳守江东！", "长枪破浪", { ultMode: "frontRow", ultMult: 1.95, redBonus: 10 }],
  ["jiangqin",    "蒋钦",   "水师督将", "wu",  "warrior", "SR",  "纵横长江水师，刀法凌厉！", "江涛连斩", { ultMode: "random", ultMult: 1.85, dot: "bleed" }],
  ["bulianshi",   "步练师", "温婉皇后", "wu",  "support", "SR",  "母仪江东，柔情护佑全队。", "步氏温情", { ultMode: "healAll", ultMult: 1.25, shieldPct: 16 }],
  ["zhangzhao",   "张昭",   "江东托孤", "wu",  "control", "SR",  "内事不决问张昭，直言封技！", "直言劝谏", { ultMode: "random", ultMult: 1.55, cc: "silence", ccChance: 50 }],
  ["panzhang",    "潘璋",   "夺刀捕将", "wu",  "control", "R",   "设伏截道，绊马擒将！", "伏兵绊马", { ultMode: "frontRow", ultMult: 1.75, cc: "stun", ccChance: 42 }],
  ["zhugejin",    "诸葛瑾", "温和长史", "wu",  "support", "R",   "与弟卧龙各事其主，温良辅佐。", "长史抚军", { ultMode: "healAll", ultMult: 1.15, teamAtk: 12 }],
  ["zhuran",      "朱然",   "火攻名将", "wu",  "mage",    "R",   "坚守江陵，火矢齐发！", "江陵火矢", { ultMode: "random", ultMult: 1.55, dot: "burn" }],
  ["lukang",      "陆抗",   "西陵绝响", "wu",  "warrior", "R",   "西陵之战，东吴最后的柱石！", "西陵绝壁", { ultMode: "frontRow", ultMult: 1.90, shieldPct: 22 }],
];

export const GENERALS = [...CORE_24, ...EXTRA_76.map(mkGen)];
export const GENERAL_MAP = Object.fromEntries(GENERALS.map((g) => [g.id, g]));

export const ENEMY_MINIONS = [
  { id: "yellow_brute", name: "黄巾力士", sprite: "sprites/enemies/yellow_brute.png", role: "warrior", base: { hp: 1150, atk: 115, def: 65, spd: 92 } },
  { id: "xiliang_cavalry", name: "西凉铁骑", sprite: "sprites/enemies/xiliang_cavalry.png", role: "warrior", faceLeft: true, base: { hp: 1050, atk: 128, def: 62, spd: 104 } },
  { id: "rattan_guard", name: "藤甲重兵", sprite: "sprites/enemies/rattan_guard.png", role: "warrior", base: { hp: 1380, atk: 102, def: 88, spd: 86 } },
  { id: "black_archer", name: "黑山弓手", sprite: "sprites/enemies/black_archer.png", role: "mage", base: { hp: 920, atk: 136, def: 52, spd: 110 } },
];

const ENEMY_SPRITES = {
  brute: "sprites/enemies/yellow_brute.png",
  cavalry: "sprites/enemies/xiliang_cavalry.png",
  guard: "sprites/enemies/rattan_guard.png",
  archer: "sprites/enemies/black_archer.png",
};

const MINION_BASES = {
  brute: { role: "warrior", base: { hp: 1120, atk: 114, def: 68, spd: 92 } },
  cavalry: { role: "warrior", faceLeft: true, base: { hp: 1040, atk: 130, def: 60, spd: 106 } },
  guard: { role: "warrior", base: { hp: 1400, atk: 104, def: 90, spd: 86 } },
  archer: { role: "mage", base: { hp: 920, atk: 138, def: 52, spd: 112 } },
};

function makeMinionTemplate(idPrefix, name, kind, power = 1, filter = "") {
  const meta = MINION_BASES[kind];
  const b = meta.base;
  return {
    id: `${idPrefix}_${kind}`,
    name,
    sprite: ENEMY_SPRITES[kind],
    role: meta.role,
    faceLeft: !!meta.faceLeft,
    rarity: "R",
    filter,
    base: {
      hp: Math.round(b.hp * power),
      atk: Math.round(b.atk * power),
      def: Math.round(b.def * power),
      spd: Math.round(b.spd + Math.min(16, (power - 1) * 20)),
    },
  };
}

function makeBossTemplate(id, name, kind, rarity, power, filter, visualScale = 1.16, grand = false) {
  const meta = MINION_BASES[kind];
  const b = meta.base;
  return {
    id,
    name,
    sprite: ENEMY_SPRITES[kind],
    role: meta.role,
    faceLeft: !!meta.faceLeft,
    rarity,
    boss: true,
    grand,
    filter,
    visualScale,
    base: {
      hp: Math.round(b.hp * power * 1.55),
      atk: Math.round(b.atk * power * 1.26),
      def: Math.round(b.def * power * 1.32),
      spd: Math.round(b.spd + 4),
    },
  };
}

const HISTORY_CHAPTER_DEFS = [
  {
    id: "pre_qin",
    era: "先秦",
    title: "文明初火",
    subtitle: "从涿鹿烽火到战国争雄",
    theme: "ancient",
    weather: "embers",
    accent: "#e6b566",
    tint: "rgba(196, 132, 62, 0.20)",
    sky: "rgba(255, 198, 120, 0.16)",
    fog: "rgba(90, 62, 42, 0.20)",
    emblem: "鼎",
    enemyFilter: "sepia(0.34) saturate(1.12) brightness(0.94)",
    beats: [
      ["涿鹿烽火", "炎黄部落会盟涿鹿，先民点燃第一簇文明篝火。"],
      ["大禹治水", "疏导九河、划定九州，华夏在洪流中凝聚成邦。"],
      ["商汤鸣条", "鸣条一战定鼎殷商，青铜礼器映照早期王权。"],
      ["牧野鹰扬", "武王伐纣，礼乐制度在牧野晨光中奠基。"],
      ["春秋争霸", "王室衰微，齐桓晋文相继称霸中原。"],
      ["吴越争锋", "姑苏剑影与钱塘潮声，江南诸侯登上舞台。"],
      ["战国七雄", "七雄并立，变法图强成为时代主旋律。"],
      ["商鞅变法", "徙木立信、奖励耕战，秦国悄然积蓄力量。"],
      ["长平血战", "秦赵决战长平，天下统一的天平开始倾斜。"],
      ["扫六合", "秦王政横扫六国，车同轨、书同文，开启大一统。"],
    ],
    minions: [
      makeMinionTemplate("pre_qin", "有熊斧卒", "brute", 0.96, "sepia(0.34) saturate(1.1) brightness(0.94)"),
      makeMinionTemplate("pre_qin", "青铜戈士", "cavalry", 0.95, "sepia(0.45) hue-rotate(-18deg) saturate(0.95)"),
      makeMinionTemplate("pre_qin", "殷商巫卫", "guard", 0.98, "sepia(0.3) hue-rotate(20deg) saturate(1.1)"),
      makeMinionTemplate("pre_qin", "荆楚弩手", "archer", 0.96, "sepia(0.2) hue-rotate(60deg) saturate(0.9)"),
    ],
    bosses: [
      makeBossTemplate("chi_you", "九黎战魂·蚩尤", "guard", "SSR", 1.04, "sepia(0.28) hue-rotate(-18deg) saturate(1.3)", 1.16),
      makeBossTemplate("bronze_idol", "青铜祭灵·九鼎守卫", "brute", "SSR", 1.00, "sepia(0.46) hue-rotate(-22deg) brightness(0.92)", 1.12),
      makeBossTemplate("qin_guardian", "帝陵铜俑·始皇英魂", "brute", "UR", 1.12, "sepia(0.3) hue-rotate(-8deg) saturate(1.3)", 1.24, true),
    ],
  },
  {
    id: "qin_han",
    era: "秦汉",
    title: "山河一统",
    subtitle: "长城烽燧与丝路驼铃",
    theme: "empire",
    weather: "dust",
    accent: "#d5674b",
    tint: "rgba(166, 58, 40, 0.20)",
    sky: "rgba(255, 155, 100, 0.14)",
    fog: "rgba(102, 48, 34, 0.22)",
    emblem: "汉",
    enemyFilter: "sepia(0.22) hue-rotate(-8deg) saturate(1.18) brightness(0.92)",
    beats: [
      ["万里长城", "北筑长城、南定百越，帝国疆域初具轮廓。"],
      ["大泽揭竿", "陈胜吴广揭竿而起，反秦烈火燃遍关东。"],
      ["巨鹿破釜", "项羽破釜沉舟，以少胜多震动天下。"],
      ["鸿门夜宴", "刘邦入关、项羽设宴，楚汉之争暗流涌动。"],
      ["楚汉垓下", "四面楚歌，垓下一战奠定四百年汉家基业。"],
      ["文景之治", "轻徭薄赋、与民休息，国库渐丰。"],
      ["汉武远征", "卫青霍去病北击匈奴，河西走廊纳入版图。"],
      ["张骞凿空", "驼铃西去，丝绸之路把长安与世界相连。"],
      ["汉室中兴", "光武定都洛阳，重整山河再续汉祚。"],
      ["黄巾骤起", "苍天已死，黄巾席卷州郡，乱世序幕拉开。"],
    ],
    minions: [
      makeMinionTemplate("qin_han", "秦陵铜甲", "guard", 1.02, "sepia(0.28) hue-rotate(-14deg) saturate(1.1)"),
      makeMinionTemplate("qin_han", "大泽义兵", "brute", 1.00, "sepia(0.15) saturate(1.05) brightness(0.9)"),
      makeMinionTemplate("qin_han", "汉塞骑卒", "cavalry", 1.03, "sepia(0.2) hue-rotate(-22deg) saturate(1.2)"),
      makeMinionTemplate("qin_han", "丝路弩手", "archer", 1.01, "sepia(0.32) hue-rotate(22deg) saturate(0.95)"),
    ],
    bosses: [
      makeBossTemplate("xiang_yu", "西楚霸王·项羽", "cavalry", "SSR", 1.10, "sepia(0.18) hue-rotate(-22deg) saturate(1.35)", 1.18),
      makeBossTemplate("xiongnu_lord", "漠北狼主·冒顿单于", "cavalry", "SSR", 1.06, "sepia(0.35) hue-rotate(-12deg) saturate(1.1)", 1.14),
      makeBossTemplate("han_wudi", "漠南雄主·汉武铁骑", "guard", "UR", 1.18, "sepia(0.2) hue-rotate(-10deg) saturate(1.35)", 1.24, true),
    ],
  },
  {
    id: "three_kingdoms",
    era: "三国",
    title: "群雄逐鹿",
    subtitle: "虎牢关前到五丈原星落",
    theme: "three_kingdoms",
    weather: "fireflies",
    accent: "#e7b85a",
    tint: "rgba(142, 88, 30, 0.18)",
    sky: "rgba(255, 206, 112, 0.15)",
    fog: "rgba(66, 42, 30, 0.18)",
    emblem: "龙",
    enemyFilter: "saturate(1.08) brightness(0.95)",
    beats: [
      ["虎牢关前", "十八路诸侯会盟，温酒斩华雄，三英战吕布。"],
      ["官渡夜火", "曹操奇袭乌巢，以弱胜强统一北方。"],
      ["卧龙出山", "三顾茅庐，隆中一对定三分天下。"],
      ["赤壁东风", "孙刘联军火烧赤壁，大江之上樯橹灰飞烟灭。"],
      ["汉中争锋", "定军山黄忠斩夏侯，蜀汉进位汉中王。"],
      ["白衣渡江", "吕蒙白衣渡江，荆州风云骤变。"],
      ["夷陵连营", "陆逊火烧连营，蜀汉元气大伤。"],
      ["七擒孟获", "诸葛亮南征，攻心为上平定南中。"],
      ["五丈原星", "六出祁山，秋风五丈原，丞相星落。"],
      ["三分归晋", "司马氏代魏灭蜀吞吴，天下终归一统。"],
    ],
    minions: [
      makeMinionTemplate("three_kingdoms", "黄巾力士", "brute", 1.04, "sepia(0.16) saturate(1.08) brightness(0.96)"),
      makeMinionTemplate("three_kingdoms", "西凉铁骑", "cavalry", 1.04, "sepia(0.1) saturate(1.15) brightness(0.95)"),
      makeMinionTemplate("three_kingdoms", "藤甲重兵", "guard", 1.05, "hue-rotate(15deg) saturate(0.95) brightness(0.94)"),
      makeMinionTemplate("three_kingdoms", "黑山弓手", "archer", 1.04, "saturate(0.95) brightness(0.92)"),
    ],
    bosses: [
      { generalId: "lubu", name: "飞将·吕布", grand: false, visualScale: 1.18 },
      { generalId: "simayi", name: "鬼才·司马懿", grand: false, visualScale: 1.14 },
      { generalId: "lubu", name: "虎牢魔神·吕布", grand: true, visualScale: 1.26 },
    ],
  },
  {
    id: "jin_nanbei",
    era: "两晋南北朝",
    title: "南北交融",
    subtitle: "衣冠南渡与淝水长风",
    theme: "rivers",
    weather: "petals",
    accent: "#7ec6cf",
    tint: "rgba(56, 128, 148, 0.19)",
    sky: "rgba(154, 224, 232, 0.13)",
    fog: "rgba(56, 88, 102, 0.22)",
    emblem: "雁",
    enemyFilter: "hue-rotate(148deg) saturate(0.82) brightness(0.98)",
    beats: [
      ["衣冠南渡", "永嘉之乱，士族百姓南渡长江，江南文脉渐盛。"],
      ["闻鸡起舞", "祖逖刘琨立志北伐，中流击楫气贯长虹。"],
      ["淝水之战", "八公山下草木皆兵，东晋以少胜多保全江南。"],
      ["北魏崛起", "拓跋鲜卑统一北方，马蹄声震彻阴山。"],
      ["孝文改制", "迁都洛阳、改汉姓易汉服，民族在碰撞中融合。"],
      ["洛阳伽蓝", "佛寺钟声与市井烟火交织，南北文化彼此映照。"],
      ["侯景之乱", "江南繁华骤遭兵火，门阀秩序走向崩解。"],
      ["北周统一", "关陇集团崛起，北方重新积蓄统一力量。"],
      ["陈朝烟雨", "秦淮河畔歌舞未歇，偏安王朝守望半壁江山。"],
      ["隋军渡江", "杨广挥师南下，三百年分裂终见尽头。"],
    ],
    minions: [
      makeMinionTemplate("jin_nanbei", "南渡甲士", "guard", 1.08, "hue-rotate(150deg) saturate(0.8) brightness(0.98)"),
      makeMinionTemplate("jin_nanbei", "北府精兵", "brute", 1.08, "hue-rotate(135deg) saturate(0.85) brightness(0.95)"),
      makeMinionTemplate("jin_nanbei", "北魏铁骑", "cavalry", 1.10, "hue-rotate(172deg) saturate(0.78) brightness(0.96)"),
      makeMinionTemplate("jin_nanbei", "六朝弓手", "archer", 1.08, "hue-rotate(160deg) saturate(0.75) brightness(1.02)"),
    ],
    bosses: [
      makeBossTemplate("tuoba_gui", "代北雄主·拓跋珪", "cavalry", "SSR", 1.16, "hue-rotate(165deg) saturate(0.85) brightness(0.95)", 1.16),
      makeBossTemplate("bei_fu", "北府军魂·淝水铁卫", "guard", "SSR", 1.12, "hue-rotate(145deg) saturate(0.85) brightness(1.02)", 1.14),
      makeBossTemplate("sui_river", "渡江先锋·楼船统领", "guard", "UR", 1.24, "hue-rotate(155deg) saturate(0.9) brightness(0.96)", 1.24, true),
    ],
  },
  {
    id: "sui_tang",
    era: "隋唐",
    title: "盛世气象",
    subtitle: "大运河与长安万国来朝",
    theme: "tang",
    weather: "petals",
    accent: "#f4c85d",
    tint: "rgba(174, 112, 30, 0.18)",
    sky: "rgba(255, 214, 130, 0.16)",
    fog: "rgba(100, 66, 32, 0.16)",
    emblem: "唐",
    enemyFilter: "sepia(0.18) hue-rotate(-12deg) saturate(1.25) brightness(0.98)",
    beats: [
      ["开皇新政", "隋文帝整顿吏治、创科举，天下户口日增。"],
      ["大运河开", "南北舟楫贯通，洛阳与江都灯火相连。"],
      ["贞观之治", "唐太宗纳谏如流，长安城门万国来朝。"],
      ["玄奘西行", "孤身穿越流沙，十七年后携经卷归唐。"],
      ["女皇登基", "武则天破格用人，神都洛阳气象一新。"],
      ["开元盛世", "稻米流脂粟米白，公私仓廪俱丰实。"],
      ["长安诗酒", "李白杜甫挥毫，胡姬酒肆与曲江春色相映。"],
      ["安史之乱", "渔阳鼙鼓动地来，盛世在烽烟中骤然转折。"],
      ["藩镇割据", "河朔三镇尾大不掉，唐廷在风雨中勉力支撑。"],
      ["黄巢入关", "冲天香阵透长安，百年帝都再历兵燹。"],
    ],
    minions: [
      makeMinionTemplate("sui_tang", "隋府府兵", "guard", 1.14, "sepia(0.2) hue-rotate(-8deg) saturate(1.15)"),
      makeMinionTemplate("sui_tang", "唐陌刀手", "brute", 1.15, "sepia(0.12) saturate(1.22) brightness(0.96)"),
      makeMinionTemplate("sui_tang", "安西铁骑", "cavalry", 1.16, "sepia(0.16) hue-rotate(-18deg) saturate(1.3)"),
      makeMinionTemplate("sui_tang", "神策弓手", "archer", 1.14, "sepia(0.2) hue-rotate(18deg) saturate(1.08)"),
    ],
    bosses: [
      makeBossTemplate("an_lushan", "范阳叛首·安禄山", "guard", "SSR", 1.22, "sepia(0.15) hue-rotate(-18deg) saturate(1.3)", 1.18),
      makeBossTemplate("fanzhen", "河朔悍将·藩镇铁骑", "cavalry", "SSR", 1.20, "sepia(0.18) hue-rotate(-12deg) saturate(1.2)", 1.16),
      makeBossTemplate("tang_guard", "神都禁军·天策统领", "brute", "UR", 1.30, "sepia(0.12) hue-rotate(-6deg) saturate(1.32)", 1.25, true),
    ],
  },
  {
    id: "five_dynasties",
    era: "五代十国",
    title: "乱世更迭",
    subtitle: "五十三年烽烟与十国风云",
    theme: "warring",
    weather: "rain",
    accent: "#a58ad8",
    tint: "rgba(72, 52, 126, 0.22)",
    sky: "rgba(164, 142, 224, 0.14)",
    fog: "rgba(46, 38, 76, 0.24)",
    emblem: "旗",
    enemyFilter: "hue-rotate(235deg) saturate(0.9) brightness(0.92)",
    beats: [
      ["朱梁代唐", "朱温篡唐建梁，中原进入五代更迭。"],
      ["河东争锋", "李克用父子据河东，沙陀铁骑纵横河北。"],
      ["同光中兴", "李存勖灭梁称帝，却难挡骄兵悍将。"],
      ["燕云割让", "石敬瑭割让燕云十六州，中原门户洞开。"],
      ["柴荣北伐", "周世宗整军经武，收复关南三州。"],
      ["陈桥兵变", "赵匡胤黄袍加身，杯酒之间收拢兵权。"],
      ["南唐词韵", "李煜笔下春花秋月，写尽亡国之愁。"],
      ["吴越安民", "钱氏保境安民，钱塘繁华得以延续。"],
      ["北汉孤城", "太原孤城坚守，北方统一尚待时日。"],
      ["十国归宋", "宋军次第平定南方诸国，乱世渐息。"],
    ],
    minions: [
      makeMinionTemplate("five_dynasties", "宣武步卒", "guard", 1.20, "hue-rotate(238deg) saturate(0.85) brightness(0.94)"),
      makeMinionTemplate("five_dynasties", "沙陀骑兵", "cavalry", 1.22, "hue-rotate(252deg) saturate(0.9) brightness(0.94)"),
      makeMinionTemplate("five_dynasties", "南唐甲士", "brute", 1.20, "hue-rotate(228deg) saturate(0.8) brightness(0.98)"),
      makeMinionTemplate("five_dynasties", "十国弩手", "archer", 1.20, "hue-rotate(245deg) saturate(0.82) brightness(0.96)"),
    ],
    bosses: [
      makeBossTemplate("li_keyong", "河东猛虎·李克用", "cavalry", "SSR", 1.28, "hue-rotate(250deg) saturate(0.92) brightness(0.96)", 1.18),
      makeBossTemplate("liao_taizu", "契丹雄主·耶律阿保机", "cavalry", "SSR", 1.26, "hue-rotate(235deg) saturate(0.88) brightness(0.94)", 1.16),
      makeBossTemplate("five_dynasty", "乱世魔影·五代兵主", "guard", "UR", 1.36, "hue-rotate(242deg) saturate(0.95) brightness(0.92)", 1.25, true),
    ],
  },
  {
    id: "song_liao_jin",
    era: "宋辽金夏",
    title: "山河竞秀",
    subtitle: "澶渊之盟到崖山海色",
    theme: "song",
    weather: "snow",
    accent: "#8ed0bb",
    tint: "rgba(74, 132, 116, 0.18)",
    sky: "rgba(196, 236, 224, 0.14)",
    fog: "rgba(62, 88, 86, 0.22)",
    emblem: "宋",
    enemyFilter: "hue-rotate(120deg) saturate(0.72) brightness(1.02)",
    beats: [
      ["杯酒释兵权", "宋太祖以文治国，重文轻武的格局由此奠定。"],
      ["澶渊之盟", "宋辽对峙澶渊，百年和平换来边贸繁荣。"],
      ["庆历新政", "范仲淹推行新政，先天下之忧而忧。"],
      ["王安石变法", "青苗免役诸法并行，新旧党争贯穿朝堂。"],
      ["靖康之变", "金军南下攻破汴京，北宋繁华戛然而止。"],
      ["岳飞北伐", "撼山易撼岳家军难，郾城大捷威震中原。"],
      ["绍兴和议", "淮水大散关为界，南宋在江南重整河山。"],
      ["采石大捷", "虞允文临危受命，采石矶下大破金军。"],
      ["崖山海战", "陆秀夫负帝蹈海，南宋最后余晖沉入碧波。"],
      ["大元一统", "忽必烈定都大都，辽阔疆域连成一体。"],
    ],
    minions: [
      makeMinionTemplate("song_liao_jin", "禁军步卒", "guard", 1.26, "hue-rotate(122deg) saturate(0.68) brightness(1.02)"),
      makeMinionTemplate("song_liao_jin", "辽国铁骑", "cavalry", 1.28, "hue-rotate(138deg) saturate(0.72) brightness(0.98)"),
      makeMinionTemplate("song_liao_jin", "西夏弩手", "archer", 1.26, "hue-rotate(110deg) saturate(0.68) brightness(1.0)"),
      makeMinionTemplate("song_liao_jin", "金国重甲", "brute", 1.30, "hue-rotate(126deg) saturate(0.7) brightness(0.94)"),
    ],
    bosses: [
      makeBossTemplate("wanyan_zongbi", "金国统帅·完颜宗弼", "cavalry", "SSR", 1.34, "hue-rotate(132deg) saturate(0.75) brightness(0.95)", 1.18),
      makeBossTemplate("subutai", "蒙古铁骑·速不台", "cavalry", "SSR", 1.32, "hue-rotate(118deg) saturate(0.74) brightness(0.94)", 1.16),
      makeBossTemplate("song_guard", "山河试炼·墨甲神将", "guard", "UR", 1.42, "hue-rotate(128deg) saturate(0.76) brightness(1.0)", 1.25, true),
    ],
  },
  {
    id: "yuan_ming",
    era: "元明",
    title: "四海风云",
    subtitle: "红巾烈火与宝船帆影",
    theme: "ming",
    weather: "leaves",
    accent: "#67b7dd",
    tint: "rgba(40, 108, 148, 0.20)",
    sky: "rgba(132, 204, 238, 0.15)",
    fog: "rgba(38, 72, 96, 0.22)",
    emblem: "明",
    enemyFilter: "hue-rotate(185deg) saturate(0.9) brightness(0.95)",
    beats: [
      ["红巾起义", "元末苛政与灾荒并起，红巾军席卷中原。"],
      ["鄱阳湖战", "朱元璋与陈友谅决战鄱阳，火船映红湖面。"],
      ["洪武开国", "明太祖定都应天，整顿吏治、丈量田亩。"],
      ["永乐迁都", "朱棣营建北京紫禁城，天子守国门。"],
      ["郑和下西洋", "宝船扬帆西洋，瓷器和丝绸远渡重洋。"],
      ["土木之变", "瓦剌南下，英宗被俘，京师震动。"],
      ["北京保卫战", "于谦临危受命，击退瓦剌保住大明国都。"],
      ["张居正改革", "一条鞭法整饬财政，万历中兴短暂重现。"],
      ["戚继光抗倭", "戚家军转战东南，荡平沿海倭患。"],
      ["萨尔浒之战", "后金崛起辽东，明清易代的序幕拉开。"],
    ],
    minions: [
      makeMinionTemplate("yuan_ming", "红巾义军", "brute", 1.32, "hue-rotate(188deg) saturate(0.85) brightness(0.95)"),
      makeMinionTemplate("yuan_ming", "蒙古骑兵", "cavalry", 1.34, "hue-rotate(172deg) saturate(0.86) brightness(0.94)"),
      makeMinionTemplate("yuan_ming", "明甲卫兵", "guard", 1.34, "hue-rotate(192deg) saturate(0.88) brightness(0.98)"),
      makeMinionTemplate("yuan_ming", "锦衣弩手", "archer", 1.32, "hue-rotate(200deg) saturate(0.82) brightness(0.94)"),
    ],
    bosses: [
      makeBossTemplate("yexian", "瓦剌太师·也先", "cavalry", "SSR", 1.40, "hue-rotate(178deg) saturate(0.88) brightness(0.95)", 1.18),
      makeBossTemplate("nurhaci", "辽东铁骑·努尔哈赤", "cavalry", "SSR", 1.38, "hue-rotate(195deg) saturate(0.9) brightness(0.94)", 1.16),
      makeBossTemplate("ming_sea", "四海试炼·宝船统帅", "guard", "UR", 1.48, "hue-rotate(188deg) saturate(0.92) brightness(0.98)", 1.25, true),
    ],
  },
  {
    id: "ming_qing",
    era: "明清",
    title: "家国沧桑",
    subtitle: "从宁远烽火到甲午怒涛",
    theme: "qing",
    weather: "fog",
    accent: "#c29a6b",
    tint: "rgba(112, 82, 54, 0.22)",
    sky: "rgba(224, 192, 148, 0.12)",
    fog: "rgba(76, 66, 56, 0.28)",
    emblem: "清",
    enemyFilter: "sepia(0.28) saturate(0.78) brightness(0.9)",
    beats: [
      ["宁远烽火", "袁崇焕坚守宁远，红夷大炮震退后金。"],
      ["甲申之变", "李自成攻入北京，崇祯自缢煤山。"],
      ["清军入关", "吴三桂引清兵入关，天下局势再度翻转。"],
      ["康乾盛世", "平定三藩、收复台湾，多民族国家走向巩固。"],
      ["雅克萨之战", "清军北击沙俄，尼布楚条约划定东段边界。"],
      ["闭关锁国", "海禁日严，古老帝国与工业革命擦肩而过。"],
      ["鸦片战争", "炮舰叩开国门，中国被迫步入近代。"],
      ["太平天国", "金田起义席卷半壁，旧秩序遭受重创。"],
      ["洋务运动", "师夷长技以自强，近代工业艰难起步。"],
      ["甲午海战", "黄海怒涛中北洋水师覆没，民族危机空前深重。"],
    ],
    minions: [
      makeMinionTemplate("ming_qing", "八旗铁骑", "cavalry", 1.40, "sepia(0.3) saturate(0.76) brightness(0.92)"),
      makeMinionTemplate("ming_qing", "绿营兵卒", "guard", 1.40, "sepia(0.25) saturate(0.75) brightness(0.92)"),
      makeMinionTemplate("ming_qing", "湘军甲士", "brute", 1.40, "sepia(0.22) saturate(0.78) brightness(0.9)"),
      makeMinionTemplate("ming_qing", "洋枪队弩手", "archer", 1.42, "sepia(0.35) saturate(0.7) brightness(0.92)"),
    ],
    bosses: [
      makeBossTemplate("aobai", "八旗骁将·鳌拜", "guard", "SSR", 1.46, "sepia(0.28) saturate(0.82) brightness(0.92)", 1.18),
      makeBossTemplate("ito", "黄海敌舰·联合舰队", "archer", "SSR", 1.44, "sepia(0.35) saturate(0.75) brightness(0.9)", 1.16),
      makeBossTemplate("qing_guard", "旧朝试炼·铁甲统领", "guard", "UR", 1.54, "sepia(0.32) saturate(0.8) brightness(0.9)", 1.26, true),
    ],
  },
  {
    id: "modern_awakening",
    era: "近代",
    title: "觉醒求索",
    subtitle: "从救亡图存到民族复兴",
    theme: "awakening",
    weather: "rain",
    accent: "#e36b67",
    tint: "rgba(132, 42, 42, 0.22)",
    sky: "rgba(255, 138, 112, 0.15)",
    fog: "rgba(74, 42, 44, 0.24)",
    emblem: "炬",
    enemyFilter: "hue-rotate(320deg) saturate(0.8) brightness(0.9)",
    beats: [
      ["戊戌变法", "百日维新虽败，救亡图存的思想火种已燃。"],
      ["辛亥革命", "武昌枪响，两千余年帝制走向终结。"],
      ["五四风雷", "青年学子走上街头，民主与科学响彻神州。"],
      ["红船启航", "南湖红船之上，新的革命道路悄然起笔。"],
      ["万里长征", "翻雪山过草地，信念在绝境中淬炼成钢。"],
      ["浴血抗战", "四万万同胞共赴国难，山河终迎黎明。"],
      ["开国大典", "礼炮声中，新中国在东方站起。"],
      ["改革开放", "春潮涌动，沿海窗口连通世界。"],
      ["神舟问天", "火箭划破长空，千年飞天梦照进现实。"],
      ["薪火相传", "回望来路，新的时代篇章由后来者续写。"],
    ],
    minions: [
      makeMinionTemplate("modern_awakening", "旧制巡勇", "guard", 1.46, "hue-rotate(322deg) saturate(0.75) brightness(0.9)"),
      makeMinionTemplate("modern_awakening", "北洋新军", "cavalry", 1.48, "hue-rotate(330deg) saturate(0.78) brightness(0.9)"),
      makeMinionTemplate("modern_awakening", "暗夜哨兵", "brute", 1.46, "hue-rotate(312deg) saturate(0.74) brightness(0.88)"),
      makeMinionTemplate("modern_awakening", "旧式枪手", "archer", 1.48, "hue-rotate(326deg) saturate(0.76) brightness(0.9)"),
    ],
    bosses: [
      makeBossTemplate("beiyang", "旧制余晖·北洋督军", "cavalry", "SSR", 1.52, "hue-rotate(325deg) saturate(0.8) brightness(0.9)", 1.18),
      makeBossTemplate("invader", "烽火年代·侵略军统领", "guard", "SSR", 1.50, "hue-rotate(318deg) saturate(0.82) brightness(0.88)", 1.18),
      makeBossTemplate("dawn_guard", "黎明试炼·暗夜魔将", "brute", "UR", 1.60, "hue-rotate(328deg) saturate(0.84) brightness(0.9)", 1.26, true),
    ],
  },
  {
    id: "new_chapter",
    era: "新篇",
    title: "薪火长明",
    subtitle: "千年回望，故事仍在继续",
    theme: "imperial",
    weather: "stars",
    accent: "#ffd56a",
    tint: "rgba(168, 122, 34, 0.18)",
    sky: "rgba(255, 226, 146, 0.16)",
    fog: "rgba(80, 62, 28, 0.16)",
    emblem: "星",
    enemyFilter: "hue-rotate(185deg) saturate(0.9) brightness(1.02)",
    beats: [
      ["星河回望", "千年烽烟化作长河，英雄与黎民共同写下华夏篇章。"],
      ["丝路新程", "驼铃化为汽笛，古老商道连接更广阔的世界。"],
      ["匠心传承", "青铜、瓷器与代码相遇，匠人精神生生不息。"],
      ["山河锦绣", "绿水青山铺展画卷，万家灯火映照安宁。"],
      ["九天揽月", "从观星台到空间站，仰望星空从未停止。"],
      ["四海通途", "桥梁穿山越海，远方不再遥远。"],
      ["文脉绵延", "汉字、诗词与典籍在新时代焕发新生。"],
      ["守望相助", "风雨来临时，总有人挺身而出守护家园。"],
      ["少年逐梦", "书声与代码声交织，新的故事正在发芽。"],
      ["薪火长明", "每一代人都接过火把，把明天照得更亮。"],
    ],
    minions: [
      makeMinionTemplate("new_chapter", "星火卫士", "guard", 1.56, "hue-rotate(190deg) saturate(0.88) brightness(1.02)"),
      makeMinionTemplate("new_chapter", "云帆骑士", "cavalry", 1.58, "hue-rotate(178deg) saturate(0.9) brightness(1.0)"),
      makeMinionTemplate("new_chapter", "青岚重甲", "brute", 1.56, "hue-rotate(200deg) saturate(0.86) brightness(0.98)"),
      makeMinionTemplate("new_chapter", "流光弓手", "archer", 1.58, "hue-rotate(186deg) saturate(0.92) brightness(1.04)"),
    ],
    bosses: [
      makeBossTemplate("bronze_colossus", "时之试炼·青铜巨像", "guard", "SSR", 1.64, "hue-rotate(192deg) saturate(0.9) brightness(0.98)", 1.20),
      makeBossTemplate("star_guard", "星海巡游·流光骑将", "cavalry", "SSR", 1.62, "hue-rotate(180deg) saturate(0.92) brightness(1.0)", 1.18),
      makeBossTemplate("heaven_artisan", "星河守望·天工神将", "brute", "UR", 1.72, "hue-rotate(188deg) saturate(0.95) brightness(1.02)", 1.28, true),
    ],
  },
];

export const HISTORY_CHAPTERS = HISTORY_CHAPTER_DEFS.map((chapter, index) => ({
  ...chapter,
  index,
  chapterNumber: index + 1,
  fromStage: index * 100 + 1,
  toStage: index === HISTORY_CHAPTER_DEFS.length - 1 ? null : (index + 1) * 100,
  beats: chapter.beats.map(([title, narrative], beatIndex) => ({
    title,
    narrative,
    beatIndex,
    number: beatIndex + 1,
  })),
}));

export function getHistoryChapter(stage) {
  const s = Math.max(1, Math.floor(Number(stage) || 1));
  const index = Math.min(HISTORY_CHAPTERS.length - 1, Math.floor((s - 1) / 100));
  return HISTORY_CHAPTERS[index];
}

export function getHistoryStory(stage) {
  const s = Math.max(1, Math.floor(Number(stage) || 1));
  const chapter = getHistoryChapter(s);
  const rawLocal = Math.max(0, s - chapter.fromStage);
  const local = chapter.toStage === null ? rawLocal % 100 : Math.min(99, rawLocal);
  const beatIndex = Math.min(chapter.beats.length - 1, Math.floor(local / 10));
  const beat = chapter.beats[beatIndex];
  return {
    chapterId: chapter.id,
    chapterIndex: chapter.index,
    chapterNumber: chapter.chapterNumber,
    era: chapter.era,
    chapterTitle: chapter.title,
    chapterSubtitle: chapter.subtitle,
    emblem: chapter.emblem,
    beatIndex,
    beatNumber: beatIndex + 1,
    totalBeats: chapter.beats.length,
    beatTitle: beat.title,
    narrative: beat.narrative,
    beatProgress: (local % 10) + 1,
    progressInChapter: local + 1,
    stage: s,
  };
}

export function getHistoryScene(stage) {
  const chapter = getHistoryChapter(stage);
  return {
    chapterId: chapter.id,
    theme: chapter.theme,
    weather: chapter.weather,
    accent: chapter.accent,
    tint: chapter.tint,
    sky: chapter.sky,
    fog: chapter.fog,
    emblem: chapter.emblem,
    banner: `${chapter.era} · ${chapter.title}`,
    filter: chapter.enemyFilter || "",
  };
}

// Restrained weekly challenges (slow, balanced pace; combat gives Copper Coins, Token/Recruit gives modest Spark)
export const WEEKLY_EVENTS = [
  {
    id: "combat_week",
    name: "群雄讨伐周（打怪产铜钱）",
    desc: "本周主线推图、挂机刷怪或燃塔累计胜场，领取铜钱军饷奖励！",
    metric: "combatWins",
    milestones: [
      { target: 50,   reward: { emberCoin: 3000 },   label: "胜 50 场" },
      { target: 200,  reward: { emberCoin: 12000 },  label: "胜 200 场" },
      { target: 500,  reward: { emberCoin: 40000 },  label: "胜 500 场" },
      { target: 1000, reward: { emberCoin: 120000 }, label: "胜 1000 场" },
    ],
  },
  {
    id: "recruit_week",
    name: "点将招募周（Token火种返利）",
    desc: "本周在点将台累计招募武将，达到指定抽数返还适量火种！",
    metric: "recruitCount",
    milestones: [
      { target: 10,  reward: { spark: 50 },  label: "10 抽" },
      { target: 25,  reward: { spark: 100 }, label: "25 抽" },
      { target: 50,  reward: { spark: 150 }, label: "50 抽" },
      { target: 100, reward: { spark: 250 }, label: "100 抽" },
    ],
  },
  {
    id: "burn_week",
    name: "算力燃烧周（Token专属）",
    desc: "本周累计燃烧有效 Token，领取节制版火种补给！",
    metric: "burnedTokens",
    milestones: [
      { target: 100000,  reward: { spark: 50 },  label: "100K Token" },
      { target: 500000,  reward: { spark: 100 }, label: "500K Token" },
      { target: 1500000, reward: { spark: 180 }, label: "1.5M Token" },
      { target: 4000000, reward: { spark: 300 }, label: "4.0M Token" },
    ],
  },
];

export function getWeeklyEventByDate(date = new Date()) {
  const epochWeeks = Math.floor(date.getTime() / (7 * 24 * 3600 * 1000));
  const idx = Math.abs(epochWeeks) % WEEKLY_EVENTS.length;
  return { ...WEEKLY_EVENTS[idx], weekId: epochWeeks };
}

export function computeFactionAura(generalIds) {
  const counts = { qun: 0, wei: 0, shu: 0, wu: 0 };
  for (const id of generalIds) {
    const g = GENERAL_MAP[id];
    if (g) counts[g.faction]++;
  }
  const activeFactions = Object.values(counts).filter((c) => c > 0).length;
  const maxSame = Math.max(...Object.values(counts));
  if (maxSame >= 5) return { label: "五将同心", atkPct: 25, hpPct: 25, ctrlHit: 0 };
  if (maxSame === 4) return { label: "四柱擎天", atkPct: 15, hpPct: 15, ctrlHit: 0 };
  if (maxSame === 3) return { label: "三杰阵营", atkPct: 10, hpPct: 10, ctrlHit: 0 };
  if (activeFactions >= 3) return { label: "群雄混搭", atkPct: 12, hpPct: 12, ctrlHit: 6 };
  return { label: "无阵营光环", atkPct: 0, hpPct: 0, ctrlHit: 0 };
}

const BOSS_TITLES = [
  "虎牢关·魔神吕布",
  "赤壁·烈焰周瑜",
  "五丈原·卧龙诸葛",
  "官渡·魏武曹操",
  "合肥·江东小霸王",
  "429限流·董卓暴君",
  "OOM吞噬·鬼才司马",
];

function makeEnemyUnit(template, pos, level, scaleMult, rarityOverride) {
  const g = template.skills ? template : null;
  const rMult = rarityOverride
    ? RARITIES[rarityOverride].baseMult
    : (g ? RARITIES[g.rarity].baseMult : 0.85);
  const lvFactor = 1 + (level - 1) * 0.16 + Math.pow(Math.max(0, level - 1), 1.42) * 0.05;
  const m = lvFactor * scaleMult * rMult;

  const base = template.base;
  return {
    id: template.id,
    name: template.name,
    sprite: template.sprite,
    faction: template.faction ?? "qun",
    role: template.role ?? "warrior",
    rarity: rarityOverride ?? template.rarity ?? "R",
    isMinion: !g,
    boss: !!template.boss,
    grand: !!template.grand,
    faceLeft: !!template.faceLeft,
    visualScale: template.visualScale || 1,
    filter: template.filter || "",
    pos,
    level,
    star: Math.min(25, 1 + Math.floor(level / 80)),
    unlockedTier: level >= 700 ? 4 : level >= 300 ? 3 : level >= 100 ? 2 : 1,
    stats: {
      hp: Math.round(base.hp * m),
      atk: Math.round(base.atk * m),
      def: Math.round(base.def * (1 + (level - 1) * 0.08) * scaleMult),
      spd: Math.round((base.spd ?? 100) + Math.min(80, level * 0.08)),
      crit: base.crit ?? 8,
      cdmg: base.cdmg ?? 150,
      armorPen: base.armorPen ?? 5,
      dmgRed: Math.min(55, (base.dmgRed ?? 5) + Math.floor(level / 120)),
      ctrlHit: base.ctrlHit ?? 5,
      ctrlRes: Math.min(55, (base.ctrlRes ?? 5) + Math.floor(level / 150)),
    },
  };
}

function resolveStageBg(stage, activeMapId = null) {
  if (activeMapId && BATTLE_MAP_BY_ID[activeMapId]) {
    return BATTLE_MAP_BY_ID[activeMapId].bg;
  }
  return getHighestUnlockedMap(stage).bg;
}

function resolveChapterBoss(spec) {
  if (!spec) return null;
  if (spec.generalId) {
    const base = GENERAL_MAP[spec.generalId];
    if (!base) return null;
    return {
      ...base,
      name: spec.name || base.name,
      rarity: spec.rarity || base.rarity,
      boss: true,
      grand: !!spec.grand,
      visualScale: spec.visualScale || 1.14,
    };
  }
  return { ...spec, boss: true, grand: !!spec.grand };
}

export const BATTLE_MAPS = [
  { id: "map_1",    unlockStage: 1,    chapterId: "pre_qin",          era: "先秦",       name: "涿鹿古关", region: "逐鹿中原", desc: "炎黄会盟涿鹿之野，青铜初火照亮华夏第一个黎明。", bg: "page/backgrounds/bg_hulao.png" },
  { id: "map_100",  unlockStage: 100,  chapterId: "qin_han",          era: "秦汉",       name: "长城边塞", region: "万里河山", desc: "秦筑长城汉通丝路，烽燧驼铃共守一统山河。",     bg: "page/backgrounds/bg_guandu.png" },
  { id: "map_200",  unlockStage: 200,  chapterId: "three_kingdoms",   era: "三国",       name: "赤壁火海", region: "长江南岸", desc: "东风起处铁索连船，百战火海映照三分天下。",     bg: "page/backgrounds/bg_chibi.png" },
  { id: "map_300",  unlockStage: 300,  chapterId: "jin_nanbei",       era: "两晋南北朝", name: "江南烟水", region: "六朝金陵", desc: "衣冠南渡烟雨楼台，南北对峙三百年风云。",       bg: "page/backgrounds/bg_changban.png" },
  { id: "map_400",  unlockStage: 400,  chapterId: "sui_tang",         era: "隋唐",       name: "长安盛景", region: "关中帝京", desc: "大运河连通南北，长安灯火万国来朝。",           bg: "page/backgrounds/bg_jingzhou.png" },
  { id: "map_500",  unlockStage: 500,  chapterId: "five_dynasties",   era: "五代十国",   name: "乱世烽原", region: "中原藩镇", desc: "五十三年更迭不休，藩镇烽火燃遍中原。",         bg: "page/backgrounds/bg_yiling.png" },
  { id: "map_600",  unlockStage: 600,  chapterId: "song_liao_jin",    era: "宋辽金夏",   name: "北境雪原", region: "燕云边塞", desc: "澶渊盟约难消干戈，宋辽金夏并立北疆。",         bg: "page/backgrounds/bg_qishan.png" },
  { id: "map_700",  unlockStage: 700,  chapterId: "yuan_ming",        era: "元明",       name: "海疆帆影", region: "东南海疆", desc: "铁骑踏遍欧亚，宝船扬帆西洋，日月重开新天。",   bg: "page/backgrounds/bg_wuzhang.png" },
  { id: "map_800",  unlockStage: 800,  chapterId: "ming_qing",        era: "明清",       name: "边关暮色", region: "山海关外", desc: "紫禁城钟鼓与关外铁骑，帝国斜阳映照山河。",     bg: "page/backgrounds/bg_xuchang.png" },
  { id: "map_900",  unlockStage: 900,  chapterId: "modern_awakening", era: "近代",       name: "觉醒长夜", region: "神州大地", desc: "列强环伺山河破碎，仁人志士于长夜中寻路。",     bg: "page/backgrounds/bg_luoyang.png" },
  { id: "map_1000", unlockStage: 1000, chapterId: "new_chapter",      era: "新篇",       name: "星河金殿", region: "薪火新程", desc: "千年烽烟化作长河，薪火相传再启新篇。",         bg: "page/backgrounds/bg_imperial.png" },
];

export const BATTLE_MAP_BY_ID = Object.fromEntries(BATTLE_MAPS.map((m) => [m.id, m]));

export function getHighestUnlockedMap(mainStage) {
  const s = Math.max(1, Math.floor(mainStage || 1));
  let best = BATTLE_MAPS[0];
  for (const m of BATTLE_MAPS) {
    if (s >= m.unlockStage) best = m;
  }
  return best;
}

export function getNewlyUnlockedMap(prevStage, nextStage) {
  let unlocked = null;
  for (const m of BATTLE_MAPS) {
    if (prevStage < m.unlockStage && nextStage >= m.unlockStage) {
      unlocked = m;
    }
  }
  return unlocked;
}

export function generateMainStageWave(stage, activeMapId = null) {
  const s = Math.max(1, Math.floor(stage));
  const isGrandBoss = s % 100 === 0;
  const isBoss = !isGrandBoss && s % 10 === 0;
  const isMiniElite = !isGrandBoss && !isBoss && s % 5 === 0;
  const count = s <= 2 ? 2 : s <= 5 ? 3 : s <= 12 ? 4 : 5;
  const chapter = getHistoryChapter(s);
  const story = getHistoryStory(s);
  const scene = getHistoryScene(s);

  // Tighter progression so Bosses at every 10th stage form meaningful walls
  const enemyLevel = Math.max(1, Math.round(s <= 4 ? s : 4 + (s - 4) * 1.75));
  const scaleMult = isGrandBoss ? 2.20 : isBoss ? 1.65 : isMiniElite ? 1.22 : 0.95;

  const units = [];
  const minions = chapter.minions;
  if (isGrandBoss || isBoss) {
    const grandSpec = chapter.bosses.find((b) => b.grand) || chapter.bosses[chapter.bosses.length - 1];
    const regularBosses = chapter.bosses.filter((b) => !b.grand);
    const regularSpec = regularBosses[(Math.max(1, Math.floor(s / 10)) - 1) % Math.max(1, regularBosses.length)] || grandSpec;
    const bossTpl = resolveChapterBoss(isGrandBoss ? grandSpec : regularSpec) || resolveChapterBoss(grandSpec);
    units.push(makeEnemyUnit(
      bossTpl,
      1,
      enemyLevel + (isGrandBoss ? 6 : 2),
      scaleMult,
      bossTpl.rarity
    ));
    for (let pos = 2; pos <= count; pos++) {
      const mTpl = minions[(s + pos) % minions.length];
      units.push(makeEnemyUnit(mTpl, pos, enemyLevel, scaleMult * 0.82));
    }
  } else if (isMiniElite) {
    const baseMinion = minions[(s + 1) % minions.length];
    const eliteTpl = {
      ...baseMinion,
      id: `${baseMinion.id}_elite`,
      name: `精锐·${baseMinion.name}`,
      rarity: "SR",
      boss: true,
      visualScale: (baseMinion.visualScale || 1) * 1.08,
    };
    units.push(makeEnemyUnit(eliteTpl, 1, enemyLevel + 1, scaleMult, "SR"));
    for (let pos = 2; pos <= count; pos++) {
      const mTpl = minions[(s + pos) % minions.length];
      units.push(makeEnemyUnit(mTpl, pos, enemyLevel, scaleMult * 0.88));
    }
  } else {
    for (let pos = 1; pos <= count; pos++) {
      const mTpl = minions[(s + pos - 1) % minions.length];
      units.push(makeEnemyUnit(mTpl, pos, enemyLevel, scaleMult));
    }
  }

  const bg = resolveStageBg(s, activeMapId);

  const title = isGrandBoss
    ? `第 ${s} 关 · ${story.era}终章【${units[0].name}】`
    : isBoss
      ? `第 ${s} 关 · ${story.beatTitle}【${units[0].name}】`
      : isMiniElite
        ? `第 ${s} 关 · 精英【${units[0].name}】`
        : `第 ${s} 关 · ${story.era}·${story.beatTitle}`;

  return {
    kind: "stage",
    stage: s,
    title,
    isElite: isBoss || isMiniElite,
    isGrandBoss,
    bg,
    story,
    scene,
    enemies: units,
    reward: {
      emberCoin: Math.round(48 * Math.pow(1.045, Math.min(s, 300)) + s * 22),
    },
  };
}

export function generateFarmWave(mainStage, activeMapId = null) {
  const s = Math.max(1, Math.floor(mainStage));
  const farmStage = Math.max(1, s - 1);
  const count = s <= 2 ? 2 : s <= 6 ? 3 : 4;
  const enemyLevel = Math.max(1, Math.round(farmStage <= 4 ? farmStage : 4 + (farmStage - 4) * 1.45));
  const scaleMult = 0.72;
  const chapter = getHistoryChapter(s);
  const story = getHistoryStory(s);
  const scene = getHistoryScene(s);
  const units = [];
  for (let pos = 1; pos <= count; pos++) {
    const mTpl = chapter.minions[(s + pos) % chapter.minions.length];
    units.push(makeEnemyUnit(mTpl, pos, enemyLevel, scaleMult));
  }
  return {
    kind: "farm",
    stage: s,
    title: `第 ${s} 关前哨 · ${story.era}·${story.beatTitle}（挂机刷怪）`,
    bg: resolveStageBg(s, activeMapId),
    story,
    scene,
    enemies: units,
    reward: {
      emberCoin: Math.round(28 * Math.pow(1.045, Math.min(s, 300)) + s * 14),
    },
  };
}

const TOWER_AFFIXES = [
  { id: "normal",   name: "标准战阵", desc: "无特殊环境词缀" },
  { id: "ironwall", name: "铁壁守卫", desc: "敌方全体减伤额外 +12%" },
  { id: "frenzy",   name: "狂怒先机", desc: "敌方前排开局获得 50 点怒气" },
  { id: "frost",    name: "寒霜侵蚀", desc: "敌方控制命中 +12%" },
  { id: "swift",    name: "疾风骤雨", desc: "敌方全体速度 +15" },
];

export function generateTowerFloor(floor) {
  const f = Math.max(1, Math.floor(floor));
  const towerNum = Math.floor((f - 1) / 10) + 1;
  const subFloor = ((f - 1) % 10) + 1;
  const isBoss = subFloor === 10 || subFloor === 5;
  const affix = subFloor === 10
    ? TOWER_AFFIXES[1 + (towerNum % (TOWER_AFFIXES.length - 1))]
    : f >= 10
      ? TOWER_AFFIXES[f % TOWER_AFFIXES.length]
      : TOWER_AFFIXES[0];

  const enemyLevel = Math.max(3, Math.round(f * 2.5 + 2));
  const scaleMult = subFloor === 10 ? 1.55 : subFloor === 5 ? 1.28 : 1.05;
  const count = f <= 2 ? 3 : f <= 5 ? 4 : 5;

  const units = [];
  const genCount = subFloor === 10 ? Math.min(5, 2 + Math.floor(towerNum / 2)) : subFloor === 5 ? 2 : (f >= 15 ? 2 : 1);
  for (let pos = 1; pos <= count; pos++) {
    if (pos <= genCount) {
      const g = GENERALS[(f * 7 + pos * 11) % GENERALS.length];
      const u = makeEnemyUnit(g, pos, enemyLevel + (pos === 1 && isBoss ? 3 : 0), scaleMult);
      if (affix.id === "ironwall") u.stats.dmgRed = Math.min(65, u.stats.dmgRed + 12);
      if (affix.id === "frost") u.stats.ctrlHit += 12;
      if (affix.id === "swift") u.stats.spd += 15;
      if (affix.id === "frenzy" && pos <= 2) u.startRage = 50;
      units.push(u);
    } else {
      const m = ENEMY_MINIONS[(f + pos) % ENEMY_MINIONS.length];
      const u = makeEnemyUnit(m, pos, enemyLevel, scaleMult * 0.90);
      if (affix.id === "ironwall") u.stats.dmgRed = Math.min(65, u.stats.dmgRed + 12);
      if (affix.id === "swift") u.stats.spd += 15;
      units.push(u);
    }
  }

  return {
    kind: "tower",
    floor: f,
    towerNum,
    subFloor,
    label: `${towerNum}-${subFloor}`,
    title: `通天燃塔 ${towerNum}-${subFloor}层${subFloor === 10 ? "（镇塔统领）" : subFloor === 5 ? "（精英守卫）" : ""}`,
    affix,
    isBoss,
    bg: "page/backgrounds/bg_tower.png",
    enemies: units,
    reward: {
      emberCoin: Math.round(180 * Math.pow(1.05, Math.min(f, 250)) + f * 60),
      bonusShards: subFloor === 10 ? 20 : subFloor === 5 ? 8 : 0,
    },
  };
}
