const ITEM_DATA = [
  // 物品
  { id: 1000, name: '水', tag: 'shui' },
  { id: 1001, name: '铁矿', tag: 'tiek' },
  { id: 1002, name: '铜矿', tag: 'tongk' },
  { id: 1003, name: '硅石', tag: 'guik' },
  { id: 1004, name: '钛石', tag: 'taik' },
  { id: 1005, name: '石矿', tag: 'shik' },
  { id: 1006, name: '煤矿', tag: 'meik' },
  { id: 1007, name: '原油', tag: 'yyou' },
  { id: 1011, name: '可燃冰', tag: 'krb' },
  { id: 1012, name: '金伯利矿石', tag: 'jblk' },
  { id: 1013, name: '分形硅石', tag: 'fxgs' },
  { id: 1014, name: '光栅石', tag: 'gss' },
  { id: 1015, name: '刺笋结晶', tag: 'csjj' },
  { id: 1016, name: '单极磁石', tag: 'djcs' },
  { id: 1030, name: '木材', tag: 'mc' },
  { id: 1031, name: '植物燃料', tag: 'zwrl' },
  { id: 1099, name: '沙土', tag: 'shat' },
  { id: 1101, name: '铁块', tag: 'tieb' },
  { id: 1102, name: '磁铁', tag: 'ctie' },
  { id: 1103, name: '钢材', tag: 'gangc' },
  { id: 1104, name: '铜块', tag: 'tongb' },
  { id: 1105, name: '高纯硅块', tag: 'guib' },
  { id: 1106, name: '钛块', tag: 'taib' },
  { id: 1107, name: '钛合金', tag: 'thj' },
  { id: 1108, name: '石材', tag: 'shic' },
  { id: 1109, name: '高能石墨', tag: 'gnsm' },
  { id: 1110, name: '玻璃', tag: 'boli' },
  { id: 1111, name: '棱镜', tag: 'lj' },
  { id: 1112, name: '金刚石', tag: 'jgs' },
  { id: 1113, name: '晶格硅', tag: 'jgg' },
  { id: 1114, name: '精炼油', tag: 'jlyou' },
  { id: 1115, name: '塑料', tag: 'sul' },
  { id: 1116, name: '硫酸', tag: 'lsuan' },
  { id: 1117, name: '有机晶体', tag: 'yjjt' },
  { id: 1118, name: '钛晶石', tag: 'taijs' },
  { id: 1119, name: '钛化玻璃', tag: 'thbl' },
  { id: 1120, name: '氢', tag: 'qing' },
  { id: 1121, name: '重氢', tag: 'zqing' },
  { id: 1122, name: '反物质', tag: 'fwz' },
  { id: 1123, name: '石墨烯', tag: 'smx' },
  { id: 1124, name: '碳纳米管', tag: 'tnmg' },
  { id: 1125, name: '框架材料', tag: 'kjcl' },
  { id: 1126, name: '卡西米尔晶体', tag: 'kxme' },
  { id: 1127, name: '奇异物质', tag: 'qywz' },
  { id: 1128, name: '燃烧单元', tag: 'rsdy' },
  { id: 1129, name: '爆破单元', tag: 'bpdy' },
  { id: 1130, name: '晶石爆破单元', tag: 'jsbpdy' },
  { id: 1131, name: '地基', tag: 'diji' },
  { id: 1141, name: '增产剂 Mk.I', tag: 'zcj1' },
  { id: 1142, name: '增产剂 Mk.II', tag: 'zcj2' },
  { id: 1143, name: '增产剂 Mk.III', tag: 'zcj3' },
  { id: 1201, name: '齿轮', tag: 'chil' },
  { id: 1202, name: '磁线圈', tag: 'cxq' },
  { id: 1203, name: '电动机', tag: 'hmd' },
  { id: 1204, name: '电磁涡轮', tag: 'lvmd' },
  { id: 1205, name: '超级磁场环', tag: 'lanmd' },
  { id: 1206, name: '粒子容器', tag: 'lzrq' },
  { id: 1208, name: '临界光子', tag: 'ljgz' },
  { id: 1209, name: '引力透镜', tag: 'yltj' },
  { id: 1210, name: '空间翘曲器', tag: 'qqq' },
  { id: 1211, name: '黑雾引力透镜', tag: 'hyltj' },
  { id: 1301, name: '电路板', tag: 'dlb' },
  { id: 1302, name: '微晶元件', tag: 'wjyj' },
  { id: 1303, name: '处理器', tag: 'clq' },
  { id: 1304, name: '位面过滤器', tag: 'wmglq' },
  { id: 1305, name: '量子芯片', tag: 'lzxp' },
  { id: 1401, name: '电浆激发器', tag: 'djjfq' },
  { id: 1402, name: '粒子宽带', tag: 'lzkd' },
  { id: 1403, name: '湮灭约束球', tag: 'ymysq' },
  { id: 1404, name: '光子合并器', tag: 'gzhbq' },
  { id: 1405, name: '推进器', tag: 'tjq' },
  { id: 1406, name: '加力推进器', tag: 'jltjq' },
  { id: 1407, name: '动力引擎', tag: 'dlyq' },
  { id: 1501, name: '太阳帆', tag: 'tyf' },
  { id: 1502, name: '戴森球组件', tag: 'dsqzj' },
  { id: 1503, name: '小型运载火箭', tag: 'yzhj' },
  { id: 1601, name: '机枪弹箱', tag: 'zd1' },
  { id: 1602, name: '钛化弹箱', tag: 'zd2' },
  { id: 1603, name: '超合金弹箱', tag: 'zd3' },
  { id: 1604, name: '炮弹组', tag: 'pdz1' },
  { id: 1605, name: '高爆炮弹组', tag: 'pdz2' },
  { id: 1606, name: '晶石炮弹组', tag: 'pdz3' },
  { id: 1607, name: '等离子胶囊', tag: 'dlzjn' },
  { id: 1608, name: '反物质胶囊', tag: 'fwzjn' },
  { id: 1609, name: '导弹组', tag: 'dd1' },
  { id: 1610, name: '超音速导弹组', tag: 'dd2' },
  { id: 1611, name: '引力导弹组', tag: 'dd3' },
  { id: 1612, name: '干扰胶囊', tag: 'grjn1' },
  { id: 1613, name: '压制胶囊', tag: 'grjn2' },
  { id: 1801, name: '液氢燃料棒', tag: 'lanb' },
  { id: 1802, name: '氘核燃料棒', tag: 'lvb' },
  { id: 1803, name: '反物质燃料棒', tag: 'heib' },
  { id: 1804, name: '奇异湮灭燃料棒', tag: 'huangb' },
  // 建筑
  { id: 2001, name: '传送带', tag: 'csd1', model: [35] },
  { id: 2002, name: '高速传送带', tag: 'csd2', model: [36] },
  { id: 2003, name: '极速传送带', tag: 'csd3', model: [37] },
  { id: 2011, name: '分拣器', tag: 'fjq1', model: [41] },
  { id: 2012, name: '高速分拣器', tag: 'fjq2', model: [42] },
  { id: 2013, name: '极速分拣器', tag: 'fjq3', model: [43] },
  { id: 2014, name: '集装分拣器', tag: 'fjq4', model: [483] },
  { id: 2020, name: '四向分流器', tag: 'sxflq', model: [38, 39, 40] },
  { id: 2030, name: '流速监测器', tag: 'lsq', model: [208] },
  { id: 2040, name: '自动集装机', tag: 'zdjzj', model: [257] },
  { id: 2101, name: '小型储物仓', tag: 'cwc1', model: [51] },
  { id: 2102, name: '大型储物仓', tag: 'cwc2', model: [52] },
  { id: 2103, name: '行星内物流运输站', tag: 'wlysz1', model: [49] },
  { id: 2104, name: '星际物流运输站', tag: 'wlysz2', model: [50] },
  { id: 2105, name: '轨道采集器', tag: 'gdcjq', model: [117] },
  { id: 2106, name: '储液罐', tag: 'cyg', model: [121] },
  { id: 2107, name: '物流配送器', tag: 'wlpsq', model: [371] },
  { id: 2201, name: '电力感应塔', tag: 'dlgyt', model: [44] },
  { id: 2202, name: '无线输电塔', tag: 'wxsdt', model: [71] },
  { id: 2203, name: '风力涡轮机', tag: 'flwlj', model: [53] },
  { id: 2204, name: '火力发电厂', tag: 'hlfdc', model: [54] },
  { id: 2205, name: '太阳能板', tag: 'tynb', model: [55] },
  { id: 2206, name: '蓄电器', tag: 'xdq', model: [46] },
  { id: 2207, name: '蓄电器（满）', tag: 'mxdq', model: [46] },
  { id: 2208, name: '射线接收站', tag: 'sxjsz', model: [73] },
  { id: 2209, name: '能量枢纽', tag: 'nlsn', model: [45] },
  { id: 2210, name: '人造恒星', tag: 'xty', model: [56] },
  { id: 2211, name: '微型聚变发电站', tag: 'jbfdz', model: [118] },
  { id: 2212, name: '卫星配电站', tag: 'wxpdz', model: [68] },
  { id: 2213, name: '地热发电站', tag: 'dire', model: [255] },
  { id: 2301, name: '采矿机', tag: 'ckj1', model: [57] },
  { id: 2302, name: '电弧熔炉', tag: 'rongl1', model: [62] },
  { id: 2303, name: '制造台 Mk.I', tag: 'zzt1', model: [65] },
  { id: 2304, name: '制造台 Mk.II', tag: 'zzt2', model: [66] },
  { id: 2305, name: '制造台 Mk.III', tag: 'zzt3', model: [67] },
  { id: 2306, name: '抽水站', tag: 'csz', model: [60] },
  { id: 2307, name: '原油萃取站', tag: 'yycqz', model: [61] },
  { id: 2308, name: '原油精炼厂', tag: 'yyjlc', model: [63] },
  { id: 2309, name: '化工厂', tag: 'hgc1', model: [64] },
  { id: 2310, name: '微型粒子对撞机', tag: 'lzdzj', model: [69] },
  { id: 2311, name: '电磁轨道弹射器', tag: 'gdtsq', model: [72] },
  { id: 2312, name: '垂直发射井', tag: 'czfsj', model: [74] },
  { id: 2313, name: '喷涂机', tag: 'ptj', model: [120] },
  { id: 2314, name: '分馏塔', tag: 'flt', model: [119] },
  { id: 2315, name: '位面熔炉', tag: 'rongl2', model: [194] },
  { id: 2316, name: '大型采矿机', tag: 'ckj2', model: [256] },
  { id: 2317, name: '量子化工厂', tag: 'hgc2', model: [376] },
  { id: 2318, name: '重组式制造台', tag: 'zzt4', model: [456] },
  { id: 2319, name: '负熵熔炉', tag: 'rongl3', model: [457] },
  { id: 2401, name: '全息信标', tag: 'qxxb', model: [664] },
  { id: 2901, name: '矩阵研究站', tag: 'jzyjz1', model: [70] },
  { id: 2902, name: '自演化研究站', tag: 'jzyjz2', model: [455] },
  { id: 3001, name: '高斯机枪塔', tag: 'jqt', model: [374] },
  { id: 3002, name: '高频激光塔', tag: 'jgt', model: [373] },
  { id: 3003, name: '聚爆加农炮', tag: 'jnp', model: [375] },
  { id: 3004, name: '磁化电浆炮', tag: 'djp', model: [408] },
  { id: 3005, name: '导弹防御塔', tag: 'ddt', model: [407] },
  { id: 3006, name: '干扰塔', tag: 'grt', model: [422] },
  { id: 3007, name: '信号塔', tag: 'xht', model: [403] },
  { id: 3008, name: '行星护盾发生器', tag: 'hdfsq', model: [402] },
  { id: 3009, name: '战场分析基站', tag: 'fxjz', model: [453] },
  { id: 3010, name: '近程电浆塔', tag: 'djt', model: [482] },
  // 飞机 / 黑雾 / 矩阵
  { id: 5001, name: '物流运输机', tag: 'wlysj' },
  { id: 5002, name: '星际物流运输船', tag: 'wlysc' },
  { id: 5003, name: '配送运输机', tag: 'psysj' },
  { id: 5101, name: '原型机', tag: 'zdj0' },
  { id: 5102, name: '精准无人机', tag: 'zdj1' },
  { id: 5103, name: '攻击无人机', tag: 'zdj2' },
  { id: 5111, name: '护卫舰', tag: 'hwj' },
  { id: 5112, name: '驱逐舰', tag: 'qzj' },
  { id: 5201, name: '黑雾矩阵', tag: 'heit' },
  { id: 5202, name: '硅基神经元', tag: 'gjsjy' },
  { id: 5203, name: '物质重组器', tag: 'wzczq' },
  { id: 5204, name: '负熵奇点', tag: 'fsqd' },
  { id: 5205, name: '核心素', tag: 'hxs' },
  { id: 5206, name: '能量碎片', tag: 'nlsp' },
  { id: 6001, name: '电磁矩阵', tag: 'lant' },
  { id: 6002, name: '能量矩阵', tag: 'hongt' },
  { id: 6003, name: '结构矩阵', tag: 'huangt' },
  { id: 6004, name: '信息矩阵', tag: 'zit' },
  { id: 6005, name: '引力矩阵', tag: 'lvt' },
  { id: 6006, name: '宇宙矩阵', tag: 'bait' },
];

/** itemId → 模型id 列表 */
const ITEM_MODEL = {};
for (const item of ITEM_DATA) {
  if (item.model) ITEM_MODEL[item.id] = item.model;
}

/** 物品id → 物品名 */
const ITEM_NAMES = new Map();
for (const i of ITEM_DATA) {
  ITEM_NAMES.set(i.id, i.name);
}

/** 根据物品 id 返回物品名称 */
function itemName(itemId) {
  return ITEM_NAMES.get(+itemId) ?? `未知物品_${itemId}`;
}

// ─────────────────────────────────────────────────────────────
// 建筑类型判定
// ─────────────────────────────────────────────────────────────
const BELT_IDS = new Set([2001, 2002, 2003]);                  // 传送带
const INSERTER_IDS = new Set([2011, 2012, 2013, 2014]);        // 分拣器
const ASSEMBLER_IDS = new Set([                                // 需指定配方的制造类建筑
  2303, 2304, 2305, 2318, 2302, 2315, 2319, 2308, 2309, 2317, 2310,
]);
const LAB_IDS = new Set([2901, 2902]);                         // 研究站
const TURRET_IDS = new Set([3001, 3002, 3003, 3004, 3005, 3006, 3010]); // 炮台
const STATION_IDS = new Set([2103, 2104, 2316]);               // 运输站类
const HANGING_IDS = new Set([...BELT_IDS, ...INSERTER_IDS, 2313, 2030]);   // 可悬空的建筑

/** 是否 传送带 */
const isBelt = (id) => BELT_IDS.has(id);
/** 是否 分拣器 */
const isInserter = (id) => INSERTER_IDS.has(id);
/** 是否 制造类建筑 */
const isAssembler = (id) => ASSEMBLER_IDS.has(id);
/** 是否研究站 */
const isLab = (id) => LAB_IDS.has(id);
/** 是否 炮台 */
const isTurret = (id) => TURRET_IDS.has(id);
/** 是否 运输站 */
const isStation = (id) => STATION_IDS.has(id);
/** 是否 可悬空 */
const isHanging = (id) => HANGING_IDS.has(id);

export {
  ITEM_DATA,
  ITEM_NAMES,
  ITEM_MODEL,
  itemName,
  isBelt,
  isInserter,
  isAssembler,
  isLab,
  isTurret,
  isStation,
  isHanging,
};
