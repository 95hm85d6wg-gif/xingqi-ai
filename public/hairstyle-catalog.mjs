export const hairstyleGroups = [
  { id: 'short', label: '短发' },
  { id: 'parted', label: '分缝与后梳' },
  { id: 'medium', label: '波波与中发' },
  { id: 'long', label: '长发与层次' },
  { id: 'curl', label: '卷发纹理' },
  { id: 'tied', label: '扎发与编发' },
];

const byGroup = {
  short: [
    ['textured-crop', '纹理短碎', '打碎层次，头顶微蓬，刘海轻薄自然。', '短碎 碎盖 textured crop', true],
    ['buzz-cut', '圆寸', '全头长度接近，极短发茬沿头型自然分布。', '寸头 板寸 buzz cut', true],
    ['crew-cut', '平头', '头顶短而略立，两侧更短，前顶部稍长。', '短平头 crew cut'],
    ['french-crop', '法式短碎', '顶部向前整理，额前留一条平整短刘海，两侧收短。', '法式短发 french crop'],
    ['low-fade', '低渐层', '从耳周和后颈向上柔和渐长，保留头顶纹理。', '低渐变 低渐层短发 low fade'],
    ['undercut', '两侧短削', '侧面短削，头顶留长，长短交界清楚。', '两边铲 两侧铲短 undercut'],
    ['pixie', '精灵短发', '耳后与后颈剪短，顶部轻薄，刘海斜向一侧。', '精灵头 超短发 pixie', true],
    ['faux-hawk', '短莫霍克', '两侧层次收短，留一条从额前延伸至头顶的立体发脊。', '假莫霍克 faux hawk'],
  ],
  parted: [
    ['side-part', '三七侧分', '三七比例分缝，较长一侧顺着发流向侧后梳。', '37分 侧分 side part', true],
    ['middle-part', '中分帘发', '中间分缝，两侧前发形成向外翻的帘状弧线。', '中分 中分帘 curtain hair', true],
    ['quiff', '飞机头', '额前短发向上略往后立起，顶部紧凑、两侧收短。', '翘前发 quiff'],
    ['slick-back', '贴服背头', '头发贴着头型整体后梳，前额露出，梳痕细密。', '大背头 油头 slick back'],
    ['pompadour', '蓬巴杜', '额前抬高并向后卷成饱满弧面，两侧收窄。', '复古高背头 庞巴度 pompadour'],
    ['comma-fringe', '逗号刘海', '偏分，额前留一束向内弯的逗号形发束。', '韩式 逗号头 comma fringe'],
    ['ivy-league', '常春藤短发', '整洁短侧与低贴的短侧分，顶部只留少量长度。', '常春藤头 学院短发 ivy league'],
    ['micro-part', '微分碎盖', '额前做轻薄碎刘海，只留一道浅浅的偏分。', '微分 碎盖 韩式短碎', true],
  ],
  medium: [
    ['layered-lob', '齐肩层次', '发尾及肩，脸侧做轻层次，发尾自然微弯。', '中长发 齐肩发 layered lob', true],
    ['chin-bob', '齐下巴波波', '发尾齐下巴，直顺，轮廓平整。', 'bobo 波波头 一刀切 blunt bob', true],
    ['french-bob', '法式波波', '长度停在下颌附近，短刘海配微波纹发尾。', '法式短波波 french bob'],
    ['long-bob', '锁骨波波', '发尾落在锁骨附近，前发略长，后发利落。', '锁骨发 长波波 lob long bob'],
    ['c-curl-lob', '锁骨内扣', '锁骨长度加渐进层次，发尾呈清晰的 C 形内扣。', 'C弯 C卷 内扣锁骨发 c curl'],
    ['wolf-cut', '狼尾层次', '顶部多层且有蓬松纹理，后部发尾留长并收薄。', '狼尾 狼剪 wolf cut', true],
    ['jellyfish', '水母头', '上层齐下巴并形成圆弧，下层是显著更长的直发。', '双层剪 水母剪 jellyfish'],
    ['mullet', '鲻鱼头', '额前与鬓角较短，后颈发尾明显留长，前后长度对比清楚。', '鲻鱼发 鲻鱼剪 mullet'],
  ],
  long: [
    ['soft-waves', '长发大波浪', '中分长发，两侧以宽幅 S 形大卷落下。', '大波浪 长卷发 loose waves', true],
    ['long-straight', '中分长直', '从头顶直顺垂到胸前，正中分缝、发尾整齐。', '黑长直 直发 long straight'],
    ['hime-cut', '公主切', '齐刘海，脸侧两束在下颌处平切，后部保持长直。', '姬发 姬发式 hime cut'],
    ['butterfly-cut', '蝴蝶层次', '脸侧分层更短，从颧骨和下颌向外翻，底层仍然很长。', '蝴蝶剪 蝴蝶发 butterfly cut'],
    ['long-face-framing', '长发修脸层次', '从下颌线渐进做薄，两侧发束顺势接入原有长发。', '修脸剪 长层次 face framing'],
    ['curtain-bangs', '八字刘海长发', '中分刘海从眼侧向外弯到颧骨，后部保留长发。', '八字刘海 幕帘刘海 curtain bangs'],
    ['wispy-bangs', '空气刘海长发', '眉线上留几束轻薄刘海，可看见部分额头，后部留长。', '空气刘海 薄刘海 wispy bangs'],
  ],
  curl: [
    ['beach-waves', '海盐波浪', '从中段开始形成松散且不规则的波浪，根部较直。', '海滩波浪 沙滩卷 beach waves'],
    ['tight-perm', '羊毛卷', '从发根到发尾都是细密小 S 卷，整体蓬松。', '小卷 羊毛烫 tight perm', true],
    ['curly-top', '短卷顶', '自然短卷集中在头顶，耳侧及后颈明显更短。', '泡面短卷 短烫 curly top'],
    ['spiral-curls', '螺旋卷', '每束卷发呈有弹性的明显螺旋，保留卷束间的分离感。', '弹簧卷 螺丝卷 ringlets spiral curls'],
    ['afro', '自然蓬松卷', '细密紧卷从头部均匀蓬开，形成完整圆形轮廓。', '非洲卷 afro 紧卷'],
    ['finger-waves', '复古手推波纹', '发丝贴服成连续 S 波，波峰与波谷清晰。', '手推波 油纹 finger waves'],
  ],
  tied: [
    ['high-ponytail', '高马尾', '束发点靠近后脑上部，发尾从高处垂落。', '高扎 马尾 high ponytail', true],
    ['low-ponytail', '低马尾', '束发点落在后颈，顶部顺贴，发尾从低处垂落。', '低扎 低束低马尾 low ponytail'],
    ['top-knot', '高丸子头', '发髻在头顶或后脑上部，两侧向上收紧。', '丸子头 高发髻 top knot'],
    ['low-bun', '低盘发', '后颈处卷起并固定成发髻，发尾收进发髻。', '低发髻 盘发 chignon low bun'],
    ['french-braid', '法式编发', '从头顶开始逐步加发，最后收成一股长辫。', '法式辫 法式麻花辫 french braid'],
    ['cornrows', '贴头辫', '从前额到后脑分出多条平行发区，各辫贴着头皮走向后方。', '玉米辫 贴头编辫 cornrows'],
    ['locs', '锁辫', '独立的圆柱形锁结发束从头皮垂下，保留发束间隙。', '脏辫 绳辫 locs dreadlocks'],
    ['double-braids', '双麻花辫', '从正中分开，左右各编一条三股辫。', '双编发 双辫 double braids'],
    ['half-up', '半扎公主头', '只把顶层头发向后束起，下层长发自然披散。', '半扎 半披发 half up'],
  ],
};

export const hairstylePresets = hairstyleGroups.flatMap(({ id: group }) =>
  byGroup[group].map(([id, name, description, aliases, featured = false]) => ({
    id, group, name, description, aliases, featured, image: `/hairstyles/${id}.webp`,
  })));
