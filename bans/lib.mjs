// 금지 물품 목록의 공용 판단. 네트워크도 AI 도 안 쓴다 (검사: scripts/bans-check.mjs).

// 원문 대조용. 띄어쓰기·전각/반각·따옴표 차이는 같은 글로 본다. 숫자와 글자는 그대로 둔다.
export function squash(text) {
  return text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[・･·‧]/g, '·').replace(/\s+/g, '').toLowerCase();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
export function htmlToText(html) {
  return html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h\d|td|th|dd|dt|section|article)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all);
}

export const missingQuotes = (text, quotes) => {
  const flat = squash(text);
  return quotes.filter((quote) => !flat.includes(squash(quote)));
};

// 감시 낱말이 든 줄만 모은다. 메뉴·조회수·날짜가 바뀐 것으로는 울리지 않게.
export function watchedLines(text, words) {
  const keys = words.map(squash);
  const lines = text.split(/\n|(?<=[。.!?])\s/).map(squash).filter((line) => keys.some((key) => line.includes(key)));
  return [...new Set(lines)].sort();
}

// 글 속의 숫자를 값으로 읽는다. 300만 = 300万 = 3M = 3,000,000 / 5.000 USD(베트남식) = 5,000 / 15 triệu = 1,500만.
const UNITS = [[/^\s?(?:만|万|萬)/, 1e4], [/^\s?(?:억|亿|億)/, 1e8], [/^M\b/, 1e6], [/^\s?triệu/, 1e6], [/^\s?(?:천|千)/, 1e3]];
export function numbersIn(text) {
  const out = new Set();
  const flat = text.normalize('NFKC');
  for (const m of flat.matchAll(/\d+(?:[.,]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d+)?/g)) {
    let raw = m[0];
    if (/^\d+(?:[.,]\d{3})+(?:\.\d{1,2})?$/.test(raw)) raw = raw.replace(/\.\d{1,2}$/, '').replace(/[.,]/g, '');
    const unit = UNITS.find(([re]) => re.test(flat.slice(m.index + m[0].length)));
    out.add(Number(raw) * (unit ? unit[1] : 1));
  }
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// 목록 하나가 앱에 나가도 되는지. 문제를 글로 돌려준다 (빈 배열이면 통과).
export function problems(data, officialHosts) {
  const bad = [];
  if (data?.schema !== 1 || !Array.isArray(data.rules) || !data.sources) return ['모양이 다르다'];
  const ids = new Set();
  for (const [key, source] of Object.entries(data.sources)) {
    let host = '';
    try { const url = new URL(source.url); host = url.hostname; if (url.protocol !== 'https:') bad.push(`${key}: https 가 아니다`); } catch { bad.push(`${key}: 주소가 틀렸다`); }
    if (!officialHosts.some((one) => host === one || host.endsWith(`.${one}`))) bad.push(`${key}: 공식 주소 목록에 없다 (${host})`);
    if (!source.ko || !source.en || !['live', 'fixed'].includes(source.kind)) bad.push(`${key}: 이름이나 종류가 없다`);
  }
  for (const rule of data.rules) {
    if (ids.has(rule.id)) bad.push(`${rule.id}: 두 번 나온다`);
    ids.add(rule.id);
    if (!ZONES.includes(rule.zone) || !rule.id.startsWith(`${rule.zone}.`)) bad.push(`${rule.id}: 나라 칸이 틀렸다`);
    if (!rule.ko || !rule.en || rule.ko.length > 120 || rule.en.length > 160) bad.push(`${rule.id}: 문구가 없거나 너무 길다`);
    if (!DAY.test(rule.checkedAt) || !['ok', 'changed'].includes(rule.status)) bad.push(`${rule.id}: 날짜나 상태가 틀렸다`);
    for (const day of [rule.from, rule.until]) if (day !== undefined && !DAY.test(day)) bad.push(`${rule.id}: 시행일이 틀렸다`);
    if (!rule.evidence?.length || rule.evidence.some((one) => !data.sources[one.source] || !one.quotes?.length)) { bad.push(`${rule.id}: 근거가 없다`); continue; }
    // 문구에 적힌 숫자는 전부 원문에서 옮겨 적은 글 안에 있어야 한다. AI 가 숫자를 지어내면 여기서 걸린다.
    const known = numbersIn(rule.evidence.flatMap((one) => one.quotes).join(' \n '));
    for (const lang of ['ko', 'en']) {
      for (const n of numbersIn(rule[lang])) {
        if (!known.has(n) && !(rule.plain ?? []).includes(String(n))) bad.push(`${rule.id}: ${lang} 문구의 ${n} 이 원문에 없다`);
      }
    }
  }
  for (const zone of ZONES) if (!data.rules.some((rule) => rule.zone === zone)) bad.push(`${zone}: 한 줄도 없다`);
  return bad;
}
export const ZONES = ['domestic', 'japan', 'mainland', 'hongkong', 'macau', 'vietnam', 'thailand', 'philippines'];
