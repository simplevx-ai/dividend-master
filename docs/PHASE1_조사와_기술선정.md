# 배당 마스터 — PHASE 1 조사와 기술 선정 (2026-12-14)

## 1. 기획서가 꼽은 저장소 8개 확인 결과
확인 방법: `gh api`로 저장소 정보·폴더 구조·LICENSE 파일·README 앞부분을 직접 읽음.

| 저장소 | 있음 | 라이선스 | 구조(실제) | 쓸 만한 것 |
|---|---|---|---|---|
| sonnymay/dividend-tracker | 있음 (별 1) | MIT | React 19 + FastAPI + yfinance, Vercel·Render | 화면 구성 생각(예상 배당·지급 일정). 서버가 꼭 필요해 그대로는 못 씀 |
| marekacper/stockr | 있음 (별 1) | MIT | FastAPI + 템플릿, Docker, 폴란드 증권사 가져오기 | 시간가중수익률(TWR) 계산 생각만 |
| Gonzalez8/fintrack | 있음 (별 1) | MIT | Django + React + Celery + Docker | 배당·세금 보고 화면 생각만. 너무 무거움 |
| spiritix/portfolio-backtester | **없음 (404)** | — | spiritix 계정 공개 저장소 3개 중에 이 이름 없음 | 확인 못 함 |
| DanMat/Divvy | 있음 (별 1) | MIT | 파이썬 패키지 + Streamlit, `src/divvy/engine.py` | **배당 재투자(DRIP) 계산 방식** 참고: 배당락일에 보유 주식 × 주당 배당 → 세금 떼고 남은 돈으로 같은 종목 재매수. 코드 복사 안 하고 방식만 따름 |
| jossseluuu/InvestDashboard | 있음 (별 1) | **LICENSE 파일 없음** (쓰면 안 됨) | Flask + React | 참고 안 함 |
| ourshaeem/ETF-Portfolio-Comparison | 있음 (별 0) | **LICENSE 파일 없음** | FastAPI + PostgreSQL + Docker + Tableau | SPY·QQQ 비교 생각만, 코드는 안 씀 |
| DogInfantry/sellside-research-engine | 있음 (별 9) | Apache-2.0 + NOTICE(출처 표시 요구) | **정적 index.html + dashboard_data.json, GitHub Actions가 평일마다 자료 갱신** | 구조 참고(정적 화면 + 미리 만든 자료). 코드는 복사 안 함. 다음 단계 재무 점수 때 "없는 값은 n/a" 원칙 같이 씀 |

결론: 8개 중 그대로 가져다 쓸 수 있는 건 없음. 모두 서버(파이썬)가 필요함. 계산 방식(Divvy)과 구조(sellside)만 참고.

## 2. 무료·키 없는 자료가 브라우저에서 되는지 직접 시험 (CORS)
`Origin: https://simplevx-ai.github.io`를 붙여 요청하고 `Access-Control-Allow-Origin` 응답 머리글을 확인.

| 출처 | 자료 | 서버에서 | 브라우저에서 |
|---|---|---|---|
| Yahoo Finance chart API | 월봉 주가·배당·분할 (국내 .KS, 미국) | 됨 | **막힘** (허용 머리글 없음) |
| 네이버 증권 m.stock 통합정보 | 국내 주당배당금·PER·PBR | 됨 (Referer 필요) | **막힘** |
| 네이버 fchart | 국내 시세 | 됨 | **막힘** |
| stooq | 미국 시세 CSV | 됨 | **막힘** |
| 나스닥 api | 미국 배당 | 응답은 오지만 값이 비어 있음(N/A) | 막힘 |
| SEC companyfacts | 미국 재무 | 됨 | **막힘** |

발견한 함정: 야후에 `range=max`로 요청하면 봉 개수를 줄여서 **중간 배당이 빠짐**(코카콜라 2004~2026 배당 누락). `period1=2000-01-01`처럼 기간을 직접 주면 빠짐 없음 → 이 방식으로 고정.

교차 확인: 국내 주식은 네이버 주당배당금과 야후 최근 12개월 배당 합계를 비교(삼성전자 5,913원 = 5,913원 일치). 국내 ETF·미국 종목은 키 없이 대조할 곳이 없어 야후만 씀(화면에 출처 표시).

## 3. 고른 형태와 이유
**정적 PWA(순수 HTML/JS) + 미리 받아 둔 자료 파일(data/*.json)**. 기획서의 React+FastAPI+PostgreSQL+Docker는 쓰지 않음.

- 사장님 웹앱 14개가 모두 GitHub Pages 정적 PWA → 같은 방식이면 폰 설치·새 버전 확인 버튼·배포가 그대로 됨.
- 사장님 PC는 관리자 권한이 없어 Docker·PostgreSQL 설치가 어려움. 서버를 24시간 돌릴 필요도 없음.
- 브라우저에서 자료를 직접 못 받으므로(위 시험), `tools/build-data.mjs`가 PC 또는 GitHub Actions에서 자료를 받아 `data/`에 저장 → 화면은 같은 주소의 파일만 읽음. korea-stock의 매일 계산, sellside-research-engine과 같은 구조.
- 계산은 전부 브라우저(js/engine.js)에서 함 → 서버 비용 0원, 키 0개.
- 한계: 자료는 하루 한 번(또는 사람이 돌릴 때) 갱신. 목록에 없는 종목은 조회 불가(다음 단계에서 목록 늘리기).

## 4. 다음 단계 (PHASE 2 이후)
- 재무 기반 100점 점수: 국내는 DART 키(무료) 필요 → 사장님께 발급 순서 안내, 키 없이 되는 네이버 연간 재무로 먼저 시험 가능. 미국은 SEC companyfacts(키 없음, 서버에서만).
- 종목 늘리기, GitHub Actions 매일 갱신 켜기(깃허브 올린 뒤).
