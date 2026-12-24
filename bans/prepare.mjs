// AI 가 읽을 것을 한 폴더에 모은다. 실행: node bans/prepare.mjs <빈 폴더> — 읽을 것이 없으면 10 으로 끝난다 (그때는 AI 를 안 부른다).
// AI 에게는 이 폴더만 준다. 인터넷도 명령도 저장소도 안 주니, 원문에 무슨 글이 적혀 있어도 할 수 있는 일이 next.json 고치기뿐이다.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSource } from './fetch.mjs';

const [dir, listPath = 'bans.json', statePath = 'bans/state.json'] = process.argv.slice(2);
if (!dir) { console.error('폴더를 적어 주세요'); process.exit(1); }
const state = JSON.parse(readFileSync(statePath, 'utf8'));
// 한 번 읽어 본 줄은 다시 안 읽는다. 애매해서 남긴 것은 이슈에 그대로 있다.
const ids = Object.entries(state.open ?? {}).filter(([, one]) => !one.asked).map(([id]) => id).slice(0, 5);
if (!ids.length) { console.log('읽을 것이 없다'); process.exit(10); }
const data = JSON.parse(readFileSync(listPath, 'utf8'));
const rules = data.rules.filter((rule) => ids.includes(rule.id));
mkdirSync(dir, { recursive: true });
const sources = [...new Set(rules.flatMap((rule) => rule.evidence.map((one) => one.source)))];
for (const key of sources) {
  const page = await readSource(data.sources[key].url);
  writeFileSync(join(dir, `source-${key}.txt`), page.text ?? `(못 열었다: ${page.error})`);
}
writeFileSync(join(dir, 'todo.json'), `${JSON.stringify(rules.map((rule) => ({ rule: rule.id, why: state.open[rule.id].why, result: 'unsure', files: rule.evidence.map((one) => `source-${one.source}.txt`) })), null, 1)}\n`);
copyFileSync(listPath, join(dir, 'next.json'));
copyFileSync(new URL('./AI.md', import.meta.url), join(dir, 'AI.md'));
for (const id of ids) state.open[id].asked = true;
writeFileSync(statePath, `${JSON.stringify(state, null, 1)}\n`);
console.log(`읽을 줄 ${ids.length}개: ${ids.join(', ')}`);
