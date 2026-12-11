# 출석 · 누적 완독 · 필사노트 연동 (5기)

앱 화면: 상단 **출석** 버튼 → 성도 화면(이름 선택·완독 체크·필사노트) / 관리자 화면(비밀번호)

| 항목 | 값 |
| --- | --- |
| 구글 시트 | [천산 성경통독 5기 출석·누적표](https://docs.google.com/spreadsheets/d/1jyUExLPJGXdowlPqksae5hxlaW1PAQoeSVAw4WT0YGc/edit) (admin@cheonsan.org) |
| 드라이브 폴더 | `천산 성경통독` (admin@cheonsan.org) — 필사노트는 그 아래 `[성도이름]` 폴더에 저장 |
| Apps Script | 프로젝트 `천산 성경통독 5기 출석·누적 API` (hssense@gmail.com) · `gas/Code.gs` |
| 웹앱 주소 | `https://script.google.com/macros/s/AKfycbwMUINHTLOdC1Nhx4dhBLOm8YGnMr4dVRQ4FrE-4geuP2qdZm7Ez5tgbR_fB_WdatglAw/exec` |
| 관리자 기본 비밀번호 | `1004` (앱 관리자 → 설정에서 변경) |
| 기수 / 시작일 | 5기 / 2027-01-04 (150일, 주일 제외) |

## 구조

```
[앱(성도·관리자)]  --fetch(JSON)-->  [Apps Script 웹앱]  --> [구글 시트] (출석·누적·필사 기록)
                                                     \--> [드라이브 천산 성경통독/이름] (필사 파일)
```

- 성도 화면은 로그인이 없습니다. 이름을 한 번 고르면 기기에 저장되고, **완독 체크** 한 번에 시트에 기록됩니다.
- 누적 독수(B열)는 `누적완독기록` 탭을 VLOOKUP 하므로, **기수를 초기화해도 지워지지 않습니다**. 150일을 다 채우면
  `누적완독기록`의 그 이름 행이 1독 올라가고 `완독 기수`에 `5기`가 남습니다. 같은 기수에서 다시 150일이 되어도
  두 번 올라가지 않습니다(`creditJuju_`가 기수 중복을 막음).
- 기수를 바꿀 때: 관리자 → 명단 → **기수 초기화**(새 기수·새 시작일 입력, `RESET` 확인) → 새 명단 등록.
  누적완독기록·필사노트 탭은 그대로 남습니다.

## 시트 탭

| 탭 | 내용 |
| --- | --- |
| 대시보드 | 기수·시작일·총 인원·오늘 일차·오늘 완독/미독·평균 진도율·누적 분포·최근 7일 필사 |
| 출석표 | 이름 · 누적독수 · 완독일수 · 진도율 · 최근완독일 + 1일차~150일차 체크(완독 표시 조건부 서식) |
| 누적완독기록 | 이름 · 누적독수 · 최근 완독일 · 완독 기수 · 비고 (기수가 바뀌어도 유지) |
| 필사노트 | 제출일시 · 이름 · 일차 · 범위 · 파일 · 드라이브 링크 |
| 설정 | 기수·시작일·총일차·관리자 비밀번호(해시)·마지막갱신·시트ID·버전 |

> 설정 탭의 **행 순서를 바꾸면 대시보드 수식이 깨집니다.** 열을 추가하려면 `buildDash_()`도 함께 고치고
> `setup()`을 다시 실행하세요.

## API (Apps Script)

`doGet?action=<action>&p=<base64url(JSON)>` — JSON 응답. 업로드만 `doPost`(JSON 본문).

| action | 설명 |
| --- | --- |
| ping / roster / me / range / notes | 읽기 |
| check / uncheck | 완독 체크(명단에 없으면 자동 등록) |
| adminLogin → token | 관리자 인증(6시간) |
| register / delMember / reset / adjust / delJuju / seedJuju / changePw | 관리자 기능 |
| upload / uploadStatus | 필사노트 파일 업로드(12MB 이하) |
| setup | 시트 서식 다시 만들기(편집기에서 직접 실행) |

## 코드 고치고 다시 배포하기

1. `gas/Code.gs` 수정 → GitHub에 올림
2. Apps Script 편집기에서 코드 전체를 새 내용으로 바꾸고 저장
3. **배포 → 배포 관리 → ⋮ 수정 → 버전: 새 버전 → 배포** (같은 `/exec` 주소 유지)
4. 시트 서식까지 바꿨으면 편집기에서 `setup()` 실행

## 4기 자료

- 4기 앱의 Supabase(`xgkskkwpmukfjlcbgylv`) 테이블은 **읽기만** 했고 아무것도 쓰지 않았습니다.
- 관리자 → 명단 → **4기 명단 가져오기**(chunsan_members) / **4기 누적 독수 가져오기**(chunsan_juju)로
  기존 이름·누적 독수를 이 시트로 옮길 수 있습니다(옮긴 뒤 검토·수정 가능).
- 5기 앱의 기록은 시트가 원본입니다. Supabase에 5기용 테이블을 따로 만들어 함께 남기려면 프로젝트 소유자 계정으로
  테이블 생성(DDL)이 필요합니다(anon 키로는 표를 만들 수 없음).

## 보안

- 웹앱은 "모든 사용자" 액세스로 배포되어 URL을 아는 사람은 호출할 수 있습니다. 이름이 명단에 있어야 기록되고,
  관리자 기능은 비밀번호 해시 검증 + 6시간 토큰이 필요합니다.
- 시트·드라이브 폴더는 admin@cheonsan.org 소유, hssense@gmail.com 편집자로 공유되어 있습니다.
  성도가 올린 필사 파일은 hssense 계정 소유로 저장됩니다(교회 폴더 안). 교회 계정 소유로 남기려면
  Apps Script를 admin@cheonsan.org로 배포해야 합니다.
