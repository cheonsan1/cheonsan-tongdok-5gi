# 천산 성경통독 5기 — 읽기·낭독 웹앱

천산중앙교회 성경통독반 5기(25주 · 150일) 전용 성경 읽기 앱입니다.
스마트폰에서 통독표를 따라 본문을 읽고, AI 성우 낭독으로 들을 수 있습니다.

- 앱: <https://cheonsan1.github.io/cheonsan-tongdok-5gi/>
- 통독표: 2027-01-04(월) 개강 · 주일 제외 월~토 · 25주 150일 · 66권 1,189장
- 홈 화면에 추가하면 앱처럼 열립니다(PWA). 오른쪽 위 초록색 **앱 설치** 버튼을 누르면 기기·브라우저에 맞는 설치 순서를 안내합니다(카카오톡 안에서는 ‘다른 브라우저로 열기’ 안내 + 주소 복사).
- 성도용 그림 안내서(6쪽): <https://cheonsan1.github.io/cheonsan-tongdok-5gi/manual/> · 인쇄용 PDF `manual/pdf/tongdok-5gi-manual.pdf`

![앱 첫 화면](docs/screenshots/main.png)

## 기능

| 항목 | 내용 |
| --- | --- |
| 오늘의 말씀 | 오늘 날짜에 맞는 통독 분량 자동 표시(개강 전에는 1일차) |
| 시작일 변경 | 설정에서 개강 시작일·기수 이름(5기/6기 등)을 바꾸면 1~150일차 날짜가 주일 제외 월~토 규칙으로 즉시 재계산 |
| 역본 | 개역개정 · 새번역 · 공동번역 개정판 · 개역한글 · ESV |
| 낭독 | AI 신경망 음성(edge-tts) MP3, 0.8/1.0/1.2/1.5 배속, 여성/남성, 다음 장 자동 이어듣기. MP3가 없는 장은 기기 음성(Web Speech)으로 자동 대체 |
| 진도 | 날짜별 읽음 체크, 150일 진도율, 전체 진도 그리드 |
| 화면 | 글자 크기 4단계, 밝게/눈편한/어둡게, 모바일 우선 |
| 앱 설치 | 오른쪽 위 **앱 설치** 버튼 — 안드로이드·PC는 설치 창 바로 열기, 아이폰은 공유 → 홈 화면에 추가 안내, 카카오톡 인앱은 ‘다른 브라우저로 열기’ 안내와 주소 복사 |
| 저장 | 설정·진도는 localStorage, 본문은 IndexedDB(같은 장은 다시 받지 않음) |
| 출석·완독 | 상단 **출석** — 이름 선택(로그인 없음) → **완독 체크** → 구글 시트·드라이브에 바로 기록, 누적 독수(1독·2독…) 배지 |
| 필사노트 | 사진·PDF를 올리면 드라이브 `천산 성경통독/[이름]` 폴더에 저장되고 시트 `필사노트` 탭에 기록 |
| 관리자 | 비밀번호(기본 1004) → 오늘/주차 완독·미독 명단, 누적 독수 조정, 명단 일괄 등록, 기수 초기화, 연동 상태, 시트 열기 |

출석·완독 연동 구조와 운영 방법은 [docs/attendance-sync.md](docs/attendance-sync.md), 서버 코드는
[gas/Code.gs](gas/Code.gs) 에 있습니다.

## 로고

교회 로고 원본은 `assets/`에 있습니다(흰 배경을 뺀 PNG). 헤더 왼쪽 심볼(`symbol-cheonsan.png`),
푸터 명패(한글 `logo-cheonsan-ko.png` + 영문 `wordmark-cheonsan-en.png`), 홈 화면 아이콘
`icons/icon-192·512·maskable-512·180·1024.png`(초록 바탕 + 분홍 십자가 심볼)에 씁니다.

## 본문 출처

| 역본 | 출처 | 방식 |
| --- | --- | --- |
| 개역개정·새번역·공동번역 개정판 | 대한성서공회 `korbibReadpage.php` | `r.jina.ai` 경유(브라우저 CORS 우회) |
| 개역한글 | bolls.life `KRV` | 직접 호출 |
| ESV | Bible Hub | `r.jina.ai` 경유 |

저작권은 각 출판사에 있습니다. 앱은 본문을 저장·재배포하지 않고 읽을 때 출판사 사이트에서 받아
기기(IndexedDB)에 임시 보관합니다.

## 낭독 음성 만들기

```bash
pip install edge-tts                 # ffmpeg도 필요(재인코딩용)
python3 scripts/generate_audio.py --days 1-7 --voices f,m --out audio_out --update-manifest
gh release upload audio-v1 audio_out/*.mp3
```

- 파일 이름: `GAE_<권코드>_<장3자리>_<f|m>.mp3` (예: `GAE_GEN_001_f.mp3`)
- 음성: 여성 `ko-KR-SunHiNeural`, 남성 `ko-KR-InJoonNeural`
- 전체 150일: `--all --workers 6 --skip-existing`
- 자동화 워크플로는 `docs/generate-audio.workflow.yml` 에 있습니다. GitHub App 권한상
  `.github/workflows/`로 바로 올리지 못해 문서로 두었습니다 — GitHub 웹에서
  `Add file → Create new file` 로 이름을 `.github/workflows/generate-audio.yml` 로 만들어
  내용을 붙여 넣으면 Actions 탭에서 일차 범위를 넣어 실행할 수 있고, Release 업로드와
  `audio/manifest.json` 갱신까지 자동으로 됩니다.

현재 올라간 낭독: **1주차 창세기 1~49장** (여성·남성, 98개 MP3, 32 kbps 모노).

## 데이터

- `data/plan.json` — 150일 통독표(일차·주차·권·장 범위). 원본: `천산_성경통독_5기(1월4일 월요일 시작).hwpx`
- `tests/test_plan.py` — 150일·1,189장·66권 누락/중복 0건, 날짜 계산 규칙 검증

```bash
python3 tests/test_plan.py
```

## 기수 바꿔 쓰기

설정(⚙) → 개강 시작일을 새 기수 첫 날(월요일 권장)로, 기수 이름을 `6기`로 바꾸면 됩니다.
`시작일 되돌리기`를 누르면 2027-01-04 · 5기로 돌아갑니다.

출석 명단과 누적 독수는 앱 설정이 아니라 구글 시트가 기준입니다. 기수를 바꿀 때는 관리자 화면의
**기수 초기화**를 쓰세요(명단·일일 진도만 지우고 누적 독수는 유지).

링크로도 넘길 수 있습니다 — 6기 시작일이 2027-07-05라면
`https://cheonsan1.github.io/cheonsan-tongdok-5gi/?start=2027-07-05&cohort=6기`
를 성도님들께 보내면 그 날짜로 열립니다(그 기기의 설정에 저장됨).
