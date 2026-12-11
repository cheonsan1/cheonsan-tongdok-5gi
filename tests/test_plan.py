#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""통독표 데이터 검증 — 150일 · 66권 1,189장 완전성, 날짜 계산 규칙.

    python3 tests/test_plan.py
"""
import json, os, sys, datetime, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAN = json.load(open(os.path.join(ROOT, 'data', 'plan.json'), encoding='utf-8'))
fails = []


def check(cond, msg):
    if cond:
        print('  ✓', msg)
    else:
        print('  ✗', msg)
        fails.append(msg)


books = PLAN['books']
by_code = {b['c']: b for b in books}
days = PLAN['days']

print('[1] 구조')
check(len(books) == 66, f'권 수 66 ({len(books)})')
check(len(days) == 150, f'통독 일수 150 ({len(days)})')
check([d['day'] for d in days] == list(range(1, 151)), '일차 1~150 연속')
check(all(d['week'] == (d['day'] - 1) // 6 + 1 for d in days), '주차 = ceil(일차/6), 25주')
check(sorted(set(d['week'] for d in days)) == list(range(1, 26)), '주차 1~25 전부 존재')
check(all(len(d['r']) >= 1 for d in days), '모든 날에 본문 범위가 있음')

print('[2] 장 완전성')
total = 0
per_book = collections.defaultdict(list)
for d in days:
    for code, a, b in d['r']:
        total += b - a + 1
        per_book[code].extend(range(a, b + 1))
check(total == 1189, f'총 장 수 1,189 ({total})')
bad = []
for b in books:
    got = per_book.get(b['c'], [])
    if got != list(range(1, b['n'] + 1)):
        bad.append((b['ko'], len(got), b['n']))
check(not bad, f'66권 모두 1장~끝장 순서로 빠짐없이 한 번씩 ({bad})')
check(set(per_book) == set(by_code), '등장하지 않는 권 없음')

print('[3] 하루 분량')
sizes = [sum(b - a + 1 for _, a, b in d['r']) for d in days]
check(min(sizes) >= 3, f'가장 적은 날 {min(sizes)}장')
check(max(sizes) <= 25, f'가장 많은 날 {max(sizes)}장 (시편 120~141)')

print('[4] 날짜 계산 (시작일 2027-01-04, 주일 제외 월~토)')
start = datetime.date(2027, 1, 4)


def dates_for(start, n=150):
    out, d = [], start
    while len(out) < n:
        if d.weekday() != 6:      # 일요일 제외
            out.append(d)
        d += datetime.timedelta(days=1)
    return out


ds = dates_for(start)
check(ds[0] == datetime.date(2027, 1, 4), '1일차 = 2027-01-04')
check(ds[5] == datetime.date(2027, 1, 9), '6일차 = 2027-01-09 (토)')
check(ds[6] == datetime.date(2027, 1, 11), '7일차 = 2027-01-11 (월, 주일 건너뜀)')
check(ds[149] == datetime.date(2027, 6, 26), f'150일차 = 2027-06-26 ({ds[149]})')
check(all(d.weekday() != 6 for d in ds), '주일은 통독일이 아님')
ds2 = dates_for(datetime.date(2027, 7, 5))
check(ds2[0] == datetime.date(2027, 7, 5) and ds2[149] == datetime.date(2027, 12, 25),
      f'시작일 2027-07-05 → 150일차 {ds2[149]}')

print('[5] 대표 날짜 본문')
expect = {1: '창세기 1~8장', 2: '창세기 9~18장', 8: '창세기 50장 · 출애굽기 1~6장',
          35: '사사기 17~21장 · 룻기 1장', 79: '시편 120~141장', 139: '고린도전서 3~11장', 150: '요한계시록 12~22장'}
for day, label in expect.items():
    got = days[day - 1]['label']
    if day == 35:
        check('룻기 1장' in got, f'{day}일차 룻기 표기 정규화 ({got})')
    else:
        check(got == label, f'{day}일차 = {label} ({got})')

print()
if fails:
    print(f'실패 {len(fails)}건')
    sys.exit(1)
print('전부 통과 — 150일 / 1,189장 / 66권 누락·중복 0건')
