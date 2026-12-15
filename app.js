/* 천산 성경통독 5기 — 읽기·낭독 앱
 * 데이터: data/plan.json (150일 통독표) · 본문: 대한성서공회/Bible Hub(경유 r.jina.ai) · bolls.life
 * 낭독: AI 성우 MP3(GitHub Release) + 기기 음성(Web Speech API) 대체
 */
(function () {
  'use strict';

  /* ─────────────────────────── 설정값 ─────────────────────────── */
  var VERSIONS = [
    { k: 'GAE',    name: '개역개정',        src: 'bskorea', code: 'GAE',     lang: 'ko', short: '개역개정' },
    { k: 'SAENEW', name: '새번역',          src: 'bskorea', code: 'SAENEW',  lang: 'ko', short: '새번역' },
    { k: 'COGNEW', name: '공동번역 개정판', src: 'bskorea', code: 'COGNEW',  lang: 'ko', short: '공동번역' },
    { k: 'HAN',    name: '개역한글',        src: 'bolls',   code: 'KRV',     lang: 'ko', short: '개역한글' },
    { k: 'ESV',    name: 'ESV (영어)',      src: 'biblehub',code: 'esv',     lang: 'en', short: 'ESV' }
  ];
  var VER = {};
  VERSIONS.forEach(function (v) { VER[v.k] = v; });

  var LS_SET = 'td5.settings.v1';
  var LS_DONE = 'td5.done.v1';
  var LS_CACHE_NOTE = 'td5.cachenote.v1';

  var DEFAULTS = {
    startDate: '2027-01-04',
    cohort: '5기',
    version: 'GAE',
    font: 'n',
    theme: 'light',
    voice: 'f',
    speed: 1
  };
  var FONT_PX = { s: '15px', n: '17px', l: '19.5px', xl: '22px' };
  var SPEEDS = [1, 1.2, 0.8, 1.5];

  /* ─────────────────────────── 상태 ─────────────────────────── */
  var S = Object.assign({}, DEFAULTS);
  var PLAN = null;
  var BOOK = {};            // code → book
  var DATES = [];           // 150개 Date
  var DATE_INDEX = {};      // 'YYYY-MM-DD' → day index(0-based)
  var DONE = {};            // day(1-150) → 1
  var selected = 0;         // 0-based
  var todayMode = 'plan';   // plan | before | sunday | after
  var readerOpen = false;
  var currentDay = -1;      // reader에 열린 day index
  var audioManifest = null;
  var memCache = {};        // IndexedDB 실패 시 대체 캐시

  /* ─────────────────── 시트 연결 안전장치(도메인 차단) ───────────────────
   * 이 앱은 천산중앙교회 구글 시트(Apps Script) 주소를 코드에 담고 있다.
   * 다른 교회가 코드를 그대로 복사(Fork)해 <타인>.github.io 등에서 열면, 주소를 바꾸지
   * 않은 한 우리 교회 시트로 출석·필사노트가 기록될 수 있다. 그래서 정해진 주소가 아니면
   * Apps Script 로 요청을 보내지 않고 화면에서 먼저 막는다.
   * ─────────────────────────────────────────────────────────────────── */
  var CHEONSAN_SID = 'AKfycbwMUINHTLOdC1Nhx4dhBLOm8YGnMr4dVRQ4FrE-4geuP2qdZm7Ez5tgbR_fB_WdatglAw';
  var ALLOWED_HOSTS = ['cheonsan1.github.io', 'localhost', '127.0.0.1'];
  var GUARD_MSG = '다른 교회에서 복제하신 경우 천산중앙교회 시트와 섞이지 않도록 본인 교회의 구글 시트(Apps Script) 주소를 먼저 설정해 주세요.';

  var GUARD = (function () {
    function host() { return String((window.location && window.location.hostname) || '').toLowerCase(); }
    function hostAllowed() { return ALLOWED_HOSTS.indexOf(host()) >= 0; }
    function isCheonsan(url) { return String(url || '').indexOf(CHEONSAN_SID) >= 0; }
    /** 주소(url)가 천산중앙교회 시트인데 지금 접속한 곳이 우리 앱 주소가 아니면 true */
    function blocked(url) { return isCheonsan(url) && !hostAllowed(); }
    return { blocked: blocked, hostAllowed: hostAllowed, isCheonsan: isCheonsan, msg: GUARD_MSG };
  })();
  window.TD_GUARD = GUARD;

  /* ─────────────────────────── 작은 도구 ─────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { return n < 10 ? '00' + n : (n < 100 ? '0' + n : '' + n); }
  function iso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseISO(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function md(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function wd(d) { return WD[d.getDay()]; }
  function dateLong(d) { return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + wd(d) + ')'; }
  function todayDate() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k, dflt) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  /* ─────────────────────────── 설정 ─────────────────────────── */
  function loadSettings() {
    var saved = load(LS_SET, {});
    S = Object.assign({}, DEFAULTS, saved || {});
    if (!VER[S.version]) S.version = DEFAULTS.version;
    if (!FONT_PX[S.font]) S.font = 'n';
    if (['light', 'sepia', 'dark'].indexOf(S.theme) < 0) S.theme = 'light';
    if (['f', 'm'].indexOf(S.voice) < 0) S.voice = 'f';
    if (SPEEDS.indexOf(S.speed) < 0) S.speed = 1;
    if (!parseISO(S.startDate)) S.startDate = DEFAULTS.startDate;
  }
  function saveSettings() {
    store(LS_SET, S);
    applyTheme();
    document.documentElement.style.setProperty('--read', FONT_PX[S.font]);
    document.title = '천산 성경통독 ' + (S.cohort || '');
    $('brandCohort').textContent = S.cohort || '';
  }
  function applyTheme() { document.documentElement.setAttribute('data-theme', S.theme); }

  /* ─────────────────────────── 날짜 계산 ─────────────────────────── */
  // 시작일부터 주일(일요일)을 건너뛰며 월~토 6일 × 25주 = 150일
  function buildDates(startISO) {
    var start = parseISO(startISO) || parseISO(DEFAULTS.startDate);
    var out = [], d = new Date(start.getTime());
    var guard = 0;
    while (out.length < 150 && guard++ < 400) {
      if (d.getDay() === 0) { d = addDays(d, 1); continue; }
      out.push(new Date(d.getTime()));
      d = addDays(d, 1);
    }
    DATES = out;
    DATE_INDEX = {};
    out.forEach(function (dt, i) { DATE_INDEX[iso(dt)] = i; });
  }

  function currentDayIndex() {
    var t = todayDate();
    var idx = DATE_INDEX[iso(t)];
    if (idx != null) return { idx: idx, mode: 'plan' };
    if (t < DATES[0]) return { idx: 0, mode: 'before' };
    if (t > DATES[DATES.length - 1]) return { idx: DATES.length - 1, mode: 'after' };
    if (t.getDay() === 0) {
      // 주일: 다음 읽는 날(월요일)을 보여 준다
      var next = DATE_INDEX[iso(addDays(t, 1))];
      if (next != null) return { idx: next, mode: 'sunday' };
    }
    // 그 밖의 빈 날(시작일 이전 등) → 가장 가까운 다음 날
    for (var i = 0; i < DATES.length; i++) if (DATES[i] > t) return { idx: i, mode: 'plan' };
    return { idx: DATES.length - 1, mode: 'after' };
  }

  /* ─────────────────────────── 통독표 렌더 ─────────────────────────── */
  function dayInfo(i) {
    var d = PLAN.days[i];
    var ch = 0;
    d.r.forEach(function (r) { ch += r[2] - r[1] + 1; });
    return { day: d.day, week: d.week, label: d.label, chapters: ch, date: DATES[i] };
  }

  function renderToday() {
    var i = selected;
    var info = dayInfo(i);
    var t = todayMode;
    $('todayDate').textContent = dateLong(info.date);
    $('todayRange').textContent = info.label;
    var meta = [];
    meta.push(info.day + '일차');
    meta.push(info.week + '주차 ' + ['월', '화', '수', '목', '금', '토'][(info.day - 1) % 6] + '요일');
    meta.push(info.chapters + '장');
    if (t === 'before') {
      var dn = Math.ceil((DATES[0] - todayDate()) / 86400000);
      meta.push('개강까지 ' + dn + '일');
    } else if (t === 'after') meta.push('완독');
    else if (t === 'sunday') meta.push('오늘은 주일 — 쉽니다');
    $('todayMeta').textContent = meta.join(' · ');
    var isDone = !!DONE[info.day];
    var b = $('btnMarkRead');
    b.textContent = isDone ? '✓ 읽음 완료' : '읽음 완료';
    b.classList.toggle('is-done', isDone);
    $('btnPrevDay').disabled = i <= 0;
    $('btnNextDay').disabled = i >= PLAN.days.length - 1;
  }

  function renderProgress() {
    var n = Object.keys(DONE).length;
    var pct = Math.round(n / 150 * 1000) / 10;
    $('pcBar').style.width = pct + '%';
    $('pcCount').textContent = n + ' / 150일';
    $('pcFoot').textContent = '읽은 날 ' + n + '일 · ' + pct + '%';
    $('pgBar').style.width = pct + '%';
    $('pgPct').textContent = pct + '%';
    $('pgCount').textContent = n + ' / 150일';
  }

  function renderWeekStrip() {
    var strip = $('weekStrip');
    strip.innerHTML = '';
    var curWeek = PLAN.days[selected].week;
    for (var w = 1; w <= 25; w++) {
      var first = (w - 1) * 6;
      var btn = el('button', 'wk');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(w === curWeek));
      var doneCount = 0;
      for (var k = 0; k < 6; k++) if (DONE[first + k + 1]) doneCount++;
      btn.innerHTML = w + '주<small>' + md(DATES[first]) + (doneCount === 6 ? ' ✓' : '') + '</small>';
      (function (week) {
        btn.addEventListener('click', function () {
          var idx = (week - 1) * 6;
          selected = idx; todayMode = 'plan';
          renderToday(); renderWeekStrip(); renderDayList();
          $('dayList').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      })(w);
      strip.appendChild(btn);
    }
    var sel = strip.querySelector('[aria-selected="true"]');
    if (sel && strip.scrollTo) strip.scrollTo({ left: Math.max(0, sel.offsetLeft - 90), behavior: 'smooth' });
  }

  function renderDayList() {
    var list = $('dayList');
    list.innerHTML = '';
    var start = (PLAN.days[selected].week - 1) * 6;
    for (var i = start; i < start + 6 && i < PLAN.days.length; i++) {
      (function (idx) {
        var info = dayInfo(idx);
        var done = !!DONE[info.day];
        var row = el('button', 'day' + (idx === selected ? ' today-day' : '') + (done ? ' done' : ''));
        var no = el('div', 'day-no');
        no.innerHTML = '<b>' + info.day + '</b><small>' + md(info.date) + '</small>';
        var mid = el('div', 'day-mid');
        var r = el('div', 'day-range', info.label);
        var sub = el('div', 'day-sub', wd(info.date) + '요일 · ' + info.chapters + '장');
        mid.appendChild(r); mid.appendChild(sub);
        var ck = el('div', 'day-check', '✓'); ck.setAttribute('aria-hidden', 'true');
        row.appendChild(no); row.appendChild(mid); row.appendChild(ck);
        row.addEventListener('click', function () { openReader(idx); });
        list.appendChild(row);
      })(i);
    }
  }

  function renderAll() {
    renderToday(); renderProgress(); renderWeekStrip(); renderDayList();
  }

  /* ─────────────────────────── 본문 가져오기 ─────────────────────────── */
  var dbPromise = null;
  function idb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (res, rej) {
      if (!('indexedDB' in window)) return rej(new Error('no idb'));
      var r = indexedDB.open('td5', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('text'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbPromise;
  }
  function cacheGet(key) {
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('text', 'readonly').objectStore('text').get(key);
        tx.onsuccess = function () { res(tx.result || null); };
        tx.onerror = function () { res(null); };
      });
    }).catch(function () { return memCache[key] || null; });
  }
  function cachePut(key, val) {
    memCache[key] = val;
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('text', 'readwrite').objectStore('text').put(val, key);
        tx.onsuccess = function () { res(1); };
        tx.onerror = function () { res(0); };
      });
    }).catch(function () { return 0; });
  }
  function cacheClearAll() {
    memCache = {};
    return idb().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('text', 'readwrite').objectStore('text').clear();
        tx.onsuccess = function () { res(1); };
        tx.onerror = function () { res(0); };
      });
    }).catch(function () { return 0; });
  }

  var lastJina = 0;
  function jina(url, tries) {
    tries = tries || 0;
    var wait = Math.max(0, lastJina + 3200 - Date.now());
    return sleep(wait).then(function () {
      lastJina = Date.now();
      return fetch('https://r.jina.ai/' + url, { headers: { 'X-Return-Format': 'html' } });
    }).then(function (res) {
      if (res.status === 429 && tries < 3) throw { retry: true };
      if (!res.ok) throw new Error('출판사 사이트 응답 ' + res.status);
      return res.text();
    }).catch(function (e) {
      if (e && e.retry && tries < 3) return sleep(5000 * (tries + 1)).then(function () { return jina(url, tries + 1); });
      throw e;
    });
  }

  function decode(h) {
    var d = document.createElement('textarea');
    d.innerHTML = h;
    return d.value;
  }
  function cleanText(h) {
    var s = String(h || '');
    // 각주: id='D_...' (작은따옴표) · id=D_... (따옴표 없음) 까지 제거
    s = s.replace(/<div[^>]*id\s*=\s*["']?D_[^\s"'>]*["']?[^>]*>[\s\S]*?<\/div>/gi, '');
    // 각주 링크: class="comment" · class='comment' · class=comment
    s = s.replace(/<a[^>]*class\s*=\s*["']?comment["']?[^>]*>[\s\S]*?<\/a>/gi, '');
    s = s.replace(/<font[^>]*>\s*<\/font>/g, '');
    s = s.replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' ');
    s = s.replace(/<[^>]+>/g, '');
    s = decode(s).replace(/\u00a0/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  function parseBskorea(html) {
    var i = html.indexOf('id="tdBible1"');
    if (i < 0) throw new Error('본문 영역을 찾지 못했습니다');
    var body = html.slice(i);
    ['<div style="width:100%;text-align: center">', 'class="paging"', 'class="rightCont"'].forEach(function (cut) {
      var j = body.indexOf(cut);
      if (j > 0) body = body.slice(0, j);
    });
    body = body.replace(/<font[^>]*class="smallTitle"[^>]*>[\s\S]*?<\/font>/g, '');
    body = body.replace(/<font[^>]*class="chapNum"[^>]*>[\s\S]*?<\/font>/g, '');
    var re = /<span class="number">(?:[\s]|&#160;|&nbsp;)*(\d+)(?:[\s]|&#160;|&nbsp;)*<\/span>/g;
    var marks = [], m;
    while ((m = re.exec(body))) marks.push({ v: +m[1], at: m.index, end: re.lastIndex });
    var out = [];
    for (var k = 0; k < marks.length; k++) {
      var stop = k + 1 < marks.length ? marks[k + 1].at : body.length;
      var t = cleanText(body.slice(marks[k].end, stop));
      t = t.replace(/성경\s*단어\s*검색[\s\S]*$/, '').trim();
      if (marks[k].v !== out.length + 1) break;   // 번호가 순서대로일 때만 채택
      out.push({ v: marks[k].v, t: t });
    }
    if (!out.length) throw new Error('절을 하나도 찾지 못했습니다');
    return out;
  }

  function parseBibleHub(html) {
    var cut = html.indexOf('<a name="footnotes">');
    if (cut > 0) html = html.slice(0, cut);
    html = html.replace(/<span class="footnote">[\s\S]*?<\/span>/g, '');
    html = html.replace(/<p class="heading">[\s\S]*?<\/p>/g, '');
    var re = /<span class="reftext">[\s\S]*?<b>\s*(\d+)\s*<\/b>[\s\S]*?<\/span>/g;
    var marks = [], m;
    while ((m = re.exec(html))) marks.push({ v: +m[1], at: m.index, end: re.lastIndex });
    var out = [];
    for (var k = 0; k < marks.length; k++) {
      var stop = k + 1 < marks.length ? marks[k + 1].at : html.length;
      var t = cleanText(html.slice(marks[k].end, stop));
      if (marks[k].v !== out.length + 1) break;
      if (t) out.push({ v: marks[k].v, t: t });
    }
    if (!out.length) throw new Error('본문 영역을 찾지 못했습니다');
    return out;
  }

  function bollsUrl(code, chap) { return 'https://bolls.life/get-text/' + VER.HAN.code + '/' + BOOK[code].nr + '/' + chap + '/'; }

  function fetchText(verKey, code, chap) {
    var v = VER[verKey], book = BOOK[code];
    if (!v || !book) return Promise.reject(new Error('알 수 없는 역본/책'));
    if (v.src === 'bolls') {
      return fetch(bollsUrl(code, chap)).then(function (r) {
        if (!r.ok) throw new Error('성경 API 응답 ' + r.status);
        return r.json();
      }).then(function (arr) {
        if (!arr || !arr.length) throw new Error('본문이 비어 있습니다');
        return arr.map(function (x) { return { v: x.verse, t: String(x.text || '').replace(/\s+/g, ' ').trim() }; });
      });
    }
    var url;
    if (v.src === 'bskorea') {
      url = 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=' + v.code + '&book=' + book.bsk + '&chap=' + chap + '&sec=1';
    } else {
      url = 'https://biblehub.com/' + v.code + '/' + book.hub + '/' + chap + '.htm';
    }
    return jina(url).then(function (html) {
      return v.src === 'bskorea' ? parseBskorea(html) : parseBibleHub(html);
    });
  }

  function getChapter(verKey, code, chap, force) {
    var key = verKey + '|' + code + '|' + chap;
    var pre = force ? Promise.resolve(null) : cacheGet(key);
    return pre.then(function (hit) {
      if (hit && hit.verses && hit.verses.length) return hit.verses;
      return fetchText(verKey, code, chap).then(function (verses) {
        cachePut(key, { verses: verses, ts: Date.now(), ver: verKey });
        return verses;
      });
    });
  }

  /* ─────────────────────────── 읽기 화면 ─────────────────────────── */
  function chaptersOf(dayIdx) {
    var out = [];
    PLAN.days[dayIdx].r.forEach(function (r) {
      for (var c = r[1]; c <= r[2]; c++) out.push({ code: r[0], chap: c });
    });
    return out;
  }
  function chLabel(code, chap) { return BOOK[code].ko + ' ' + chap + '장'; }

  function openReader(idx) {
    selected = idx;
    todayMode = todayMode === 'before' || todayMode === 'after' || todayMode === 'sunday' ? todayMode : 'plan';
    var info = dayInfo(idx);
    $('rdDay').textContent = info.day + '일차 · ' + info.week + '주차 · ' + dateLong(info.date);
    $('rdRange').textContent = info.label;
    $('reader').classList.add('open');
    $('reader').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    readerOpen = true;
    currentDay = idx;
    renderReader();
    renderToday(); renderWeekStrip(); renderDayList();
    AUDIO.setQueue(chaptersOf(idx));
    $('readerScroll').scrollTop = 0;
  }
  function closeReader() {
    $('reader').classList.remove('open');
    $('reader').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    readerOpen = false;
    renderAll();
  }

  var loadToken = 0;
  function renderReader() {
    var list = $('chapterList');
    list.innerHTML = '';
    clearVerseHighlight();
    var token = ++loadToken;
    var chs = chaptersOf(currentDay);
    var verKey = S.version;
    chs.forEach(function (c, i) {
      var sec = el('section', 'ch');
      sec.dataset.code = c.code; sec.dataset.chap = c.chap;
      var head = el('div', 'ch-head');
      var title = el('div', 'ch-title', chLabel(c.code, c.chap));
      var play = el('button', 'ch-play', '▶ 듣기');
      play.addEventListener('click', function () {
        AUDIO.playAt(i);
        if (!readerOpen) openReader(selected);
      });
      var memoBtn = el('button', 'ch-memo', '📝');
      memoBtn.type = 'button';
      memoBtn.title = '이 장 전체 은혜메모';
      memoBtn.setAttribute('aria-label', chLabel(c.code, c.chap) + ' 전체 은혜메모');
      if (findMemo(c.code, c.chap, 0)) memoBtn.classList.add('has');
      memoBtn.addEventListener('click', function () {
        openMemoEditor(c.code, c.chap, 0, '');
      });
      head.appendChild(title); head.appendChild(memoBtn); head.appendChild(play);
      var body = el('div', 'ch-body');
      body.innerHTML = '<div class="ch-loading"><span class="spinner"></span>본문을 불러오는 중…</div>';
      sec.appendChild(head); sec.appendChild(body);
      list.appendChild(sec);
      loadOne(sec, body, verKey, c.code, c.chap, token);
    });
  }

  function loadOne(sec, body, verKey, code, chap, token, force) {
    body.innerHTML = '<div class="ch-loading"><span class="spinner"></span>본문을 불러오는 중…</div>';
    return getChapter(verKey, code, chap, force).then(function (verses) {
      if (token !== loadToken) return;
      renderVerses(body, verses, code, chap);
    }).catch(function (e) {
      if (token !== loadToken) return;
      var box = el('div', 'ch-error');
      box.innerHTML = '<b>본문을 불러오지 못했습니다</b>' + (e && e.message ? e.message : '') +
        '<br><button>다시 시도</button>';
      box.querySelector('button').addEventListener('click', function () {
        loadOne(sec, body, verKey, code, chap, token, true);
      });
      body.innerHTML = '';
      body.appendChild(box);
    });
  }

  function renderVerses(body, verses, code, chap) {
    body.innerHTML = '';
    verses.forEach(function (v, i) {
      var p = el('p', 'verse');
      p.dataset.vidx = String(i);
      p.dataset.v = String(v.v);
      var n = el('span', 'vnum', String(v.v));
      var t = el('span', 'vtext', v.t);
      // 절 옆 작은 메모 버튼
      var mb = el('button', 'vmem', '✎');
      mb.type = 'button';
      mb.setAttribute('aria-label', v.v + '절 은혜메모');
      mb.title = '은혜메모';
      mb.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openMemoEditor(code, chap, v.v, v.t);
      });
      // 메모 버튼은 절 본문 끝에 인라인으로 붙여 줄 폭을 잡아먹지 않게 한다
      t.appendChild(mb);
      p.appendChild(n); p.appendChild(t);
      if (findMemo(code, chap, v.v)) p.classList.add('has-memo');
      // 절을 눌러도 적을 수 있다(글을 선택하는 중이면 건드리지 않는다)
      p.addEventListener('click', function () {
        var sel = '';
        try { sel = window.getSelection ? String(window.getSelection()) : ''; } catch (e) {}
        if (sel) return;
        openMemoEditor(code, chap, v.v, v.t);
      });
      body.appendChild(p);
    });
    // 모아 보기에서 눌러 온 자리로 이동
    if (MEMO_JUMP && MEMO_JUMP.code === code && MEMO_JUMP.chap === chap) {
      var j = MEMO_JUMP; MEMO_JUMP = null;
      var tgt = j.verse
        ? body.querySelector('.verse[data-v="' + j.verse + '"]')
        : (body.parentNode.querySelector('.ch-head') || body.parentNode);
      if (tgt) setTimeout(function () { flashVerse(tgt); }, 90);
    }
  }

  /* ── 지금 읽는 절 표시 ─────────────────── */
  var lastUserScroll = 0;
  function verseNodes(code, chap) {
    return document.querySelectorAll('.ch[data-code="' + code + '"][data-chap="' + chap + '"] .verse');
  }
  function clearVerseHighlight() {
    var els = document.querySelectorAll('.verse.reading-now');
    for (var i = 0; i < els.length; i++) els[i].classList.remove('reading-now');
  }
  function highlightVerse(code, chap, i) {
    var els = verseNodes(code, chap);
    if (!els.length || !els[i]) return;
    if (els[i].classList.contains('reading-now')) return;
    clearVerseHighlight();
    els[i].classList.add('reading-now');
    // 사용자가 방금 직접 스크롤했으면 4초 동안은 따라가지 않는다
    if (readerOpen && Date.now() - lastUserScroll > 4000) {
      try { els[i].scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      catch (e) { els[i].scrollIntoView(); }
    }
  }

  /* ─────────────────────────── 오디오 ─────────────────────────── */
  var AUDIO = (function () {
    // iOS 사파리는 new Audio()만으로는 재생이 막히는 경우가 있어, DOM에 붙인 <audio> 요소를 쓴다
    var audio = document.getElementById('tdAudio');
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'tdAudio';
      audio.className = 'sr-audio';
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      document.body.appendChild(audio);
    }
    audio.preload = 'auto';
    audio.muted = false;
    audio.volume = 1;
    var queue = [], idx = -1, mode = 'mp3', playing = false, loaded = false;
    var speech = window.speechSynthesis || null;
    var utter = null;
    var speakList = null;              // 기기 음성: 1절씩 읽기 상태
    var timing = null, timingKey = '', timingIdx = -1;   // MP3: 절별 예상 시간

    function manifestHas(code, chap) {
      if (!audioManifest) return false;
      var key = code + '.' + chap;
      return (audioManifest.chapters || []).indexOf(key) >= 0 &&
        (!audioManifest.version || audioManifest.version === S.version);
    }
    function audioBase(code, chap) {
      if (!audioManifest) return '';
      var key = code + '.' + chap;
      // bases[장키] 가 있으면 그 저장소를, 없으면 공통 base 를 쓴다 (저장소를 나눠 담을 때)
      var b = audioManifest.bases && audioManifest.bases[key];
      return b || audioManifest.base || '';
    }
    function mp3Url(code, chap) {
      var b = audioBase(code, chap);
      if (!b) return '';
      return b + 'GAE_' + code + '_' + pad3(chap) + '_' + S.voice + '.mp3';
    }
    function label(i) {
      if (i < 0 || i >= queue.length) return '재생할 장 선택';
      return chLabel(queue[i].code, queue[i].chap);
    }
    function setSub(extra) {
      var txt = [];
      if (idx >= 0 && queue.length) {
        txt.push('AI 성우 · ' + (S.voice === 'f' ? '여성' : '남성'));
        if (mode === 'speech') txt[0] = '기기 음성(대체)';
        txt.push((idx + 1) + '/' + queue.length);
        txt.push(queue[idx].code);
      } else txt.push('본문에서 ▶를 눌러 주세요');
      if (extra) txt.push(extra);
      $('plSub').textContent = txt.join(' · ');
    }
    function updateUI() {
      $('plPlay').textContent = playing ? '❚❚' : '▶';
      $('plTitle').textContent = label(idx);
      setSub();
      $('plSpeed').textContent = S.speed.toFixed(1) + 'x';
      $('plVoice').textContent = S.voice === 'f' ? '여성' : '남성';
      $('plVoice').classList.toggle('warn', idx >= 0 && mode === 'speech');
      document.querySelectorAll('.ch-play').forEach(function (b, i) {
        b.classList.toggle('active', i === idx && playing);
        b.textContent = (i === idx && playing) ? '❚❚ 멈춤' : '▶ 듣기';
      });
      $('plSeek').disabled = !(mode === 'mp3' && loaded);
    }

    function stop() {
      playing = false;
      try { audio.pause(); } catch (e) {}
      if (speech) { try { speech.cancel(); } catch (e) {} }
      utter = null;
      speakList = null;
      timingIdx = -1;
      clearVerseHighlight();
      updateUI();
    }
    function setQueue(list) {
      var wasPlaying = playing;
      stop();
      queue = list || [];
      idx = -1; loaded = false;
      timing = null; timingKey = ''; timingIdx = -1;
      $('plSeekBar').style.width = '0%';
      $('plSeek').value = 0;
      updateUI();
      if (wasPlaying) { /* 새 날짜로 옮겨졌으면 멈춘다 */ }
    }
    function nextIndex(dir) {
      if (!queue.length) return -1;
      if (idx < 0) return dir > 0 ? 0 : queue.length - 1;
      return idx + dir;
    }
    // MP3 한 장 안에서 지금 읽는 절을 찾기 위한 예상 시간표
    // 제목 낭독(~2.5초) + 절마다 글자 수 + 절 사이 쉼(0.65초)의 비중을 재생 길이에 맞춰 편다
    function verseWeight(t) { return Math.max(12, String(t || '').length) * 0.2 + 0.65; }
    function buildTiming() {
      if (!loaded || idx < 0 || !audio.duration) return;
      var c = queue[idx];
      if (!c) return;
      var key = S.version + '|' + c.code + '|' + c.chap;
      if (timing && timingKey === key) return;
      var els = verseNodes(c.code, c.chap);
      if (!els.length) return;
      var ws = [], total = 2.5;
      for (var i = 0; i < els.length; i++) ws.push(verseWeight(els[i].textContent));
      ws.forEach(function (w) { total += w; });
      var scale = audio.duration / total, t = 2.5 * scale, marks = [];
      ws.forEach(function (w) { var s = t; t += w * scale; marks.push({ s: s, e: t }); });
      timing = { code: c.code, chap: c.chap, marks: marks };
      timingKey = key;
      timingIdx = -1;
    }
    function trackVerse(t) {
      if (!timing || !readerOpen) return;
      var marks = timing.marks;
      if (!marks.length) return;
      var i = -1;
      for (var k = 0; k < marks.length; k++) { if (t < marks[k].e) { i = k; break; } }
      if (i < 0) i = marks.length - 1;
      if (i === timingIdx) return;
      timingIdx = i;
      highlightVerse(timing.code, timing.chap, i);
    }

    function playAt(i) {
      if (i < 0 || i >= queue.length) { stop(); return; }
      stop();
      idx = i;
      var c = queue[i];
      if (manifestHas(c.code, c.chap)) {
        mode = 'mp3';
        loaded = false;
        timing = null; timingKey = ''; timingIdx = -1;
        audio.src = mp3Url(c.code, c.chap);
        try { audio.load(); } catch (e) {}
        audio.playbackRate = S.speed;
        playing = true;
        updateUI();
        var p = audio.play();
        if (p && p.then) {
          p.then(function () {
            // iOS는 play() 직후 배속·음량이 초기화되는 경우가 있다
            audio.muted = false;
            audio.volume = 1;
            audio.playbackRate = S.speed;
          }).catch(function (err) { onPlayBlocked(i, err); });
        }
      } else {
        fallbackSpeech(i, '');
      }
    }
    function onPlayBlocked(i, err) {
      var name = (err && err.name) || '';
      toast(name === 'NotAllowedError'
        ? '소리가 막혀 있습니다. 아이폰은 옆면 무음 스위치를 확인하시고, 카카오톡 안이면 사파리·크롬으로 열어 주세요.'
        : '음원을 재생하지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
      fallbackSpeech(i, '음원 재생 실패');
    }
    function fallbackSpeech(qi, why) {
      mode = 'speech';
      playing = true;
      updateUI();
      var c = queue[qi];
      setSub(why ? why + ' → 기기 음성' : '기기 음성 대체');
      getChapter(S.version, c.code, c.chap).then(function (verses) {
        if (!speech) { toast('이 기기에서는 음성 재생을 지원하지 않습니다.'); stop(); return; }
        if (!playing || idx !== qi) return;
        speech.cancel();
        speakList = { verses: verses, i: 0, code: c.code, chap: c.chap, qi: qi };
        speakNext();
      }).catch(function () {
        stop();
        toast('본문을 불러오지 못해 낭독을 시작할 수 없습니다.');
      });
    }
    // iOS 사파리는 긴 문장을 한 번에 읽히면 15초쯤 뒤 끊긴다. 절 하나씩 끊어 읽는다.
    function speakNext() {
      if (!playing || !speakList || !speech) return;
      var L = speakList;
      if (L.i >= L.verses.length) { speakList = null; advance(); return; }
      var v = L.verses[L.i];
      highlightVerse(L.code, L.chap, L.i);
      var u = new SpeechSynthesisUtterance(v.t);
      u.lang = 'ko-KR';
      u.rate = S.speed;
      var voices = speech.getVoices() || [];
      var ko = voices.filter(function (x) { return /^ko/i.test(x.lang); });
      var pick = ko.filter(function (x) { return /female|yuna|sora|heami|google/i.test(x.name); })[0] || ko[0];
      if (pick) u.voice = pick;
      u.onend = function () { if (!playing) return; L.i++; speakNext(); };
      u.onerror = function () { if (playing) { stop(); toast('음성 재생이 중단되었습니다.'); } };
      utter = u;
      speech.speak(u);
    }
    // iOS: 첫 사용자 터치 안에서 빈 발화를 한 번 걸어 두어야 이후 자동 낭독이 소리 난다
    function unlockSpeech() {
      if (!speech || speakList) return;
      try { speech.speak(new SpeechSynthesisUtterance(' ')); } catch (e) {}
    }
    function advance() {
      var n = nextIndex(1);
      if (n >= 0 && n < queue.length) playAt(n);
      else { stop(); toast('오늘 분량 낭독을 마쳤습니다.'); }
    }
    function toPrev() {
      if (idx > 0) playAt(idx - 1);
      else if (idx === 0) playAt(0);
      else toast('첫 장입니다.');
    }
    function toNext() {
      var n = nextIndex(1);
      if (n >= 0 && n < queue.length) playAt(n);
      else toast('마지막 장입니다.');
    }
    function toggle() {
      if (playing) { if (mode === 'mp3') audio.pause(); else if (speech) speech.pause(); playing = false; updateUI(); return; }
      if (idx < 0) { if (queue.length) playAt(0); else toast('먼저 본문을 열어 주세요.'); return; }
      if (mode === 'mp3' && audio.src) {
        if (audio.ended) { audio.currentTime = 0; }
        playing = true; updateUI();
        var p = audio.play();
        if (p && p.then) {
          p.then(function () {
            audio.muted = false; audio.volume = 1;
            audio.playbackRate = S.speed;
          }).catch(function (err) { onPlayBlocked(idx, err); });
        }
      } else if (mode === 'speech' && speech) {
        if (speech.paused) { speech.resume(); playing = true; updateUI(); }
        else playAt(idx);
      } else playAt(idx);
    }
    audio.addEventListener('loadedmetadata', function () {
      loaded = true;
      audio.playbackRate = S.speed;
      buildTiming();
      updateUI();
    });
    audio.addEventListener('timeupdate', function () {
      if (!audio.duration) return;
      var pct = audio.currentTime / audio.duration;
      $('plSeekBar').style.width = (pct * 100) + '%';
      if (!seeking) $('plSeek').value = Math.round(pct * 1000);
      if (mode === 'mp3') trackVerse(audio.currentTime);
    });
    audio.addEventListener('ended', function () { if (playing) advance(); });
    audio.addEventListener('error', function () {
      if (playing && mode === 'mp3' && idx >= 0) fallbackSpeech(idx, '음원 없음');
    });
    audio.addEventListener('pause', function () {
      if (playing && mode === 'mp3' && !audio.ended && audio.currentTime > 0 && !audio.seeking) {
        // 사용자가 멈춘 경우
      }
    });
    var seeking = false;
    $('plSeek').addEventListener('input', function () {
      if (mode !== 'mp3' || !audio.duration) return;
      seeking = true;
      audio.currentTime = (this.value / 1000) * audio.duration;
    });
    $('plSeek').addEventListener('change', function () { seeking = false; });
    $('plPlay').addEventListener('click', toggle);
    $('plPrev').addEventListener('click', toPrev);
    $('plNext').addEventListener('click', toNext);
    $('plSpeed').addEventListener('click', function () {
      var i = (SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length;
      S.speed = SPEEDS[i]; saveSettings();
      audio.playbackRate = S.speed;
      if (mode === 'speech' && playing) { var was = idx; playAt(was); }
      updateUI();
      toast('배속 ' + S.speed.toFixed(1) + 'x');
    });
    $('plVoice').addEventListener('click', function () {
      if (idx >= 0 && mode === 'speech' && !manifestHas(queue[idx].code, queue[idx].chap)) {
        toast('이 장은 기기 음성으로 재생 중입니다. (AI 성우는 1주차부터 준비)');
        return;
      }
      S.voice = S.voice === 'f' ? 'm' : 'f'; saveSettings();
      if (playing && idx >= 0) { var i = idx; playAt(i); }
      updateUI();
      toast(S.voice === 'f' ? '여성 목소리' : '남성 목소리');
    });
    if (speech && speech.addEventListener) speech.addEventListener('voiceschanged', function () {});
    // 첫 터치에서 음성 잠금 해제(iOS)
    if (speech) {
      ['touchend', 'click'].forEach(function (ev) {
        document.addEventListener(ev, unlockSpeech, { once: true, capture: true, passive: true });
      });
    }
    return { setQueue: setQueue, playAt: playAt, toggle: toggle, stop: stop, updateUI: updateUI, next: toNext, prev: toPrev };
  })();

  function loadAudioManifest() {
    return fetch('audio/manifest.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { audioManifest = j && j.chapters ? j : null; })
      .catch(function () { audioManifest = null; });
  }

  /* ─────────────────────────── 시트·설정 연결 ─────────────────────────── */
  function openSheet(id) { $(id).classList.add('open'); }
  function closeSheet(id) { $(id).classList.remove('open'); }

  function fillVersionSelects() {
    ['rdVersion', 'selVersion'].forEach(function (id) {
      var s = $(id);
      s.innerHTML = '';
      VERSIONS.forEach(function (v) {
        var o = el('option', null, v.name);
        o.value = v.k;
        s.appendChild(o);
      });
      s.value = S.version;
    });
  }

  function syncSettingUI() {
    $('inpStart').value = S.startDate;
    $('inpCohort').value = S.cohort;
    $('selVersion').value = S.version;
    $('rdVersion').value = S.version;
    ['segFont', 'rdFont'].forEach(function (id) {
      document.querySelectorAll('#' + id + ' button').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.dataset.f === S.font));
      });
    });
    document.querySelectorAll('#segTheme button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.t === S.theme));
    });
    document.querySelectorAll('#segVoice button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.v === S.voice));
    });
    $('settingsInfo').textContent =
      '1일차 ' + S.startDate + ' · 150일째 ' + (DATES[149] ? iso(DATES[149]) : '') +
      ' · 지원 역본 ' + VERSIONS.length + '종';
  }

  function applyVersion(v) {
    S.version = v; saveSettings();
    fillVersionSelects();
    if (readerOpen) renderReader();
    AUDIO.updateUI();
    toast('역본: ' + VER[v].name);
  }

  function applyStartDate(v) {
    var d = parseISO(v);
    if (!d) {
      toast('날짜 형식이 올바르지 않습니다.');
      $('inpStart').value = S.startDate;
      return;
    }
    S.startDate = v; saveSettings();
    buildDates(S.startDate);
    if (S.startDate && d.getDay() !== 1) {
      /* 시작일이 월요일이 아니어도 일요일은 자동으로 건너뜁니다 */
    }
    var t = currentDayIndex();
    selected = t.idx; todayMode = t.mode;
    renderAll();
    syncSettingUI();
    if (readerOpen) { renderReader(); AUDIO.setQueue(chaptersOf(selected)); }
    toast('시작일 ' + dateLong(DATES[0]) + ' — 150일째 ' + dateLong(DATES[149]));
  }

  function renderProgressGrid() {
    var g = $('progGrid');
    g.innerHTML = '';
    PLAN.days.forEach(function (d, i) {
      var c = el('button', 'pg-cell' + (DONE[d.day] ? ' done' : '') + (i === selected ? ' cur' : ''), String(d.day));
      c.title = d.label;
      c.addEventListener('click', function () {
        closeSheet('progressWrap');
        selected = i; todayMode = 'plan';
        renderAll();
        openReader(i);
      });
      g.appendChild(c);
    });
  }

  function markDone(dayNo, on) {
    if (on) DONE[dayNo] = 1; else delete DONE[dayNo];
    store(LS_DONE, DONE);
    renderToday(); renderProgress(); renderWeekStrip(); renderDayList();
    if ($('progressWrap').classList.contains('open')) renderProgressGrid();
  }

  /* ─────────────────────────── 이벤트 연결 ─────────────────────────── */
  function bind() {
    $('btnRead').addEventListener('click', function () { openReader(selected); });
    $('btnMarkRead').addEventListener('click', function () {
      var d = PLAN.days[selected].day;
      var on = !DONE[d];
      markDone(d, on);
      toast(on ? d + '일차 읽음 완료 ✓' : d + '일차 완료를 해제했습니다');
    });
    $('btnPrevDay').addEventListener('click', function () {
      if (selected > 0) { selected--; todayMode = 'plan'; renderAll(); }
    });
    $('btnNextDay').addEventListener('click', function () {
      if (selected < PLAN.days.length - 1) { selected++; todayMode = 'plan'; renderAll(); }
    });
    $('btnJumpToday').addEventListener('click', function () {
      var t = currentDayIndex();
      selected = t.idx; todayMode = t.mode;
      renderAll(); toast('오늘(' + iso(todayDate()) + ')로 이동');
    });
    ['touchstart', 'touchmove', 'wheel', 'mousedown'].forEach(function (ev) {
      $('readerScroll').addEventListener(ev, function () { lastUserScroll = Date.now(); }, { passive: true });
    });
    $('rdClose').addEventListener('click', closeReader);
    $('rdMarkDone').addEventListener('click', function () {
      var d = PLAN.days[currentDay].day;
      markDone(d, true);
      toast(d + '일차 읽음 완료 ✓');
    });
    $('rdSettings').addEventListener('click', function () { openSheet('settingsWrap'); });

    $('btnSettings').addEventListener('click', function () { syncSettingUI(); openSheet('settingsWrap'); });
    $('btnProgress').addEventListener('click', function () { renderProgressGrid(); openSheet('progressWrap'); });
    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeSheet(b.dataset.close + 'Wrap'); });
    });

    $('inpStart').addEventListener('change', function () { applyStartDate(this.value); });
    $('inpCohort').addEventListener('input', function () {
      S.cohort = this.value.trim().slice(0, 8); saveSettings(); syncSettingUI();
    });
    $('selVersion').addEventListener('change', function () { applyVersion(this.value); });
    $('rdVersion').addEventListener('change', function () { applyVersion(this.value); });

    ['segFont', 'rdFont'].forEach(function (id) {
      document.querySelectorAll('#' + id + ' button').forEach(function (b) {
        b.addEventListener('click', function () {
          S.font = b.dataset.f; saveSettings(); syncSettingUI();
        });
      });
    });
    document.querySelectorAll('#segTheme button').forEach(function (b) {
      b.addEventListener('click', function () { S.theme = b.dataset.t; saveSettings(); syncSettingUI(); });
    });
    document.querySelectorAll('#segVoice button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.voice = b.dataset.v; saveSettings(); syncSettingUI(); AUDIO.updateUI();
      });
    });
    $('btnResetStart').addEventListener('click', function () {
      S.startDate = DEFAULTS.startDate; S.cohort = DEFAULTS.cohort;
      saveSettings(); buildDates(S.startDate);
      var t = currentDayIndex(); selected = t.idx; todayMode = t.mode;
      renderAll(); syncSettingUI();
      toast('시작일을 ' + DEFAULTS.startDate + '(' + DEFAULTS.cohort + ')로 되돌렸습니다');
    });
    $('btnClearCache').addEventListener('click', function () {
      cacheClearAll().then(function () {
        toast('저장된 본문을 지웠습니다.');
        if (readerOpen) renderReader();
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('memoEdit').classList.contains('open')) { closeMemoEditor(); return; }
      if ($('memoWrap').classList.contains('open')) { closeSheet('memoWrap'); return; }
      if ($('installWrap').classList.contains('open')) { closeSheet('installWrap'); return; }
      if ($('settingsWrap').classList.contains('open')) { closeSheet('settingsWrap'); return; }
      if ($('progressWrap').classList.contains('open')) { closeSheet('progressWrap'); return; }
      if (readerOpen) closeReader();
    });
  }

  /* ─────────────────────── 홈 화면 설치 안내 ─────────────────────── */
  function isStandalone() {
    try { if (window.matchMedia('(display-mode: standalone)').matches) return true; } catch (e) {}
    return window.navigator.standalone === true;
  }

  // 인앱 브라우저(카카오톡 등)에서는 브라우저의 설치 창이 열리지 않는다
  function installKind() {
    var ua = navigator.userAgent || '';
    var ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
    var app = '';
    if (/KAKAOTALK/i.test(ua)) app = '카카오톡';
    else if (/NAVER\(inapp|NAVER\s*Inapp|inapp;\s*search/i.test(ua)) app = '네이버 앱';
    else if (/Instagram/i.test(ua)) app = '인스타그램';
    else if (/FBAN|FBAV|FB_IAB/i.test(ua)) app = '페이스북 앱';
    else if (/DaumApps|Daum\(/i.test(ua)) app = '다음 앱';
    return { ios: ios, android: /Android/i.test(ua), app: app };
  }

  function installGuide(kind) {
    function step(n, html) { return '<li><span class="n">' + n + '</span><span>' + html + '</span></li>'; }

    if (kind.app) {
      return {
        title: kind.app + '에서는 바로 설치가 안 돼요',
        html: '<p class="ins-lead">' + kind.app + ' 안에서 열면 앱 설치 창이 나오지 않습니다.<br>아래 순서대로 하면 바로 설치할 수 있습니다.</p>'
          + '<ol class="ins-steps">'
          + step(1, '지금 화면 오른쪽 아래 <b>⋮</b> (또는 오른쪽 위 <b>⋯</b>)를 누릅니다.')
          + step(2, '<span class="ins-key">다른 브라우저로 열기</span>를 고릅니다.')
          + step(3, '열린 브라우저에서 오른쪽 위 <span class="ins-key">앱 설치</span>를 다시 누릅니다.')
          + '</ol>'
          + '<p class="ins-note">‘다른 브라우저로 열기’가 없으면 아래 <b>현재 주소 복사</b>를 누른 뒤 '
          + (kind.ios ? '사파리' : '크롬·삼성 인터넷') + ' 주소창에 붙여 넣어 주세요.</p>'
      };
    }

    if (kind.ios) {
      return {
        title: '아이폰·아이패드에 앱으로 설치',
        html: '<p class="ins-lead">아이폰은 설치 버튼 한 번으로 끝나지 않아요.<br>공유 메뉴에서 세 단계면 홈 화면에 아이콘이 생깁니다.</p>'
          + '<ol class="ins-steps">'
          + step(1, '아래(사파리) 또는 위(크롬)의 <b>공유</b> 버튼 <span class="ins-key">□↑</span>을 누릅니다.')
          + step(2, '메뉴를 내려 <b>홈 화면에 추가</b>를 누릅니다.')
          + step(3, '오른쪽 위 <b>추가</b>를 누릅니다.')
          + '</ol>'
          + '<p class="ins-note">설치하면 주소 없이 홈 화면의 성경통독 아이콘으로 열립니다.</p>'
      };
    }

    if (kind.android) {
      return {
        title: '휴대폰 홈 화면에 앱으로 설치',
        html: '<p class="ins-lead">브라우저 메뉴에서 두 번만 누르면 홈 화면에 설치됩니다.</p>'
          + '<ol class="ins-steps">'
          + step(1, '오른쪽 위 <span class="ins-key">⋮</span>(크롬) 또는 <span class="ins-key">≡</span>(삼성 인터넷)을 누릅니다.')
          + step(2, '<b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 고릅니다.')
          + step(3, '<b>설치</b>를 누릅니다.')
          + '</ol>'
          + '<p class="ins-note">메뉴에 설치가 안 보이면 브라우저를 새로 열고 이 주소로 다시 들어와 보세요.</p>'
      };
    }

    return {
      title: 'PC 브라우저에 앱으로 설치',
      html: '<p class="ins-lead">주소창 오른쪽의 설치 아이콘을 누르면 앱처럼 열립니다.</p>'
        + '<ol class="ins-steps">'
        + step(1, '주소창 오른쪽의 <b>설치 아이콘</b>(모니터에 ↓ 표시)을 누릅니다.')
        + step(2, '<b>설치</b>를 누릅니다.')
        + '</ol>'
        + '<p class="ins-note">아이콘이 없으면 오른쪽 위 <span class="ins-key">⋮</span> → <b>저장 및 공유</b> → <b>설치</b>를 고르세요.</p>'
    };
  }

  function copyPageUrl() {
    var url = location.href.split('#')[0];
    function done(ok) {
      toast(ok ? '주소를 복사했습니다. 브라우저 주소창에 붙여 넣어 주세요.' : '주소: ' + url);
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = url; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-100px;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, url.length); } catch (e) {}
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      done(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, fallback);
    } else fallback();
  }

  /** 접속 주소가 우리 앱이 아닌데 천산중앙교회 시트 주소가 그대로면, 화면 맨 위에 안내를 띄운다. */
  function paintGuardNotice() {
    if (!GUARD.blocked(GAS_API)) return;
    var bar = document.createElement('div');
    bar.id = 'guardNotice';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'margin:10px 12px 0;padding:12px 14px;border-radius:12px;background:#fff4e0;' +
      'border:1px solid #e8b562;color:#6b4a10;font-size:14px;line-height:1.5';
    bar.textContent = '⚠ ' + GUARD.msg;
    var main = $('main');
    if (main && main.parentNode) main.parentNode.insertBefore(bar, main);
  }

  function setupInstall() {
    var topBtn = $('btnTopInstall'), box = $('installBox'), btn = $('btnInstall'), hint = $('installHint');
    var deferred = null;

    function paint() {
      var sa = isStandalone();
      if (topBtn) topBtn.hidden = sa;
      if (!box) return;
      if (sa) { box.classList.remove('show'); return; }
      box.classList.add('show');
      if (btn) btn.hidden = false;
      if (hint) hint.innerHTML = deferred
        ? '한 번 누르면 설치 창이 열립니다. 창에서 <b>설치</b>를 누르면 끝납니다.'
        : '누르면 이 기기에 맞는 설치 방법을 알려 드립니다.';
    }

    function showGuide() {
      var g = installGuide(installKind());
      $('insTitle').textContent = g.title;
      $('insBody').innerHTML = g.html;
      closeSheet('settingsWrap');
      openSheet('installWrap');
    }

    function installNow() {
      if (!deferred) { showGuide(); return; }
      var d = deferred;
      deferred = null;
      var p = null;
      try { d.prompt(); p = d.userChoice; } catch (e) { showGuide(); return; }
      paint();
      if (p && p.then) {
        p.then(function (c) { paint(); if (!c || c.outcome !== 'accepted') showGuide(); },
               function () { paint(); showGuide(); });
      }
    }

    if (topBtn) topBtn.addEventListener('click', installNow);
    if (btn) btn.addEventListener('click', installNow);
    var cp = $('insCopy');
    if (cp) cp.addEventListener('click', copyPageUrl);

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferred = e;
      paint();
    });
    window.addEventListener('appinstalled', function () {
      deferred = null;
      if (topBtn) topBtn.hidden = true;
      if (box) box.classList.remove('show');
      closeSheet('installWrap');
      toast('홈 화면에 앱을 설치했습니다');
    });
    paint();
  }

  /* ═══════════════════════ 은혜메모 ═══════════════════════
   * 본문에서 받은 은혜를 절(또는 장 전체)에 적어 두고, 모아 보기·찾기·백업·복원.
   * 저장은 이 기기(localStorage). 백업은 파일(JSON·TXT)과 성도 개인 드라이브 폴더.
   * ─────────────────────────────────────────────────────────── */
  var LS_MEMO = 'td5.memos.v1';
  var LS_MEMO_SORT = 'td5.memosort.v1';
  var GAS_API = 'https://script.google.com/macros/s/AKfycbwMUINHTLOdC1Nhx4dhBLOm8YGnMr4dVRQ4FrE-4geuP2qdZm7Ez5tgbR_fB_WdatglAw/exec';
  var MEMO = [];
  var MEMO_SORT = 'new';
  var MEMO_EDIT = null;
  var MEMO_JUMP = null;

  function pad2m(n) { return (n < 10 ? '0' : '') + n; }
  function memoKey(code, chap, verse) { return code + '|' + chap + '|' + verse; }
  function refOf(code, chap, verse) {
    var b = BOOK[code];
    return (b ? b.ko : code) + ' ' + chap + (verse ? ':' + verse : '장');
  }
  function newId() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function normalizeMemo(m) {
    var out = {
      id: String(m.id || newId()),
      code: String(m.code || ''), chap: Number(m.chap) || 0, verse: Number(m.verse) || 0,
      ref: String(m.ref || ''), ver: String(m.ver || ''),
      word: String(m.word || ''), memo: String(m.memo || '').trim(),
      created: String(m.created || ''), updated: String(m.updated || m.created || '')
    };
    if (!out.ref) out.ref = refOf(out.code, out.chap, out.verse);
    if (!out.updated) out.updated = new Date().toISOString();
    return out;
  }
  function loadMemos() {
    var raw = load(LS_MEMO, null);
    var arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
    MEMO = arr.filter(function (m) { return m && m.code && m.chap && m.memo; }).map(normalizeMemo);
    MEMO_SORT = load(LS_MEMO_SORT, 'new') === 'bible' ? 'bible' : 'new';
  }
  function saveMemos() {
    store(LS_MEMO, { v: 1, items: MEMO });
    paintMemoCounts();
  }
  function findMemo(code, chap, verse) {
    var k = memoKey(code, chap, verse);
    for (var i = 0; i < MEMO.length; i++) {
      if (memoKey(MEMO[i].code, MEMO[i].chap, MEMO[i].verse) === k) return MEMO[i];
    }
    return null;
  }
  function fmtWhen(s) {
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) return String(s);
    return d.getFullYear() + '.' + pad2m(d.getMonth() + 1) + '.' + pad2m(d.getDate()) +
      ' ' + pad2m(d.getHours()) + ':' + pad2m(d.getMinutes());
  }
  function fmtDay(s) {
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) return String(s);
    return d.getFullYear() + '.' + pad2m(d.getMonth() + 1) + '.' + pad2m(d.getDate());
  }

  function paintMemoCounts() {
    var n = MEMO.length;
    var ct = $('memoCountText');
    if (ct) ct.textContent = n
      ? n + '개 적었습니다 · 모아 보기 · 백업'
      : '읽으며 받은 은혜를 적어 두고 모아 봅니다';
    var hc = $('memoHeadCount'); if (hc) hc.textContent = String(n);
    var rc = $('rdMemoCount'); if (rc) rc.textContent = String(n);
    var rb = $('rdMemos'); if (rb) rb.setAttribute('data-empty', n ? '0' : '1');
    var st = $('memoStoreHint');
    if (st) st.textContent = '지금 ' + n + '개 · 이 기기(브라우저)에 저장됩니다.';
  }

  /* ── 본문 표시 갱신 ─────────────────────── */
  function flashVerse(node) {
    try { node.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { node.scrollIntoView(); }
    node.classList.add('memo-flash');
    setTimeout(function () { node.classList.remove('memo-flash'); }, 3200);
  }
  function refreshMemoMarks() {
    var secs = document.querySelectorAll('.ch');
    for (var i = 0; i < secs.length; i++) {
      var sec = secs[i], code = sec.dataset.code, chap = Number(sec.dataset.chap);
      var vs = sec.querySelectorAll('.verse');
      for (var k = 0; k < vs.length; k++) {
        vs[k].classList.toggle('has-memo', !!findMemo(code, chap, Number(vs[k].dataset.v)));
      }
      var mb = sec.querySelector('.ch-memo');
      if (mb) mb.classList.toggle('has', !!findMemo(code, chap, 0));
    }
  }

  /* ── 쓰기·고치기 ─────────────────────────── */
  function openMemoEditor(code, chap, verse, word) {
    if (!code || !chap) return;
    var ex = findMemo(code, chap, verse);
    MEMO_EDIT = { code: code, chap: chap, verse: verse, word: word || (ex && ex.word) || '' };
    $('meTitle').textContent = ex ? '은혜메모 고치기' : '은혜메모 쓰기';
    $('meRef').textContent = refOf(code, chap, verse) +
      (VER[S.version] ? ' · ' + VER[S.version].name : '');
    $('meWord').textContent = MEMO_EDIT.word || '';
    $('meText').value = ex ? ex.memo : '';
    var del = $('meDelete');
    del.hidden = !ex;
    $('edActions').hidden = !ex;
    del.classList.remove('armed');
    del.textContent = '이 메모 삭제';
    $('meMeta').textContent = ex
      ? '처음 적은 날 ' + fmtWhen(ex.created) + (ex.updated && ex.updated !== ex.created ? ' · 고친 날 ' + fmtWhen(ex.updated) : '')
      : '저장하면 이 기기에 남습니다. 「은혜메모 → 백업」에서 파일로도 내려받아 두세요.';
    $('memoEdit').classList.add('open');
    $('memoEdit').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    setTimeout(function () { try { $('meText').focus(); } catch (e) {} }, 280);
  }
  function closeMemoEditor() {
    $('memoEdit').classList.remove('open');
    $('memoEdit').setAttribute('aria-hidden', 'true');
    try { $('meText').blur(); } catch (e) {}
    document.body.style.overflow = readerOpen ? 'hidden' : '';
    MEMO_EDIT = null;
  }
  function saveMemoEdit() {
    if (!MEMO_EDIT) return;
    var txt = String($('meText').value || '').trim();
    if (!txt) { toast('메모 내용을 적어 주세요'); try { $('meText').focus(); } catch (e) {} return; }
    var target = { code: MEMO_EDIT.code, chap: MEMO_EDIT.chap, verse: MEMO_EDIT.verse, word: MEMO_EDIT.word };
    var ex = findMemo(target.code, target.chap, target.verse);
    var now = new Date().toISOString();
    var rec = {
      id: ex ? ex.id : newId(),
      code: target.code, chap: target.chap, verse: target.verse,
      ref: refOf(target.code, target.chap, target.verse),
      ver: VER[S.version] ? VER[S.version].name : '',
      word: target.word || (ex && ex.word) || '',
      memo: txt,
      created: ex && ex.created ? ex.created : now,
      updated: now
    };
    if (ex) {
      for (var i = 0; i < MEMO.length; i++) if (MEMO[i].id === ex.id) MEMO[i] = rec;
    } else {
      MEMO.push(rec);
    }
    saveMemos();
    closeMemoEditor();
    refreshMemoMarks();
    if ($('memoWrap').classList.contains('open')) renderMemoList();
    toast(ex ? '은혜메모를 고쳤습니다' : '은혜메모를 남겼습니다 · ' + rec.ref);
  }
  function deleteMemoNow(m) {
    MEMO = MEMO.filter(function (x) { return x.id !== m.id; });
    saveMemos();
    refreshMemoMarks();
    if ($('memoWrap').classList.contains('open')) renderMemoList();
    toast('은혜메모를 지웠습니다');
  }

  /* ── 모아 보기 ─────────────────────────── */
  function sortedMemos() {
    var arr = MEMO.slice();
    if (MEMO_SORT === 'bible') {
      arr.sort(function (a, b) {
        var ba = (BOOK[a.code] || {}).nr || 999, bb = (BOOK[b.code] || {}).nr || 999;
        if (ba !== bb) return ba - bb;
        if (a.chap !== b.chap) return a.chap - b.chap;
        return a.verse - b.verse;
      });
    } else {
      arr.sort(function (a, b) {
        var ua = a.updated || a.created || '', ub = b.updated || b.created || '';
        return ua === ub ? 0 : (ua < ub ? 1 : -1);
      });
    }
    return arr;
  }
  function dayOfChapter(code, chap) {
    if (!PLAN) return -1;
    for (var i = 0; i < PLAN.days.length; i++) {
      var rs = PLAN.days[i].r;
      for (var k = 0; k < rs.length; k++) {
        if (rs[k][0] === code && chap >= rs[k][1] && chap <= rs[k][2]) return i;
      }
    }
    return -1;
  }
  function gotoMemo(m) {
    var idx = dayOfChapter(m.code, m.chap);
    if (idx < 0) { toast('통독표에서 이 장을 찾지 못했습니다'); return; }
    closeSheet('memoWrap');
    MEMO_JUMP = { code: m.code, chap: m.chap, verse: m.verse };
    openReader(idx);
    toast(m.ref + '로 이동합니다');
  }

  function renderMemoList() {
    var box = $('memoList');
    if (!box) return;
    var q = String(($('memoSearch') && $('memoSearch').value) || '').trim().toLowerCase();
    var all = sortedMemos();
    var list = q ? all.filter(function (m) {
      return (m.ref + ' ' + m.word + ' ' + m.memo + ' ' + m.ver).toLowerCase().indexOf(q) >= 0;
    }) : all;
    document.querySelectorAll('#memoSort button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.s === MEMO_SORT));
    });
    $('memoHeadCount').textContent = String(all.length);
    box.innerHTML = '';
    if (!all.length) {
      var e0 = el('div', 'memo-empty');
      e0.innerHTML = '아직 적은 은혜메모가 없습니다.<br>본문을 열어 절을 누르거나 절 옆 ✎를 누르면<br>그 자리에서 은혜메모를 적을 수 있습니다.';
      box.appendChild(e0);
      return;
    }
    if (!list.length) {
      box.appendChild(el('div', 'memo-empty', '‘' + q + '’에 해당하는 은혜메모가 없습니다.'));
      return;
    }
    list.forEach(function (m) {
      var card = el('div', 'memo-item');
      var head = el('div', 'mi-head');
      head.appendChild(el('span', 'mi-ref', m.ref));
      if (m.ver) head.appendChild(el('span', 'mi-ver', m.ver));
      head.appendChild(el('span', 'mi-date', fmtDay(m.updated || m.created)));
      card.appendChild(head);
      if (m.word && m.verse) card.appendChild(el('div', 'mi-word', '“' + m.word + '”'));
      card.appendChild(el('div', 'mi-memo', m.memo));
      var acts = el('div', 'mi-acts');
      var go = el('button', 'mi-btn go', '본문에서 보기');
      go.type = 'button';
      go.addEventListener('click', function (ev) { ev.stopPropagation(); gotoMemo(m); });
      var ed = el('button', 'mi-btn', '고치기');
      ed.type = 'button';
      ed.addEventListener('click', function (ev) {
        ev.stopPropagation();
        closeSheet('memoWrap');
        openMemoEditor(m.code, m.chap, m.verse, m.word);
      });
      var del = el('button', 'mi-btn del', '삭제');
      del.type = 'button';
      var armed = false, armTimer = null;
      del.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (!armed) {
          armed = true;
          del.classList.add('armed');
          del.textContent = '한 번 더 누르면 삭제';
          clearTimeout(armTimer);
          armTimer = setTimeout(function () {
            armed = false; del.classList.remove('armed'); del.textContent = '삭제';
          }, 4000);
          return;
        }
        clearTimeout(armTimer);
        deleteMemoNow(m);
      });
      acts.appendChild(go); acts.appendChild(ed); acts.appendChild(del);
      card.appendChild(acts);
      card.addEventListener('click', function () { gotoMemo(m); });
      box.appendChild(card);
    });
  }

  function openMemoSheet() {
    if ($('settingsWrap').classList.contains('open')) closeSheet('settingsWrap');
    renderMemoList();
    paintMemoCounts();
    openSheet('memoWrap');
    var dh = $('memoDriveHint');
    var me = meLogin();
    dh.textContent = me
      ? '출석에 ' + me.name + ' 님으로 확인되어 있습니다. 누르면 「천산 성경통독 / ' + me.name + '」 폴더에 JSON 파일로 저장합니다.'
      : '출석에서 이름과 4자리를 확인한 성도는 자기 드라이브 폴더에 바로 백업할 수 있습니다.';
  }

  /* ── 백업·복원 ─────────────────────────── */
  function memoPayload() {
    var now = new Date();
    return {
      app: '천산 성경통독 ' + (S.cohort || '5기'),
      type: 'grace-memo-backup',
      version: 1,
      exportedAt: now.toISOString(),
      cohort: S.cohort || '',
      count: MEMO.length,
      items: MEMO.map(function (m) {
        return {
          id: m.id, code: m.code, chap: m.chap, verse: m.verse,
          ref: m.ref, ver: m.ver, word: m.word, memo: m.memo,
          created: m.created, updated: m.updated
        };
      })
    };
  }
  function todayStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2m(d.getMonth() + 1) + '-' + pad2m(d.getDate());
  }
  function downloadFile(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 2000);
      return true;
    } catch (e) {
      toast('파일을 만들지 못했습니다. 다른 브라우저로 열어 주세요.');
      return false;
    }
  }
  function exportMemoJSON() {
    if (!MEMO.length) { toast('아직 적은 은혜메모가 없습니다'); return; }
    var name = '은혜메모_백업_' + todayStamp() + '.json';
    if (downloadFile(name, JSON.stringify(memoPayload(), null, 2), 'application/json'))
      toast(name + ' 내려받았습니다');
  }
  function txtOfMemos() {
    var arr = MEMO.slice().sort(function (a, b) {
      var ba = (BOOK[a.code] || {}).nr || 999, bb = (BOOK[b.code] || {}).nr || 999;
      if (ba !== bb) return ba - bb;
      if (a.chap !== b.chap) return a.chap - b.chap;
      return a.verse - b.verse;
    });
    var now = new Date();
    var L = [];
    L.push('천산 성경통독 ' + (S.cohort || '5기') + ' · 은혜메모');
    L.push('내려받은 날: ' + dateLong(todayDate()) + ' ' + pad2m(now.getHours()) + ':' + pad2m(now.getMinutes()));
    L.push('모두 ' + arr.length + '개');
    L.push('');
    arr.forEach(function (m, i) {
      L.push('────────────────────────────');
      L.push('[' + (i + 1) + '] ' + m.ref + (m.ver ? ' · ' + m.ver : ''));
      if (m.created) L.push('  적은 날: ' + fmtWhen(m.created));
      if (m.word) L.push('  말씀: ' + m.word);
      L.push('  메모: ' + String(m.memo || '').split('\n').join('\n        '));
      L.push('');
    });
    return '\ufeff' + L.join('\r\n');
  }
  function exportMemoTXT() {
    if (!MEMO.length) { toast('아직 적은 은혜메모가 없습니다'); return; }
    var name = '은혜메모_' + todayStamp() + '.txt';
    if (downloadFile(name, txtOfMemos(), 'text/plain')) toast(name + ' 내려받았습니다');
  }
  function importMemoFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('파일이 너무 큽니다 (8MB 이하)'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var txt = String(fr.result || '').replace(/^\ufeff/, '');
      var data = null;
      try { data = JSON.parse(txt); } catch (e) {
        toast('백업 파일이 아닙니다. JSON 백업 파일을 골라 주세요.');
        return;
      }
      var items = Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items : null);
      if (!items) { toast('백업 파일에서 은혜메모 목록을 찾지 못했습니다'); return; }
      var added = 0, changed = 0, same = 0, skipped = 0;
      items.forEach(function (raw) {
        if (!raw || !raw.memo || !raw.code || !raw.chap) { skipped++; return; }
        var m = normalizeMemo(raw);
        var ex = findMemo(m.code, m.chap, m.verse);
        if (!ex) { MEMO.push(m); added++; return; }
        var a = ex.updated || ex.created || '', b = m.updated || m.created || '';
        if (b > a && ex.memo !== m.memo) {
          ex.memo = m.memo; ex.word = m.word || ex.word;
          ex.ver = m.ver || ex.ver; ex.ref = m.ref || ex.ref; ex.updated = b;
          changed++;
        } else same++;
      });
      saveMemos();
      refreshMemoMarks();
      renderMemoList();
      toast('백업 불러오기 — 새 메모 ' + added + '개' +
        (changed ? ' · 최신 내용으로 고침 ' + changed + '개' : '') +
        (same ? ' · 같은 메모 ' + same + '개' : '') +
        (skipped ? ' · 건너뜀 ' + skipped + '개' : ''));
    };
    fr.onerror = function () { toast('파일을 읽지 못했습니다'); };
    fr.readAsText(file, 'utf-8');
  }

  function meLogin() {
    var m = load('td5.me.v1', null);
    return m && m.name && m.token ? m : null;
  }
  function driveBackupMemo() {
    var btn = $('memoDrive'), hint = $('memoDriveHint');
    if (GUARD.blocked(GAS_API)) {          // 타 도메인 복제본 → 서버로 아무것도 보내지 않는다
      hint.textContent = GUARD.msg;
      toast('구글 시트 주소를 먼저 설정해 주세요');
      return;
    }
    var me = meLogin();
    if (!me) {
      toast('출석에서 이름과 4자리를 먼저 확인해 주세요');
      closeSheet('memoWrap');
      var at = $('btnAttend');
      if (at) at.click();
      return;
    }
    if (!MEMO.length) { toast('아직 적은 은혜메모가 없습니다'); return; }
    if (btn.disabled) return;
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '☁ 올리는 중…';
    hint.textContent = '잠시만 기다려 주세요. 창을 닫지 마세요.';
    var json = JSON.stringify(memoPayload(), null, 2);
    var fname = '은혜메모_백업_' + todayStamp() + '.json';
    var b64;
    try { b64 = btoa(unescape(encodeURIComponent(json))); }
    catch (e) {
      btn.disabled = false; btn.textContent = old;
      hint.textContent = '백업 파일을 만들지 못했습니다. JSON 저장으로 내려받아 주세요.';
      return;
    }
    fetch(GAS_API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'uploadMemo', key: 'memo' + Date.now(), name: me.name,
        pinToken: me.token, day: '', range: '은혜메모 백업',
        filename: fname, mime: 'application/json', data: b64
      })
    }).then(function (r) { return r.json(); }).then(function (res) {
      // 서버에 uploadMemo 가 아직 배포되지 않았으면 필사노트 업로드(upload)로 대신한다
      if (res && !res.ok && /알 수 없는 action/.test(String(res.error || ''))) {
        return fetch(GAS_API, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'upload', key: 'memo' + Date.now(), name: me.name,
            pinToken: me.token, day: '', range: '은혜메모 백업',
            filename: fname, mime: 'application/json', data: b64
          })
        }).then(function (r) { return r.json(); });
      }
      return res;
    }).then(function (res) {
      btn.disabled = false; btn.textContent = old;
      if (res && res.ok) {
        hint.textContent = '✓ 드라이브 「천산 성경통독 / ' + me.name + '」 폴더에 저장했습니다. ';
        var a = el('a', 'memo-link', '드라이브에서 열기');
        a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
        hint.appendChild(a);
        toast('구글 드라이브에 백업했습니다');
      } else if (res && /본인 확인/.test(String(res.error || ''))) {
        hint.textContent = '본인 확인이 만료되었습니다. 출석에서 4자리를 다시 확인한 뒤 백업해 주세요.';
        toast('본인 확인을 다시 해 주세요');
      } else {
        hint.textContent = (res && res.error)
          ? '드라이브 백업 실패: ' + res.error
          : '드라이브 백업에 실패했습니다. 잠시 뒤 다시 시도해 주세요.';
      }
    }).catch(function () {
      btn.disabled = false; btn.textContent = old;
      hint.textContent = '연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.';
    });
  }

  function bindMemo() {
    ['btnMemos', 'rdMemos', 'btnOpenMemos'].forEach(function (id) {
      var b = $(id);
      if (b) b.addEventListener('click', openMemoSheet);
    });
    $('memoSearch').addEventListener('input', renderMemoList);
    document.querySelectorAll('#memoSort button').forEach(function (b) {
      b.addEventListener('click', function () {
        MEMO_SORT = b.dataset.s === 'bible' ? 'bible' : 'new';
        store(LS_MEMO_SORT, MEMO_SORT);
        renderMemoList();
      });
    });
    $('memoJson').addEventListener('click', exportMemoJSON);
    $('memoTxt').addEventListener('click', exportMemoTXT);
    $('memoImport').addEventListener('click', function () { $('memoFile').click(); });
    $('memoFile').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (f) importMemoFile(f);
    });
    $('memoDrive').addEventListener('click', driveBackupMemo);
    $('meClose').addEventListener('click', closeMemoEditor);
    $('meSave').addEventListener('click', saveMemoEdit);
    $('meDelete').addEventListener('click', function () {
      if (!MEMO_EDIT) return;
      var m = findMemo(MEMO_EDIT.code, MEMO_EDIT.chap, MEMO_EDIT.verse);
      if (!m) return;
      if (!this.classList.contains('armed')) {
        this.classList.add('armed');
        this.textContent = '한 번 더 누르면 삭제됩니다';
        return;
      }
      this.hidden = true;
      closeMemoEditor();
      deleteMemoNow(m);
    });
    // Ctrl/⌘+Enter 로 저장
    $('meText').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveMemoEdit(); }
    });
  }

  /* ─────────────────────────── 시작 ─────────────────────────── */
  function boot() {
    loadSettings();
    // 링크로 기수 시작일을 넘길 수 있다: ?start=2027-07-05&cohort=6기
    try {
      var q = new URLSearchParams(location.search);
      var qs = q.get('start');
      if (qs && parseISO(qs)) S.startDate = qs;
      var qc = q.get('cohort');
      if (qc) S.cohort = qc.slice(0, 8);
      if (qs || qc) {
        // 주소창에서 파라미터를 지워, 나중에 설정을 바꾼 값이 새로고침에 덮이지 않게 한다
        try { history.replaceState({}, '', location.pathname + location.hash); } catch (e2) {}
      }
    } catch (e) {}
    saveSettings();
    buildDates(S.startDate);
    fillVersionSelects();
    bind();
    loadMemos();
    paintMemoCounts();
    bindMemo();
    setupInstall();
    paintGuardNotice();

    fetch('data/plan.json').then(function (r) { return r.json(); }).then(function (plan) {
      PLAN = plan;
      PLAN.books.forEach(function (b) { BOOK[b.c] = b; });
      DONE = load(LS_DONE, {}) || {};
      var t = currentDayIndex();
      selected = t.idx; todayMode = t.mode;
      renderAll();
      syncSettingUI();
      loadAudioManifest().then(function () { AUDIO.updateUI(); });
    }).catch(function (e) {
      $('todayRange').textContent = '통독표를 불러오지 못했습니다';
      $('todayMeta').textContent = String(e && e.message || e);
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
