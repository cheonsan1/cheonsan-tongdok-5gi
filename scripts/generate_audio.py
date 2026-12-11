#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""천산 성경통독 — AI 성우 낭독 MP3 생성기 (edge-tts)

로컬과 GitHub Actions에서 같은 방식으로 씁니다.

  python scripts/generate_audio.py --days 1-7 --voices f,m --out audio_out
  python scripts/generate_audio.py --chapters GEN:1-42 --voices f
  python scripts/generate_audio.py --all --voices f --out audio_out --skip-existing
  python scripts/generate_audio.py --days 1-7 --update-manifest

본문: 대한성서공회 개역개정(korbibReadpage.php)을 서버에서 직접 받아 씁니다.
파일 이름: GAE_<책코드>_<장3자리>_<f|m>.mp3   예) GAE_GEN_001_f.mp3
"""
import argparse, asyncio, html, json, os, re, subprocess, sys, time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOICES = {'f': 'ko-KR-SunHiNeural', 'm': 'ko-KR-InJoonNeural'}
BSK = 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=%s&chap=%d&sec=1'
UA = {'User-Agent': 'Mozilla/5.0 (compatible; cheonsan-tongdok-audio/1.0)'}


def get(url, timeout=40):
    req = urllib.request.Request(url, headers=UA)
    return urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8', 'replace')


def clean(frag):
    frag = re.sub(r'<div[^>]*id="D_[^"]*"[^>]*>[\s\S]*?</div>', '', frag)
    frag = re.sub(r'<a[^>]*class="comment"[\s\S]*?</a>', '', frag)
    frag = re.sub(r'<font[^>]*>\s*</font>', '', frag)
    frag = re.sub(r'<[^>]+>', '', frag)
    frag = html.unescape(frag).replace('\u00a0', ' ')
    return re.sub(r'\s+', ' ', frag).strip()


def fetch_chapter(book_bsk, chap):
    h = get(BSK % (book_bsk, chap))
    i = h.find('id="tdBible1"')
    if i < 0:
        raise RuntimeError('본문 영역 없음')
    body = h[i:]
    for cut in ['<div style="width:100%;text-align: center">', 'class="paging"', 'class="rightCont"']:
        j = body.find(cut)
        if j > 0:
            body = body[:j]
    body = re.sub(r'<font[^>]*class="smallTitle"[^>]*>[\s\S]*?</font>', '', body)
    body = re.sub(r'<font[^>]*class="chapNum"[^>]*>[\s\S]*?</font>', '', body)
    parts = re.split(r'<span class="number">(?:\s|&#160;|&nbsp;)*(\d+)(?:\s|&#160;|&nbsp;)*</span>', body)
    verses = []
    for k in range(1, len(parts), 2):
        t = clean(parts[k + 1])
        t = re.sub(r'성경\s*단어\s*검색[\s\S]*$', '', t).strip()
        if int(parts[k]) != len(verses) + 1:
            break
        if t:
            verses.append(t)
    if not verses:
        raise RuntimeError('절을 찾지 못함')
    return verses


async def synth(text, voice, path):
    import edge_tts
    comm = edge_tts.Communicate(text, voice)
    await comm.save(path)


def reencode(src, bitrate):
    tmp = src + '.tmp.mp3'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-ac', '1', '-ar', '24000',
                    '-b:a', bitrate, tmp], check=True)
    os.replace(tmp, src)


def load_plan():
    with open(os.path.join(ROOT, 'data', 'plan.json'), encoding='utf-8') as f:
        return json.load(f)


def chapters_for_days(plan, day_from, day_to):
    out = []
    for d in plan['days']:
        if d['day'] < day_from or d['day'] > day_to:
            continue
        for code, a, b in d['r']:
            for c in range(a, b + 1):
                out.append((code, c))
    return out


def book_map(plan):
    return {b['c']: b for b in plan['books']}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--days', help='통독 일차 범위 (예: 1-7)')
    ap.add_argument('--chapters', help='권:장 범위 (예: GEN:1-42,PSA:1-3)')
    ap.add_argument('--all', action='store_true', help='150일 전체')
    ap.add_argument('--voices', default='f', help='f,m')
    ap.add_argument('--out', default='audio_out')
    ap.add_argument('--bitrate', default='32k', help='재인코딩 비트레이트 (빈 값이면 원본 유지)')
    ap.add_argument('--skip-existing', action='store_true')
    ap.add_argument('--update-manifest', action='store_true')
    ap.add_argument('--base', default='https://github.com/cheonsan1/cheonsan-tongdok-5gi/releases/download/audio-v1/')
    ap.add_argument('--sleep', type=float, default=0.2)
    ap.add_argument('--workers', type=int, default=4)
    args = ap.parse_args()

    plan = load_plan()
    bm = book_map(plan)
    todo = []
    if args.all:
        todo = chapters_for_days(plan, 1, 150)
    elif args.days:
        a, _, b = args.days.partition('-')
        todo = chapters_for_days(plan, int(a), int(b or a))
    elif args.chapters:
        for chunk in args.chapters.split(','):
            spec, _, rng = chunk.partition(':')
            a, _, b = rng.partition('-')
            for c in range(int(a), int(b or a) + 1):
                todo.append((spec.strip().upper(), c))
    else:
        ap.error('--days / --chapters / --all 중 하나가 필요합니다')

    seen, uniq = set(), []
    for c in todo:
        if c not in seen:
            seen.add(c); uniq.append(c)
    todo = uniq
    voices = [v.strip() for v in args.voices.split(',') if v.strip() in VOICES]

    os.makedirs(args.out, exist_ok=True)
    made, failed = [], []
    print(f'대상 {len(todo)}장 × 목소리 {voices} → {args.out}', flush=True)

    # 1) 본문 받기(순차, 빠름)  2) 합성(동시)  3) 재인코딩(스레드)
    texts = {}
    for n, (code, chap) in enumerate(todo, 1):
        try:
            texts[(code, chap)] = '\n'.join(fetch_chapter(bm[code]['bsk'], chap))
        except Exception as e:
            print(f'[{n}/{len(todo)}] {bm[code]["ko"]} {chap}장 본문 실패: {e}', flush=True)
            failed.append((code, chap, 'fetch'))
        time.sleep(args.sleep)

    from concurrent.futures import ThreadPoolExecutor
    jobs = []
    for (code, chap), text in texts.items():
        for v in voices:
            name = f'GAE_{code}_{chap:03d}_{v}.mp3'
            path = os.path.join(args.out, name)
            if args.skip_existing and os.path.exists(path) and os.path.getsize(path) > 2000:
                made.append(f'{code}.{chap}')
                continue
            jobs.append((code, chap, v, name, path, text))
    print(f'합성 {len(jobs)}개 (동시 {args.workers})', flush=True)

    async def run_all():
        sem = asyncio.Semaphore(args.workers)
        done = {'n': 0}
        loop = asyncio.get_event_loop()
        pool = ThreadPoolExecutor(max_workers=2)

        async def one(job):
            code, chap, v, name, path, text = job
            async with sem:
                try:
                    await synth(text, VOICES[v], path)
                    if args.bitrate:
                        await loop.run_in_executor(pool, reencode, path, args.bitrate)
                    done['n'] += 1
                    made.append(f'{code}.{chap}')
                    print(f'[{done["n"]}/{len(jobs)}] {bm[code]["ko"]} {chap}장 {v} → {name} '
                          f'{os.path.getsize(path)//1024}KB', flush=True)
                except Exception as e:
                    print(f'[{code} {chap} {v}] 합성 실패: {e}', flush=True)
                    failed.append((code, chap, f'tts-{v}'))
        await asyncio.gather(*[one(j) for j in jobs])
        pool.shutdown()

    if jobs:
        asyncio.run(run_all())

    with open(os.path.join(args.out, 'generated.json'), 'w', encoding='utf-8') as f:
        json.dump({'chapters': sorted(set(made), key=lambda k: (list(bm).index(k.split('.')[0]), int(k.split('.')[1]))),
                   'voices': voices}, f, ensure_ascii=False, indent=1)

    if args.update_manifest:
        mpath = os.path.join(ROOT, 'audio', 'manifest.json')
        try:
            with open(mpath, encoding='utf-8') as f:
                man = json.load(f)
        except Exception:
            man = {'v': 1, 'version': 'GAE', 'base': args.base, 'chapters': [], 'voices': []}
        man['base'] = args.base
        man['version'] = 'GAE'
        man['chapters'] = sorted(set(man.get('chapters', [])) | set(made),
                                 key=lambda k: (list(bm).index(k.split('.')[0]), int(k.split('.')[1])))
        man['voices'] = sorted(set(man.get('voices', [])) | set(voices))
        os.makedirs(os.path.dirname(mpath), exist_ok=True)
        with open(mpath, 'w', encoding='utf-8') as f:
            json.dump(man, f, ensure_ascii=False, indent=1)
        print('manifest 갱신:', mpath, len(man['chapters']), '장')

    print(f'완료: {len(set(made))}장, 실패 {len(failed)}건')
    if failed:
        print('실패 목록:', failed)
        sys.exit(2)


if __name__ == '__main__':
    main()
