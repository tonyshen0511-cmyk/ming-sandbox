(async () => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ───────── 数据 ─────────
const getJSON = (url, fallback) => fetch(url).then(r => { if (!r.ok) throw Error(url); return r.json(); })
  .catch(e => { if (fallback !== undefined) return fallback; throw e; });
// 数据打包在 data.json 里；没有时退回到分开的文件
const bundle = await getJSON('data.json' + (window.SB_VER ? '?v=' + window.SB_VER : ''), {});
const getData = (name, fallback) => name in bundle ? Promise.resolve(bundle[name]) : getJSON(name + '.json', fallback);
const [storyData, gazetteer, counties, autoPlaces, autoOcc] = await Promise.all([
  getData('story-events'), getData('gazetteer', []), getData('counties', {}),
  getData('places', {}), getData('occupations', [])
]);
const dabie = await getData('dabie', []);
const dabieU = await getData('dabieU', null);   // 合并后的根据地轮廓（参照读者地图）
const territory = await getData('territory', []);
// 人物传记、战役详解（由 views.js 显示）
const PEOPLE = await getData('people', []), BATTLES = await getData('battles', []), GOV = await getData('gov', null);
const PEOPLE_ID = new Map(PEOPLE.map(p => [p.name, p.id]));
const NAME_RE = PEOPLE.length ? new RegExp('(' + PEOPLE.map(p => p.name).sort((a, b) => b.length - a.length).join('|') + ')', 'g') : null;
const personLink = n => PEOPLE_ID.has(n) ? '<a class="plink" href="#/people/' + PEOPLE_ID.get(n) + '">' + esc(n) + '</a>' : esc(n);
function linkNames(text) {
  const frag = document.createDocumentFragment();
  if (!NAME_RE) { frag.append(text); return frag; }
  for (const part of String(text).split(NAME_RE)) {
    if (PEOPLE_ID.has(part)) { const a = document.createElement('a'); a.className = 'plink'; a.href = '#/people/' + PEOPLE_ID.get(part); a.textContent = part; frag.append(a); }
    else if (part) frag.append(part);
  }
  return frag;
}
// 故事时间：原文“时间来到某年某月”的锚点，章节之间按比例插值，单位为月
const timeline = Object.entries(await getData('timeline', {})).map(([c, m]) => [Number(c), m]).sort((a, b) => a[0] - b[0]);
function monthOf(ch) {
  if (!timeline.length) return ch / 30;
  if (ch <= timeline[0][0]) return timeline[0][1];
  for (let i = 1; i < timeline.length; i++) {
    const [c1, m1] = timeline[i - 1], [c2, m2] = timeline[i];
    if (ch <= c2) return m1 + (m2 - m1) * (ch - c1) / (c2 - c1);
  }
  return timeline[timeline.length - 1][1];
}
// 最近记录距今多久（故事时间）才算位置可能已变：行军、打仗两个月；驻扎、占领四个月（这本书节奏慢，驻扎往往一待很久）
const staleMonths = e => ['驻扎', '占领'].includes(e.type) ? 4 : 2;
const isStale = (e, limit) => monthOf(limit) - monthOf(e.chapter) >= staleMonths(e);
const MAX = Math.max(...storyData.map(e => e.chapter));

// 剧情地点坐标 [经度, 纬度]（县治、关堡的今址）
const locations = {
  白水:[109.59,35.18], 澄城:[109.93,35.19], 同州:[109.94,34.80], 西安:[108.94,34.26], 中部:[109.26,35.58],
  宜君:[109.11,35.40], 韩城:[110.44,35.48], 府谷:[111.07,39.04], 河曲:[111.14,39.38], 洛川:[109.43,35.76],
  鄜州:[109.38,35.99], 宜川:[110.17,36.05], 甘泉:[109.35,36.28], 延安:[109.49,36.59], 延长:[110.01,36.58],
  清涧:[110.12,37.09], 葭州:[110.49,38.02], 米脂:[110.18,37.76], 东胜卫:[111.20,40.27], 盐池堡:[107.41,37.78],
  环县:[107.31,36.57], 黄埔川堡:[111.18,39.22], 固原:[106.29,36.00], 保安:[108.77,36.82], 京师:[116.40,39.90],
  遵化:[117.97,40.19], 榆林:[109.74,38.29], 金锁关:[109.12,35.19], 同官:[109.10,35.08], 耀州:[108.99,34.91],
  三原:[108.94,34.62]
};
for (const [k, v] of Object.entries(autoPlaces)) if (!locations[k]) locations[k] = v;
const gaz = new Map(gazetteer.map(([name, kind, lon, lat]) => [name, {kind, lon, lat}]));
function coordOf(name) {
  if (!name) return null;
  const hit = locations[name];
  if (hit) return L.latLng(hit[1], hit[0]);
  for (const n of [name, name + '县', name + '府', name + '州', name + '卫']) {
    const g = gaz.get(n); if (g) return L.latLng(g.lat, g.lon);
  }
  return null;
}

const factions = {
  wangEr:{name:'布王二部',color:'#9d3038',about:'澄城起事的王二所部，开篇的第一支义军。',people:['王二','张存孟']},
  wangJiayin:{name:'王嘉胤部',color:'#7250a0',about:'府谷起事的王嘉胤所部，又称横营，后为各路义军盟主。',people:['王嘉胤','王自用','刘体纯']},
  wangTie:{name:'王铁部／铁营',color:'#166c62',about:'主角王铁所部。',people:['王铁','王经纬','杨英','杨雄','周兵','赵胜','徐安','王小靖','李子建','张良善','刘体纯','孔有德','张应昌','李定国','李岩','红娘子','顾君恩','胡正聪']},
  coalition:{name:'多部联军',color:'#a26c16',about:'几路义军合兵或协同行动时的统称。',people:[]},
  heYilong:{name:'贺一龙部',color:'#396087',about:'贺一龙所部，多次与铁营协同作战。',people:['贺一龙']},
  zhaoSheng:{name:'赵胜部',color:'#855032',about:'清涧起事的赵胜所部。',people:['赵胜']},
  gaoYingxiang:{name:'高迎祥部／闯营',color:'#43672d',about:'高迎祥所部，号闯营。',people:['高迎祥']},
  zhangYichuan:{name:'张一川部／扫营',color:'#a24e31',about:'张一川所部，号扫营。',people:['张一川']},
  liLaochai:{name:'李老柴部',color:'#685140',about:'李老柴所部。',people:['李老柴']},
  maShouying:{name:'马守应部',color:'#7e4a69',about:'马守应所部。',people:['马守应']},
  wangErRemnant:{name:'邓梁部／王二残部',color:'#9d3038',about:'王二死后由邓梁等人带领的残部。',people:['邓梁']},
  wangZishun:{name:'王子顺部',color:'#765e88',about:'王子顺所部。',people:['王子顺']},
  ming:{name:'明军',color:'#46516a',about:'官军与地方官府。',people:['洪承畴','李卑','刘应遇','杜文焕','杨鹤','练国事','郭应响','曹文诏','曹变蛟','卢象升','陈奇瑜','左良玉','杨嗣昌','熊文灿','孙传庭','史可法','猛如虎']},
  laterJin:{name:'后金',color:'#866f2c',about:'关外的后金（清）政权。',people:[]},
  zhangXianzhong:{name:'张献忠部／西营',color:'#c2571a',about:'张献忠所部，号西营、八大王。',people:['张献忠','孙可望','王尚礼']},
  liZicheng:{name:'李自成部',color:'#8b1e3f',about:'李自成所部，高迎祥死后号闯王。',people:['李自成','高桂英','刘宗敏']},
  luoRucai:{name:'罗汝才部／曹营',color:'#3c7a89',about:'罗汝才所部，号曹营。',people:['罗汝才','吉珪']},
  kongYoude:{name:'孔有德部',color:'#5a6f2e',about:'登州兵变的孔有德所部，后入伙铁营。',people:['孔有德']}
};
// 第 2249 章义军开府大会后，各营统一改称革命军，按部队主将区分
const REV = 2249;
Object.assign(factions, {
  revGov:{name:'革命军政府辖区',color:'#a3312a',about:'襄阳开府后由革命军政府设官治理的州县（不再按铁营、西营区分）。',people:[]},
  yangYing:{name:'革命军·杨英部（第二镇）',color:'#2f8a5b',about:'杨英统领的第二镇，开府后随王铁南征荆州，再取岳州。',people:['杨英','马常润']},
  maChangtao:{name:'革命军·马常涛部（第十二镇）',color:'#6d4c8f',about:'原回营改编的第十二镇，马常涛统领。',people:['马常涛','马守伦','刘维德']},
  liDingguo:{name:'革命军·李定国部（荆门营）',color:'#b8860b',about:'李定国统领的荆门营。',people:['李定国','刘文秀']},
  liuTichun:{name:'革命军·刘体纯部（第三路军）',color:'#2b6f9e',about:'刘体纯统领的第三镇，南征时为第三路军，经随州攻德安。',people:['刘体纯','胡正聪','刘体福']},
  zhouBing:{name:'革命军·周兵部（湖北都督）',color:'#8a3b5c',about:'湖北都督周兵与统制马元利所部，攻取黄州一带。',people:['周兵','马元利','白旺']},
  liYoujin:{name:'革命军·李友进部（第十四镇）',color:'#5b6b2a',about:'原革营改编的第十四镇，李友进统领，辖贺锦、武自强等协。',people:['李友进','贺锦','武自强','常国安']},
  yaoWuge:{name:'革命军·姚五格部（摇营）',color:'#7a5a3a',about:'摇营姚五格所部，驻均县，负责进攻郧阳。',people:['姚五格']},
  gaoMa:{name:'革命军·第四镇（高迎恩、马进忠）',color:'#3f7f3a',about:'高迎恩、马进忠的第四镇，开府后入豫西助闯营攻洛阳。',people:['高迎恩','马进忠']}
});
const REV_NAME = {wangTie:'革命军·王铁部（第一路军）', zhangXianzhong:'革命军·张献忠部（第二路军）', liZicheng:'革命军·李自成部',
  luoRucai:'革命军·罗汝才部', maShouying:'革命军·马守应部', kongYoude:'革命军·孔有德水师', coalition:'革命军·其他部队'};
const REV_ABOUT = {wangTie:'王铁亲率的部队。开府后王铁任摄政官，南征时统领第一路军。', zhangXianzhong:'张献忠所部，开府后编为第八至第十镇，南征时为第二路军。',
  liZicheng:'李自成所部，开府后编为第五至第七镇，回豫西图取洛阳。', luoRucai:'罗汝才所部，开府后北上中原牵制官军。'};
const REV_SKIP = new Set(['ming', 'laterJin', 'heYilong', 'revGov']);
// 明军按主将拆开：每支官军一面旗（事件里没写明主将的仍算“明军”，不插旗）
const MING_CMDRS = ['左良玉','秦翼明','黄得功','杨嗣昌','卢象升','洪承畴','孙传庭','曹文诏','曹变蛟','陈奇瑜','熊文灿','余应桂','杜弘域','张国维',
  '史可法','周遇吉','猛如虎','孙应元','汤九州','王光恩','方国安','刘洪起','陈治邦','练国事','李卑','艾万年','尤世威','杨遇明','贺人龙','杨世恩','金声桓'];
const MING_SHADES = ['#46516a','#5b4a6e','#3d5f6e','#6a4f3c','#4f5d3a','#6e3f4a','#2f4858','#5c5c5c'];
MING_CMDRS.forEach((n, i) => { factions['ming_' + n] = {name: '明军·' + n + '部', color: MING_SHADES[i % MING_SHADES.length], about: '明军' + n + '所部（按原文提到的主将归类）。', people: [n]}; });
const isMing = k => k === 'ming' || k?.startsWith('ming_');
// 主将阵亡、被处死或离开战场后不再插旗
const MING_END = {曹文诏:1091, 汤九州:1365, 卢象升:1789, 杨世恩:1709, 熊文灿:1783, 余应桂:1839, 周遇吉:1890, 杨嗣昌:2064, 猛如虎:2113, 杨遇明:2367, 刘洪起:2389};
const fname = (k, ch) => (ch >= REV && REV_NAME[k]) || factions[k].name;
const fabout = (k, ch) => (ch >= REV && REV_ABOUT[k]) || factions[k].about;
const activity = {
  wangEr:[[17,383]], wangJiayin:[[69,600]], wangTie:[[9,600]],
  coalition:[[93,116],[143,157],[311,376],[386,395],[535,552],[585,600]],
  heYilong:[[126,157],[468,473],[535,600]], zhaoSheng:[[162,163]],
  gaoYingxiang:[[320,376],[386,387]], zhangYichuan:[[127,157],[468,473],[535,600]],
  liLaochai:[[468,473],[535,600]], maShouying:[[585,600]],
  wangErRemnant:[[485,492]], wangZishun:[[525,531]],
  ming:[[360,383],[451,482],[494,502],[525,600]], laterJin:[[465,466],[494,502]]
};
// 义军首领身亡后不再插旗
const LEADER_END = {wangJiayin: 690, gaoYingxiang: 1381, zhangYichuan: 2050, heYilong: 2170};
const isActive = (key, ch) => ch > (LEADER_END[key] ?? Infinity) ? false : key === 'revGov' ? ch >= REV : key.startsWith('ming_') ? ch <= (MING_END[key.slice(5)] ?? Infinity) && (lastSeen.get(key) || []).some(c => c <= ch && c > ch - 60) : ch <= 600 ? (activity[key]?.some(([a, b]) => ch >= a && ch <= b) ?? false)
  : (lastSeen.get(key) || []).some(c => c <= ch && c > ch - (ch >= REV ? 120 : 80));
const lastSeen = new Map();
const phases = [
  {from:1,   to:100, name:'白水起事 · 药王寺与中部'},
  {from:101, to:161, name:'洛川宜川转战 · 甘泉之役'},
  {from:162, to:290, name:'清涧米脂葭州 · 北上府谷'},
  {from:291, to:342, name:'府谷会盟 · 出塞'},
  {from:343, to:374, name:'东胜卫过冬'},
  {from:375, to:467, name:'盐池入陕 · 环县整军'},
  {from:468, to:550, name:'再占中部 · 庙梁山蛰伏'},
  {from:551, to:612, name:'攻克鄜州 · 三原之战'},
  {from:613, to:655, name:'府谷再战 · 渡河入晋'},
  {from:656, to:752, name:'晋东南转战 · 王嘉胤之死'},
  {from:753, to:829, name:'泽州之役'},
  {from:830, to:905, name:'转战山东 · 申桥之败'},
  {from:906, to:957, name:'平阳府 · 渑池飞渡'},
  {from:958, to:1000, name:'入楚入川 · 汉中突围'},
  {from:1001, to:1050, name:'攻克颍州 · 火烧凤阳'},
  {from:1051, to:1150, name:'关中鏖战 · 东出潼关'},
  {from:1151, to:1330, name:'江北转战 · 滁州之败'},
  {from:1331, to:1406, name:'豫西 · 高迎祥之死'},
  {from:1407, to:1602, name:'进入大别山 · 天堂寨'},
  {from:1603, to:1793, name:'大别山反围剿'},
  {from:1794, to:1900, name:'出山 · 攻克蕲州'},
  {from:1901, to:2148, name:'攻克襄阳 · 杨嗣昌之死'},
  {from:2149, to:2225, name:'襄阳开府 · 军政府'},
  {from:2226, to:2338, name:'革命元年 · 北巡南阳'},
  {from:2339, to:MAX, name:'三路南征 · 荆州汉阳'}
];
// 大别山根据地：按总寨分块，每块按原文章节逐步扩张、收缩
const DABIE_TOWNS = {英山:[[30.74,115.68],'英山'], 罗田:[[30.78,115.40],'罗田'], 霍山:[[31.39,116.33],'霍山'], 太湖:[[30.45,116.30],'宿湖'], 潜山:[[30.63,116.58],'潜山']};
const regionStage = (r, ch) => { let s = null; for (const st of r.stages) if (ch >= st[0]) s = st; return s && s[1] ? s : null; };
const STAGE_STYLE = {firm: [0.30, null, 0.9], partial: [0.13, '3 5', 0.8], siege: [0.10, '6 6', 0.8], rear: [0.06, '2 6', 0.45], lost: [0, '2 6', 0.3]};
const STAGE_WORD = {firm: '控制', partial: '扩张中，尚未稳定', siege: '官军围剿中', rear: '留守', lost: '官军占据'};
const occupations = [
  {chapter:19,place:'澄城',faction:'wangEr',until:68,resolved:68},
  {chapter:69,place:'宜君',faction:'wangEr',until:70,uncertain:true,resolved:100},
  {chapter:86,place:'中部',faction:'wangTie',until:99,resolved:100},
  {chapter:93,place:'府谷',faction:'coalition',until:117,resolved:117},
  {chapter:139,place:'宜川',faction:'wangTie',until:150,resolved:158},
  {chapter:147,place:'府谷',faction:'wangJiayin',until:147,resolved:290,reported:true},
  {chapter:335,place:'黄埔川堡',faction:'wangJiayin',until:340,resolved:340},
  {chapter:348,place:'东胜卫',faction:'coalition',until:375,resolved:376},
  {chapter:375,place:'盐池堡',faction:'wangJiayin',until:376,resolved:376},
  {chapter:386,place:'环县',faction:'coalition',until:395,resolved:396},
  {chapter:468,place:'中部',faction:'wangTie',until:482,resolved:482},
  {chapter:551,place:'府谷',faction:'wangJiayin',until:643,resolved:663},
  {chapter:578,place:'鄜州',faction:'wangTie',until:609,resolved:629},
  {chapter:585,place:'洛川',faction:'coalition',until:586,resolved:586},
  {chapter:586,place:'洛川',faction:'zhangYichuan',until:609,resolved:629},
  {chapter:586,place:'中部',faction:'heYilong',until:609,resolved:629},
  {chapter:586,place:'宜君',faction:'liLaochai',until:609,resolved:629},
  {chapter:590,place:'金锁关',faction:'wangTie',until:609,resolved:629},
  {chapter:594,place:'三原',faction:'wangTie',until:609,resolved:629},
  ...autoOcc.filter(o => o.place !== '天堂寨' && o.chapter < 1931),
  ...revOccupations()
];
// 襄阳以后的辖区：开府前按营头，开府后统归革命军政府
function revOccupations() {
  const o = (place, faction, chapter, until = 99999, resolved = until) => ({place, faction, chapter, until, resolved});
  const out = [
    o('襄阳','wangTie',1931,REV), o('樊城','coalition',1958,REV), o('宜城','heYilong',2023,2030,2030), o('宜城','wangTie',2127,REV),
    o('荆门','coalition',2139,REV), o('显陵','zhangXianzhong',2058,2062,2082), o('内乡','luoRucai',2018,REV),
    o('新野','wangTie',2019,REV), o('邓州','wangTie',2019,REV), o('均州','coalition',2019,REV),
    o('谷城','coalition',1991,REV), o('光化','coalition',1991,REV), o('随州','coalition',2156,REV)
  ];
  const gov = [['襄阳',REV],['樊城',REV],['宜城',REV],['荆门',REV],['内乡',REV],['新野',REV],['邓州',REV],['均州',REV],['谷城',REV],['光化',REV],['随州',REV],
    ['镇平',2297],['淅川',2297],['南阳',2342],['钟祥',2348],['显陵',2348],['荆州',2370],['岳州',2385],['华容',2385],['房县',2386],
    ['京山',2392],['景陵',2392],['潜江',2392],['沔阳',2392],['监利',2392],
    ['安陆',2391],['应山',2391],['应城',2391],['云梦',2391],['孝感',2391],['黄陂',2391],['黄州',2391],['蕲水',2391],['英山',2391],['罗田',2391]];
  for (const [p, c] of gov) out.push(o(p, 'revGov', c));
  for (const p of ['蕲州','黄梅','广济','宿松']) out.push(o(p, 'revGov', 2391, 2416, 2416));
  return out;
}

const chapterInfo = await getData('chapters', {});
const openChapters = new Set();
const events = storyData.map(({id, chapter, title, note, places: sites, faction, date, type, auto, low}) => {
  sites = sites || [];
  return {key: id, chapter, title, note: note || '', place: sites[0], sites, faction, date, type, auto, low, ll: coordOf(sites[0])};
});
function eventFaction(e) {
  if (e.id) return null;
  if (e.faction === 'ming') {
    const t = (e.title || '') + (e.note || ''); let best = null, at = Infinity;
    for (const n of MING_CMDRS) { const i = t.indexOf(n); if (i >= 0 && i < at) { at = i; best = n; } }
    return best ? 'ming_' + best : 'ming';
  }
  if (e.faction) return e.faction;
  if (e.chapter === 93 && e.place === '府谷') return 'coalition';
  if ([69, 70].includes(e.chapter) && ['府谷', '河曲'].includes(e.place)) return 'wangJiayin';
  if ([19, 67, 68].includes(e.chapter) || e.chapter === 69 && e.place === '宜君') return 'wangEr';
  if ([9,10,22,24,27,28,30,39,40,52,54,55,56,61,62,64,76,85,86,88,89,92,96,99].includes(e.chapter)
      || e.chapter === 100 && e.place === '洛川') return 'wangTie';
  return null;
}
for (const e of events) { e.fac = eventFaction(e); if (e.fac) (lastSeen.get(e.fac) || lastSeen.set(e.fac, []).get(e.fac)).push(e.chapter); }

// 人物首次出现的章节（只用于不剧透地列出人物）
const firstSeen = new Map();
for (const f of Object.values(factions)) for (const p of f.people) {
  const e = events.find(e => (e.title + e.note).includes(p));
  if (e) firstSeen.set(p, e.chapter);
}

// ───────── 行军路线：按势力、按章节把地点连起来 ─────────
const MOVE = new Set(['行军','驻扎','战斗','占领','起事','合营','并入']);
const legs = [];
for (const f of Object.keys(factions)) {
  if (f === 'ming' || f === 'laterJin') continue;
  const seq = events.filter(e => e.fac === f && e.ll && !e.low && MOVE.has(e.type) && !e.note.includes('未经') && !/得知|消息|获悉/.test(e.title));
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i];
    if (a.place === b.place || b.chapter - a.chapter > 60) continue;
    legs.push({faction: f, from: a, to: b, chapter: b.chapter});
  }
}
const ROUTE_WINDOW = 100;

// ───────── 用户标记（兼容旧版） ─────────
function legacyToLatLng(r) {
  if (typeof r.lat === 'number' && typeof r.lng === 'number') return r;
  if (typeof r.x !== 'number' || typeof r.y !== 'number') return null;
  let lon, lat;
  if (r.map === 0) { lon = 99.6 + r.x * 2883 / 155; lat = 41.3 - r.y * 2697 / 155; }
  else if (typeof registration !== 'undefined' && registration.models[r.map]) {
    const t = [1, r.x, r.y, r.x * r.y, r.x * r.x, r.y * r.y];
    [lon, lat] = registration.models[r.map].map(c => c.reduce((s, v, i) => s + v * t[i], 0));
  } else return null;
  return {id: r.id, title: r.title, chapter: r.chapter, lat, lng: lon};
}
let records = [];
try { records = JSON.parse(localStorage.getItem('ming-events') || '[]').map(legacyToLatLng).filter(Boolean); } catch {}
function save(next) {
  try { localStorage.setItem('ming-events', JSON.stringify(next)); } catch { $('status').textContent = '浏览器无法保存标记'; }
  records = next; return true;
}

// ───────── 地图 ─────────
const BOUNDS = L.latLngBounds([18.0, 97.0], [43.6, 126.0]);
const CORE = BOUNDS;
const map = L.map('map', {preferCanvas: false, minZoom: 4, maxZoom: 10, zoomSnap: 0.5, maxBounds: BOUNDS.pad(0.15)});
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
// ───────── 自绘底图（开放数据）─────────
const basemap = await getJSON('basemap.json');
map.createPane('base'); map.getPane('base').style.zIndex = 150;
map.createPane('baseLabels'); map.getPane('baseLabels').style.zIndex = 380; map.getPane('baseLabels').style.pointerEvents = 'none';
const PROV_FILL = ['#efe1bf','#e9dcc3','#f1e6c4','#e6d9b8','#f0dcbc','#e8e0bd','#eadcc6','#efe4c0','#e6dcc0','#f0e2c8','#e8dbbb','#eee0c2','#e9e1c4','#ecdcbc','#e5dbc0','#efe3c6'];
L.geoJSON({type:'FeatureCollection', features: basemap.features.filter(f => f.properties.kind === 'land')},
  {pane: 'base', interactive: false, style: {stroke: false, fillColor: '#e4dccb', fillOpacity: 1}}).addTo(map);
L.geoJSON({type:'FeatureCollection', features: basemap.features.filter(f => f.properties.kind === 'prov')}, {pane: 'base', interactive: false,
  style: f => ({color: '#8a6a4a', weight: 1.2, dashArray: '6 3 1 3', fillColor: PROV_FILL[f.properties.idx % 16], fillOpacity: 1})}).addTo(map);
L.geoJSON({type:'FeatureCollection', features: basemap.features.filter(f => f.properties.kind === 'lake')},
  {pane: 'base', interactive: false, style: {color: '#6f9fb4', weight: 0.8, fillColor: '#b9d4de', fillOpacity: 1}}).addTo(map);
const riverLayer = L.geoJSON({type:'FeatureCollection', features: basemap.features.filter(f => f.properties.kind === 'river')}, {pane: 'base', interactive: false,
  style: f => ({color: '#5d93ab', weight: f.properties.rank <= 3 ? 2.2 : f.properties.rank <= 6 ? 1.4 : 0.9, opacity: 0.9})}).addTo(map);
L.geoJSON({type:'FeatureCollection', features: basemap.features.filter(f => f.properties.kind === 'wall')}, {pane: 'base', interactive: false,
  style: {color: '#7a4b2a', weight: 2.5, dashArray: '1 5', lineCap: 'square'}}).addTo(map);
// 地名、山脉、省名标注（按缩放分级显示、避免重叠）
const MOUNTAINS = [['秦岭',33.85,108.6],['大别山',31.2,115.75],['太行山',36.6,113.6],['吕梁山',37.7,111.25],['子午岭',35.9,108.6],['黄龙山',35.75,110.0],
  ['大巴山',32.15,108.5],['伏牛山',33.6,112.0],['武当山',32.4,111.0],['中条山',35.0,111.3],['桐柏山',32.4,113.4],['王屋山',35.2,112.3],
  ['太岳山',36.6,112.1],['六盘山',35.6,106.2],['嵩山',34.48,113.05],['华山',34.48,110.08],['毛乌素沙地',38.6,108.9],['河套',40.6,108.5]];
const labelItems = [];
for (const f of basemap.features) if (f.properties.kind === 'prov') labelItems.push({t: f.properties.name, ll: [f.properties.ly, f.properties.lx], cls: 'lb-prov', pr: 0, z: 4});
for (const [t, a, b] of MOUNTAINS) labelItems.push({t, ll: [a, b], cls: 'lb-mtn', pr: 2, z: 6});
labelItems.push({t: '黄河（明代故道）', ll: [34.15, 117.6], cls: 'lb-water', pr: 2, z: 6.5}, {t: '长江', ll: [30.25, 112.2], cls: 'lb-water', pr: 1, z: 5},
  {t: '汉水', ll: [32.3, 111.0], cls: 'lb-water', pr: 2, z: 6.5}, {t: '渭水', ll: [34.45, 107.6], cls: 'lb-water', pr: 2, z: 6.5},
  {t: '淮水', ll: [32.55, 115.4], cls: 'lb-water', pr: 2, z: 6.5}, {t: '明长城（示意）', ll: [39.9, 113.0], cls: 'lb-wall', pr: 2, z: 5.5});
const seenNames = new Set();
for (const [name, kind, lon, lat] of gazetteer) {
  labelItems.push({t: name, ll: [lat, lon], cls: kind === 'prefecture' ? 'lb-pref' : 'lb-town', pr: kind === 'prefecture' ? 1 : 3, z: kind === 'prefecture' ? 6 : 7.5, dot: true});
  seenNames.add(name.replace(/(县|府)$/, ''));
}
for (const [name, v] of Object.entries(locations)) if (!seenNames.has(name)) labelItems.push({t: name, ll: [v[1], v[0]], cls: 'lb-town', pr: 4, z: 8, dot: true});
const labelLayer = L.layerGroup().addTo(map);
let shownLabels = new Set(), onLabels = null;   // 当前画出来的地名（剧情地点小圈只在地名显示时出现）
function drawLabels() {
  labelLayer.clearLayers(); shownLabels = new Set();
  const z = map.getZoom(), bounds = map.getBounds().pad(0.1), taken = [];
  for (const it of [...labelItems].sort((a, b) => a.pr - b.pr)) {
    if (z < it.z || !bounds.contains(it.ll)) continue;
    const p = map.latLngToContainerPoint(it.ll), w = it.t.length * (it.cls === 'lb-prov' ? 22 : it.cls === 'lb-pref' ? 15 : 13) + (it.dot ? 16 : 8), h = it.cls === 'lb-prov' ? 26 : 16;
    const r = it.dot ? {x0: p.x - 4, x1: p.x + w, y0: p.y - h / 2, y1: p.y + h / 2} : {x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h, y1: p.y + 4};
    if (taken.some(o => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0)) continue;
    taken.push(r); shownLabels.add(it.t); shownLabels.add(it.t.replace(/(县|府|州)$/, ''));
    L.marker(it.ll, {pane: 'baseLabels', interactive: false, keyboard: false, icon: L.divIcon({className: 'lb ' + it.cls + (it.dot ? ' lb-dot' : ''),
      html: (it.dot ? '<i></i>' : '') + '<span>' + esc(it.t) + '</span>', iconSize: [w, h], iconAnchor: it.dot ? [4, h / 2] : [w / 2, h - 2]})}).addTo(labelLayer);
  }
  if (onLabels) onLabels();
}
map.on('zoomend moveend', drawLabels);
const mapLowZ = () => map.getContainer().classList.toggle('lowz', map.getZoom() < 8); map.on('zoomend', mapLowZ); mapLowZ();
map.fitBounds(BOUNDS);
let routeAuto = true;   // 用户没手动选过时：开府前默认看王铁部，开府后默认看全部革命军
$('routeSel').addEventListener('change', () => { routeAuto = false; render(); });
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution('底图自绘：河流湖泊海岸来自 Natural Earth（公共领域）；明代省区以现代省界近似；长城、黄河故道为示意');
drawLabels();
const layers = {occ: L.layerGroup().addTo(map), routes: L.layerGroup().addTo(map), places: L.layerGroup().addTo(map),
  flags: L.layerGroup().addTo(map), user: L.layerGroup().addTo(map), search: L.layerGroup().addTo(map)};
onLabels = () => { if (typeof drawPlaces === 'function' && events) drawPlaces(); };

// 地图右上角的章节小控件
const Ctl = L.Control.extend({onAdd() {
  const d = L.DomUtil.create('div', 'chapter-ctl');
  d.innerHTML = '<button type="button" id="back20" aria-label="后退 20 章">−20</button><button type="button" id="prev" aria-label="上一条事件">‹</button><span id="ctl-ch"></span><button type="button" id="next" aria-label="下一条事件">›</button><button type="button" id="fwd20" aria-label="前进 20 章">+20</button>';
  L.DomEvent.disableClickPropagation(d);
  return d;
}});
new Ctl({position: 'topright'}).addTo(map);

// ───────── 状态 ─────────
let currentChapter = MAX, historyPlace = null, timer = null, placing = false, draft = null;
for (let s = 1; s <= MAX; s += 10) $('batch').add(new Option(s + '–' + Math.min(s + 9, MAX) + ' 章', s));
$('slider').max = MAX;

function factionBadge(key, cls, tag = 'span') {
  const b = document.createElement(tag); b.className = cls;
  if (tag === 'button') { b.type = 'button'; b.onclick = () => showFaction(key); }
  b.style.setProperty('--faction', factions[key].color);
  const s = document.createElement('span'); s.className = 'swatch'; b.append(s, fname(key, currentChapter));
  return b;
}
function storyFocus() {
  const list = [...events.filter(e => e.ll && !e.low), ...records.map(r => ({...r, ll: L.latLng(r.lat, r.lng)}))]
    .filter(e => e.chapter <= currentChapter).sort((a, b) => b.chapter - a.chapter);
  return list[0] || null;
}
function lastPositions(limit) {
  const last = new Map();
  for (const e of events) {
    const f = e.fac;
    if (e.chapter <= limit && f && e.ll && !e.low && ['行军','驻扎','战斗','占领','起事'].includes(e.type) &&
        !e.note.includes('未经') && !/得知|消息/.test(e.title) &&
        !(f === 'coalition' && e.chapter < limit - 40)) last.set(f, e);
  }
  for (const [f, e] of [...last]) if (f !== 'wangTie' && (e.chapter < limit - 150 || monthOf(limit) - monthOf(e.chapter) > 8)) last.delete(f);
  return last;
}

// 势力简介（只用截至当前章节的信息）
function showFaction(key, latlng) {
  const f = factions[key], limit = currentChapter;
  const mine = events.filter(e => e.fac === key && e.chapter <= limit);
  const last = lastPositions(limit).get(key);
  const people = f.people.filter(p => (firstSeen.get(p) ?? Infinity) <= limit);
  const held = occupations.filter(o => o.faction === key && limit >= o.chapter && limit < o.until).map(o => o.place);
  const html = '<h3 style="color:' + f.color + '">' + esc(fname(key, limit)) + '</h3>' +
    '<div>' + esc(fabout(key, limit)) + '</div>' +
    (mine.length ? '<div>首次记录：第 ' + mine[0].chapter + ' 章 · 共 ' + mine.length + ' 条</div>' : '<div>截至本章暂无记录</div>') +
    (last ? '<div>最近位置：' + esc(last.place) + '（第 ' + last.chapter + ' 章）</div>' : '') +
    (held.length ? '<div>当前控制：' + held.map(esc).join('、') + '</div>' : '') +
    (people.length ? '<div>人物：' + people.map(personLink).join('、') + '</div>' : '') +
    (last ? '<button type="button" data-place="' + esc(last.place) + '">看' + esc(last.place) + '的全部记录</button>' : '');
  const at = latlng || last?.ll || map.getCenter();
  const pop = L.popup({maxWidth: 280}).setLatLng(at).setContent(html).openOn(map);
  const btn = pop.getElement()?.querySelector('button[data-place]');
  if (btn) btn.onclick = () => { map.closePopup(); showPlaceHistory(btn.dataset.place); };
}

// 剧情地点小圈：只在该地名标注显示出来时才画（当前剧情所在地始终显示）
function drawPlaces() {
  const limit = currentChapter;
  layers.places.clearLayers();
  const seen = new Map();
  for (const e of events) if (e.chapter <= limit) for (const s of e.sites) seen.set(s, (seen.get(s) || 0) + 1);
  const focus = storyFocus();
  for (const [name, n] of seen) {
    const ll = coordOf(name); if (!ll) continue;
    const isFocus = focus && focus.place === name;
    if (!isFocus && !(shownLabels.has(name) || shownLabels.has(name.replace(/(县|府|州)$/, '')))) continue;
    L.marker(ll, {icon: L.divIcon({className: '', html: '<div class="story-dot' + (isFocus ? ' focus' : '') + '"></div>',
      iconSize: isFocus ? [18, 18] : [10, 10]}), zIndexOffset: isFocus ? 500 : 0})
      .bindTooltip(name + ' · ' + n + ' 条记录', {className: 'place-tip', direction: 'top', offset: [0, -8]})
      .on('click', () => showPlaceHistory(name)).addTo(layers.places);
  }
}
function render() {
  const limit = currentChapter;
  $('status').textContent = '显示截至第 ' + limit + ' 章';
  $('ctl-ch').textContent = '第 ' + limit + ' 章';
  // 时间轴与阶段
  $('timeline').replaceChildren(...phases.map(p => {
    const b = document.createElement('button'); b.type = 'button';
    b.style.setProperty('--w', p.to - p.from + 1);
    const read = limit >= p.from;
    if (limit >= p.from && limit <= p.to) {
      b.className = 'now';
      const fill = document.createElement('span'); fill.className = 'fill'; b.append(fill);
      b.style.background = '#6b5a3c'; fill.style.width = (100 * (limit - p.from + 1) / (p.to - p.from + 1)) + '%';
    } else if (limit > p.to) b.className = 'read';
    b.title = read ? '第 ' + p.from + '–' + p.to + ' 章 · ' + p.name : '第 ' + p.from + '–' + p.to + ' 章 · 未读';
    b.setAttribute('aria-label', b.title);
    b.onclick = () => { stopPlayback(); setChapter(read && limit <= p.to ? p.to : p.from); };
    return b;
  }));
  const ph = phases.find(p => limit >= p.from && limit <= p.to);
  $('phase').textContent = ph ? '阶段：' + ph.name : '';
  // 纪年
  const dated = [...events].reverse().find(e => e.chapter <= limit && e.date);
  $('era-date').textContent = !dated ? '' : dated.chapter === limit ? dated.date
    : (dated.date.match(/^(天启.年|崇祯.{1,2}?年)([正一二三四五六七八九十]+月)?/)?.[0] || dated.date) + ' · 最近明确纪年';
  $('faction-legend').replaceChildren(...Object.keys(factions).filter(k => isActive(k, limit)).map(k => factionBadge(k, 'faction-key', 'button')));
  { const sel = $('routeSel'), cur = sel.value, keep = ['wangTie', '__all', '__none'];
    if (limit >= REV && ![...sel.options].some(o => o.value === '__rev')) sel.add(new Option('全部革命军', '__rev'), 1);
    if (limit < REV) [...sel.options].filter(o => o.value === '__rev').forEach(o => o.remove());
    keep.push('__rev');
    for (const o of [...sel.options]) if (!keep.includes(o.value)) o.remove();
    for (const k of Object.keys(factions)) if (k !== 'wangTie' && isActive(k, limit) && legs.some(g => g.faction === k && limit - g.chapter >= 0 && limit - g.chapter < ROUTE_WINDOW))
      sel.add(new Option('只看' + fname(k, limit), k));
    sel.options[0].text = '只看' + (limit >= REV ? '王铁部' : '铁营');
    sel.value = routeAuto ? (limit >= REV ? '__rev' : 'wangTie') : [...sel.options].some(o => o.value === cur) ? cur : 'wangTie'; }
  $('place-history').hidden = !historyPlace;
  $('history-name').textContent = historyPlace ? '地点记录 · ' + historyPlace : '';

  // 县境填色
  layers.occ.clearLayers();
  const active = {};
  for (const r of dabie) {
    const st = regionStage(r, limit); if (!st) continue;
    active[r.name] = st[1];
    const [fo, dash, op] = STAGE_STYLE[st[1]], c = factions.wangTie.color;
    const cell = dabieU && dabieU.cells[r.name];
    L.polygon(cell || r.poly, cell ? {stroke: false, fill: true, fillOpacity: 0} : {color: c, weight: 1.5, dashArray: dash, opacity: op, fillColor: c, fillOpacity: fo})
      .bindTooltip(r.name + '山区 · ' + STAGE_WORD[st[1]] + '<br>' + esc(st[2]), {className: 'place-tip', sticky: true})
      .addTo(layers.occ);
  }
  // 各总寨合并成一整片，中间不画分界线（分区只用于悬停提示）
  if (dabieU) for (const sp of dabieU.spans) if (limit >= sp.from && limit < sp.to) {
    const c = factions.wangTie.color;
    // 围剿期被官军占据的部分
    if (sp.ming && sp.ming.length) {
      const tip = '官军占据（大别山围剿期）' + (dabieU.notes || []).filter(n => limit >= n[0] && limit < n[1]).map(n => '<br>' + esc(n[2] + '：' + n[3])).join('');
      L.polygon(sp.ming, {color: factions.ming.color, weight: 1, dashArray: '3 4', opacity: 0.6, fillColor: factions.ming.color, fillOpacity: 0.18, smoothFactor: 1.5})
        .bindTooltip(tip, {className: 'place-tip', sticky: true}).addTo(layers.occ);
    }
    // 主力奔袭襄阳（第 1898 章起）后只剩留守部队：虚线、淡色
    L.polygon(sp.rings, sp.rear ? {color: c, weight: 1.5, dashArray: '6 5', opacity: 0.6, fillColor: c, fillOpacity: 0.1, smoothFactor: 1.5, interactive: false}
      : {color: c, weight: 2, opacity: 0.85, fillColor: c, fillOpacity: 0.3, smoothFactor: 1.5, interactive: false}).addTo(layers.occ);
  }
  for (const [n, [ll, reg]] of Object.entries(DABIE_TOWNS))
    if (active[reg] && active[reg] !== 'rear')
      L.circleMarker(ll, {radius: 6, color: factions.ming.color, weight: 2, fillColor: '#fff', fillOpacity: 0.9})
        .bindTooltip(n + '县城 · 仍由官府据守' + (n === '罗田' && limit < 1433 ? '（第1412章铁营一度进城）' : ''), {className: 'place-tip'})
        .addTo(layers.occ);
  // 同一势力同时控制的县连成平滑片区（预先合并）
  for (const t of territory) {
    if (limit < t.from || limit >= t.to) continue;
    const c = factions[t.faction].color;
    L.polygon(t.rings, {color: c, weight: 2, opacity: 0.85, fillColor: c, fillOpacity: 0.32, smoothFactor: 1.5, interactive: false}).addTo(layers.occ);
  }
  for (const o of occupations) {
    if (limit < o.chapter || limit >= o.resolved) continue;
    const firm = limit < o.until;
    const status = firm ? '占领' : o.reported ? '据侦报可能一度重占，确切归属待核' : o.uncertain ? '曾占领，当前待核'
      : o.place === '宜川' ? '铁营主力已离城，接管时间待核' : '已撤出，接管时间待核';
    const style = firm ? {stroke: false, fillOpacity: 0}   // 已并入片区，只留悬停、点击
      : {color: factions[o.faction].color, weight: 2, dashArray: '5 5', fillColor: factions[o.faction].color, fillOpacity: 0.14};
    const poly = counties[o.place];
    const shape = poly ? L.polygon(poly, style) : coordOf(o.place) && L.circle(coordOf(o.place), {radius: 11000, ...style});
    if (!shape) continue;
    shape.bindTooltip(o.place + ' · ' + fname(o.faction, limit) + ' · ' + status, {className: 'place-tip', sticky: true})
      .on('click', () => showPlaceHistory(o.place)).addTo(layers.occ);
  }
  // 行军：只画最近 100 章
  layers.routes.clearLayers();
  const rs = $('routeSel').value;
  for (const g of legs) {
    const age = limit - g.chapter;
    if (age < 0 || age >= ROUTE_WINDOW) continue;
    if (rs === '__none' || (rs === '__rev' ? (g.chapter < REV || REV_SKIP.has(g.faction) || isMing(g.faction)) : rs !== '__all' && g.faction !== rs)) continue;
    const op = 0.3 + 0.65 * (1 - age / ROUTE_WINDOW);
    const color = factions[g.faction].color;
    const a = g.from.ll, b = g.to.ll;
    L.polyline([a, b], {color, weight: 3, dashArray: '8 6', opacity: op})
      .bindTooltip('第 ' + g.from.chapter + '–' + g.chapter + ' 章 · ' + fname(g.faction, g.chapter) + ' · ' + g.from.place + ' → ' + g.to.place,
        {className: 'place-tip', sticky: true}).addTo(layers.routes);
    const pa = map.project(a, 0), pb = map.project(b, 0);
    const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
    const mid = L.latLng(a.lat + (b.lat - a.lat) * 0.6, a.lng + (b.lng - a.lng) * 0.6);
    L.marker(mid, {interactive: false, icon: L.divIcon({className: '', iconSize: [16, 16],
      html: '<div class="arrow" style="color:' + color + ';opacity:' + op.toFixed(2) + ';transform:rotate(' + ang.toFixed(1) + 'deg)">➤</div>'})})
      .addTo(layers.routes);
  }
  drawPlaces();
  // 旗帜
  layers.flags.clearLayers();
  const stack = new Map();
  for (const [f, e] of lastPositions(limit)) {
    if (f === 'ming' || !isActive(f, limit)) continue;
    // 大别山围剿期间，山区里的官军改用下面按原文梳理的各部位置
    if (isMing(f) && limit >= 1663 && limit < 1741 && e.ll.lat > 30.3 && e.ll.lat < 31.9 && e.ll.lng > 114.9 && e.ll.lng < 117.1) continue;
    const k = stack.get(e.place) || 0; stack.set(e.place, k + 1);
    L.marker(e.ll, {icon: L.divIcon({className: '', html: '<div class="flag-icon" style="color:' + factions[f].color + (isStale(e, limit) ? ';opacity:0.45' : '') + '">⚑</div>',
      iconSize: [20, 24], iconAnchor: [4 - k * 16, 26]}), zIndexOffset: 1000})
      .bindTooltip(fname(f, limit) + ' · 最近记录：' + e.place + '（第 ' + e.chapter + ' 章' + (isStale(e, limit) ? '，约 ' + Math.round(monthOf(limit) - monthOf(e.chapter)) + ' 个月前，位置可能已变' : '') + '）', {className: 'place-tip'})
      .on('click', ev => showFaction(f, ev.latlng)).addTo(layers.flags);
  }
  drawUnits();
  // 用户标记
  layers.user.clearLayers();
  for (const r of records.filter(r => r.chapter <= limit))
    L.marker([r.lat, r.lng], {icon: L.divIcon({className: '', html: '<div class="user-dot"></div>', iconSize: [14, 14]})})
      .bindTooltip('第 ' + r.chapter + ' 章 · ' + r.title, {className: 'place-tip'}).addTo(layers.user);

  // 事件列表
  const entries = [...events, ...records.map(r => ({...r, ll: L.latLng(r.lat, r.lng)}))].filter(e => e.chapter <= limit);
  const batch = Number($('batch').value);
  const visible = historyPlace ? entries.filter(e => e.sites?.includes(historyPlace))
    : entries.filter(e => e.chapter >= batch && e.chapter < batch + 10);
  $('events').replaceChildren();
  const byChapter = new Map();
  for (const e of visible) { if (!byChapter.has(e.chapter)) byChapter.set(e.chapter, []); byChapter.get(e.chapter).push(e); }
  const chList = historyPlace ? [...byChapter.keys()] : [];
  if (!historyPlace) for (let c = Math.min(batch + 9, limit); c >= batch; c--) if (chapterInfo[c] || byChapter.has(c)) chList.push(c);
  chList.sort((a, b) => b - a);
  if (!chList.length) $('events').textContent = '截至本章暂无已整理事件。';
  for (const c of chList) {
    const info = chapterInfo[c], head = document.createElement('article');
    head.className = 'chap' + (c === limit ? ' current' : '');
    const hb = document.createElement('button'); hb.type = 'button'; hb.className = 'chap-head';
    hb.setAttribute('aria-expanded', openChapters.has(c) ? 'true' : 'false');
    hb.innerHTML = '<span>第 ' + c + ' 章 · ' + esc(info ? info[0] : (byChapter.get(c)?.[0].title || '')) + '</span><i>' + (openChapters.has(c) ? '收起' : '摘要') + '</i>';
    hb.onclick = () => { openChapters.has(c) ? openChapters.delete(c) : openChapters.add(c); render(); };
    head.append(hb);
    if (openChapters.has(c)) {
      const box = document.createElement('div'); box.className = 'chap-sum';
      box.textContent = info && info[1] ? info[1] : '本章摘要还在整理中。';
      head.append(box);
    }
    $('events').append(head);
    for (const e of (byChapter.get(c) || []).filter(e => !(e.auto && e.low && info && info[1]))) {
    const row = document.createElement('article'); row.className = 'ev';
    if (e.chapter === limit) row.className = 'current';
    const h = document.createElement('p'); h.append(linkNames(e.title)); row.append(h);
    if (e.type && e.type !== '其他') { const t = document.createElement('small'); t.textContent = e.type + (e.date ? ' · ' + e.date : ''); row.append(t, document.createElement('br')); }
    if (e.fac) row.append(factionBadge(e.fac, 'faction-badge'), document.createElement('br'));
    if (e.note) { const n = document.createElement('small'); n.append(linkNames(e.note)); row.append(n, document.createElement('br')); }
    if (e.ll) {
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = (e.place || '标记') + ' · 查看位置';
      b.onclick = () => { $('follow').checked = false; map.flyTo(e.ll, Math.max(map.getZoom(), 9)); };
      row.append(b);
    }
    if (e.id) {
      const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = '移除';
      rm.onclick = () => { save(records.filter(r => r.id !== e.id)); render(); };
      row.append(' ', rm);
    }
    $('events').append(row);
    }
  }
}

// 大别山围剿：官军各部的位置与动向（按原文手动梳理）。标签按屏幕位置错开，缩放后重排
const unitLayer = L.layerGroup().addTo(map);
function drawUnits() {
  unitLayer.clearLayers();
  if (!map.hasLayer(layers.flags)) return;
  const limit = currentChapter, mc = factions.ming.color, boxes = [], low = map.getZoom() < 8;
  const cur = [];
  for (const u of (dabieU && dabieU.units) || []) {
    const c = u.s.find(s => s[0] <= limit && limit < s[1]);
    if (c) cur.push([u, c]);
  }
  cur.sort((x, y) => y[1][4][0] - x[1][4][0]);   // 从北往南排，标签向下错开
  for (const [u, c] of cur) {
    const past = u.s.filter(s => s[0] <= c[0]), path = [];
    for (const s of past) if (!path.length || path[path.length - 1] + '' !== s[4] + '') path.push(s[4]);
    if (path.length > 1) L.polyline(path, {color: mc, weight: 1.5, dashArray: '4 4', opacity: 0.6, interactive: false}).addTo(unitLayer);
    const pt = map.latLngToContainerPoint(c[4]);
    const w = low ? 18 : 22 + u.n.length * 11.5, h = 17;
    let x = pt.x + 6, y = pt.y - h / 2;
    for (let tries = 0; tries < 12 && boxes.some(q => x < q[2] && x + w > q[0] && y < q[3] && y + h > q[1]); tries++) y += h + 1;
    boxes.push([x, y, x + w, y + h]);
    const at = map.containerPointToLatLng([x, y + h / 2]);
    if (Math.abs(y + h / 2 - pt.y) > 4) L.polyline([c[4], at], {color: mc, weight: 1, opacity: 0.7, interactive: false}).addTo(unitLayer);
    const hist = past.slice(0, -1).map(s => '<br><small>第 ' + s[0] + ' 章 · ' + esc(s[2]) + '：' + esc(s[3]) + '</small>').join('');
    L.marker(at, {icon: L.divIcon({className: '', iconSize: null, iconAnchor: [0, 9],
      html: '<div class="mu"><b>⚔</b><span>' + esc(u.n) + '</span></div>'}), zIndexOffset: 900})
      .bindTooltip('<b>官军 · ' + esc(u.n) + '</b><br><small>' + esc(u.a) + '</small><br>第 ' + c[0] + ' 章起在' + esc(c[2]) + '：' + esc(c[3]) + hist, {className: 'place-tip mu-tip'})
      .addTo(unitLayer);
    L.circleMarker(c[4], {radius: 3.5, color: '#fff', weight: 1, fillColor: mc, fillOpacity: 1, interactive: false}).addTo(unitLayer);
  }
}
map.on('zoomend', drawUnits);

function syncView(animate = true) {
  if (!$('follow').checked) return;
  const f = storyFocus(); if (!f) return;
  try {
    map.invalidateSize();
    const size = map.getSize();
    if (!size.x || !size.y) { map.setView(f.ll, 8, {animate: false}); return; }
    if (!map.getBounds().pad(-0.25).contains(f.ll) || map.getZoom() < 7.5)
      map.flyTo(f.ll, Math.max(map.getZoom(), 8), {animate, duration: 0.6});
  } catch (e) { console.warn('syncView', e); }
}
function setChapter(v) {
  currentChapter = Math.min(99999, Math.max(1, Math.floor(Number(v) || 1)));
  historyPlace = null;
  const start = Math.floor((currentChapter - 1) / 10) * 10 + 1, key = String(start);
  for (const o of [...$('batch').options]) if (o.dataset.temporary && o.value !== key) o.remove();
  if (![...$('batch').options].some(o => o.value === key)) {
    const o = new Option(start + '–' + (start + 9) + ' 章', key); o.dataset.temporary = 'yes'; $('batch').add(o);
  }
  $('limit').value = currentChapter;
  $('slider').max = Math.max(MAX, currentChapter);
  $('slider').value = currentChapter;
  $('batch').value = key;
  render(); syncView();
  window.dispatchEvent(new CustomEvent('sb:chapter', {detail: currentChapter}));
}
function showPlaceHistory(place) {
  historyPlace = place; render();
  const ll = coordOf(place); if (ll && place) map.panTo(ll);
  if (innerWidth <= 760) $('place-history').scrollIntoView({behavior: 'smooth', block: 'start'});
}
function stopPlayback() { clearInterval(timer); timer = null; $('play').textContent = '播放'; }
// 跳到上一条/下一条有记录的章节
const chapters = [...new Set(events.map(e => e.chapter))].sort((a, b) => a - b);
const step = dir => {
  stopPlayback();
  const next = dir > 0 ? chapters.find(c => c > currentChapter) : [...chapters].reverse().find(c => c < currentChapter);
  if (next) setChapter(next);
};

// ───────── 交互 ─────────
$('limit').onchange = () => { stopPlayback(); setChapter($('limit').value); };
$('slider').oninput = () => { stopPlayback(); setChapter($('slider').value); };
$('batch').onchange = () => { stopPlayback(); setChapter(Math.min(Number($('batch').value) + 9, Math.max(MAX, currentChapter))); };
$('follow').onchange = () => syncView();
$('clear-history').onclick = () => { historyPlace = null; render(); };
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('back20').onclick = () => { stopPlayback(); setChapter(Math.max(1, currentChapter - 20)); };
$('fwd20').onclick = () => { stopPlayback(); setChapter(Math.min(MAX, currentChapter + 20)); };
$('play').onclick = () => {
  if (timer) return stopPlayback();
  if (currentChapter >= MAX) setChapter(1);
  $('play').textContent = '暂停';
  timer = setInterval(() => {
    const next = chapters.find(c => c > currentChapter);
    if (!next) return stopPlayback();
    setChapter(next);
  }, 1100);
};
map.on('dragstart', () => { $('follow').checked = false; });
$('fit').onclick = () => { $('follow').checked = false; map.flyToBounds(BOUNDS); };
$('collapse').onclick = () => {
  const wide = $('main').classList.toggle('wide');
  $('collapse').textContent = wide ? '展开侧栏' : '收起侧栏';
  setTimeout(() => map.invalidateSize(), 50);
};
document.addEventListener('keydown', ev => {
  if (ev.target.closest('input,select,textarea')) return;
  if (ev.key === '[' ) step(-1);
  if (ev.key === ']') step(1);
});

// 查找地名
const aliases = {黄陵: '中部', 富县: '鄜州', 大荔: '同州', 铜川: '同官', 佳县: '葭州', 子长: '安定', 志丹: '保安'};
const names = [...new Set([...Object.keys(locations), ...gaz.keys()])];
for (const n of names) $('place-options').append(new Option(n));
$('locate').onsubmit = ev => {
  ev.preventDefault();
  const q = $('query').value.trim(); if (!q) return;
  const name = aliases[q] ?? q;
  const hit = names.find(n => n === name) ?? names.find(n => n.startsWith(name)) ?? names.find(n => n.includes(name));
  const ll = hit && coordOf(hit);
  if (!ll) { $('locate-status').textContent = '目前未录入 ' + q; return; }
  $('follow').checked = false;
  layers.search.clearLayers();
  L.circleMarker(ll, {radius: 14, color: '#c0392b', weight: 3, fill: false}).addTo(layers.search);
  map.flyTo(ll, 9);
  $('locate-status').textContent = hit + ' · 已定位';
};

// 标记事件
function cancel() { draft = null; placing = false; $('form').hidden = true; $('place').setAttribute('aria-pressed', 'false'); $('map').classList.remove('placing'); }
$('place').onclick = () => {
  if (placing) return cancel();
  placing = true; $('place').setAttribute('aria-pressed', 'true'); $('map').classList.add('placing');
  $('status').textContent = '点地图上的事件位置';
};
map.on('click', ev => {
  if (!placing) return;
  draft = {lat: +ev.latlng.lat.toFixed(4), lng: +ev.latlng.lng.toFixed(4)};
  $('chapter').value = currentChapter; $('title').value = ''; $('form').hidden = false; $('title').focus();
});
$('cancel').onclick = cancel;
$('form').onsubmit = ev => {
  ev.preventDefault();
  const title = $('title').value.trim(); if (!draft || !title) return;
  const chapter = Number($('chapter').value);
  save([...records, {...draft, title, chapter, id: crypto.randomUUID()}]);
  cancel(); setChapter(chapter);
};
$('export').onclick = async () => {
  const text = JSON.stringify(records, null, 2);
  $('export-box').hidden = false; $('export-text').value = text;
  try { await navigator.clipboard.writeText(text); $('export-status').textContent = '已复制 ' + records.length + ' 条标记'; }
  catch { $('export-text').select(); $('export-status').textContent = '请手动复制上面的内容'; }
};
$('restore').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data)) throw Error();
    const ok = data.map(n => n && typeof n.id === 'string' && typeof n.title === 'string' &&
      Number.isInteger(n.chapter) && n.chapter >= 1 && n.chapter <= 99999 ? legacyToLatLng(n) : null);
    if (ok.some(n => !n)) throw Error();
    const merged = new Map(records.map(n => [n.id, n])); for (const n of ok) merged.set(n.id, n);
    save([...merged.values()]); render();
  } catch { $('status').textContent = '无法读取标记文件'; }
  finally { $('file').value = ''; }
};

window.addEventListener('resize', () => map.invalidateSize());
// 给 views.js（人物、战役页面）用的接口
window.__sb = {get chapter() { return currentChapter; }, setChapter, showFaction, fname, factions, events, map, showPlaceHistory, monthOf,
  people: PEOPLE, battles: BATTLES, gov: GOV, linkNames, esc};
window.dispatchEvent(new Event('sb:ready'));
let lastZ = null;
map.on('zoomend', () => { const z = map.getZoom() >= 6.5; if (z !== lastZ) { lastZ = z; render(); } });
map.whenReady(() => setChapter(currentChapter));
})().catch(err => {
  document.getElementById('status').textContent = '剧情数据加载失败，请刷新页面。（' + (err && err.message) + '）';
  console.error(err);
});
