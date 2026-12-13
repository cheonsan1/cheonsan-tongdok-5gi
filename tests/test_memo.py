#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""은혜메모 기능 자동 검증 — 쓰기·저장·모아 보기·검색·정렬·백업/복원·레이아웃·콘솔 오류.

    LD_LIBRARY_PATH=/workspace/.browserlibs/usr/lib/x86_64-linux-gnu python3 tests/test_memo.py

본문은 네트워크 대신 fixtures/gen1-8.json(창세기 1~8장)을 IndexedDB에 미리 넣고 검사한다.
"""
import http.server
import json
import os
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent                                    # 저장소(app/)에서 실행할 때
if not (APP / 'index.html').exists():
    APP = HERE.parent / 'app'                        # 통합 작업 폴더(work/tongdok)에서 실행할 때
ROOT = APP.parent
SHOTS = ROOT / 'report-images' if (ROOT / 'report-images').is_dir() else HERE / 'shots'
FIXTURE = json.load(open(HERE / 'fixtures' / 'gen1-8.json', encoding='utf-8'))

fails = []


def check(cond, msg):
    print(('  ✓ ' if cond else '  ✗ ') + msg)
    if not cond:
        fails.append(msg)


def serve(directory):
    os.chdir(directory)
    handler = http.server.SimpleHTTPRequestHandler
    handler.log_message = lambda *a, **k: None
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


SEED = """(data) => new Promise((resolve, reject) => {
  const rq = indexedDB.open('td5', 1);
  rq.onupgradeneeded = () => { rq.result.createObjectStore('text'); };
  rq.onerror = () => reject(rq.error);
  rq.onsuccess = () => {
    const db = rq.result;
    const keys = Object.keys(data);
    let i = 0;
    (function step() {
      if (i >= keys.length) { db.close(); resolve(keys.length); return; }
      const k = keys[i++];
      const tx = db.transaction('text', 'readwrite');
      tx.oncomplete = step;                 /* IDBTransaction 은 complete/error/abort 만 있다 */
      tx.onerror = () => reject(tx.error);
      tx.objectStore('text').put({ verses: data[k], ts: Date.now(), ver: 'GAE' }, k);
    })();
  };
})"""

SEED_MEMOS_JS = ('(() => { localStorage.setItem("td5.memos.v1", ' +
                 json.dumps(json.dumps({'v': 1, 'items': []}), ensure_ascii=False) + '); })()')

SEED_MEMOS = """(items) => {
  localStorage.setItem('td5.memos.v1', JSON.stringify({ v: 1, items: items }));
}"""

SAMPLE = [
    {'id': 'm1', 'code': 'GEN', 'chap': 1, 'verse': 1, 'ref': '창세기 1:1', 'ver': '개역개정',
     'word': '태초에 하나님이 천지를 창조하시니라',
     'memo': '새해 첫 말씀. 시작은 언제나 하나님께서 여신다.', 'created': '2026-12-10T22:10:00.000Z',
     'updated': '2026-12-10T22:10:00.000Z'},
    {'id': 'm2', 'code': 'GEN', 'chap': 1, 'verse': 3, 'ref': '창세기 1:3', 'ver': '개역개정',
     'word': '하나님이 이르시되 빛이 있으라 하시니 빛이 있었고',
     'memo': '말씀으로 창조하심. 내 말도 사람을 세우는지 돌아본다.', 'created': '2026-12-11T06:05:00.000Z',
     'updated': '2026-12-12T21:30:00.000Z'},
    {'id': 'm3', 'code': 'GEN', 'chap': 1, 'verse': 0, 'ref': '창세기 1장', 'ver': '새번역',
     'word': '창세기 1장 전체', 'memo': '창조 기사의 큰 그림: 혼돈 → 질서 → 충만.',
     'created': '2026-12-11T06:20:00.000Z', 'updated': '2026-12-11T06:20:00.000Z'},
    {'id': 'm4', 'code': 'GEN', 'chap': 3, 'verse': 15, 'ref': '창세기 3:15', 'ver': '개역개정',
     'word': '내가 너로 여자와 원수가 되게 하고',
     'memo': '첫 복음. 실패한 자리에도 약속을 두신다.', 'created': '2026-12-12T07:40:00.000Z',
     'updated': '2026-12-12T07:40:00.000Z'},
    {'id': 'm5', 'code': 'GEN', 'chap': 8, 'verse': 22, 'ref': '창세기 8:22', 'ver': '개역개정',
     'word': '땅이 있을 동안에는 심음과 거둠과 추위와 더위와 여름과 겨울',
     'memo': '날마다의 리듬을 지켜 주시는 하나님.', 'created': '2026-12-13T05:20:00.000Z',
     'updated': '2026-12-13T05:20:00.000Z'},
]


def main():
    httpd = serve(APP)
    base = 'http://127.0.0.1:%d/' % httpd.server_address[1]
    SHOTS.mkdir(parents=True, exist_ok=True)
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--no-sandbox'])
        ctx = browser.new_context(viewport={'width': 390, 'height': 844},
                                  accept_downloads=True, device_scale_factor=2,
                                  is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.goto(base + 'index.html', wait_until='load')
        page.wait_for_timeout(900)

        print('[1] 첫 화면')
        check(page.locator('#memoWrap').count() == 1, '은혜메모 시트 마크업 존재')
        check(page.locator('#btnMemos').is_visible(), '홈에 은혜메모 진입 버튼 보임')
        ov = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(ov <= 1, f'390px 가로 넘침 없음 (넘침 {ov}px)')
        page.screenshot(path=str(SHOTS / 'memo-390-home.png'))

        print('[2] 본문 열고 절에 은혜메모 쓰기')
        page.evaluate(SEED, FIXTURE)
        page.click('#btnRead')
        page.wait_for_function("document.querySelectorAll('#chapterList .verse').length > 180",
                               timeout=40000)
        check(page.locator('#rdMemoCount').inner_text().strip() == '0', '읽기 화면 메모 수 0')
        page.screenshot(path=str(SHOTS / 'memo-390-reader.png'))

        v1 = page.locator('#chapterList .ch').nth(0).locator('.verse').nth(0)
        v1.locator('.vmem').click()
        page.wait_for_timeout(500)
        check(page.locator('#memoEdit').evaluate("e=>e.classList.contains('open')"), '절 옆 ✎로 쓰기 화면이 열림')
        check('창세기 1:1' in page.locator('#meRef').inner_text(), '구절 참조 표시')
        check('태초에' in page.locator('#meWord').inner_text(), '절 본문이 함께 보임')
        page.screenshot(path=str(SHOTS / 'memo-390-editor.png'))
        page.fill('#meText', '첫 절에서 붙드심. 올 한 해의 시작을 여기서 잡는다.')
        page.click('#meSave')
        page.wait_for_timeout(400)
        check(page.locator('#chapterList .verse.has-memo').count() == 1, '메모한 절 하이라이트 1개')
        check(page.locator('#rdMemoCount').inner_text().strip() == '1', '읽기 화면 메모 수 1')
        check(not page.locator('#memoEdit').evaluate("e=>e.classList.contains('open')"), '저장하면 쓰기 화면이 닫힘')

        # 절 본문 탭으로 하나 더
        page.locator('#chapterList .ch').nth(0).locator('.verse').nth(2).locator('.vtext').click()
        page.wait_for_timeout(450)
        page.fill('#meText', '빛을 말씀하시면 빛이 있다. 말씀의 힘.')
        page.click('#meSave')
        page.wait_for_timeout(300)
        # 장 전체 메모
        page.locator('#chapterList .ch').nth(0).locator('.ch-memo').click()
        page.wait_for_timeout(450)
        check('창세기 1장' in page.locator('#meRef').inner_text(), '장 전체 메모 참조')
        page.fill('#meText', '창세기 1장: 혼돈에 질서를 두시는 하나님.')
        page.click('#meSave')
        page.wait_for_timeout(300)
        check(page.locator('#chapterList .verse.has-memo').count() == 2, '절 메모 2개')
        check(page.locator('#chapterList .ch-memo.has').count() == 1, '장 메모 표시')
        check(page.locator('#rdMemoCount').inner_text().strip() == '3', '전체 3개')
        page.wait_for_timeout(2700)   # 토스트가 사라진 뒤 찍는다
        page.screenshot(path=str(SHOTS / 'memo-390-reader-marked.png'))

        print('[3] 새로고침 뒤에도 남는가')
        page.reload(wait_until='load')
        page.wait_for_timeout(800)
        check(page.locator('#memoCountText').inner_text().find('3개') >= 0, '홈 카드에 3개 표시')
        page.click('#btnRead')
        page.wait_for_timeout(900)
        check(page.locator('#chapterList .verse.has-memo').count() == 2, '새로고침 뒤 절 메모 유지')
        check(page.locator('#rdMemoCount').inner_text().strip() == '3', '새로고침 뒤 메모 수 유지')

        print('[3-1] 메모 고치기·지우기(본문에서)')
        page.locator('#chapterList .ch').nth(0).locator('.verse').nth(0).locator('.vtext').click()
        page.wait_for_timeout(500)
        pre = page.input_value('#meText')
        check('첫 절에서 붙드심' in pre, '이미 적은 메모가 채워져 열림')
        check(page.locator('#edActions').is_visible(), '삭제 버튼줄이 보임')
        page.fill('#meText', '첫 절에서 붙드심. (고쳐 씀)')
        page.click('#meSave')
        page.wait_for_timeout(400)
        page.click('#rdMemos')
        page.wait_for_timeout(400)
        first_txt = page.locator('#memoList .memo-item').nth(0).locator('.mi-memo').inner_text()
        check('고쳐 씀' in first_txt, '고친 내용이 모아 보기에 반영')
        page.click('#memoWrap .sheet-head [data-close=\"memo\"]')
        page.wait_for_timeout(300)
        page.locator('#chapterList .ch').nth(0).locator('.verse').nth(2).locator('.vtext').click()
        page.wait_for_timeout(500)
        page.click('#meDelete')
        page.wait_for_timeout(200)
        check(page.locator('#memoEdit').evaluate("e=>e.classList.contains('open')"), '삭제는 한 번 더 확인')
        page.click('#meDelete')
        page.wait_for_timeout(400)
        check(not page.locator('#memoEdit').evaluate("e=>e.classList.contains('open')"), '지우면 쓰기 화면이 닫힘')
        check(page.locator('#chapterList .verse.has-memo').count() == 1, '지운 절의 하이라이트 사라짐')
        check(page.locator('#rdMemoCount').inner_text().strip() == '2', '지운 뒤 2개')
        # 다시 채워 3개로 (뒤 검사 기준 유지)
        page.locator('#chapterList .ch').nth(0).locator('.verse').nth(2).locator('.vmem').click()
        page.wait_for_timeout(400)
        page.fill('#meText', '빛을 말씀하시면 빛이 있다. 말씀의 힘.')
        page.click('#meSave')
        page.wait_for_timeout(300)

        print('[4] 모아 보기·검색·정렬')
        page.click('#rdMemos')
        page.wait_for_timeout(500)
        check(page.locator('#memoWrap').evaluate("e=>e.classList.contains('open')"), '모아 보기 시트 열림')
        n = page.locator('#memoList .memo-item').count()
        check(n == 3, f'모아 보기 3개 ({n})')
        page.wait_for_timeout(500)
        page.screenshot(path=str(SHOTS / 'memo-390-sheet.png'))
        page.fill('#memoSearch', '빛')
        page.wait_for_timeout(250)
        check(page.locator('#memoList .memo-item').count() == 1, '말씀 검색 «빛» → 1개')
        page.fill('#memoSearch', '질서')
        page.wait_for_timeout(250)
        check(page.locator('#memoList .memo-item').count() == 1, '메모 내용 검색 «질서» → 1개')
        page.fill('#memoSearch', '없는말')
        page.wait_for_timeout(250)
        check(page.locator('#memoList .memo-empty').count() == 1, '없는 말은 빈 결과 안내')
        page.fill('#memoSearch', '')
        page.click('#memoSort button[data-s="bible"]')
        page.wait_for_timeout(250)
        first = page.locator('#memoList .memo-item').nth(0).locator('.mi-ref').inner_text()
        check(first == '창세기 1장', f'성경순이면 장 메모가 먼저 ({first})')
        page.screenshot(path=str(SHOTS / 'memo-390-sheet-bible.png'))
        page.click('#memoSort button[data-s="new"]')
        page.wait_for_timeout(200)

        print('[5] JSON·TXT 내보내기')
        with page.expect_download() as dl:
            page.click('#memoJson')
        d = dl.value
        jpath = '/tmp/은혜메모_백업_test.json'
        d.save_as(jpath)
        data = json.load(open(jpath, encoding='utf-8'))
        check(data.get('type') == 'grace-memo-backup', 'JSON 형식 표시')
        check(len(data.get('items', [])) == 3, 'JSON에 3개')
        check(all(k in data['items'][0] for k in ('ref', 'word', 'memo', 'code', 'chap', 'verse')),
              'JSON 항목에 구절·말씀·메모 포함')
        with page.expect_download() as dl2:
            page.click('#memoTxt')
        d2 = dl2.value
        tpath = '/tmp/은혜메모_test.txt'
        d2.save_as(tpath)
        txt = open(tpath, encoding='utf-8-sig').read()
        check('은혜메모' in txt and '창세기 1:1' in txt, 'TXT에 구절이 정리됨')
        check('말씀:' in txt and '메모:' in txt, 'TXT에 말씀·메모 항목')
        check(len([l for l in txt.splitlines() if l.startswith('────')]) == 3, 'TXT에 3개 구분선')

        print('[6] 지우기 → 백업 불러오기 복원')
        item = page.locator('#memoList .memo-item').nth(0)
        ref_before = item.locator('.mi-ref').inner_text()
        item.locator('.mi-btn.del').click()
        page.wait_for_timeout(200)
        check(page.locator('#memoList .memo-item').count() == 3, '한 번 누르면 지워지지 않고 확인 상태')
        item.locator('.mi-btn.del').click()
        page.wait_for_timeout(300)
        check(page.locator('#memoList .memo-item').count() == 2, f'두 번 누르면 삭제 ({ref_before})')
        page.set_input_files('#memoFile', jpath)
        page.wait_for_timeout(700)
        check(page.locator('#memoList .memo-item').count() == 3, '백업 불러오기로 3개 복원')
        check(page.locator('#memoHeadCount').inner_text() == '3', '머리 수 3')
        page.screenshot(path=str(SHOTS / 'memo-390-restored.png'))

        print('[7] 모아 보기에서 본문으로 이동')
        target_ref = page.locator('#memoList .memo-item').nth(1).locator('.mi-ref').inner_text()
        page.locator('#memoList .memo-item').nth(1).locator('.mi-btn.go').click()
        page.wait_for_timeout(900)
        check(target_ref, f'이동 대상 {target_ref}')
        check(not page.locator('#memoWrap').evaluate("e=>e.classList.contains('open')"), '이동하면 시트가 닫힘')
        check(page.locator('#reader').evaluate("e => e.classList.contains('open')"), '본문이 열림')
        flashed = page.locator('.verse.memo-flash').count()
        check(flashed >= 1, f'해당 절로 이동해 잠깐 표시 ({flashed})')
        page.screenshot(path=str(SHOTS / 'memo-390-jump.png'))

        print('[8] 드라이브 백업 안내(로그인 전·후)')
        page.click('#rdMemos')
        page.wait_for_timeout(400)
        page.evaluate("localStorage.setItem('td5.me.v1', JSON.stringify({name:'홍길동', token:'x'}))")
        page.click('#memoWrap .sheet-head [data-close="memo"]')
        page.wait_for_timeout(200)
        page.click('#rdMemos')
        page.wait_for_timeout(400)
        hint_txt = page.locator('#memoDriveHint').inner_text()
        check('홍길동' in hint_txt and '폴더' in hint_txt, '로그인 상태면 백업 폴더를 안내')
        page.evaluate("localStorage.removeItem('td5.me.v1')")
        page.click('#memoWrap .sheet-head [data-close=\"memo\"]')
        page.wait_for_timeout(200)
        page.click('#rdMemos')
        page.wait_for_timeout(400)
        page.click('#memoDrive')
        page.wait_for_timeout(1200)
        check(page.locator('#attendPane').evaluate("e=>e.classList.contains('open')"),
              '로그인 전이면 출석 화면으로 안내(드라이브에 아무것도 올리지 않음)')
        page.click('#atClose')
        page.wait_for_timeout(400)

        print('[9] 다크 모드')
        page.click('#rdSettings')
        page.wait_for_timeout(300)
        page.click('#segTheme button[data-t="dark"]')
        page.wait_for_timeout(300)
        page.click('#settingsWrap .sheet-head [data-close="settings"]')
        page.wait_for_timeout(400)
        page.screenshot(path=str(SHOTS / 'memo-390-dark-reader.png'))
        page.click('#rdMemos')
        page.wait_for_timeout(500)
        page.screenshot(path=str(SHOTS / 'memo-390-dark-sheet.png'))
        check(page.locator('#memoWrap').evaluate("e=>e.classList.contains('open')"), '다크 모드에서도 시트 정상')
        page.click("#memoWrap .sheet-head [data-close=\"memo\"]")
        page.wait_for_timeout(300)
        ctx.close()

        print('[10] 좁은 화면(320×568)·넓은 화면')
        for w, h, tag in ((320, 568, '320'), (360, 740, '360'), (1280, 800, '1280')):
            c = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2,
                                    accept_downloads=True)
            pg = c.new_page()
            pg.on('console', lambda m, t=tag: errors.append(f'console[{t}]: ' + m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e, t=tag: errors.append(f'pageerror[{t}]: ' + str(e)))
            pg.add_init_script('(() => { localStorage.setItem("td5.memos.v1", ' +
                                json.dumps(json.dumps({'v': 1, 'items': SAMPLE}), ensure_ascii=False) + '); })()')
            pg.goto(base + 'index.html', wait_until='load')
            pg.wait_for_timeout(700)
            ov = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            check(ov <= 1, f'{tag}px 홈 가로 넘침 없음 ({ov}px)')
            bar = pg.evaluate("(() => { const t=document.getElementById('topbar'); return t.scrollWidth - t.clientWidth; })()")
            check(bar <= 1, f'{tag}px 상단바 넘침 없음 ({bar}px)')
            brands = pg.evaluate("(() => { const b=document.querySelector('.brand-text b'); const r=b.getBoundingClientRect(); return [r.height, getComputedStyle(b).lineHeight]; })()")
            pg.screenshot(path=str(SHOTS / f'memo-{tag}-home.png'))
            pg.click('#btnMemos')
            pg.wait_for_timeout(500)
            ov2 = pg.evaluate("(() => { const s=document.querySelector('#memoWrap .sheet'); return s.scrollWidth - s.clientWidth; })()")
            check(ov2 <= 1, f'{tag}px 시트 가로 넘침 없음 ({ov2}px)')
            pg.screenshot(path=str(SHOTS / f'memo-{tag}-sheet.png'))
            # 본문 읽기 화면(절 메모 버튼·읽기 상단바)
            pg.click('#memoWrap .sheet-head [data-close="memo"]')
            pg.wait_for_timeout(250)
            pg.evaluate(SEED, FIXTURE)
            pg.click('#btnRead')
            pg.wait_for_timeout(1600)
            ov3 = pg.evaluate("(() => { const r=document.querySelector('.reader-bar'); return r.scrollWidth - r.clientWidth; })()")
            check(ov3 <= 1, f'{tag}px 읽기 상단바 넘침 없음 ({ov3}px)')
            pg.wait_for_timeout(2400)
            pg.screenshot(path=str(SHOTS / f'memo-{tag}-reader.png'))
            c.close()

        browser.close()
    httpd.shutdown()

    print('\n콘솔 오류:', len(errors))
    for e in errors[:20]:
        print('   ', e)
    check(len(errors) == 0, '콘솔 오류 0건')

    print('\n=== 결과:', '전부 통과' if not fails else f'{len(fails)}건 실패', '===')
    for f in fails:
        print('  -', f)
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
