// AI 가 고친 목록을 내보내도 되는지 확인하고, 되면 그 자리에 쓴다. 실행: node bans/apply.mjs <고친 목록> [지금 목록] [기록 파일]
// 여기서 막히면 아무것도 바뀌지 않는다 — 옛 문구가 「바뀌었어요」 표시와 함께 남는다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readSource } from './fetch.mjs';
import { missingQuotes, problems } from './lib.mjs';

const [nextPath, listPath = 'bans.json', statePath] = process.argv.slice(2);
const now = JSON.parse(readFileSync(listPath, 'utf8'));
const next = JSON.parse(readFileSync(nextPath, 'utf8'));
const hosts = JSON.parse(readFileSync(new URL('./official-hosts.json', import.meta.url), 'utf8'));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const bad = problems(next, hosts);
const old = new Map(now.rules.map((rule) => [rule.id, rule]));
const core = (rule, list) => rule && JSON.stringify([rule.ko, rule.en, rule.from, rule.until, rule.evidence.map((one) => [list.sources[one.source]?.url, one.quotes])]);
const touched = next.rules.filter((rule) => core(rule, next) !== core(old.get(rule.id), now));
const gone = now.rules.filter((rule) => !next.rules.some((one) => one.id === rule.id) && !(rule.until && rule.until < today));

// AI 가 읽어 보고 「그대로」라고 한 줄. 옮겨 적은 글이 없어진 줄(quote-missing)은 이 말만으로 풀지 않는다.
const todoPath = join(dirname(nextPath), 'todo.json');
const same = statePath && existsSync(todoPath) ? JSON.parse(readFileSync(todoPath, 'utf8')).filter((one) => one.result === 'same' && one.why !== 'quote-missing').map((one) => one.rule).filter((id) => !touched.some((rule) => rule.id === id)) : [];

if (JSON.stringify(next.sources) !== JSON.stringify(now.sources)) bad.push('원문 주소는 여기서 못 바꾼다');
// 한 번에 많이 바꾸거나 줄을 지우는 것은 읽기를 잘못했을 때의 모습이다. 사람이 볼 일로 남긴다.
if (touched.length > 5) bad.push(`한 번에 ${touched.length}줄을 고칠 수 없다 (5줄까지)`);
for (const rule of gone) bad.push(`${rule.id}: 줄을 지울 수 없다. 끝난 규정이면 until 을 적는다`);
for (const rule of touched) {
  if (JSON.stringify(rule.plain ?? []) !== JSON.stringify(old.get(rule.id)?.plain ?? [])) bad.push(`${rule.id}: plain 은 손대지 않는다`);
  for (const one of rule.evidence) {
    // 원문은 AI 가 준 글이 아니라 여기서 직접 다시 받아 대조한다.
    const page = await readSource(next.sources[one.source].url);
    if (page.error) bad.push(`${rule.id}: ${one.source} 를 못 열어서 확인할 수 없다 (${page.error})`);
    else for (const quote of missingQuotes(page.text, one.quotes)) bad.push(`${rule.id}: 원문에 없는 글이다 — ${quote}`);
  }
}
if (!touched.length && !same.length) bad.push('바뀐 줄이 없다');
if (bad.length) { console.error(`막았다:\n- ${bad.join('\n- ')}`); process.exit(1); }
for (const rule of touched) Object.assign(rule, { status: 'ok', checkedAt: today, readAt: today });
for (const rule of next.rules) if (same.includes(rule.id)) rule.readAt = today;
next.updatedAt = today;
writeFileSync(listPath, `${JSON.stringify(next, null, 1)}\n`);
if (statePath) {
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  for (const id of [...touched.map((rule) => rule.id), ...same]) delete state.open?.[id];
  writeFileSync(statePath, `${JSON.stringify(state, null, 1)}\n`);
}
console.log(`통과: 고침 ${touched.map((rule) => rule.id).join(', ') || '없음'} / 그대로 ${same.join(', ') || '없음'}`);
