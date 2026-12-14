#!/usr/bin/env node
/* 깃허브에 개인정보(메일 주소·키)가 올라가지 않게 막는 검사.
 *   node tools/check-secrets.cjs         커밋할(스테이지된) 파일만 검사 — .githooks/pre-commit 이 부름
 *   node tools/check-secrets.cjs --all   저장소에 있는 모든 파일 검사
 * 막는 것: 메일 주소 모양(깃허브 noreply 등 허용 목록 빼고), Apps Script 웹앱 주소(개인 통로),
 *          환경변수 ALPHAVANTAGE_API_KEY·DART_API_KEY·SEC_USER_AGENT·DM_RELAY_URL·DM_RELAY_WRITE_KEY·DM_RELAY_READ_KEY 의 값(윈도우는 사용자 환경변수도 읽음).
 * 값은 절대 찍지 않고 파일 이름과 무엇이 걸렸는지만 알린다. 걸리면 종료 코드 1(커밋 거부). */
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const SECRET_NAMES = ['ALPHAVANTAGE_API_KEY', 'DART_API_KEY', 'SEC_USER_AGENT', 'DM_RELAY_URL', 'DM_RELAY_WRITE_KEY', 'DM_RELAY_READ_KEY'];
// Apps Script 웹앱 주소 모양(내 개인 통로 주소가 올라가면 안 됨). 코드 속 정규식 글자(\.)는 안 걸림
const RELAY_URL = /script\.google\.com\/macros\/s\/([A-Za-z0-9_-]{20,})/g;
// 누구나 쓰는 공개(키 없는) 시세 중계 주소의 ID 앞 12자 — 이것만 저장소에 있어도 됨. 개인 통로는 절대 여기 넣지 않음
const PUBLIC_RELAY_IDS = ['AKfycbxrf7qn', 'AKfycbyNNVNb'];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const ALLOW_EMAIL = [/^\d+\+[\w.-]+@users\.noreply\.github\.com$/i, /^noreply@anthropic\.com$/i, /@example\.(com|org|net)$/i];

/** 글 하나에서 걸린 이유 목록(값은 넣지 않음). secrets: [{name, value}] */
function scanText(text, secrets) {
  const why = [];
  const mails = (text.match(EMAIL) || []).filter((m) => !ALLOW_EMAIL.some((re) => re.test(m)));
  if (mails.length) why.push(`메일 주소 모양 ${mails.length}곳`);
  const relays = [...text.matchAll(RELAY_URL)].filter((m) => !PUBLIC_RELAY_IDS.some((p) => m[1].startsWith(p)));
  if (relays.length) why.push(`Apps Script 웹앱 주소 ${relays.length}곳(공개 중계 목록에 없음)`);
  for (const s of secrets) if (s.value && s.value.length >= 6 && text.includes(s.value)) why.push(`${s.name} 값`);
  return why;
}

/** 환경변수 값 모으기(없으면 윈도우 사용자 환경변수에서) — 값은 이 프로그램 안에서만 비교에 씀 */
function loadSecrets() {
  return SECRET_NAMES.map((name) => {
    let value = (process.env[name] || '').trim();
    if (!value && process.platform === 'win32') {
      try {
        const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        const m = out.split(/\r?\n/).map((l) => l.match(new RegExp('^\\s*' + name + '\\s+REG_(?:EXPAND_)?SZ\\s+(.*)$', 'i'))).find(Boolean);
        if (m) value = m[1].trim();
      } catch (e) { /* 없음 */ }
    }
    return { name, value };
  });
}

const git = (args, opts) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28, ...opts });

function main() {
  const all = process.argv.includes('--all');
  const root = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const files = (all ? git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root }) : git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: root }))
    .toString('utf8').split('\0').filter(Boolean);
  const secrets = loadSecrets();
  const bad = [];
  for (const f of files) {
    let buf;
    try { buf = all ? fs.readFileSync(path.join(root, f)) : git(['show', ':' + f], { cwd: root }); } catch (e) { continue; }
    if (buf.includes(0)) continue; // 그림 같은 바이너리는 건너뜀
    const why = scanText(buf.toString('utf8'), secrets);
    if (why.length) bad.push(`  ${f}: ${why.join(', ')}`);
  }
  const have = secrets.filter((s) => s.value).map((s) => s.name);
  if (bad.length) {
    console.error(`개인정보 검사: 막음 — ${bad.length}개 파일에 메일 주소나 키가 있습니다(값은 보이지 않게 함).`);
    console.error(bad.join('\n'));
    console.error('그 부분을 지우고 다시 커밋하세요. 검사한 환경변수: ' + (have.join(', ') || '없음'));
    process.exit(1);
  }
  console.log(`개인정보 검사: 통과 (${files.length}개 파일, 검사한 환경변수 ${have.length}개)`);
}

if (require.main === module) main();
module.exports = { scanText, ALLOW_EMAIL };
