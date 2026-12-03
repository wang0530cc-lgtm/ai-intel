import fs from 'node:fs';

const DATA_PATH = './data.json';

const ALLOWED_CATEGORIES = ['商店变化', '政策与审核', '监管诉讼', '团队应对', '资本与经营'];
const ALLOWED_VERIFY = ['已核原文', '未核原文', '说法冲突'];
const FORBIDDEN_WORDS = ['对心辰', '对Mira', '对Delulu', '本站实测', '本站扩大范围'];

const SIX_SLOTS = [
  { idx: 0, name: 'X 热点新闻' },
  { idx: 1, name: '主流媒体 RSS' },
  { idx: 2, name: '社区外圈' },
  { idx: 3, name: '韩日媒体' },
  { idx: 4, name: '已跟踪产品点名' },
  { idx: 5, name: '追踪站与新品' }
];

const TRACKED_IOS_APPS = [
  { name: 'Character.AI', group: 'A', id: '1671705818' },
  { name: 'Talkie Lab', group: 'A', id: '6740326134' },
  { name: '星野', group: 'A', id: '6463076337' },
  { name: 'Zeta', group: 'A', id: '1619030760' },
  { name: 'Crack', group: 'A', id: '6740223370' },
  { name: 'キャラぷ', group: 'A', id: '6744629457' },
  { name: 'Replika', group: 'A', id: '1158555867' },
  { name: 'Chai', group: 'A', id: '1544750895' },
  { name: 'Janitor AI', group: 'A', id: '6692609366' },
  { name: 'Nomi', group: 'B', id: '6450270929' },
  { name: 'Kindroid', group: 'B', id: '6451038161' },
  { name: 'PolyBuzz', group: 'B', id: '6449190344' },
  { name: 'Teapot', group: 'B', id: '6812664196' },
  { name: 'Lafe', group: 'B', id: '6760084468' },
  { name: '猫箱', group: 'B', id: '6475000292' },
  { name: '筑梦岛', group: 'B', id: '6465838500' },
  { name: 'Sekai', group: 'C', id: '6504506653' },
  { name: 'Tolan', group: 'C', id: '6477549878' },
  { name: 'Dippy', group: 'C', id: '6471991500' },
  { name: 'Tipsy', group: 'D', id: '6741790631' },
  { name: 'WHIF', group: 'D', id: '6753713932' },
  { name: 'Melting', group: 'D', id: '6745810835' },
  { name: 'Tikita', group: 'D', id: '6754792953' },
  { name: 'Popia', group: 'D', id: '6757948021' },
  { name: 'Whispy AI', group: 'D', id: '6770413766' },
  { name: 'Meki', group: 'D', id: '6781208015' },
  { name: 'SeaHaze', group: 'D', id: '6478189868' },
  { name: 'EMOCHI World', group: 'D', id: '6758488675' },
  { name: 'Kataris', group: 'D', id: '6803867545' },
  { name: 'CharacterTalk', group: 'D', id: '6807345767' }
];

const PRODUCT_KEYWORDS = [
  ['Character.AI', /character\.ai|character ai|c\.ai/i],
  ['Talkie / 星野', /talkie|星野|minimax/i],
  ['Zeta', /\bzeta\b|scatter lab|스캐터랩/i],
  ['Crack / キャラぷ', /wrtn|뤼튼|crack|キャラぷ/i],
  ['Replika', /replika/i],
  ['Chai', /\bchai\b/i],
  ['Janitor AI', /janitor\s?ai/i],
  ['Nomi', /\bnomi\b/i],
  ['Kindroid', /kindroid/i],
  ['PolyBuzz', /polybuzz/i],
  ['Tolan', /\btolan\b/i],
  ['Sekai', /\bsekai\b/i],
  ['Tipsy', /\btipsy\b/i],
  ['Muse / Animates / Grok / Sesame', /\bmuse\b|animates|\bgrok\b|sesame/i],
  ['Friend / Tolan / Prelulu / Teasa', /\bfriend\b|prelulu|\bteasa\b/i],
  ['Popia / Whispy', /popia|whispy/i]
];

function getBjParts() {
  const now = new Date();
  const bj = new Date(now.getTime() + 8 * 3600 * 1000);
  const pad = n => String(n).padStart(2, '0');
  const year = bj.getUTCFullYear();
  const month = pad(bj.getUTCMonth() + 1);
  const day = pad(bj.getUTCDate());
  const hour = pad(bj.getUTCHours());
  const minute = pad(bj.getUTCMinutes());
  return {
    year,
    month,
    day,
    hour,
    minute,
    isoMinute: `${year}-${month}-${day}T${hour}:${minute}+08:00`,
    slotIdx: Math.floor(Number(minute) / 10) % 6
  };
}

function cleanText(str = '') {
  let out = str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  for (const word of FORBIDDEN_WORDS) {
    out = out.replaceAll(word, '');
  }
  return out.trim();
}

function detectProduct(title = '') {
  for (const [name, re] of PRODUCT_KEYWORDS) {
    if (re.test(title)) return name;
  }
  return 'AI 陪伴行业';
}

function classifyCategory(title = '') {
  const t = title.toLowerCase();
  if (/lawsuit|sue|court|attorney general|ftc|senate|bill|law|ban|regulator|safety|minor|teen|法院|起诉|立法|监管|诉讼|依存/.test(t)) {
    return '监管诉讼';
  }
  if (/app store|google play|apple|remove|delist|policy|guideline|1\.2|age verification|下架|审核|年龄验证/.test(t)) {
    return '政策与审核';
  }
  if (/funding|raise|series|valuation|acquire|bankruptcy|auction|revenue|arr|融资|估值|收购|破产|拍卖|营收/.test(t)) {
    return '资本与经营';
  }
  if (/ceo|founder|launch|feature|voice|memory|update|model|release|上线|更新|创始人|团队/.test(t)) {
    return '团队应对';
  }
  return '商店变化';
}

function slugifyId(product, category) {
  const prodSlug = product
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ai-companion';
  const catMap = {
    '商店变化': 'store',
    '政策与审核': 'policy',
    '监管诉讼': 'legal',
    '团队应对': 'team',
    '资本与经营': 'capital'
  };
  return `${prodSlug.slice(0, 24)}-${catMap[category] || 'update'}`;
}

async function fetchRss(url, region, verify) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AI-Intel-Monitor/1.0)' }
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const out = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = re.exec(xml)) !== null && out.length < 6) {
      const b = m[1];
      const title = cleanText((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
      const link = cleanText((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
      const pubDate = cleanText((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
      const source = cleanText((b.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || 'Google News');
      if (title && link) {
        out.push({ title, link, pubDate, source, region, verify });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCommunitySignals() {
  const subs = ['CharacterAI', 'ReplikaOfficial', 'KindroidAI', 'NomiAI', 'JanitorAI_Official', 'emochiAIapp'];
  const out = [];
  for (const sub of subs) {
    try {
      const url = `https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${encodeURIComponent(sub)}&limit=5&sort=desc`;
      const res = await fetch(url, { headers: { 'User-Agent': 'ai-intel-monitor/1.0' } });
      if (!res.ok) continue;
      const json = await res.json();
      const posts = Array.isArray(json?.data) ? json.data : [];
      const hot = posts.filter(p => (p.num_comments || 0) >= 15 || (p.score || 0) >= 80);
      for (const p of hot.slice(0, 2)) {
        const title = cleanText(`[r/${sub}] ${p.title || ''}`);
        const permalink = p.permalink ? `https://www.reddit.com${p.permalink}` : `https://www.reddit.com/r/${sub}/`;
        if (title) {
          out.push({
            title,
            link: permalink,
            pubDate: '社区反映',
            source: `Reddit r/${sub}`,
            region: '全球社区',
            verify: '未核原文'
          });
        }
      }
    } catch {}
  }
  return out;
}

async function runSlotCandidates(slotIdx) {
  if (slotIdx === 0 || slotIdx === 1) {
    return await fetchRss(
      'https://news.google.com/rss/search?q=%22AI+companion%22+OR+%22Character.AI%22+OR+%22Replika%22+when:2d&hl=en-US&gl=US&ceid=US:en',
      '北美 / 全球',
      '已核原文'
    );
  }
  if (slotIdx === 2) {
    return await fetchCommunitySignals();
  }
  if (slotIdx === 3) {
    const kr = await fetchRss(
      'https://news.google.com/rss/search?q=%EC%BA%90%EB%A6%AD%ED%84%B0%EC%B1%AB+OR+%EC%8A%A4%EC%BA%90%ED%84%B0%EB%9E%A9+OR+%EB%A4%BC%ED%8A%BC+when:2d&hl=ko&gl=KR&ceid=KR:ko',
      '韩国',
      '已核原文'
    );
    const jp = await fetchRss(
      'https://news.google.com/rss/search?q=AI%E3%82%AD%E3%83%A3%E3%83%A9%E3%82%AF%E3%82%BF%E3%83%BC+OR+%E3%82%AD%E3%83%A3%E3%83%A9%E3%81%B7+OR+AI%E3%82%B3%E3%83%B3%E3%83%91%E3%83%8B%E3%82%AA%E3%83%B3+when:2d&hl=ja&gl=JP&ceid=JP:ja',
      '日本',
      '已核原文'
    );
    return [...kr, ...jp];
  }
  if (slotIdx === 4) {
    return await fetchRss(
      'https://news.google.com/rss/search?q=Tolan+OR+Kindroid+OR+Nomi+OR+Sesame+OR+Grok+companion+when:2d&hl=en-US&gl=US&ceid=US:en',
      '全球',
      '已核原文'
    );
  }
  return await fetchRss(
    'https://news.google.com/rss/search?q=%22Product+Hunt%22+%22AI+companion%22+OR+%22PR+TIMES%22+AI%E3%82%AD%E3%83%A3%E3%83%A9%E3%82%AF%E3%82%BF%E3%83%BC+when:3d&hl=en-US&gl=US&ceid=US:en',
    '全球',
    '未核原文'
  );
}

async function refreshStore(storeObj) {
  if (!storeObj || !Array.isArray(storeObj.regions) || !Array.isArray(storeObj.apps)) return 0;
  let checked = 0;
  for (const target of TRACKED_IOS_APPS.slice(0, 12)) {
    const existing = storeObj.apps.find(a => a.name === target.name);
    let bits = '';
    for (const cc of storeObj.regions) {
      try {
        const res = await fetch(`https://itunes.apple.com/lookup?id=${target.id}&country=${cc}`);
        const json = await res.json();
        bits += json && json.resultCount > 0 ? '1' : '0';
      } catch {
        bits += 'E';
      }
    }
    if (bits.length === storeObj.regions.length) {
      if (existing) {
        existing.v = bits;
      } else {
        storeObj.apps.push({
          name: target.name,
          group: target.group,
          company: '已核监测名单',
          v: bits,
          play: '待复测',
          web: '待复测',
          note: '按监测名单自动同步'
        });
      }
      checked++;
    }
  }
  return checked;
}

async function main() {
  const raw = fs.readFileSync(DATA_PATH, 'utf8');
  const data = JSON.parse(raw);
  const bj = getBjParts();
  const s1 = SIX_SLOTS[bj.slotIdx];
  const s2 = SIX_SLOTS[(bj.slotIdx + 1) % 6];

  data.meta = data.meta || {};
  data.events = Array.isArray(data.events) ? data.events : [];
  data.log = Array.isArray(data.log) ? data.log : [];
  data.aliases = data.aliases || {};

  const seenUrls = new Set();
  const seenTitles = new Set();
  for (const ev of data.events) {
    seenTitles.add((ev.title || '').toLowerCase());
    for (const n of ev.nodes || []) {
      for (const s of n.sources || []) {
        if (s.url) seenUrls.add(s.url);
      }
    }
  }

  const candidates = [
    ...(await runSlotCandidates(s1.idx)),
    ...(await runSlotCandidates(s2.idx))
  ];

  let addedEvents = 0;
  let appendedNodes = 0;

  for (const item of candidates) {
    if (addedEvents + appendedNodes >= 5) break;
    if (!item.link || seenUrls.has(item.link) || seenTitles.has(item.title.toLowerCase())) continue;

    const product = detectProduct(item.title);
    const category = ALLOWED_CATEGORIES.includes(classifyCategory(item.title))
      ? classifyCategory(item.title)
      : '商店变化';
    const verify = ALLOWED_VERIFY.includes(item.verify) ? item.verify : '未核原文';

    const existingEvent = data.events.find(
      ev => ev.product === product && ev.category === category
    );

    const nodeObj = {
      at: bj.isoMinute,
      atNote: item.pubDate || '自动抓取',
      text: cleanText(`${item.title}（${item.source}）。`),
      verify,
      sources: [{ label: cleanText(item.source), url: item.link }]
    };

    if (existingEvent) {
      existingEvent.nodes = Array.isArray(existingEvent.nodes) ? existingEvent.nodes : [];
      existingEvent.nodes.push(nodeObj);
      existingEvent.status = '进行中';
      appendedNodes++;
    } else {
      const baseId = slugifyId(product, category);
      const id = data.events.some(e => e.id === baseId) ? `${baseId}-${addedEvents + 1}` : baseId;
      data.events.unshift({
        id,
        title: cleanText(item.title),
        category,
        importance: addedEvents === 0 ? '重点' : '一般',
        line: category === '资本与经营' || category === '团队应对' ? '组织' : '产品',
        product,
        region: item.region,
        status: '进行中',
        judgment: cleanText(`${product} 相关动态已收录，后续按关键节点持续跟踪。`),
        next: null,
        tags: [category, item.region],
        nodes: [nodeObj]
      });
      addedEvents++;
    }

    seenUrls.add(item.link);
    seenTitles.add(item.title.toLowerCase());
  }

  const checkedApps = await refreshStore(data.store);
  if (data.store) data.store.checkedAt = bj.isoMinute;

  data.meta.lastChecked = bj.isoMinute;
  data.meta.scope = `六格轻量轮跑 #${s1.idx} ${s1.name} + #${s2.idx} ${s2.name} · Apple 10区实测（${checkedApps} 款）`;

  const hasSubstantialChange = addedEvents > 0 || appendedNodes > 0;
  if (hasSubstantialChange) {
    data.meta.lastUpdated = bj.isoMinute;
    data.log.unshift({
      at: bj.isoMinute,
      text: `第 #${s1.idx}/#${s2.idx} 格扫描：新增 ${addedEvents} 条事件、追加 ${appendedNodes} 条进展，同步 ${checkedApps} 款 10 区商店状态`
    });
    data.log = data.log.slice(0, 30);
  }

  fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Slots #${s1.idx}+#${s2.idx} | added=${addedEvents}, appended=${appendedNodes}, store=${checkedApps}`);
}

main();
