# 배당 마스터 — 개인 NAS 서버 계획 (2026-12-14)

## 한 줄 요약
NAS는 **자료를 받아 만드는 일**만 한다. 공개 화면은 지금처럼 GitHub Pages가 보여 준다.

## 왜 이렇게 나누나
- 공개 앱은 누구나 들어온다 → NAS 포트를 밖에 열면 공격받기 쉽다.
- 증권사 API(토스·한투·키움)는 대부분 "본인 투자 목적"이라 받은 자료를 공개 앱에 다시 보여 주면 약관 위반이 될 수 있다.
- 그래서 두 가지로 나눈다.

| 구분 | 어디서 | 무엇 | 누가 봄 |
|---|---|---|---|
| 공개 자료 | NAS가 받아서 → GitHub 저장소 `data/`에 올림 → GitHub Pages | DART 배당·재무(공시 자료), FRED 환율, (메일 정하면) SEC 미국 배당 | 누구나 |
| 개인 자료 | NAS 안에서만 (집 안 또는 VPN) | 토스·한투·키움 시세, 내 계좌 | 사장님만 |

## NAS에서 돌릴 것 (1단계)
1. 도커(시놀로지는 Container Manager) 또는 NAS 작업 스케줄러에 Node 22 설치
2. 이 저장소를 NAS에 내려받기(git clone)
3. 키는 NAS 환경변수로만: `DART_API_KEY` (KRX 쓰면 `KRX_API_KEY`). 저장소·화면에는 절대 안 넣음
4. 평일 07:30, 17:00에 실행
   ```
   node tools/build-data.mjs && node tools/test-engine.cjs && git add data && git commit -m "자료 갱신" && git push
   ```
5. 깃허브에 올릴 권한: 이 저장소 하나에만 쓰기 되는 "Fine-grained 토큰" 또는 배포 키(Deploy key). 사장님이 직접 만들어 NAS에 넣음
6. 시험이 실패하면 올리지 않음 → 잘못된 자료가 공개 화면에 안 나감

GitHub Actions(`.github/workflows/data.yml`)도 같은 일을 한다. NAS가 준비되면 둘 중 하나만 켠다.
- Actions에서 DART를 쓰려면 저장소 Settings → Secrets → `DART_API_KEY` 등록이 필요(사장님이 직접). 등록 안 하면 DART만 건너뛰고 나머지는 갱신됨.

## NAS 2단계 (선택)
- 증권사 API로 매일 시세를 NAS 안 데이터베이스(SQLite면 충분)에 쌓기 → 사장님 전용 화면에서만 보기
- 고정 IP 등록이 필요한 API(토스·한투)는 NAS 공인 IP를 등록
- 밖에서 볼 때는 포트를 열지 말고 NAS 회사 VPN(예: 시놀로지 QuickConnect·Tailscale)으로 접속

## NAS 고를 때 볼 것
- 도커 되는 모델(시놀로지 Plus 시리즈 등, 인텔/AMD 또는 ARM64 둘 다 Node 됨)
- 램 4GB 이상이면 충분 (자료 받는 일은 하루 몇 분)
- 24시간 켜둠, UPS 있으면 좋음
