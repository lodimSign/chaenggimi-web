// 매일 도는 감시. AI 를 부르지 않는다. 실행: node bans/watch.mjs [목록 파일] [기록 파일] [할 일 파일]
// 1) 원문에 옮겨 적은 글이 그대로 있으면 확인한 날짜만 오늘로 바꾼다.
// 2) 없어졌으면 문구는 그대로 두고 「공식 안내가 바뀌었어요」 표시만 붙인다. 새 내용은 여기서 짓지 않는다.
// 3) 못 연 날은 아무것도 안 바꾼다. 못 연 채 7일이 지나면 할 일로 올린다.
// 4) 감시 낱말이 든 줄이 바뀌었거나, 날짜가 박힌 문서를 읽은 지 180일이 지나면 읽어 볼 할 일로 올린다.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readSource } from './fetch.mjs';
import { missingQuotes, problems, watchedLines } from './lib.mjs';

const [listPath = 'bans.json', statePath = 'bans/state.json', todoPath = 'bans/todo.json'] = process.argv.slice(2);
const read = (path, empty) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : empty;
const data = read(listPath);
const state = read(statePath, { fails: {}, lines: {} });
const hosts = JSON.parse(readFileSync(new URL('./official-hosts.json', import.meta.url), 'utf8'));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const days = (from) => Math.round((Date.parse(today) - Date.parse(from)) / 864e5);
const todo = [];

const pages = {};
await Promise.all(Object.entries(data.sources).map(async ([key, source]) => { pages[key] = await readSource(source.url); }));
for (const [key, page] of Object.entries(pages)) {
  if (page.error) {
    const fail = state.fails[key] ??= { since: today, told: false };
    fail.error = page.error;
    if (!fail.told && days(fail.since) >= 7) { fail.told = true; todo.push({ why: 'unreachable', source: key, url: data.sources[key].url, detail: page.error }); }
  } else delete state.fails[key];
  console.log(`${page.error ? '못 엶' : '읽음 '} ${key} ${page.error ?? page.text.length}`);
}

for (const rule of data.rules) {
  if (rule.until && rule.until < today) continue;
  const reachable = rule.evidence.every((one) => !pages[one.source].error);
  const missing = rule.evidence.flatMap((one) => pages[one.source].error ? [] : missingQuotes(pages[one.source].text, one.quotes).map((quote) => ({ source: one.source, quote })));
  if (missing.length) {
    if (rule.status !== 'changed') todo.push({ why: 'quote-missing', rule: rule.id, missing });
    rule.status = 'changed';
  } else if (reachable) { rule.status = 'ok'; rule.checkedAt = today; }
  console.log(`${missing.length ? '바뀜  ' : reachable ? '그대로' : '모름  '} ${rule.id}${missing.length ? ` ${JSON.stringify(missing)}` : ''}`);
  for (const one of rule.evidence) {
    if (pages[one.source].error || data.sources[one.source].kind !== 'live') continue;
    const slot = `${rule.id}|${one.source}`;
    const hash = createHash('sha256').update(watchedLines(pages[one.source].text, rule.watch ?? []).join('\n')).digest('hex').slice(0, 16);
    if (state.lines[slot] && state.lines[slot] !== hash && !missing.length) todo.push({ why: 'lines-changed', rule: rule.id, source: one.source });
    state.lines[slot] = hash;
  }
  if (days(rule.readAt) >= 180 && state.reread?.[rule.id] !== rule.readAt) {
    (state.reread ??= {})[rule.id] = rule.readAt;
    todo.push({ why: 'reread', rule: rule.id, readAt: rule.readAt });
  }
}
const bad = problems(data, hosts);
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
data.updatedAt = today;
// AI 가 읽을 줄. 이슈 글이 아니라 이 기록만 본다 — 이슈는 공개라 누구나 댓글을 달 수 있다 (bans/prepare.mjs).
state.open ??= {};
for (const one of todo) if (one.rule) state.open[one.rule] = { why: one.why, since: today };
for (const id of Object.keys(state.open)) if (!data.rules.some((rule) => rule.id === id)) delete state.open[id];
writeFileSync(listPath, `${JSON.stringify(data, null, 1)}\n`);
writeFileSync(statePath, `${JSON.stringify(state, null, 1)}\n`);
writeFileSync(todoPath, JSON.stringify(todo, null, 1));
console.log(`\n${today} 할 일 ${todo.length}개`);
