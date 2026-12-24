// 공식 원문 한 장을 글로 받는다. PDF 는 pdftotext(poppler-utils)로 읽는다.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { htmlToText } from './lib.mjs';

const HOSTS = JSON.parse(readFileSync(new URL('./official-hosts.json', import.meta.url), 'utf8'));
// 공식 사이트가 다른 데로 넘기면 그 글은 원문으로 치지 않는다.
export const officialUrl = (url) => {
  const { protocol, hostname } = new URL(url);
  return protocol === 'https:' && HOSTS.some((one) => hostname === one || hostname.endsWith(`.${one}`));
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export async function readSource(url, tries = 3) {
  let last = '';
  for (let i = 0; i < tries; i += 1) {
    if (i) await wait(3000 * i);
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30000), redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; travel-rule-watch/1.0)', Accept: 'text/html,application/pdf,*/*;q=0.8', 'Accept-Language': 'en,ko,ja,zh,vi;q=0.8' },
      });
      if (!officialUrl(response.url)) return { error: `공식 주소가 아닌 곳으로 넘어간다 (${new URL(response.url).hostname})` };
      if (!response.ok) { last = `HTTP ${response.status}`; continue; }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.subarray(0, 5).toString() === '%PDF-') return { text: pdfToText(bytes) };
      const head = bytes.subarray(0, 2048).toString('latin1');
      const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get('content-type') ?? '')?.[1] ?? /charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
      const text = htmlToText(new TextDecoder(charset).decode(bytes));
      // 막힌 안내문이나 빈 껍데기를 원문으로 치지 않는다 — 그러면 "바뀌었다"고 잘못 울린다.
      if (text.replace(/\s+/g, '').length < 300) { last = '글이 거의 없다'; continue; }
      return { text };
    } catch (error) { last = String(error?.cause?.code ?? error?.message ?? error).slice(0, 120); }
  }
  return { error: last || '못 열었다' };
}

function pdfToText(bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'bans-'));
  try {
    writeFileSync(join(dir, 'a.pdf'), bytes);
    return execFileSync('pdftotext', ['-enc', 'UTF-8', join(dir, 'a.pdf'), '-'], { maxBuffer: 5e7 }).toString();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
