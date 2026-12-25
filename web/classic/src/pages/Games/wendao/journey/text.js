/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// 历练的文案：人物、章节、节点的名字与剧情、机缘。剧情依据 pkg/wendao/story.md；节点标识与 pkg/wendao/journey.go
// 一致；x、y 是节点在章节底图上的位置(百分比)。文案写成字面量 t() 调用，i18n 工具才能找到。

// 剧情里说话的人：name 是名字，portrait 是 art/Portrait 的人物，enemy 是 art/EnemyArt 的敌人；旁白没有名字。
export const getCast = (t) => ({
  narrator: { name: '' },
  master: { name: t('云渺真人'), portrait: 'master' },
  qinghe: { name: t('苏青禾'), portrait: 'qinghe' },
  linmu: { name: t('林牧'), portrait: 'linmu' },
  laohan: { name: t('老寒'), portrait: 'laohan' },
  mayor: { name: t('镇长'), portrait: 'mayor' },
  chiyan: { name: t('赤炎魔君'), portrait: 'chiyan' },
  taixu: { name: t('太虚真人'), portrait: 'taixu' },
  taixu_fallen: { name: t('太虚真人'), portrait: 'taixu_fallen' },
  yaohuang: { name: t('玄狐妖皇'), portrait: 'yaohuang' },
  master_soul: { name: t('云渺真人残魂'), portrait: 'master_soul' },
  patriarch: { name: t('幽冥老祖'), portrait: 'patriarch' },
  judge: { name: t('九幽判官'), enemy: 'judge' },
  bone: { name: t('白骨尊者'), enemy: 'lich' },
  shenyan: { name: t('沈砚'), enemy: 'death_knight' },
  slime_king: { name: t('泥沼妖王'), enemy: 'slime_king' },
  array_warden: { name: t('守阵古尊'), enemy: 'array_warden' },
});

const line = (who, text) => ({ who, text });

// 序章：在选流派之前播放。
export const getPrologue = (t) => [
  line(
    'narrator',
    t(
      '百年前，幽冥教在青岚山下撕开九幽裂隙。正道诸宗合力将它封印，问道宗也因此元气大伤。',
    ),
  ),
  line('master', t('封印……又在松动了。为师撑不了多久了。')),
  line('master', t('宗主令交给你。问道宗不能断在你手里——问道于心，莫忘。')),
  line(
    'narrator',
    t(
      '师尊坐化，弟子们各自散去，问道宗只剩一块宗主令。你从散修做起：可以先投身正道大宗，也可以等修为够了，亲手重立山门。',
    ),
  ),
];

// 五章：每个境界一章，第 c 章对应境界 c。
export const getChapterText = (t) => [
  { name: t('第一章 · 青岚初试'), place: t('青岚山') },
  { name: t('第二章 · 赤霞烽火'), place: t('赤霞原') },
  { name: t('第三章 · 寒渊'), place: t('北冥寒渊') },
  { name: t('第四章 · 万妖'), place: t('万妖林') },
  { name: t('第五章 · 幽冥'), place: t('九幽') },
];

export const getKeyText = (t) => ({
  foundation_dew: {
    name: t('筑基灵液'),
    desc: t('泥沼妖王的内丹所化，突破筑基要用'),
  },
  core_fire: {
    name: t('结丹真火'),
    desc: t('赤炎魔君留下的真火，结成金丹要用'),
  },
  nascent_lotus: {
    name: t('元婴莲'),
    desc: t('幽冥蛟守着的冰莲，凝结元婴要用'),
  },
  fox_heart: {
    name: t('天狐灵心'),
    desc: t('玄狐妖皇交出的灵心，凝结化神要用'),
  },
  guixu_core: {
    name: t('归墟星核'),
    desc: t('归墟海守阵古尊留下的星核，破境炼虚要用'),
  },
  star_jade: {
    name: t('天外星玉'),
    desc: t('天外星宫炼虚古尊遗落的界外灵玉，破境合体要用'),
  },
});

// 节点：name 名字；剧情节点的 lines 是一段对话；其他节点的 desc 是一句说明，intro 是第一次开战前的几句话。
export const getNodeText = (t) => ({
  c1_oath: {
    x: 50,
    y: 88,
    name: t('宗主令'),
    lines: [
      line(
        'narrator',
        t(
          '青岚山，问道宗。百年前这里是东域数一数二的大宗，如今山门只剩半截牌坊。',
        ),
      ),
      line('master', t('封印……又在松动了。为师撑不了多久了。')),
      line('master', t('宗主令交给你。问道宗不能断在你手里——问道于心，莫忘。')),
      line(
        'narrator',
        t(
          '你接过宗主令，对着空荡荡的大殿行了一礼。师尊留下的一点积蓄，就从这里开始。',
        ),
      ),
    ],
  },
  c1_backhill: {
    x: 26,
    y: 78,
    name: t('后山异动'),
    desc: t('后山的灵田被一只青泥怪糟蹋了，先拿它练练手。'),
    intro: [line('narrator', t('泥地里鼓起一个青色的包，冲你吐出一口泥浆。'))],
  },
  c1_town: {
    x: 56,
    y: 68,
    name: t('落枫镇'),
    lines: [
      line('mayor', t('仙师来得正好！林子里的山魈越来越多，夜里还下山抢粮。')),
      line(
        'qinghe',
        t('不止山魈。黑松林的草木一夜之间枯了大片，像是被什么东西吸干了灵气。'),
      ),
      line(
        'qinghe',
        t(
          '我叫苏青禾，在林子里采了十年药。你要进黑松林？跟紧我，别踩着那片灰叶子。',
        ),
      ),
      line('narrator', t('镇民凑了些灵草相谢。')),
    ],
  },
  c1_imps: {
    x: 40,
    y: 56,
    name: t('山魈作乱'),
    desc: t('两只山魈拦在林道上，龇着牙不肯让路。'),
  },
  c1_herbs: {
    x: 13,
    y: 52,
    name: t('黑松林药圃'),
    desc: t('苏青禾说的野生药圃，隔几个时辰就能再采一轮灵草。'),
  },
  c1_moths: {
    x: 64,
    y: 46,
    name: t('毒蛾林'),
    desc: t('毒蛾精在松林间散播毒粉，草木都枯黄了。'),
  },
  c1_chief: {
    x: 24,
    y: 35,
    name: t('山魈王'),
    desc: t('山魈的首领占了一处山洞，身边堆着抢来的财物。'),
    intro: [line('qinghe', t('小心，它手里那根骨棒……是镇上猎户的。'))],
  },
  c1_bones: {
    x: 80,
    y: 36,
    name: t('乱葬岗'),
    desc: t('林边乱葬岗里的枯骨竟自己爬了起来——有阴气在作祟。'),
  },
  c1_valley: {
    x: 54,
    y: 27,
    name: t('雾隐谷'),
    lines: [
      line('qinghe', t('阴气是从雾隐谷里冒出来的。')),
      line(
        'narrator',
        t(
          '谷口的镇墓石兽睁开了眼。它的石甲上刻着一道崭新的符文，笔画工整，绝不是妖物能刻出来的。',
        ),
      ),
      line('qinghe', t('谁会去唤醒一尊镇墓兽？……谷底有声音，像是泥沼在翻涌。')),
    ],
  },
  c1_gargoyle: {
    x: 32,
    y: 17,
    name: t('镇墓石兽'),
    desc: t('石兽守着谷口，一身石甲刀枪难入。'),
  },
  c1_boss: {
    x: 56,
    y: 9,
    name: t('泥沼妖王'),
    desc: t('谷底的泥沼里盘踞着一头妖王，吞下的阴气就快让它化形了。'),
    intro: [
      line(
        'narrator',
        t('泥沼翻起一张巨口。妖王的眼睛里，有九幽的黑色在流动。'),
      ),
      line('slime_king', t('人……修士……吃了你，本王就能化形！')),
    ],
  },
  c1_rift: {
    x: 82,
    y: 13,
    name: t('九幽裂隙'),
    lines: [
      line(
        'narrator',
        t('妖王倒下，泥沼退去，露出一道漆黑的裂缝——正是百年前封印的九幽裂隙。'),
      ),
      line(
        'narrator',
        t('裂隙里涌出的不是实物，而是一层层幻境。宗门典籍称之为「九幽秘境」。'),
      ),
      line('qinghe', t('宗主，妖王的内丹化成了一滴灵液……这是筑基灵液！')),
      line('qinghe', t('宗门缺个打理药圃的人。若不嫌弃，我跟你上山。')),
      line('narrator', t('突破筑基之后，才能走出青岚山。')),
    ],
  },
  c2_arrive: {
    x: 50,
    y: 88,
    name: t('赤霞原'),
    lines: [
      line('narrator', t('筑基之后，你循着阴气南下，来到终年赤红的赤霞原。')),
      line('linmu', t('喂，那边的！这头狼妖的赏金是我先看上的。')),
      line('linmu', t('……问道宗？没听过。罢了，一起打，赏金对半。我叫林牧。')),
      line(
        'linmu',
        t(
          '听说火云岭上住着一个自称「赤炎魔君」的魔头，岭上的妖兽都是被他逼疯的。',
        ),
      ),
    ],
  },
  c2_wolves: {
    x: 32,
    y: 77,
    name: t('狼妖群'),
    desc: t('原上的狼妖被魔气染红了双眼，见人就扑。'),
  },
  c2_shade: {
    x: 18,
    y: 62,
    name: t('邪修截道'),
    desc: t('一名阴魂修士驱使着铁甲蛊，在路边截杀过往修士。'),
    intro: [line('linmu', t('阴魂修士……幽冥教的人。看来不是巧合。'))],
  },
  c2_lava: {
    x: 60,
    y: 66,
    name: t('熔岩火灵'),
    desc: t('火云岭下的熔岩里生出了火灵。'),
  },
  c2_mine: {
    x: 87,
    y: 60,
    name: t('火云岭铁矿'),
    desc: t('岭下有一条露天的玄铁矿脉，可以隔一阵来采一次。'),
  },
  c2_beetles: {
    x: 22,
    y: 46,
    name: t('铁甲蛊巢'),
    desc: t('蛊巢里的铁甲蛊成群结队，甲壳上还带着倒刺。'),
  },
  c2_troll: {
    x: 46,
    y: 50,
    name: t('火云蛮王'),
    desc: t('火云蛮王是魔君麾下的先锋，一拳能把山石砸碎。'),
  },
  c2_ambush: {
    x: 30,
    y: 32,
    name: t('伏击'),
    desc: t('回程路上，狼妖与邪修设下了埋伏。'),
  },
  c2_knight: {
    x: 54,
    y: 30,
    name: t('尸将'),
    desc: t('魔君洞府前立着一具披甲的尸将，生前也是一位修士。'),
    intro: [line('linmu', t('这身甲……是天剑宗的制式。他们拿正道修士炼尸！'))],
  },
  c2_boss: {
    x: 68,
    y: 18,
    name: t('赤炎魔君'),
    desc: t('魔君坐在熔岩之上，身后的火焰隐隐透出九幽的黑色。'),
    intro: [
      line('chiyan', t('问道宗？哈！云渺那老东西的徒弟？')),
      line('chiyan', t('来得正好，你的魂魄，拿来给本座的炉子添把火！')),
    ],
  },
  c2_epilogue: {
    x: 86,
    y: 30,
    name: t('魔君遗物'),
    lines: [
      line('chiyan', t('咳……封印？可笑……老祖早就醒了！')),
      line(
        'narrator',
        t(
          '魔君化作一地灰烬。洞府里留着一缕不灭的结丹真火，还有一张指向北冥寒渊的残图。',
        ),
      ),
      line(
        'linmu',
        t(
          '残图边上的剑印……是我师门的。十年前师门一夜被灭，凶手到现在都没找到。',
        ),
      ),
      line('linmu', t('北冥寒渊，我跟你走一趟。')),
    ],
  },
  c3_arrive: {
    x: 50,
    y: 88,
    name: t('北冥寒渊'),
    lines: [
      line('narrator', t('北冥寒渊终年冰封，渊底却有阴气源源不断地涌上来。')),
      line('laohan', t('又来送死的？……等等，你腰上挂的是问道宗的宗主令？')),
      line(
        'laohan',
        t('老夫守了这道渊一百年。当年的封印有两处：青岚山是门，北冥是锁。'),
      ),
      line('laohan', t('现在锁上趴着一条幽冥蛟，正一口一口地啃。')),
    ],
  },
  c3_guard: {
    x: 45,
    y: 76,
    name: t('幽冥卫'),
    desc: t('身披黑甲的幽冥卫在冰面上巡逻，它们本不该出现在人间。'),
  },
  c3_shades: {
    x: 22,
    y: 62,
    name: t('冰雾幽影'),
    desc: t('冰雾里有影子在游走，刀剑砍上去像砍进了水里。'),
  },
  c3_eater: {
    x: 74,
    y: 63,
    name: t('噬魂魔'),
    desc: t('噬魂魔吞了好几位守渊人的魂魄。'),
  },
  c3_spring: {
    x: 90,
    y: 46,
    name: t('寒渊灵泉'),
    desc: t('冰层下有一眼温热的灵泉，泉边长满了灵草。'),
  },
  c3_golem: {
    x: 18,
    y: 42,
    name: t('玄晶傀儡'),
    desc: t('冰窟里立着一具玄晶傀儡，像是上古修士留下的守卫。'),
  },
  c3_lich: {
    x: 76,
    y: 34,
    name: t('白骨尊者'),
    desc: t('一位入了魔的老修士，用白骨炼成了不死之身。'),
    intro: [
      line(
        'bone',
        t('太虚观的道法，老夫比你熟。可惜观里容不下一个想要长生的人。'),
      ),
    ],
  },
  c3_patrol: {
    x: 45,
    y: 40,
    name: t('渊底巡逻'),
    desc: t('越往下走，幽冥的爪牙越多。'),
  },
  c3_drake: {
    x: 50,
    y: 16,
    name: t('幽冥蛟'),
    desc: t('幽冥蛟盘在渊底，每一次吐息都让寒渊更冷一分。'),
    intro: [line('laohan', t('就是它！别让它再啃那把锁了！'))],
  },
  c3_epilogue: {
    x: 80,
    y: 12,
    name: t('元婴之机'),
    lines: [
      line('narrator', t('幽冥蛟沉入深渊，冰里绽开了一朵元婴莲。')),
      line(
        'laohan',
        t('锁保住了，可也坏了一半。老夫想不通——当年负责看守北冥的，是太虚观。'),
      ),
      line('linmu', t('太虚观？正道盟主？')),
      line(
        'laohan',
        t(
          '寒渊之下还有路，通往西荒万妖林。那边最近妖祸四起，正道诸宗正在集结……你们自己小心。',
        ),
      ),
      line('narrator', t('凝结元婴之后，才能踏入西荒。')),
    ],
  },
  c4_arrive: {
    x: 50,
    y: 88,
    name: t('万妖林口'),
    lines: [
      line(
        'narrator',
        t(
          '西荒，万妖林。林中妖气冲天，林外却扎起了连绵的营帐，旌旗都是正道诸宗的。',
        ),
      ),
      line(
        'taixu',
        t(
          '诸位同道，万妖林妖祸已成大患。贫道太虚，愿与诸宗共讨此獠，还西荒一个太平。',
        ),
      ),
      line('linmu', t('太虚观主，正道盟主……话说得倒是漂亮。')),
      line(
        'taixu',
        t(
          '这位是问道宗的宗主？云渺道友的高徒，贫道早有耳闻。林中凶险，宗主不如在营中歇息，由诸宗代劳。',
        ),
      ),
      line(
        'qinghe',
        t('宗主，我总觉得不对。你闻，林子里的草木气，是被硬生生催出来的。'),
      ),
      line(
        'narrator',
        t('你没有留下。身后，太虚真人望着你的背影，笑意一分未减。'),
      ),
    ],
  },
  c4_trees: {
    x: 34,
    y: 76,
    name: t('古树成精'),
    desc: t('林边的古树被妖气浸透，生出了灵智，挥着藤条拦住去路。'),
  },
  c4_vipers: {
    x: 16,
    y: 62,
    name: t('蛇窟'),
    desc: t('乱石堆里盘着一窝蛇妖，吐信声连成了一片。'),
  },
  c4_foxes: {
    x: 60,
    y: 66,
    name: t('妖狐卫'),
    desc: t('林道上巡逻的妖狐卫双眼血红，像是被什么东西操控着。'),
    intro: [line('qinghe', t('它们眼里的血丝……不像是天生的凶性。'))],
  },
  c4_grove: {
    x: 86,
    y: 54,
    name: t('灵芝谷'),
    desc: t('山谷里长着成片的灵芝与茯苓，隔几个时辰就能再采一轮。'),
  },
  c4_runes: {
    x: 38,
    y: 50,
    name: t('阵眼'),
    lines: [
      line(
        'narrator',
        t(
          '两处战场之间，一块半埋在泥里的黑石引起了你的注意。石面上刻着一道符文，笔画正隐隐发光。',
        ),
      ),
      line(
        'qinghe',
        t(
          '地脉里的灵气全往这块石头里灌……草木妖兽被灵气撑得发了狂，难怪个个红着眼。',
        ),
      ),
      line('linmu', t('这符文的笔画，宗主，你见过。')),
      line(
        'narrator',
        t('雾隐谷镇墓石兽身上那道崭新的符文，与这里的一模一样。'),
      ),
      line(
        'linmu',
        t(
          '不是妖在作乱，是有人用阵法逼它们发疯。唤醒石兽的，和布下这座大阵的，是同一个人。',
        ),
      ),
    ],
  },
  c4_bear: {
    x: 14,
    y: 40,
    name: t('熊罴'),
    desc: t('一头披着铁锈色长毛的熊罴堵在林道上，每踏一步地面都在发颤。'),
    intro: [line('linmu', t('它爪子上的伤痕，是锁链磨出来的。有人拴过它。'))],
  },
  c4_spider: {
    x: 70,
    y: 36,
    name: t('蛛妖'),
    desc: t('古树之间结满了拇指粗的蛛丝，蛛妖盘踞在网心，等着猎物自己撞上去。'),
  },
  c4_ambush: {
    x: 40,
    y: 26,
    name: t('林间伏击'),
    desc: t('被阵法逼疯的妖兽成群扑来，已经分不清敌我。'),
  },
  c4_boss: {
    x: 54,
    y: 13,
    name: t('玄狐妖皇'),
    desc: t(
      '万妖林之主，九尾玄狐。她被阵法逼得发狂，赤红的眼底却还留着一丝清明。',
    ),
    intro: [
      line('yaohuang', t('又是人族……来得好，本座今日要把你们撕个干净！')),
      line(
        'narrator',
        t(
          '九条狐尾铺开，每一条的尾尖都燃着幽蓝的狐火。她的嘶吼里，竟藏着一丝哀求。',
        ),
      ),
    ],
  },
  c4_epilogue: {
    x: 85,
    y: 14,
    name: t('天狐灵心'),
    lines: [
      line(
        'narrator',
        t(
          '狐火熄灭。你一剑劈开阵眼，林中的红光一盏盏暗下去，发狂的妖兽纷纷倒下，又慢慢醒转。',
        ),
      ),
      line('yaohuang', t('……多谢。百年来，没有一个人族肯听本座说话。')),
      line(
        'yaohuang',
        t(
          '三个月前，一个穿太虚观道袍的人踏进万妖林，布下此阵，说要借万妖之力。我族不从，他便催动大阵，逼我们互相厮杀。',
        ),
      ),
      line(
        'linmu',
        t('太虚观……我师门被灭的那一夜，我在门外看见的，也是一件白色的道袍。'),
      ),
      line(
        'yaohuang',
        t(
          '他还说，等九幽的门开了，正道盟主要亲自下去取一样东西。宗主，小心他。',
        ),
      ),
      line(
        'narrator',
        t(
          '妖皇取出一枚通体莹白的狐心，放在你的掌中。化神所需的天狐灵心，就此到手。',
        ),
      ),
      line('narrator', t('凝结化神之后，才能追上太虚真人的脚步。')),
    ],
  },
  c5_arrive: {
    x: 50,
    y: 88,
    name: t('裂隙洞开'),
    lines: [
      line(
        'narrator',
        t(
          '你赶回青岚山时，天已经黑透了。山下的九幽裂隙洞开，黑气冲天，正道诸宗的旗幡围着裂隙猎猎作响。',
        ),
      ),
      line(
        'taixu_fallen',
        t('幽冥教余孽祸乱人间！今日诸宗同心，踏平九幽，永绝后患！'),
      ),
      line('qinghe', t('宗主，他把封印整个撕开了！')),
      line(
        'linmu',
        t(
          '「踏平九幽」？打开锁的人，才是真想进去的那一个。他要的不是幽冥教，是九幽。',
        ),
      ),
      line(
        'narrator',
        t('裂隙里涌出无数幽冥来物。你与林牧、苏青禾对视一眼，纵身跃入黑暗。'),
      ),
    ],
  },
  c5_hounds: {
    x: 26,
    y: 74,
    name: t('冥犬群'),
    desc: t('裂隙边游荡着成群的冥犬，一闻到活人的气息就扑上来。'),
  },
  c5_ghosts: {
    x: 72,
    y: 72,
    name: t('饿鬼道'),
    desc: t('瘦骨嶙峋的饿鬼拖着长长的影子，见什么都想啃一口。'),
  },
  c5_spring: {
    x: 90,
    y: 56,
    name: t('忘川浅滩'),
    desc: t('浅滩上漂着零落的灵物，隔几个时辰就能再拾一批。'),
  },
  c5_legion: {
    x: 14,
    y: 56,
    name: t('幽冥军阵'),
    desc: t('幽冥卫列阵而行，噬魂魔跟在阵后，专吃倒下的魂魄。'),
  },
  c5_judge: {
    x: 30,
    y: 38,
    name: t('九幽判官'),
    desc: t('倒悬之城的城门下坐着一位判官，生死簿上，写满了活人的名字。'),
    intro: [
      line(
        'judge',
        t('阳寿未尽者，擅闯九幽。先让本官看看，你的名字写在第几页。'),
      ),
    ],
  },
  c5_lord: {
    x: 72,
    y: 46,
    name: t('噬魂魔君'),
    desc: t('噬魂魔里最老的一头，吞下的魂魄足够堆成一座山。'),
    intro: [
      line(
        'linmu',
        t('它身上缠着的碎布……是太虚观的云纹。他把自己人也扔进来了。'),
      ),
    ],
  },
  c5_city: {
    x: 50,
    y: 30,
    name: t('倒悬之城'),
    lines: [
      line(
        'narrator',
        t(
          '穿过城门，一座倒悬的城池悬在头顶——楼阁自天上垂下，脚下是望不到边的死气之海。',
        ),
      ),
      line('narrator', t('城心的高台上，立着一道半透明的人影。')),
      line('master_soul', t('……你来了。')),
      line(
        'master_soul',
        t(
          '为师当年封印裂隙，分了一缕魂魄钉在这座城的门上。这一百年，封印靠它撑着。',
        ),
      ),
      line(
        'master_soul',
        t(
          '太虚要的，是九幽里积了千年的死气。他一旦吞下，沧澜界再没有人制得住他。',
        ),
      ),
      line(
        'master_soul',
        t(
          '宗主令还在你手里。去吧，打败他，也打败幽冥老祖。重铸封印，要你亲手来。',
        ),
      ),
      line(
        'narrator',
        t('残魂化作一缕微光，没入你手中的宗主令。令牌微微发烫。'),
      ),
    ],
  },
  c5_taixu: {
    x: 36,
    y: 18,
    name: t('太虚真人'),
    desc: t('高台之上，正道盟主不再掩饰——九幽死气在他的袍袖间翻涌。'),
    intro: [
      line('taixu_fallen', t('云渺的徒弟……果然跟来了。')),
      line(
        'taixu_fallen',
        t('正道盟主？不过是个好听的名号。贫道要的，是越过化神的那一步。'),
      ),
      line('linmu', t('我师门一百三十七口人。你认不认？')),
      line('taixu_fallen', t('……不过是挡路的尘埃。')),
      line('narrator', t('九幽死气灌入他的经脉，白袍一寸寸染黑。')),
    ],
  },
  c5_boss: {
    x: 58,
    y: 9,
    name: t('幽冥老祖'),
    desc: t('太虚真人倒下时，失控的死气唤醒了沉睡在城心的幽冥老祖。'),
    intro: [
      line(
        'narrator',
        t('太虚真人的残躯被一只黑色巨掌捏碎，化作死气，汇入城心。'),
      ),
      line('patriarch', t('百年了……终于有人替本座把门打开了。')),
      line(
        'patriarch',
        t('云渺的徒弟，带着他的令牌来的？来，让本座看看，你比你师父强在哪里。'),
      ),
    ],
  },
  c5_epilogue: {
    x: 84,
    y: 14,
    name: t('重铸封印'),
    lines: [
      line(
        'narrator',
        t(
          '幽冥老祖的身躯在宗主令的光芒里一寸寸崩解，九幽的死气如潮水般退回裂隙深处。',
        ),
      ),
      line('qinghe', t('宗主，裂隙在合拢！')),
      line('master_soul', t('令牌借为师一用。这一次，不会再让你一个人撑了。')),
      line(
        'narrator',
        t(
          '你把宗主令按在裂隙中央，残魂化作封印的最后一道符文。九幽之门，重新合拢。',
        ),
      ),
      line('linmu', t('太虚观……正道盟主的位子，空出来了。')),
      line(
        'narrator',
        t('数月后，青岚山下又有人来叩门。旧匾上的四个字洗去了烟尘，问道于心。'),
      ),
      line('narrator', t('九幽秘境留了下来，成了往来修士的历练之地。')),
      line(
        'narrator',
        t(
          '宗主令的背面，亮起一道从未见过的纹路。山门后荒废百年的问心阶，重新敞开。',
        ),
      ),
    ],
  },

  // 支线 · 苏青禾「药香」(第一章)。还阳草的抉择：送去落枫镇(town)或带回宗门丹房(sect)，「医者」按它讲。
  qh_garden: {
    x: 66,
    y: 90,
    name: t('药圃'),
    lines: [
      line(
        'narrator',
        t('后山的药圃荒了几十年。苏青禾上山以后，把它一垄一垄重新翻了出来。'),
      ),
      line(
        'qinghe',
        t(
          '宗主，落枫镇捎信来了。泥沼退了以后，镇上好些孩子染了寒热症，白天发冷，夜里烧得说胡话。',
        ),
      ),
      line(
        'qinghe',
        t('是泥沼里散出来的阴气入了体。寻常的退热草药压不住，得用还阳草。'),
      ),
      line(
        'qinghe',
        t(
          '黑松林最深处有一片毒瘴谷，小时候阿婆带我在谷口见过一株。只是谷里的毒蛾……我一个人进不去。',
        ),
      ),
      line('narrator', t('她把药篓背好，站在山门口等你。')),
    ],
  },
  qh_miasma: {
    x: 86,
    y: 80,
    name: t('毒瘴谷'),
    desc: t('谷里终年飘着毒瘴，成群的毒蛾在瘴气里扑腾。'),
    intro: [
      line('qinghe', t('屏住气，别吸瘴气。毒蛾的鳞粉沾上了，半天都抬不起手。')),
    ],
  },
  qh_herb: {
    x: 92,
    y: 60,
    name: t('还阳草'),
    lines: [
      line(
        'narrator',
        t(
          '瘴气散开，谷底的石缝里长着一株还阳草，叶背泛着淡淡的金光。四下找遍，只有这一株。',
        ),
      ),
      line('qinghe', t('有它就够了。熬成汤药分下去，镇上的孩子都能退烧。')),
      line(
        'qinghe',
        t(
          '可是……还阳草几十年才长一株。拿回丹房，能炼两颗上好的培元丹，宗门眼下正缺这个。',
        ),
      ),
      line('qinghe', t('宗主，你来定吧。')),
    ],
    options: {
      town: {
        label: t('送去落枫镇'),
        after: [
          line('qinghe', t('嗯！我这就下山熬药。')),
          line('narrator', t('她一路小跑下山，药篓在背上颠个不停。')),
        ],
      },
      sect: {
        label: t('带回宗门丹房'),
        after: [
          line('qinghe', t('……好。宗门要紧。')),
          line(
            'narrator',
            t('她把还阳草小心包好。回山的路上，她一句话也没说。'),
          ),
        ],
      },
    },
  },
  qh_cure: {
    x: 76,
    y: 64,
    name: t('医者'),
    lines: [line('narrator', t('半个月后，落枫镇的镇长亲自上了山。'))],
    branch: {
      from: 'qh_herb',
      lines: {
        town: [
          line(
            'mayor',
            t('仙师，孩子们都好了！还阳草熬的汤，喝下去当晚就退了烧。'),
          ),
          line(
            'mayor',
            t(
              '镇东那片河滩地，往后就是问道宗的药田。镇上的人都说，问道宗的事，就是落枫镇的事。',
            ),
          ),
          line(
            'qinghe',
            t('宗主，我想学炼丹。阿婆说过，草药救一时，丹道能救一方。'),
          ),
          line('narrator', t('从那天起，丹房的灯常常亮到深夜。')),
        ],
        sect: [
          line(
            'mayor',
            t(
              '仙师，孩子们熬过来了。苏姑娘这半个月夜夜下山，拿寻常草药一副一副地配，总算把寒热压了下去。',
            ),
          ),
          line(
            'qinghe',
            t('我想明白了。一株还阳草救得了这一回，救不了下一回。'),
          ),
          line(
            'qinghe',
            t('宗主，我想学炼丹。下回再有这种事，宗门和镇上，我要两头都顾上。'),
          ),
          line('narrator', t('从那天起，丹房的灯常常亮到深夜。')),
        ],
      },
    },
  },

  // 支线 · 林牧「剑庐旧事」(第二章，最后一节在第四章)。断剑的抉择：葬回剑冢(bury)或让林牧带着(carry)，
  // 「一百三十七」按它讲，接第五章林牧对太虚真人的那一问。
  lm_letter: {
    x: 66,
    y: 82,
    name: t('剑鸣'),
    lines: [
      line(
        'narrator',
        t('离开火云岭那晚，林牧一个人坐在火堆边，手里攥着一封揉皱的信。'),
      ),
      line(
        'linmu',
        t('赤霞原上的散修捎来的。说落霞崖上的剑庐旧址，这阵子夜夜有剑鸣。'),
      ),
      line('linmu', t('落霞剑庐，我的师门。十年前那一夜之后，我再没回去过。')),
      line('linmu', t('宗主，陪我走一趟。这回的赏金我出——不对半了。')),
      line('narrator', t('他说得轻巧，攥着信的手却一直没有松开。')),
    ],
  },
  lm_cliff: {
    x: 80,
    y: 90,
    name: t('落霞崖'),
    desc: t('剑庐的废墟上，两个阴魂修士正掘地三尺，翻找剑冢里的旧剑。'),
    intro: [line('linmu', t('连死人的剑都不放过……滚开！'))],
  },
  lm_tomb: {
    x: 92,
    y: 76,
    name: t('剑冢'),
    desc: t('剑冢前立着一具披甲的尸将，手里握着一柄剑庐的制式长剑。'),
    intro: [
      line(
        'narrator',
        t('尸将缓缓转过头。它的面甲裂了一半，露出一张年轻的脸。'),
      ),
      line('linmu', t('……沈师兄？')),
      line('linmu', t('宗主，别留手。他要是还清醒，也不会想这样站着。')),
    ],
  },
  lm_sword: {
    x: 78,
    y: 74,
    name: t('断剑'),
    lines: [
      line(
        'narrator',
        t('尸将倒下，死气从甲缝里散尽。那张脸上，竟露出一丝清明。'),
      ),
      line('shenyan', t('师弟……你长高了。')),
      line('shenyan', t('那一夜……来的人……穿着……')),
      line(
        'narrator',
        t(
          '话没说完，他便化作一捧灰，散在剑冢前。土里只剩一柄断剑——林牧师父的佩剑「断水」。',
        ),
      ),
      line('linmu', t('师父的剑……宗主，你说，该把它留在这里，还是让我带着？')),
    ],
    options: {
      bury: {
        label: t('随师父葬入剑冢'),
        after: [
          line('linmu', t('也好。剑在这里，剑庐就还在。')),
          line(
            'narrator',
            t(
              '林牧在剑冢前磕了三个头，把断水插回土里，又从废墟下翻出师父藏着的一匣灵石，塞到你手里。',
            ),
          ),
          line('linmu', t('说好了，赏金我出。')),
        ],
      },
      carry: {
        label: t('让林牧带在身上'),
        after: [
          line('linmu', t('好。等我查清那一夜的事，就拿它去讨个说法。')),
          line(
            'narrator',
            t(
              '他用布条把断剑缠好，负在背后，又撬开剑庐的旧剑炉，把里面剩下的玄铁都给了你。',
            ),
          ),
          line('linmu', t('说好了，赏金我出。')),
        ],
      },
    },
  },
  lm_vow: {
    x: 88,
    y: 34,
    name: t('一百三十七'),
    lines: [
      line('narrator', t('万妖林的夜里，篝火噼啪作响。林牧很久都没有说话。')),
      line('linmu', t('白色的道袍……大师兄那天没说完的话，原来是这个。')),
    ],
    branch: {
      from: 'lm_sword',
      lines: {
        bury: [
          line(
            'linmu',
            t(
              '师父的剑还在剑冢里等着。等这件事了了，我回去告诉他，害了剑庐一百三十七口人的是谁。',
            ),
          ),
          line(
            'narrator',
            t('他往火里添了一根柴。火光映着他的脸，看不出是什么神色。'),
          ),
        ],
        carry: [
          line(
            'narrator',
            t('他解下背后的断剑，用衣袖一点一点擦去上面的锈迹。'),
          ),
          line(
            'linmu',
            t(
              '剑庐一百三十七口人。见到那件白袍，我要用师父的剑，问他一句认不认。',
            ),
          ),
        ],
      },
    },
  },

  // 山河奇遇 · 青岚山「井底回灯」(第一章子图层)。旧井初访(ql_well)与回访(ql_return)共用 (18,72) 地标。
  ql_well: {
    x: 18,
    y: 72,
    name: t('井中灯'),
    place: t('落枫镇旧井'),
    lines: [
      line('narrator', t('落枫镇口有一口荒废多年的旧井，井栏上覆着一层青苔。')),
      line(
        'narrator',
        t('苏青禾把一枚铜钱投进井里。水面没有响动，井壁上却亮起一盏小灯。'),
      ),
      line(
        'qinghe',
        t(
          '阿婆说，井里那条路，白天藏在松针底下，夜里才肯出来。你想把灯提起来看看，还是等水静下来？',
        ),
      ),
    ],
    options: {
      lamp: {
        label: t('提灯照路'),
        after: [
          line(
            'narrator',
            t(
              '你探手提起井壁上的小灯，昏黄的光顺着青苔滑落，照出井沿一道指向黑松林的旧痕。',
            ),
          ),
          line(
            'qinghe',
            t('灯还温着。沿黑松林的旧路往里走，有座破亭，也许能找到留灯的人。'),
          ),
        ],
      },
      reflection: {
        label: t('就水观影'),
        after: [
          line(
            'narrator',
            t(
              '你按住灯绳，静等井水归于平镜。水面浮起一片松影与残月，隐隐映出林间一座石亭的轮廓。',
            ),
          ),
          line(
            'qinghe',
            t('水里映着黑松林深处的那座旧亭。等林道通了，我们去亭里看看。'),
          ),
        ],
      },
    },
  },
  ql_pavilion: {
    x: 43,
    y: 32,
    name: t('松下碑'),
    place: t('黑松亭'),
    lines: [
      line(
        'narrator',
        t(
          '山魈退去后，你沿黑松林的旧路找到一座半塌的石亭。亭中立着一块青石碑，苔痕间藏着几行浅刻。',
        ),
      ),
    ],
    branch: {
      from: 'ql_well',
      lines: {
        lamp: [
          line(
            'narrator',
            t(
              '你把井中带来的小灯凑近石碑，火光斜斜打在石面上，三处刻字次第显出轮廓：',
            ),
          ),
          line(
            'qinghe',
            t('上面写着：「泉出石隙，穿松而过，最后照见一轮月。」'),
          ),
          line(
            'qinghe',
            t(
              '碑底还指着东北边的山壁——那里藏着一座古修洞府，石门上大概也有这三道纹。',
            ),
          ),
        ],
        reflection: [
          line(
            'narrator',
            t(
              '林风拂过亭前积水，水光映上碑面，几行原本看不清的浅刻顺着波纹显了出来：',
            ),
          ),
          line(
            'qinghe',
            t('上面写着：「水里先有月，风过见松影，最后一滴落回泉眼。」'),
          ),
          line(
            'qinghe',
            t(
              '碑底还指着东北边的山壁——那里藏着一座古修洞府，石门上大概也有这三道纹。',
            ),
          ),
        ],
      },
      missing: [
        line(
          'narrator',
          t('无法读取旧井中的抉择记录，碑文线索暂时无法还原，请重新核对进度。'),
        ),
      ],
    },
  },
  ql_cave: {
    x: 78,
    y: 30,
    name: t('三纹石门'),
    place: t('古修洞府'),
    lines: [
      line(
        'narrator',
        t('顺着黑松亭石碑的指引，你在东北山壁的藤蔓后找到一座古修洞府。'),
      ),
      line(
        'narrator',
        t(
          '石门紧闭，门面上自左向右刻着「松」「月」「泉」三枚古纹，纹路里还留着微弱的灯影。',
        ),
      ),
      line(
        'qinghe',
        t('按黑松亭石碑上的次序依次点亮这三枚刻纹，石门应该就会开了。'),
      ),
    ],
    options: {
      spring_pine_moon: {
        label: t('泉 → 松 → 月'),
        after: [
          line(
            'narrator',
            t(
              '三枚刻纹依「泉、松、月」的次序亮起，石门发出低沉的机括声，缓缓向内推开。',
            ),
          ),
          line(
            'narrator',
            t(
              '洞府里早已空无他物，只在石案上留着一盏未熄的石灯，灯下压着一张褪色的短笺。',
            ),
          ),
          line(
            'narrator',
            t('短笺上只写着一句话：「山里夜长，给后来人留一盏灯。」'),
          ),
          line(
            'qinghe',
            t(
              '原来是当年的守井人留下的。等青岚山的妖患平定下来，我们把这句话带回落枫镇旧井吧。',
            ),
          ),
        ],
      },
      moon_pine_spring: {
        label: t('月 → 松 → 泉'),
        after: [
          line(
            'narrator',
            t(
              '三枚刻纹依「月、松、泉」的次序亮起，石门发出低沉的机括声，缓缓向内推开。',
            ),
          ),
          line(
            'narrator',
            t(
              '洞府里早已空无他物，只在石案上留着一盏未熄的石灯，灯下压着一张褪色的短笺。',
            ),
          ),
          line(
            'narrator',
            t('短笺上只写着一句话：「山里夜长，给后来人留一盏灯。」'),
          ),
          line(
            'qinghe',
            t(
              '原来是当年的守井人留下的。等青岚山的妖患平定下来，我们把这句话带回落枫镇旧井吧。',
            ),
          ),
        ],
      },
    },
    missingPick: [
      line(
        'narrator',
        t(
          '无法读取旧井中的抉择记录，石门刻纹的次序暂时无法确认，请重新核对进度。',
        ),
      ),
    ],
  },
  ql_return: {
    x: 18,
    y: 72,
    name: t('回灯'),
    place: t('落枫镇旧井'),
    lines: [
      line(
        'narrator',
        t(
          '雾隐谷的裂隙平定后，你与苏青禾回到落枫镇旧井边，将守井人的短笺交给了镇长。',
        ),
      ),
    ],
    branch: {
      from: 'ql_well',
      lines: {
        lamp: [
          line(
            'narrator',
            t(
              '没过几日，镇民沿着通往黑松林的旧路挂起了一串小灯。入夜后，山雾里多了一条暖黄的路。',
            ),
          ),
          line(
            'mayor',
            t('守井人留下的规矩，镇上接下了。这些灵石和灵草，请仙师一定收着。'),
          ),
          line(
            'qinghe',
            t('昨夜有位进山采药的老人迷了雾，就是循着路边那串小灯找回家的。'),
          ),
        ],
        reflection: [
          line(
            'narrator',
            t(
              '没过几日，镇民合力修通了旧井旁荒废多年的石渠，清冽的井水顺渠流进了镇上的小药圃。',
            ),
          ),
          line(
            'mayor',
            t(
              '守井人留下的水脉，镇上重新接上了。这些灵石和灵草，请仙师一定收着。',
            ),
          ),
          line(
            'qinghe',
            t('你看，药圃里新冒出来的嫩芽，喝的都是旧井里引来的水。'),
          ),
        ],
      },
      missing: [
        line(
          'narrator',
          t('无法读取旧井中的抉择记录，回访镇景暂时无法还原，请重新核对进度。'),
        ),
      ],
    },
  },

  // 山河奇遇 · 赤霞原「残炉寻火」(第二章子图层)。
  cx_ruin: {
    x: 20,
    y: 70,
    name: t('残炉旧址'),
    place: t('赤霞废窑'),
    lines: [
      line(
        'narrator',
        t(
          '赤霞原南麓藏着一座半埋在赤沙里的古丹窑，残裂的赤铜炉腹下仍有微弱火髓明灭。',
        ),
      ),
      line(
        'linmu',
        t(
          '这炉子比赤炎魔君的老巢早了不知多少年。炉壁刻着八个字——「文火养髓，武火封锋」。',
        ),
      ),
      line(
        'linmu',
        t('地火还在底下窜动。你要顺着风眼重燃丹火，还是借赤原铁砂淬火封炉？'),
      ),
    ],
    options: {
      rekindle: {
        label: t('重燃丹火'),
        after: [
          line(
            'narrator',
            t(
              '你引一缕灵气顺着风眼送入炉底，暗红余烬渐渐转为温润的琥珀色，火纹顺地脉流向火云丹穴。',
            ),
          ),
          line(
            'linmu',
            t(
              '火性稳下来了。记牢炉铭——文火养髓，进丹穴后当以「琥珀文火」接续这缕地火。',
            ),
          ),
        ],
      },
      quench: {
        label: t('淬火封炉'),
        after: [
          line(
            'narrator',
            t(
              '你反手压住炉口余焰，掬起赤原铁砂骤冷封炉，炉腹震鸣间迸出一道炽烈的赤铜锋芒。',
            ),
          ),
          line(
            'linmu',
            t(
              '够利落！火脉直通丹穴深处。记牢炉铭——武火封锋，进丹穴后当以「赤铜武火」引动火髓。',
            ),
          ),
        ],
      },
    },
  },
  cx_ember: {
    x: 50,
    y: 34,
    name: t('火髓试炼'),
    place: t('火云丹穴'),
    lines: [
      line(
        'narrator',
        t(
          '循着地火脉络深入火云丹穴，石台中央悬着一团明灭不定的地心火髓，左右各设一座文火盏与武火炉。',
        ),
      ),
      line(
        'linmu',
        t('两座火阵火性相反，顺着你在残炉旧址定下的火路去引，火髓才会认主。'),
      ),
    ],
    options: {
      amber_flame: {
        label: t('琥珀文火'),
        after: [
          line(
            'narrator',
            t(
              '你缓缓催动文火盏，地心火髓化作一盏澄明的琥珀光晕，顺着石渠流向焚天遗台。',
            ),
          ),
          line(
            'linmu',
            t(
              '成了！只是火云岭上的魔火太躁，等斩了赤炎魔君，我们再去遗台收下古丹修的遗泽。',
            ),
          ),
        ],
      },
      crimson_forge: {
        label: t('赤铜武火'),
        after: [
          line(
            'narrator',
            t(
              '你引动武火炉轰然作响，地心火髓骤然凝作一道炽亮赤铜流焰，直贯焚天遗台。',
            ),
          ),
          line(
            'linmu',
            t(
              '火脉镇住了！等打倒火云岭上的赤炎魔君，我们再去遗台看看炉下藏了什么。',
            ),
          ),
        ],
      },
    },
    missingPick: [
      line(
        'narrator',
        t(
          '无法读取残炉旧址的抉择记录，火髓试炼的火路暂时无法确认，请重新核对进度。',
        ),
      ),
    ],
  },
  cx_legacy: {
    x: 80,
    y: 54,
    name: t('丹火重明'),
    place: t('焚天遗台'),
    lines: [
      line(
        'narrator',
        t(
          '赤炎魔君伏诛后，火云岭漫天魔火渐歇。你与林牧踏上焚天遗台，残炉遗火在台心静静燃烧。',
        ),
      ),
    ],
    branch: {
      from: 'cx_ruin',
      lines: {
        rekindle: [
          line(
            'narrator',
            t(
              '温润的琥珀文火拂过焦土，石缝里竟悄然抽出几簇耐火灵草，炉台暗格缓缓开启。',
            ),
          ),
          line(
            'linmu',
            t(
              '魔火烧不绝真火。古丹修留下这些灵石、灵草与温润器魂，正该交到你手里。',
            ),
          ),
        ],
        quench: [
          line(
            'narrator',
            t(
              '赤铜武火将赤原残留的煞焰尽数镇压，遗台石面上凝出一枚灼亮的炉印，暗格随声而开。',
            ),
          ),
          line(
            'linmu',
            t(
              '好一把镇煞的炉火！这些灵石、灵草与锋锐器魂，算古炉认下你这位传人了。',
            ),
          ),
        ],
      },
      missing: [
        line(
          'narrator',
          t(
            '无法读取残炉旧址的抉择记录，焚天遗台结局暂时无法还原，请重新核对进度。',
          ),
        ),
      ],
    },
  },

  // 山河奇遇 · 北冥寒渊「冰碑听剑」(第三章子图层)。
  bm_stele: {
    x: 20,
    y: 68,
    name: t('寒渊冰碑'),
    place: t('裂冰古碑'),
    lines: [
      line(
        'narrator',
        t(
          '北冥冰原边缘斜插着一块半丈高的玄冰古碑，风雪掠过碑面细密剑痕，竟传出金石清鸣。',
        ),
      ),
      line(
        'laohan',
        t(
          '百年前一位守渊剑修把平生剑意封在这块冰碑里。后来人路过，要么静听其韵，要么拔剑试锋。',
        ),
      ),
      line('laohan', t('小子，面对这块古碑，你打算静听剑鸣，还是拔剑试锋？')),
    ],
    options: {
      listen: {
        label: t('静听剑鸣'),
        after: [
          line(
            'narrator',
            t(
              '你敛息闭目，听风雪穿痕而过，剑鸣如寒潭落雪，清越宁定，缓缓引向渊畔剑谷。',
            ),
          ),
          line(
            'laohan',
            t(
              '心够静。记住了——既选静听剑鸣，进悬冰剑谷时便要以「凝霜守静」应和残意。',
            ),
          ),
        ],
      },
      draw: {
        label: t('拔剑试锋'),
        after: [
          line(
            'narrator',
            t(
              '你并指如剑，在冰碑裂痕前遥遥一引，沉睡百年的凛冽剑气骤然呼啸而出，直贯渊畔剑谷。',
            ),
          ),
          line(
            'laohan',
            t(
              '好胆气！记住了——既敢拔剑试锋，进悬冰剑谷时便要以「破冰斩浪」正面迎之。',
            ),
          ),
        ],
      },
    },
  },
  bm_echo: {
    x: 50,
    y: 30,
    name: t('剑意回响'),
    place: t('悬冰剑谷'),
    lines: [
      line(
        'narrator',
        t(
          '踏入悬冰剑谷，两侧冰壁悬满倒垂冰棱，百年前残留的剑意化作漫谷霜风迎面压来。',
        ),
      ),
      line(
        'laohan',
        t('这股剑意最认初心——你在冰碑前怎么答的，在这里就怎么应它！'),
      ),
    ],
    options: {
      still_frost: {
        label: t('凝霜守静'),
        after: [
          line(
            'narrator',
            t(
              '你气沉丹田、以静制动，霜风拂过衣襟而不乱分毫；漫谷剑鸣随之收敛，冰壁上显出通往北冥剑坪的古路。',
            ),
          ),
          line(
            'laohan',
            t(
              '剑意认下你了。只是渊底的幽冥蛟还在啃食寒锁，等斩了孽蛟，再去北冥剑坪领受留铭。',
            ),
          ),
        ],
      },
      shatter_ice: {
        label: t('破冰斩浪'),
        after: [
          line(
            'narrator',
            t(
              '你迎着寒风一剑斩落，凛冽罡气将重重冰棱震作漫天飞雪；剑谷残意清越长吟，让开通往北冥剑坪的古路。',
            ),
          ),
          line(
            'laohan',
            t(
              '痛快！剑意已经为你开路。等斩了渊底的幽冥蛟，再去北冥剑坪领受前辈留铭。',
            ),
          ),
        ],
      },
    },
    missingPick: [
      line(
        'narrator',
        t(
          '无法读取寒渊冰碑的抉择记录，剑意回响的应法暂时无法确认，请重新核对进度。',
        ),
      ),
    ],
  },
  bm_oath: {
    x: 80,
    y: 58,
    name: t('冰原留铭'),
    place: t('北冥剑坪'),
    lines: [
      line(
        'narrator',
        t(
          '幽冥蛟伏诛后，北冥剑坪上的玄雾渐渐散去，冰面深处浮起一行百年前的守渊剑铭。',
        ),
      ),
    ],
    branch: {
      from: 'bm_stele',
      lines: {
        listen: [
          line(
            'narrator',
            t(
              '宁定如水的剑意沉入冰原，稳住了裂隙边缘动摇的寒脉，剑坪石匣随清鸣启封。',
            ),
          ),
          line(
            'laohan',
            t(
              '守渊不止靠拼杀，也靠守得住静气。匣里的灵石、玄铁与剑魄器魂，前辈留给懂它的人。',
            ),
          ),
        ],
        draw: [
          line(
            'narrator',
            t(
              '一声贯云剑啸掠过北冥冰原，将渊畔残留的死气一斩而空，剑坪石匣应声开启。',
            ),
          ),
          line(
            'laohan',
            t(
              '哈哈，百年没听见这么利落的剑啸了！匣里的灵石、玄铁与剑魄器魂，全归你了。',
            ),
          ),
        ],
      },
      missing: [
        line(
          'narrator',
          t(
            '无法读取寒渊冰碑的抉择记录，冰原留铭结局暂时无法还原，请重新核对进度。',
          ),
        ),
      ],
    },
  },

  // 山河奇遇 · 万妖林「青狐问铃」(第四章子图层)。
  wy_shrine: {
    x: 18,
    y: 68,
    name: t('古狐荒祠'),
    place: t('青藤古祠'),
    lines: [
      line(
        'narrator',
        t(
          '万妖林外围的青藤深处掩着一座荒废的小狐祠，供案覆满枯叶，梁间垂着一枚色如新篁的青铜小铃。',
        ),
      ),
      line(
        'qinghe',
        t(
          '林边采药的老辈讲过，妖族未与人族反目之前，旅人迷途都会在狐祠前摇铃问路，或是供上一束新采灵草。',
        ),
      ),
      line('qinghe', t('宗主，我们要轻摇这枚青铃，还是献上一束灵草致礼？')),
    ],
    options: {
      ring: {
        label: t('轻摇青铃'),
        after: [
          line(
            'narrator',
            t(
              '你伸手轻触梁间青铃，三声清越铃音穿过林雾，雾霭深处随即亮起一串淡青微光。',
            ),
          ),
          line(
            'qinghe',
            t(
              '铃声有回音！宗主记好，入了前面的迷雾狐径，只管「循铃渡雾」便是。',
            ),
          ),
        ],
      },
      offer: {
        label: t('献草致礼'),
        after: [
          line(
            'narrator',
            t(
              '你请苏青禾取出一束清露灵草供于石案，草香随林风散开，一缕轻风卷着清香掠向密林深处。',
            ),
          ),
          line(
            'qinghe',
            t(
              '林风接下了这份心意。宗主记好，入了前面的迷雾狐径，只管「寻香问径」便是。',
            ),
          ),
        ],
      },
    },
  },
  wy_mist: {
    x: 50,
    y: 32,
    name: t('迷雾狐径'),
    place: t('白雾灵径'),
    lines: [
      line(
        'narrator',
        t(
          '深入白雾灵径，古木参天，浓雾把前路遮得辨不清东西。雾中隐隐浮起铃音与草香两股牵引。',
        ),
      ),
      line(
        'qinghe',
        t(
          '万妖林的雾最会惑人耳目——顺着我们在古狐荒祠结下的缘法走，才不会迷路。',
        ),
      ),
    ],
    options: {
      follow_chime: {
        label: t('循铃渡雾'),
        after: [
          line(
            'narrator',
            t(
              '你静心分辨雾中清越铃韵，步步相随，浓雾仿佛被狐尾轻轻拨开，露出通往百狐盟石的小道。',
            ),
          ),
          line(
            'qinghe',
            t(
              '雾散了！只是林心妖皇仍被大阵所困，等帮玄狐妖皇恢复清明，我们再来盟石赴约。',
            ),
          ),
        ],
      },
      follow_scent: {
        label: t('寻香问径'),
        after: [
          line(
            'narrator',
            t(
              '你顺着风中清露草香前行，足下青苔次第泛起萤光，安然引你穿过迷雾，望见百狐盟石。',
            ),
          ),
          line(
            'qinghe',
            t(
              '果然没走错！等解开林心大阵、令玄狐妖皇恢复清明，我们再来盟石看看旧约。',
            ),
          ),
        ],
      },
    },
    missingPick: [
      line(
        'narrator',
        t(
          '无法读取古狐荒祠的抉择记录，迷雾狐径的指引暂时无法确认，请重新核对进度。',
        ),
      ),
    ],
  },
  wy_pact: {
    x: 82,
    y: 52,
    name: t('妖林旧约'),
    place: t('百狐盟石'),
    lines: [
      line(
        'narrator',
        t(
          '破阵令玄狐妖皇恢复清明后，你与苏青禾重返百狐盟石，林间再无狂躁妖气，只剩松涛阵阵。',
        ),
      ),
    ],
    branch: {
      from: 'wy_shrine',
      lines: {
        ring: [
          line(
            'narrator',
            t(
              '林风过处，荒祠青铜铃遥遥轻响，一尾青狐踏雾而来，将石匣放在百狐盟石之上。',
            ),
          ),
          line(
            'yaohuang',
            t(
              '听铃而至者，皆为故人。这些灵石、灵草与狐火器魂相赠问道宗，愿人妖两族重续互不侵扰之约。',
            ),
          ),
        ],
        offer: [
          line(
            'narrator',
            t(
              '百狐盟石旁一夜抽出成片新绿灵草，草叶间静静放着一份以狐火封印的回礼。',
            ),
          ),
          line(
            'yaohuang',
            t(
              '荒祠一束清草，胜过万言盟书。这些灵石、灵草与狐火器魂请收下，今后采药人行于林外皆可安然往返。',
            ),
          ),
        ],
      },
      missing: [
        line(
          'narrator',
          t(
            '无法读取古狐荒祠的抉择记录，妖林旧约结局暂时无法还原，请重新核对进度。',
          ),
        ),
      ],
    },
  },

  // 终局先行篇与深海篇 · 归墟海「天外来书」(第五章子图层，通关重铸封印后三身份通用开放；深海三节点需炼虚境)。
  gx_letter: {
    x: 12,
    y: 78,
    name: t('老寒来信'),
    place: t('北冥潮岸'),
    lines: [
      line(
        'narrator',
        t(
          '青岚山下的封印重归平息后不久，一只北冥雪隼衔来一卷浸过海盐的拓片，落款是守渊人老寒。',
        ),
      ),
      line(
        'laohan',
        t(
          '拓片是从寒渊最底层的断碑上拓下来的。当年以为九幽是地脉尽头，没想到锁眼里还压着一张海图。',
        ),
      ),
      line(
        'laohan',
        t(
          '极东沧澜海退潮的时候，海面会露出一座倒悬的灯塔。塔影不照海面，照的是天外。',
        ),
      ),
      line(
        'laohan',
        t(
          '我老了，走不动海路。你手里握着问道宗的宗主令，趁大潮退尽之前，替我去礁滩边看一眼。',
        ),
      ),
      line(
        'narrator',
        t('拓片边缘画着一枚残缺的界碑纹样，与宗主令背面新亮起的道纹隐隐相合。'),
      ),
    ],
  },
  gx_tide: {
    x: 26,
    y: 60,
    name: t('退潮礁滩'),
    place: t('退潮礁滩'),
    desc: t('归墟海大潮退去，裸露的黑礁间游荡着被海渊死气侵染的幽冥前锋。'),
    intro: [
      line(
        'narrator',
        t('海水像被人从中间劈开般退向远方，湿冷的黑礁上浮起一排排幽紫的眼瞳。'),
      ),
      line(
        'linmu',
        t('这些家伙比九幽外围的更沉更硬——别被潮水截断后路，先清出一条道来！'),
      ),
    ],
  },
  gx_beacon: {
    x: 40,
    y: 36,
    name: t('倒悬灯塔'),
    place: t('倒悬灯塔'),
    desc: t('塔尖朝下钉入海床的古塔，塔门前立着以古阵残片拼成的镇塔强敌。'),
    intro: [
      line(
        'narrator',
        t(
          '倒悬灯塔的石阶直通海沟深处，塔灯里燃着的不是火，而是一缕清冷的星辉。',
        ),
      ),
      line(
        'qinghe',
        t('塔下的灵气和沧澜界截然不同……小心，守塔的东西醒过来了！'),
      ),
    ],
  },
  gx_warden: {
    x: 56,
    y: 20,
    name: t('守阵古尊'),
    place: t('古阵祭坛'),
    desc: t(
      '灯塔最底层的古老镇阵傀儡。半血后会唤出两枚「阵眼」为其减伤并齐射星弹，击败可得突破炼虚所需的「归墟星核」。',
    ),
    intro: [
      line(
        'narrator',
        t('祭坛中央的青铜古尊缓缓抬首，背后浮起两圈残破却威压逼人的星宿法阵。'),
      ),
      line('array_warden', t('界外问路者，未过此阵，不得观天外来书。')),
      line('narrator', t('古阵灵光骤亮，数枚水晶般的阵眼在石柱间隐隐共鸣。')),
    ],
  },
  gx_stele: {
    x: 66,
    y: 54,
    name: t('第一块界碑'),
    place: t('归墟界碑'),
    lines: [
      line(
        'narrator',
        t(
          '守阵古尊单膝跪地，化作漫天金玉星尘。祭坛后方的海水彻底分开，露出一块半截浸在星光里的无字界碑。',
        ),
      ),
      line(
        'narrator',
        t(
          '碑脚刻着一行极细的小字：「沧澜一隅，尚有九海。后来者至此，可刻道名，亦可留白以待同行。」',
        ),
      ),
      line(
        'laohan',
        t(
          '（拓片上的余音仿佛在耳畔响起）看来沧澜界之外，真的还有天地。这一块界碑，你要如何落笔？',
        ),
      ),
    ],
    options: {
      inscribe: {
        label: t('铭刻问道'),
        after: [
          line(
            'narrator',
            t(
              '你以灵力为锋，在界碑正面深深刻下「问道于心」四字。星光沿着笔划亮起，顺着海沟一路向极东蔓延。',
            ),
          ),
          line(
            'narrator',
            t(
              '远方的海雾里，隐约浮现出更辽阔的群岛轮廓——那是归墟海深处等待炼虚修士启封的新章。',
            ),
          ),
        ],
      },
      preserve: {
        label: t('留待后人'),
        after: [
          line(
            'narrator',
            t(
              '你收回灵力，只在碑座旁留下一盏温热的灯印，让光滑的碑面继续映照天外星河。',
            ),
          ),
          line(
            'narrator',
            t(
              '潮声渐起，灯印在海雾中稳稳不灭。待下一轮大潮退去，沧澜界的后来人都会看见这条通往界外的路。',
            ),
          ),
        ],
      },
    },
    summitBonus: [
      line(
        'narrator',
        t(
          '【问心登顶共鸣】你身负「问心无愧」之道心，界碑深处竟随之浮出一行隐墨古篆：',
        ),
      ),
      line(
        'narrator',
        t('「五十阶心魔皆破，道心如镜，可直入归墟深海——天外诸界，静候君临。」'),
      ),
    ],
  },
  gx_trench: {
    x: 48,
    y: 82,
    name: t('沉星海沟'),
    place: t('沉星海沟'),
    desc: t('界碑之外万丈海沟，星辉沉坠成潮，非炼虚境肉身难抵此间罡压。'),
    intro: [
      line(
        'narrator',
        t(
          '踏入炼虚境后，归墟深海的星潮不再排斥你的灵压。海沟两侧悬浮着坠落的星辰残片。',
        ),
      ),
      line(
        'linmu',
        t('这海沟底下的灵压比九幽还重三分……前面有海渊魔物循着星光围过来了！'),
      ),
    ],
  },
  gx_leviathan: {
    x: 78,
    y: 80,
    name: t('沧溟古鲲'),
    place: t('沧溟漩涡'),
    desc: t(
      '盘踞在沉星海沟尽头的太古沧溟巨兽，吞吐星潮，守着通往天外星宫的涡门。',
    ),
    intro: [
      line(
        'narrator',
        t(
          '整片海沟骤然暗了下来——一头背负星辉的庞然巨影从涡心缓缓浮起，掀动千丈暗流。',
        ),
      ),
      line(
        'qinghe',
        t('这就是古籍里写过的沧溟古鲲！稳住身形，别被它吐出的星潮卷进去！'),
      ),
    ],
  },
  gx_throne: {
    x: 86,
    y: 28,
    name: t('天外星宫'),
    place: t('天外星宫'),
    desc: t(
      '矗立在归墟极渊之上的星辰古殿，炼虚阶守阵古尊镇守星门，击败可得突破合体所需的「天外星玉」。',
    ),
    intro: [
      line(
        'narrator',
        t(
          '穿过沧溟漩涡，一座悬浮于无水星渊中的琉璃古殿映入眼帘。星门前，一尊更巍峨的古尊睁开了金碧双瞳。',
        ),
      ),
      line(
        'array_warden',
        t('炼虚既成，方有资格叩响星宫。今日便以天外星阵，验你问道之心。'),
      ),
    ],
  },
  gx_void_gate: {
    x: 72,
    y: 12,
    name: t('界外星门'),
    place: t('星宫内殿'),
    desc: t(
      '天外星宫第二幕入口，星河倒卷、罡压如山，非合体境道躯不可立足，三大海渊魔将齐阵相拦。',
    ),
    intro: [
      line(
        'narrator',
        t(
          '合体道成，天外星玉引动星宫穹顶轰然洞开。内殿星门之前，无数坠落星屑化作杀伐大阵。',
        ),
      ),
      line(
        'linmu',
        t(
          '这门后透出来的灵压简直像一整片天幕压下来——三头魔将结阵守门，绝不可掉以轻心！',
        ),
      ),
    ],
  },
  gx_star_emperor: {
    x: 92,
    y: 10,
    name: t('太初星君'),
    place: t('太初星坛'),
    desc: t(
      '归墟星宫最深处的合体阶太初星君（守阵古尊极境形态）。首通可获丰厚器魂，并必定掉落一件灵宝或仙器级本命法器。行囊已满时，该法器会自动熔炼为器魂。',
    ),
    intro: [
      line(
        'narrator',
        t(
          '星门尽头是一座悬浮于混沌星海中的玉阶星坛。万千星宿光丝垂落，凝成一尊威严无比的太初星君虚影。',
        ),
      ),
      line(
        'array_warden',
        t(
          '炼虚合道，方见太初。你既凭一己道心走到此处，便接下本君这最后一局星阵！',
        ),
      ),
    ],
  },
});

// 支线：名字与主角是谁。标识与 pkg/wendao/journey.go 里节点的 side 一致。
export const getSideText = (t) => ({
  qinghe: { name: t('药香'), who: 'qinghe' },
  linmu: { name: t('剑庐旧事'), who: 'linmu' },
  qinglan_lamp: { name: t('井底回灯'), who: 'qinghe' },
  chixia_furnace: { name: t('残炉寻火'), who: 'linmu' },
  beiming_blade: { name: t('冰碑听剑'), who: 'laohan' },
  wanyao_bell: { name: t('青狐问铃'), who: 'qinghe' },
  guixu_sea: { name: t('归墟海 · 先行篇'), who: 'laohan' },
});

// 结局后按当前身份给出的实时提示（固定剧情与回顾保持跨身份中立，实时称呼只用于当前互动）。
export const getPostEpilogueHint = (t, identity) => {
  if (identity === 'disciple') {
    return t('可向师门报平安，问心阶照常敞开。');
  }
  if (identity === 'master') {
    return t('可回山门看望弟子，问心阶照常敞开。');
  }
  if (identity === 'loose') {
    return t('散修可去追查宗主令上的纹路，问心阶照常敞开。');
  }
  return t('问心阶已重新敞开，可前往一试。');
};

// 青岚山「井底回灯」奇遇的线索、三纹石门答案与世界卡片文案。
export const QINGLAN_LAMP_SIDE = 'qinglan_lamp';
export const QINGLAN_LAMP_NODES = [
  'ql_well',
  'ql_pavilion',
  'ql_cave',
  'ql_return',
];

export const getQinglanLampMeta = (t) => ({
  title: t('井底回灯'),
  rumor: t('镇民说，井下那盏灯昨夜又亮了。'),
  preTownHint: t('先到落枫镇'),
  unknownPlace: t('未知地点'),
  runes: [
    { key: 'pine', label: t('松') },
    { key: 'moon', label: t('月') },
    { key: 'spring', label: t('泉') },
  ],
  clues: {
    lamp: t('泉出石隙，穿松而过，最后照见一轮月。'),
    reflection: t('水里先有月，风过见松影，最后一滴落回泉眼。'),
  },
  answers: {
    lamp: {
      option: 'spring_pine_moon',
      sequence: ['spring', 'pine', 'moon'],
      firstRune: 'spring',
      label: t('泉 → 松 → 月'),
    },
    reflection: {
      option: 'moon_pine_spring',
      sequence: ['moon', 'pine', 'spring'],
      firstRune: 'moon',
      label: t('月 → 松 → 泉'),
    },
  },
  endings: {
    lamp: {
      badge: t('沿路明灯'),
      summary: t('镇民沿黑松林旧路挂起小灯，夜行采药人循灯找回了家。'),
    },
    reflection: {
      badge: t('旧渠新水'),
      summary: t('镇民修通井边旧渠，井水引进了镇上的小药圃。'),
    },
  },
});

// 归墟海「天外来书 · 先行篇、深海篇与星宫第二幕」(第五章子图层)常量与元数据。
export const GUIXU_SEA_SIDE = 'guixu_sea';
export const GUIXU_SEA_NODES = [
  'gx_letter',
  'gx_tide',
  'gx_beacon',
  'gx_warden',
  'gx_stele',
  'gx_trench',
  'gx_leviathan',
  'gx_throne',
  'gx_void_gate',
  'gx_star_emperor',
];

// 三大地域山河奇遇常量与元数据：赤霞原「残炉寻火」、北冥寒渊「冰碑听剑」、万妖林「青狐问铃」。
export const CHIXIA_FURNACE_SIDE = 'chixia_furnace';
export const CHIXIA_FURNACE_NODES = ['cx_ruin', 'cx_ember', 'cx_legacy'];
export const BEIMING_BLADE_SIDE = 'beiming_blade';
export const BEIMING_BLADE_NODES = ['bm_stele', 'bm_echo', 'bm_oath'];
export const WANYAO_BELL_SIDE = 'wanyao_bell';
export const WANYAO_BELL_NODES = ['wy_shrine', 'wy_mist', 'wy_pact'];
export const REGIONAL_MYSTERY_SIDES = [
  CHIXIA_FURNACE_SIDE,
  BEIMING_BLADE_SIDE,
  WANYAO_BELL_SIDE,
];
export const ALL_SUBMAP_SIDES = new Set([
  QINGLAN_LAMP_SIDE,
  ...REGIONAL_MYSTERY_SIDES,
  GUIXU_SEA_SIDE,
]);

export const getRegionalQuestsMeta = (t) => ({
  [CHIXIA_FURNACE_SIDE]: {
    side: CHIXIA_FURNACE_SIDE,
    region: 1,
    chapter: 1,
    regionName: t('赤霞原'),
    chapterLabel: t('第二章主图'),
    title: t('残炉寻火'),
    rumor: t('赤原南麓半埋的古丹窑，入夜常有地火余光映亮沙丘。'),
    prereqNode: 'c2_arrive',
    prereqHint: t('先到赤霞原'),
    bossNode: 'c2_boss',
    startNode: 'cx_ruin',
    puzzleNode: 'cx_ember',
    endNode: 'cx_legacy',
    nodes: CHIXIA_FURNACE_NODES,
    essenceBonus: 25,
    startClue: t('线索：前往赤霞废窑探查半埋赤沙中的残炉旧址。'),
    puzzleClue: t('线索：循着残炉火脉深入火云丹穴，依炉铭应和火髓试炼。'),
    endOpenClue: t('线索：赤炎魔君已伏诛，登上焚天遗台见证丹火重明。'),
    endLockedClue: t('线索：待击败火云岭的赤炎魔君后，再登焚天遗台。'),
    puzzleTitle: t('依残炉炉铭引动地心火髓'),
    wrongMsg: t('火脉相冲，丹穴烈焰骤散，再回看残炉旧址定下的火路。'),
    clues: {
      rekindle: t('残炉旧址曾重燃丹火：「文火养髓，当以琥珀文火接续地火。」'),
      quench: t('残炉旧址曾淬火封炉：「武火封锋，当以赤铜武火引动火髓。」'),
    },
    answers: {
      rekindle: { option: 'amber_flame', label: t('琥珀文火') },
      quench: { option: 'crimson_forge', label: t('赤铜武火') },
    },
    endings: {
      rekindle: {
        badge: t('琥珀丹火'),
        summary: t('焚天遗台重燃琥珀文火，焦土石缝间抽出耐火灵草。'),
      },
      quench: {
        badge: t('赤铜火印'),
        summary: t('赤铜武火镇住赤原煞焰，古炉留下炽亮火印与锋锐器魂。'),
      },
    },
  },
  [BEIMING_BLADE_SIDE]: {
    side: BEIMING_BLADE_SIDE,
    region: 2,
    chapter: 2,
    regionName: t('北冥寒渊'),
    chapterLabel: t('第三章主图'),
    title: t('冰碑听剑'),
    rumor: t('守渊人老寒说，裂冰古碑遇风便鸣，似有百年前的剑意未散。'),
    prereqNode: 'c3_arrive',
    prereqHint: t('先到北冥寒渊'),
    bossNode: 'c3_drake',
    startNode: 'bm_stele',
    puzzleNode: 'bm_echo',
    endNode: 'bm_oath',
    nodes: BEIMING_BLADE_NODES,
    essenceBonus: 35,
    startClue: t('线索：前往裂冰古碑聆听寒风掠过剑痕的异响。'),
    puzzleClue: t('线索：步入悬冰剑谷，以与冰碑相合的心法应和剑意回响。'),
    endOpenClue: t('线索：幽冥蛟已伏诛，前往北冥剑坪查看冰原留铭。'),
    endLockedClue: t('线索：待斩除渊底幽冥蛟后，再赴北冥剑坪。'),
    puzzleTitle: t('以初心应和百年剑意回响'),
    wrongMsg: t('剑风逆激，冰棱震颤，再回想寒渊冰碑前的答法。'),
    clues: {
      listen: t('寒渊冰碑前曾静听剑鸣：「剑韵宁定，当以凝霜守静应之。」'),
      draw: t('寒渊冰碑前曾拔剑试锋：「锋芒既出，当以破冰斩浪迎之。」'),
    },
    answers: {
      listen: { option: 'still_frost', label: t('凝霜守静') },
      draw: { option: 'shatter_ice', label: t('破冰斩浪') },
    },
    endings: {
      listen: {
        badge: t('凝霜守渊'),
        summary: t('宁定剑意沉入北冥冰原，稳住了裂隙边缘的寒脉。'),
      },
      draw: {
        badge: t('破冰剑啸'),
        summary: t('百年剑啸贯云而出，斩绝渊畔煞气，留下剑魄器魂。'),
      },
    },
  },
  [WANYAO_BELL_SIDE]: {
    side: WANYAO_BELL_SIDE,
    region: 3,
    chapter: 3,
    regionName: t('万妖林'),
    chapterLabel: t('第四章主图'),
    title: t('青狐问铃'),
    rumor: t('青藤古祠的青铜小铃无风自响，迷雾深处隐约可见淡青狐影。'),
    prereqNode: 'c4_arrive',
    prereqHint: t('先到万妖林口'),
    bossNode: 'c4_boss',
    startNode: 'wy_shrine',
    puzzleNode: 'wy_mist',
    endNode: 'wy_pact',
    nodes: WANYAO_BELL_NODES,
    essenceBonus: 45,
    startClue: t('线索：前往林外青藤古祠探查青铜小铃与旧俗。'),
    puzzleClue: t('线索：步入白雾灵径，循荒祠结下的缘法穿过迷雾狐径。'),
    endOpenClue: t('线索：玄狐妖皇已恢复清明，前往百狐盟石重续妖林旧约。'),
    endLockedClue: t('线索：待破阵令玄狐妖皇恢复清明后，再赴百狐盟石。'),
    puzzleTitle: t('依荒祠缘法穿行白雾灵径'),
    wrongMsg: t('白雾倒卷，前路重又迷离，再回想古狐荒祠中的礼数。'),
    clues: {
      ring: t('古狐荒祠前曾轻摇青铃：「青铃三响，入径当循铃渡雾。」'),
      offer: t('古狐荒祠前曾献草致礼：「清草幽香，入径当寻香问径。」'),
    },
    answers: {
      ring: { option: 'follow_chime', label: t('循铃渡雾') },
      offer: { option: 'follow_scent', label: t('寻香问径') },
    },
    endings: {
      ring: {
        badge: t('青铃旧约'),
        summary: t('青铃再响，玄狐妖皇隔雾致礼，与问道宗重续互不侵扰之约。'),
      },
      offer: {
        badge: t('灵草狐礼'),
        summary: t('百狐盟石旁新绿成片，此后采药人行于万妖林外皆可安然往返。'),
      },
    },
  },
});

export const getGuixuSeaMeta = (t) => ({
  title: t('归墟海 · 天外来书'),
  subtitle: t('归墟海'),
  lockedHint: t(
    '重铸封印（完成第五章尾声）后开放，散修、宗门弟子与掌门皆可前往',
  ),
  deepHint: t(
    '突破炼虚境可潜入归墟深海挑战天外星宫，突破合体境可再闯界外星门与太初星君',
  ),
  summitBadge: t('问心登顶共鸣'),
});

// 归墟海与新版斗法首领敌人名字，补充 dungeon/text.js 的敌人名表。
export const getGuixuEnemyNames = (t) => ({
  array_warden: t('守阵古尊'),
  array_node: t('阵眼'),
  gx_leviathan: t('沧溟古鲲'),
  leviathan: t('沧溟古鲲'),
  mirror_cultivator: t('镜影修士'),
});

// 仙途图鉴可佩戴称号名表，与 pkg/wendao/achieve.go 一一对应。
export const getCodexTitleNames = (t) => ({
  lamp_keeper: t('守灯人'),
  golden_core: t('结丹道友'),
  seal_forger: t('重铸封印'),
  steadfast_heart: t('道心坚定'),
  clear_conscience: t('问心无愧'),
  guixu_pioneer: t('归墟立碑'),
  void_ascender: t('炼虚大能'),
  star_walker: t('界外行者'),
  immortal_smith: t('炼器宗师'),
  element_master: t('五行归一'),
  divine_smith: t('神匠天工'),
  pill_sage: t('丹道圣手'),
  beast_tamer: t('御兽真君'),
  realm_walker: t('沧澜行者'),
  armory_sage: t('博采众长'),
  sect_founder: t('开山掌门'),
  chronicler: t('青史留名'),
  lineage_keeper: t('薪火相传'),
  sword_champion: t('剑冠群雄'),
  rift_walker: t('幽冥行者'),
  rift_breaker: t('九幽破阵'),
  meridian_initiate: t('经脉通玄'),
  meridian_master: t('周天大成'),
  tribulation_walker: t('渡劫行者'),
  tide_observer: t('观天问道'),
  beast_walker: t('御兽行者'),
  beast_sovereign: t('万灵之主'),
  beast_shaper: t('化形师'),
  beast_ascendant: t('万兽天尊'),
  myriad_dao: t('千变道君'),
  array_grandmaster: t('阵法宗师'),
  spire_scout: t('星渊探路'),
  spire_warden: t('星渊尊者'),
  rune_artisan: t('灵纹巧匠'),
  realm_wanderer: t('山河行者'),
  expedition_marshal: t('远征统帅'),
  sanctum_lord: t('洞天之主'),
  dao_devotee: t('问道笃行'),
  tide_vanquisher: t('镇海剑尊'),
  body_sovereign: t('合体至尊'),
  immortal_forger: t('仙器铸师'),
  primordial_dao: t('太初道尊'),
  sanctum_apex: t('洞天极尊'),
});

// 道号和原有图鉴称号共用一个佩戴位，顶栏、道牒和榜单也共用这份名称表。
export const getTitleNames = (t) => ({
  ...getCodexTitleNames(t),
  dao_initiate: t('wendao.titles.dao_initiate.name'),
  dao_smith: t('wendao.titles.dao_smith.name'),
  dao_alchemist: t('wendao.titles.dao_alchemist.name'),
  dao_tamer: t('wendao.titles.dao_tamer.name'),
  dao_starwalker: t('wendao.titles.dao_starwalker.name'),
  dao_pillar: t('wendao.titles.dao_pillar.name'),
  dao_roamer: t('wendao.titles.dao_roamer.name'),
  dao_evergreen: t('wendao.titles.dao_evergreen.name'),
});

export const getCodexTitleDescriptions = (t) => ({
  beast_shaper: t('唤醒圣兽沉睡的灵性，助其显露真形。'),
  beast_ascendant: t('与圣兽同修，令其觉醒之力臻于圆满。'),
});

export const CODEX_CATEGORIES = [
  'all',
  'journey',
  'cave',
  'world',
  'sect',
  'abyss',
];

export const getCodexCategoryNames = (t) => ({
  all: t('全部'),
  journey: t('历练'),
  cave: t('洞府'),
  world: t('世界'),
  sect: t('宗门'),
  abyss: t('秘境'),
});

// 仙途图鉴文案与 pkg/wendao/achieve.go 的里程碑标识一一对应。
export const getCodexText = (t) => ({
  j_first_win: {
    name: t('首战告捷'),
    desc: t('在青岚山后山击退青泥怪，踏出问剑第一步'),
  },
  j_qinglan_lamp: {
    name: t('井底回灯'),
    desc: t('走完青岚山山河奇遇「井底回灯」，将守井人的灯火带回落枫镇'),
  },
  j_golden_core: {
    name: t('破境成丹'),
    desc: t('主角突破至金丹境界，足以自立门户或深入北冥寒渊'),
  },
  j_reseal: {
    name: t('重铸封印'),
    desc: t('完成第五章尾声「问道于心」，重铸青岚山下的九幽封印'),
  },
  j_steps_10: {
    name: t('问心十阶'),
    desc: t('登上山门后问心阶第 10 级，破除初段心魔'),
  },
  j_steps_50: {
    name: t('问心登顶'),
    desc: t('登顶五十级问心阶，证得「问道于心」之答'),
  },
  j_guixu_stele: {
    name: t('归墟界碑'),
    desc: t('走完归墟海先行篇，击败守阵古尊并立下第一块界碑'),
  },
  void_ascend: {
    name: t('破境炼虚'),
    desc: t('以归墟星核破除化神桎梏，踏入炼虚大道'),
  },
  gx_throne: {
    name: t('星宫问道'),
    desc: t('深入归墟深海，在天外星宫击败炼虚阶守阵古尊'),
  },
  c_forge_spirit: {
    name: t('灵宝初成'),
    desc: t('在洞府器室锻造或收获一件灵宝及以上品质的本命法器'),
  },
  c_forge_immortal: {
    name: t('仙器出世'),
    desc: t('拥有一件仙器品质的本命法器，神光自敛'),
  },
  c_element_set: {
    name: t('五行合一'),
    desc: t('同时穿戴四件同五行本命法器，激活四件套共鸣'),
  },
  c_elixir_high: {
    name: t('丹成上品'),
    desc: t('在洞府丹室炼出上品灵丹，或累计成丹满 5 炉'),
  },
  c_beast_evolve: {
    name: t('灵兽化形'),
    desc: t('令兽苑中的任意灵兽进化至成兽或圣兽'),
  },
  gear_enhance5: {
    name: t('器魂通灵'),
    desc: t('在洞府器室将任意一件本命法器注灵强化至 +5'),
  },
  meridian_open: {
    name: t('经脉初通'),
    desc: t('在洞府打通奇经八脉，累计脉位重数达到 3 重'),
  },
  meridian_master: {
    name: t('奇经贯通'),
    desc: t('贯通周天奇经八脉，累计脉位重数达到 12 重'),
  },
  beast_dex_3: {
    name: t('百兽初识'),
    desc: t('收录至少 3 种灵兽入万灵图鉴，开启灵兽羁绊'),
  },
  beast_dex_all: {
    name: t('万灵归心'),
    desc: t('将全部 6 种灵兽收录入万灵图鉴，集齐沧澜百兽'),
  },
  beast_awaken: {
    name: t('圣兽初醒'),
    desc: t('首次在兽苑觉醒一只圣兽'),
  },
  beast_awaken_max: {
    name: t('觉醒圆满'),
    desc: t('将任意一只圣兽觉醒至满阶'),
  },
  build_preset: {
    name: t('万法随心'),
    desc: t('在流派配装中保存至少 1 套战斗方案，随战局一键切换'),
  },
  w_five_regions: {
    name: t('游历五地'),
    desc: t('足迹遍及青岚山、赤霞原、北冥寒渊、万妖林与九幽五地'),
  },
  w_contract_done: {
    name: t('悬赏伏魔'),
    desc: t('完成任意一张悬赏、宗门任务，或通关一周周天试炼'),
  },
  w_arms_collector: {
    name: t('藏经博采'),
    desc: t('在藏经阁换得 2 件法宝/法术，或收集 6 件历练法宝'),
  },
  w_weekly_triumph: {
    name: t('周天圆满'),
    desc: t('在周天试炼中至少有一周三关全过，开启周天宝箱'),
  },
  tide_traveler: {
    name: t('天象问道'),
    desc: t('在世界页顺应沧澜天地灵潮，完成至少一次每日山河奇遇'),
  },
  s_found_sect: {
    name: t('开宗立派'),
    desc: t('凭宗主令重立问道宗山门，广纳门徒'),
  },
  s_appoint_officer: {
    name: t('广授执事'),
    desc: t('在宗门执事堂任命至少一位执事打理山门事务'),
  },
  s_chronicle: {
    name: t('山门纪事'),
    desc: t('处理弟子奇遇并在山门纪事碑留下至少一段往事'),
  },
  s_alliance_raid: {
    name: t('同舟讨伐'),
    desc: t('加入仙盟并参与至少一次仙盟周首领讨伐'),
  },
  s_outpost_lineage: {
    name: t('薪火相传'),
    desc: t('在异地建成下院，或由宗门长辈收下亲传弟子'),
  },
  arena_season: {
    name: t('论剑扬名'),
    desc: t('论剑赛季积分峰值达到 1150，或本赛季论剑累计胜场满 5 场'),
  },
  grand_array: {
    name: t('护山大阵'),
    desc: t('在宗门开启五行护山大阵，令山门阵法至少达到 1 级'),
  },
  a_rift_floor1: {
    name: t('初探九幽'),
    desc: t('在九幽秘境单轮突破第一重，击败首重首领'),
  },
  a_rift_floor2: {
    name: t('深入幽冥'),
    desc: t('在九幽秘境单轮突破第二重，涉足更深境域'),
  },
  a_rift_floor3: {
    name: t('破境三重'),
    desc: t('在九幽秘境单轮突破第三重，威震九幽裂隙'),
  },
  rift_tribulation: {
    name: t('劫海不屈'),
    desc: t('在九幽秘境开启至少 1 级天劫并突破第一重首领'),
  },
  tower_floor_5: {
    name: t('初登星渊'),
    desc: t('在星渊无尽塔突破至第 5 层，初探星渊试炼'),
  },
  tower_floor_15: {
    name: t('星渊镇岳'),
    desc: t('在星渊无尽塔突破至第 15 层，威镇诸天星渊'),
  },
  gear_enchant: {
    name: t('灵纹初成'),
    desc: t('在洞府器室为任意一件本命法器刻录灵纹附魔'),
  },
  world_explorer: {
    name: t('山河遍游'),
    desc: t('走完青岚山、赤霞原、北冥寒渊、万妖林四地山河奇遇'),
  },
  expedition_clear: {
    name: t('苍穹远征'),
    desc: t('派遣宗门弟子完成至少一次三阶段苍穹远征并凯旋而归'),
  },
  cave_themes: {
    name: t('洞天大成'),
    desc: t('解锁至少 3 座洞府洞天画境主题，汇聚洞天灵韵'),
  },
  road_tier_5: {
    name: t('道行精进'),
    desc: t('在月度免费通行证「问道路引」中至少达到第 5 档'),
  },
  leviathan_slayer: {
    name: t('镇海伏鲲'),
    desc: t('潜入归墟深海，击败镇守沧溟漩涡的太古首领沧溟古鲲'),
  },
  body_merge: {
    name: t('破境合体'),
    desc: t('以天外星玉破除炼虚桎梏，踏入合体新境'),
  },
  gear_ascend: {
    name: t('灵宝蜕仙'),
    desc: t('在洞府器室将任意一件 +5 灵宝蜕变为仙器'),
  },
  star_emperor: {
    name: t('太初问道'),
    desc: t('踏入归墟星宫第二幕，击败合体阶太初星君'),
  },
  cave_realm_cap: {
    name: t('洞天极境'),
    desc: t('洞府五间屋子累计总等级达到 50 级，洞天灵韵登峰造极'),
  },
});

// storyLines 是剧情节点 id 要播的对白(text 是它的文案，nodes 是主角的通过记录)：有抉择的节点选过以后接上所选那一支
// 的后话(回顾时)；按之前某个抉择换一段话的节点(branch)接上那一支；若新奇遇缺少历史抉择，优先显示安全提示而非静默取第一支。
export function storyLines(id, text, nodes = {}, hero = null) {
  const lines = [...(text?.lines || [])];
  const record = nodes?.[id];
  const picked = text?.options?.[record?.pick];
  if (picked) {
    lines.push(...picked.after);
  } else if (record?.clears > 0 && text?.missingPick?.length) {
    lines.push(...text.missingPick);
  }
  if (text?.branch) {
    const pick = nodes?.[text.branch.from]?.pick;
    const branches = text.branch.lines;
    if (pick && branches[pick]) {
      lines.push(...branches[pick]);
    } else if (text.branch.missing?.length) {
      lines.push(...text.branch.missing);
    } else {
      lines.push(...Object.values(branches)[0]);
    }
  }
  if (id === 'gx_stele' && hero?.steps >= 50 && text?.summitBonus?.length) {
    lines.push(...text.summitBonus);
  }
  return lines;
}

// 主角佩戴的称号：优先展示仙途图鉴中主动佩戴的称号，未佩戴时沿用通关与问心阶称号。
export const getHeroTitle = (t, hero) => {
  if (!hero) return '';
  if (hero.title) {
    const titles = getTitleNames(t);
    return titles[hero.title] || hero.title;
  }
  if (!hero.steps_open) return '';
  if (hero.steps >= 50) return t('问心无愧');
  if (hero.steps >= 30) return t('道心通明');
  if (hero.steps >= 10) return t('道心坚定');
  return t('重铸封印');
};

// 属性来源的名字，标识与 pkg/wendao 的 StatPart 一致。
export const getStatPartNames = (t) => ({
  class: t('流派'),
  layer: t('层数'),
  realm: t('境界'),
  spring: t('灵泉'),
  refine: t('法宝祭炼'),
  temper: t('淬体丹'),
  golden: t('九转金丹'),
  jingang: t('金刚丹'),
  longhu: t('龙虎丹'),
  sect: t('门派加成'),
});

export const getNodeKindNames = (t) => ({
  story: t('剧情'),
  combat: t('遭遇'),
  elite: t('强敌'),
  boss: t('首领'),
  gather: t('采集'),
});

// 天象：名字与一句话说明哪种打法占便宜。数值取自规则(info.weekly.signs)。
export const getSignText = (t, sign = {}) => ({
  iron: {
    name: t('金石'),
    desc: t('敌人皮糙肉厚、出手较轻：持续的真火与叠起来的力量更占便宜'),
  },
  fury: {
    name: t('血月'),
    desc: t('敌人出手凶狠、身子却脆：多叠护体，或者抢在它们出手前打倒'),
  },
  horde: {
    name: t('百鬼'),
    desc: t('多来一个敌人，各自弱一些：群攻的功法更占便宜'),
  },
  bare: {
    name: t('空明'),
    desc: t('不带丹符、随行弟子与灵兽，只凭自身修为与法宝'),
  },
  blessed: {
    name: t('天助'),
    desc: t('开战力量 +{{strength}}、护体 +{{block}}，敌人也更强', {
      strength: sign.strength,
      block: sign.block,
    }),
  },
});

// 精简快照可能缺少境界或层数。同档时优先展示信息完整的弟子。
export const companionPriority = (a, b) =>
  (b.realm ?? -1) - (a.realm ?? -1) ||
  (b.layer ?? 0) - (a.layer ?? 0) ||
  a.id - b.id;

// bestCompanions 按境界、层数挑出最多 max 名空闲弟子，供「选最强」快捷填充。
export const bestCompanions = (companions, max) =>
  (companions || [])
    .filter((d) => d.ready)
    .sort(companionPriority)
    .slice(0, max)
    .map((d) => d.id);

// companionBonusSummary 汇总已选空闲弟子由服务端下发的本场斗法加成。
export const companionBonusSummary = (team, companions) => {
  let damage = 0;
  let hp = 0;
  for (const id of team || []) {
    const d = (companions || []).find((m) => m.id === id && m.ready);
    if (!d) continue;
    if (d.realm == null && (d.damage_pct == null || d.hp == null)) return null;
    damage += d.damage_pct ?? 3 + d.realm;
    hp += d.hp ?? 5 + 2 * d.realm;
  }
  return { damage, hp };
};
