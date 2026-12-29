/* 천산 성경통독 — 출석·누적완독·필사노트 화면 (attend.js)
 * 서버: Google Apps Script 웹앱(JSONP) · 기록: 구글 시트 + 드라이브
 */
(function () {
  'use strict';

  var API = 'https://script.google.com/macros/s/AKfycbwMUINHTLOdC1Nhx4dhBLOm8YGnMr4dVRQ4FrE-4geuP2qdZm7Ez5tgbR_fB_WdatglAw/exec';

  /* ── 타 도메인 복제본 보호 ─────────────────
   * app.js 가 만든 window.TD_GUARD 를 그대로 쓴다. 접속한 곳이 우리 앱 주소가 아닌데
   * 시트 주소가 아직 천산중앙교회 것이면, 서버로 아무 요청도 보내지 않고 화면에서 막는다.
   */
  var GUARD = window.TD_GUARD || (function () {
    var SID = 'AKfycbwMUINHTLOdC1Nhx4dhBLOm8YGnMr4dVRQ4FrE-4geuP2qdZm7Ez5tgbR_fB_WdatglAw';
    var OK = ['cheonsan1.github.io', 'localhost', '127.0.0.1'];
    var h = String((window.location && window.location.hostname) || '').toLowerCase();
    var msg = '다른 교회에서 복제하신 경우 천산중앙교회 시트와 섞이지 않도록 본인 교회의 구글 시트(Apps Script) 주소를 먼저 설정해 주세요.';
    return {
      blocked: function (url) { return OK.indexOf(h) < 0 && String(url || '').indexOf(SID) >= 0; },
      msg: msg
    };
  })();
  function gasBlocked() { return GUARD.blocked(API); }

  var LS_ME = 'td5.me.v1';        // {name, token} — token은 서버가 준 본인 확인 토큰
  var LS_ROSTER = 'td5.roster.v1'; // {ts, cohort, list}
  var LS_ADMIN = 'td5.admin.v1';   // {token, exp}
  var LS_QUEUE = 'td5.queue.v1';   // 미전송 체크

  var A = {
    roster: [], cohort: '5기', startISO: '2027-01-04', total: 150,
    me: null, mine: null, todayDay: 0, todayLabel: '', key: '',
    view: 'home', admin: null, adminTab: 'today', adminRange: 'today',
    pinMode: null, rosterTs: 0, rosterFresh: 0,
    pending: false, rosterLoaded: false, rosterError: ''
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseISO(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  function md(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }

  /* ── API (JSONP 보조) ─────────────────── */
  var seq = 0;
  function b64url(str) {
    var b = btoa(unescape(encodeURIComponent(str)));
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function serverErr(m) { var e = new Error(m); e.server = true; return e; }

  function api(action, payload, waitMs) {
    if (gasBlocked()) return Promise.reject(serverErr(GUARD.msg));
    var q = 'action=' + encodeURIComponent(action);
    if (payload) q += '&p=' + b64url(JSON.stringify(payload));
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, waitMs || 25000);
    return fetch(API + '?' + q + '&_=' + Date.now(), {
      cache: 'no-store', signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('서버 응답 ' + r.status);
      return r.json();
    }).then(function (d) {
      clearTimeout(timer);
      return d;
    }, function (e) {
      clearTimeout(timer);
      throw new Error(e && e.name === 'AbortError' ? '서버 응답이 느립니다. 잠시 뒤 다시 시도해 주세요.' : '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    });
  }

  /* ── 날짜: 주일(일요일) 제외 150일 ───────── */
  function planDates(startISO, total) {
    var out = [], d = parseISO(startISO) || parseISO('2027-01-04'), guard = 0;
    while (out.length < (total || 150) && guard++ < 1000) {
      if (d.getDay() !== 0) out.push(new Date(d.getTime()));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  function dayForToday() {
    var dates = planDates(A.startISO, A.total);
    var t = new Date(); t = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    for (var i = 0; i < dates.length; i++) {
      if (iso(dates[i]) === iso(t)) return { day: i + 1, date: dates[i], mode: 'plan' };
    }
    var last = null;
    for (var j = 0; j < dates.length; j++) if (dates[j] < t) last = { day: j + 1, date: dates[j], mode: 'sunday' };
    if (last) return last;
    return { day: 0, date: dates[0], mode: 'before' };
  }

  /* ── 통독표(범위 표시용) ───────────────── */
  var PLAN = null;
  function loadPlan() {
    if (PLAN) return Promise.resolve(PLAN);
    return fetch('data/plan.json').then(function (r) { return r.json(); }).then(function (p) {
      PLAN = p; return p;
    }).catch(function () { return null; });
  }
  function rangeLabel(day) {
    if (!PLAN || !PLAN.days || !day) return '';
    var d = PLAN.days[day - 1];
    return d ? d.label : '';
  }

  /* ── 이름 가나다순 정렬 ───────────────────
   * 성도 이름이 보이는 모든 목록은 이 비교로 가나다순을 유지한다.
   * 공백은 무시하고 비교하되(‘박 재덕’ = ‘박재덕’) 화면에는 원래 문자열을 그대로 쓴다.
   * 같은 이름이면 글자 코드 순으로 안정되게 정리한다(전미자A → 전미자B).
   */
  function cmpName_(a, b) {
    var ka = normName_(a), kb = normName_(b);
    var c = ka.localeCompare(kb, 'ko');
    if (c) return c;
    return ka < kb ? -1 : (ka > kb ? 1 : 0);
  }
  function sortRoster_(list) {
    return (list || []).slice().sort(function (a, b) {
      return cmpName_(a && a.n, b && b.n);
    });
  }

  /* ── 상태 읽기 ───────────────────────── */
  function refreshRoster() {
    return api('roster').then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '명단을 불러오지 못했습니다');
      A.cohort = r.cohort || A.cohort;
      A.total = r.total || A.total;
      A.roster = sortRoster_(r.list || []);
      A.rosterLoaded = true;
      A.rosterTs = Date.now();
      A.rosterFresh = Date.now();
      save(LS_ROSTER, { ts: Date.now(), cohort: A.cohort, list: A.roster });
      return r;
    });
  }
  function refreshMe() {    if (!A.me) return Promise.resolve(null);
    return api('me', { name: A.me.name }).then(function (r) {
      if (r && r.ok) {
        A.mine = r;
        save(LS_ME, { name: A.me.name, token: A.me.token || '' });
      } else if (r && !r.ok && /명단에 없/.test(String(r.error))) {
        A.mine = null;
      }
      return r;
    });
  }

  /* ── 화면 틀 ─────────────────────────── */
  function openPane() {
    loadPlan();
    $('attendPane').classList.add('open');
    $('attendPane').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    A.blocked = gasBlocked();
    if (A.blocked) { render(); return; }   // 타 도메인 복제본 → 서버 요청 없이 안내만
    A.me = load(LS_ME, null);
    if (A.me && !A.me.name) A.me = null;
    var cached = load(LS_ROSTER, null);
    if (cached && cached.list) { A.roster = sortRoster_(cached.list); A.cohort = cached.cohort || A.cohort; A.rosterTs = cached.ts || 0; }
    A.view = A.me ? (A.me.token ? 'home' : 'pin') : 'pick';
    A.pinMode = null;
    render();
    var tasks = [];
    tasks.push(refreshRoster().catch(function (e) { A.rosterError = (e && e.message) || '명단을 불러오지 못했습니다'; return null; }));
    if (A.me) tasks.push(refreshMe().catch(function () { return null; }));
    Promise.all(tasks).then(function () {
      if (A.mine && A.mine.days) { /* done */ }
      syncPinState();
      render();
      flushQueue();
    });
  }
  function closePane() {
    $('attendPane').classList.remove('open');
    $('attendPane').setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function setHead(sub) {
    $('atSub').textContent = sub || '';
  }

  function render() {
    var body = $('atBody');
    body.innerHTML = '';
    var t = dayForToday();
    if (A.blocked) { setHead('출석 · 구글 시트 미연결'); return renderGuard(body); }
    var sub = A.cohort + ' · 오늘 ' + (t.day ? t.day + '일차' : '개강 전');
    setHead(sub);

    if (A.view === 'pick') return renderPick(body, t);
    if (A.view === 'pin') return renderPin(body, t);
    if (A.view === 'admin') return renderAdmin(body, t);
    return renderHome(body, t);
  }

  /* ── 시트 미연결(타 도메인 복제본) 안내 ────── */
  function renderGuard(body) {
    var hero = el('section', 'at-hero at-guard');
    hero.appendChild(el('h2', null, '구글 시트 연결이 먼저 필요합니다'));
    hero.appendChild(el('p', 'at-hero-sub', GUARD.msg));
    hero.appendChild(el('p', 'at-note', '이 기기에서 성경 읽기 · 진도 · 은혜메모 · 낭독은 그대로 쓰실 수 있습니다.'));
    hero.appendChild(el('p', 'at-note', '설정하는 방법은 저장소의 README(다른 교회용 5분 세팅 안내)를 보세요.'));
    body.appendChild(hero);
  }

  /* ── 이름 선택 ───────────────────────── */
  function renderPick(body, t) {
    var hero = el('section', 'at-hero');
    hero.appendChild(el('h2', null, '내 이름을 골라 주세요'));
    hero.appendChild(el('p', 'at-hero-sub', '한 번 고르면 이 기기에 저장됩니다. 다음부터는 바로 출석할 수 있어요.'));
    var inp = el('input', 'at-input');
    inp.id = 'atSearch';
    inp.type = 'search';
    inp.placeholder = '이름 검색 (예: 홍길동)';
    hero.appendChild(inp);
    body.appendChild(hero);

    var listBox = el('div', 'at-list');
    listBox.id = 'atNames';
    body.appendChild(listBox);

    function drawNames(q) {
      listBox.innerHTML = '';
      if (!A.roster.length) {
        listBox.appendChild(el('p', 'at-empty', A.rosterError
          ? '명단을 불러오지 못했습니다.\n' + A.rosterError + '\n(잠시 뒤 다시 열어 보세요)'
          : (A.rosterLoaded
            ? '아직 등록된 명단이 없습니다.\n관리자 화면의 「명단」에서 이름을 등록해 주세요.'
            : '명단을 불러오는 중입니다…')));
        return;
      }
      var items = sortRoster_(A.roster.filter(function (m) {
        if (q && m.n.indexOf(q) < 0) return false;
        return true;
      }));
      if (!items.length) {
        listBox.appendChild(el('p', 'at-empty', '해당하는 이름이 없습니다. 관리자에게 명단 등록을 부탁해 주세요.'));
        return;
      }
      items.forEach(function (m) {
        var b = el('button', 'at-name-row');
        var n = el('div', 'at-nm');
        n.appendChild(el('b', null, m.n));
        b.appendChild(n);
        if (m.c) b.appendChild(el('span', 'at-juju', m.c + '독'));
        b.onclick = function () { choose(m); };
        listBox.appendChild(b);
      });
    }
    drawNames('');
    if (inp) inp.addEventListener('input', function () { drawNames(this.value.trim()); });
  }

  function choose(m) {
    A.me = { name: m.n };
    save(LS_ME, null);
    A.mine = null;
    A.pinMode = m.hasPin ? 'verify' : 'set';
    A.view = 'pin';
    render();
  }

  /* ── 본인 확인(휴대폰 뒤 4자리) ─────────── */
  function memberOf(name) {
    for (var i = 0; i < A.roster.length; i++) if (A.roster[i].n === name) return A.roster[i];
    return null;
  }

  /** 서버에 이 회원의 4자리가 없는데 기기에 옛 토큰만 남아 있으면(관리자가 초기화),
   *  그 토큰을 버리고 새 4자리를 정하게 한다. (서버는 PIN 없는 회원을 통과시키므로 앱에서 맞춘다) */
  function syncPinState() {
    if (!A.me || !A.me.token) return;
    if (!A.rosterFresh || Date.now() - A.rosterFresh > 600000) return;
    var m = memberOf(A.me.name);
    if (!m || m.hasPin) return;
    A.me = { name: A.me.name };
    save(LS_ME, A.me);
    A.pinMode = 'set';
    A.view = 'pin';
  }

  function renderPin(body, t) {
    var me = A.me;
    if (!me) { A.view = 'pick'; return renderPick(body, t); }
    var m = memberOf(me.name);
    var mode = A.pinMode || ((m && m.hasPin) ? 'verify' : 'set');

    var hero = el('section', 'at-hero at-pin');
    hero.appendChild(el('h2', null, mode === 'set' ? '처음 접속하셨네요!' : '본인 확인'));
    hero.appendChild(el('p', 'at-hero-sub', mode === 'set'
      ? '본인 확인용 휴대폰 뒤 4자리를 입력해 주세요'
      : '설정하신 휴대폰 뒤 4자리를 입력해 주세요'));
    hero.appendChild(el('div', 'at-pin-who', me.name + ' 님'));

    var inp = el('input', 'at-input at-pin-input');
    inp.id = 'atPin';
    inp.type = 'tel';
    inp.setAttribute('inputmode', 'numeric');
    inp.setAttribute('maxlength', '4');
    inp.autocomplete = 'off';
    inp.placeholder = '••••';
    hero.appendChild(inp);

    var msg = el('p', 'at-pin-msg');
    hero.appendChild(msg);

    var btn = el('button', 'at-main-btn', mode === 'set' ? '이 4자리로 정하기' : '확인');
    btn.onclick = function () { submitPin(inp, btn, msg, mode); };
    hero.appendChild(btn);

    hero.appendChild(el('p', 'at-note', mode === 'set'
      ? '휴대폰 번호 뒤 4자리를 넣으시면 됩니다. 다음부터는 이 4자리로 본인 확인을 합니다.'
      : '다음부터는 이 4자리로 본인 확인을 합니다.'));
    body.appendChild(hero);

    var card = el('section', 'at-card');
    card.appendChild(el('p', 'at-hint', '4자리를 잊으셨다면 교회 성경통독 담당자에게 「비번 초기화」를 부탁해 주세요. 초기화하면 다시 새 4자리를 정할 수 있습니다.'));
    var back = el('button', 'at-link', '다른 이름 고르기');
    back.onclick = function () { A.view = 'pick'; A.me = null; A.pinMode = null; save(LS_ME, null); render(); };
    card.appendChild(back);
    body.appendChild(card);

    inp.addEventListener('input', function () {
      this.value = String(this.value || '').replace(/[^0-9]/g, '').slice(0, 4);
      msg.textContent = '';
    });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') btn.click(); });
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60);
  }

  function submitPin(inp, btn, msg, mode) {
    var name = A.me && A.me.name;
    var pin = String(inp.value || '').replace(/[^0-9]/g, '').slice(0, 4);
    if (!name) return;
    if (!/^\d{4}$/.test(pin)) { msg.textContent = '숫자 4자리를 입력해 주세요.'; return; }
    btn.disabled = true;
    btn.textContent = '확인 중…';
    api(mode === 'set' ? 'setPin' : 'verifyPin', { name: name, pin: pin }).then(function (r) {
      if (r && r.ok) {
        A.me = { name: r.name || name, token: r.token };
        save(LS_ME, A.me);
        A.pinMode = null;
        A.mine = null;
        A.view = 'home';
        toast(mode === 'set' ? '본인 확인 번호를 정했습니다' : '본인 확인되었습니다');
        render();
        refreshMe().then(function () { render(); flushQueue(); }).catch(function () {});
        return;
      }
      btn.disabled = false;
      btn.textContent = mode === 'set' ? '이 4자리로 정하기' : '확인';
      var err = (r && r.error) || '확인하지 못했습니다';
      if (r && (r.already || r.needSet)) {
        A.pinMode = r.needSet ? 'set' : 'verify';
        render();
        var box = $('atPin');
        if (box) box.value = '';
        toast(r.needSet ? '새 4자리를 정해 주세요' : '이미 정하신 4자리를 입력해 주세요');
        return;
      }
      msg.textContent = err;
      inp.value = '';
      try { inp.focus(); } catch (e) {};
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = mode === 'set' ? '이 4자리로 정하기' : '확인';
      msg.textContent = e.message || '연결하지 못했습니다';
    });
  }

  /** 본인 확인 토큰이 더 이상 통하지 않을 때(관리자가 초기화 등) */
  function pinLost(msg) {
    var name = A.me && A.me.name;
    save(LS_ME, null);
    A.me = name ? { name: name } : null;
    A.pinMode = null;
    A.view = A.me ? 'pin' : 'pick';
    render();
    toast(msg || '본인 확인이 필요합니다');
    refreshRoster().then(function () {
      var m = memberOf(name || '');
      if (m && !m.hasPin) A.pinMode = 'set';   // 관리자가 초기화했으면 새 4자리를 정하게
      render();
    }).catch(function () {});
  }

  /* ── 내 출석 ─────────────────────────── */
  function renderHome(body, t) {
    var me = A.me;
    if (!me) { A.view = 'pick'; return renderPick(body, t); }
    var m = A.mine;

    var hero = el('section', 'at-hero at-me');
    var top = el('div', 'at-me-top');
    var nm = el('div', 'at-name');
    nm.appendChild(el('b', null, me.name));
    top.appendChild(nm);
    var juju = m ? m.juju : 0;
    if (juju > 0) top.appendChild(el('span', 'at-badge', juju + '독 완료'));
    hero.appendChild(top);

    var done = m ? m.done : 0;
    var total = m ? m.total : A.total;
    var pct = Math.round(done / total * 1000) / 10;
    var row = el('div', 'at-stat');
    row.appendChild(el('span', null, '완독일수'));
    row.appendChild(el('b', null, done + ' / ' + total + '일'));
    hero.appendChild(row);
    var bar = el('div', 'bar');
    var barI = el('i');
    barI.style.width = pct + '%';
    bar.appendChild(barI);
    hero.appendChild(bar);
    hero.appendChild(el('div', 'at-pct', '진도율 ' + pct + '%'));

    hero.appendChild(checkBlock(t));
    body.appendChild(hero);

    body.appendChild(noteCard(t));
    body.appendChild(myDaysCard(m));
    body.appendChild(recentNotesCard());

    // 설정 줄
    var foot = el('section', 'at-card at-foot');
    var b1 = el('button', 'at-link', '이름 바꾸기');
    b1.onclick = function () { A.view = 'pick'; A.me = null; save(LS_ME, null); render(); };
    var b2 = el('button', 'at-link', '관리자');
    b2.onclick = function () { openAdmin(); };
    foot.appendChild(b1); foot.appendChild(b2);
    body.appendChild(foot);
  }

  function checkBlock(t) {
    var m = A.mine;
    var box = el('div', 'at-check');
    var isDone = false;
    if (m && t.day && m.days) isDone = m.days.indexOf(t.day) >= 0;
    if (t.mode === 'before') {
      box.appendChild(el('div', 'at-note', '개강 전입니다. ' + t.date.getFullYear() + '년 ' + (t.date.getMonth() + 1) + '월 ' + t.date.getDate() + '일부터 시작합니다.'));
      return box;
    }
    if (!t.day) { box.appendChild(el('div', 'at-note', '통독 기간이 끝났습니다.')); return box; }
    var btn = el('button', 'at-main-btn' + (isDone ? ' done' : ''), isDone ? '✓ 오늘 완독 완료' : '오늘 완독 체크');
    btn.onclick = function () { toggleCheck(t, btn); };
    box.appendChild(btn);
    var lbl = t.day + '일차 · ' + (t.date.getMonth() + 1) + '월 ' + t.date.getDate() + '일 (' + WD[t.date.getDay()] + ')';
    if (t.mode === 'sunday') lbl = '주일입니다 · 지난 ' + md(t.date) + '(' + WD[t.date.getDay()] + ') 분';
    box.appendChild(el('div', 'at-note', lbl));
     return box;
  }

  function toggleCheck(t, btn) {
    if (!A.me || !t.day) return;
    var m = A.mine || { days: [] };
    var on = !(m.days && m.days.indexOf(t.day) >= 0);
    btn.disabled = true;
    btn.textContent = on ? '기록 중…' : '취소 중…';
    api(on ? 'check' : 'uncheck', {
      name: A.me.name, day: t.day, date: iso(t.date), pinToken: A.me.token || ''
    }).then(function (r) {
      if (!r || !r.ok) {
        var em = (r && r.error) || '기록하지 못했습니다';
        if (/본인 확인/.test(em)) { pinLost('다시 본인 확인해 주세요'); return; }
        throw serverErr(em);
      }
      if (!A.mine) A.mine = { days: [], done: 0, total: A.total, juju: 0 };
      A.mine.days = A.mine.days || [];
      if (on) { if (A.mine.days.indexOf(t.day) < 0) A.mine.days.push(t.day); A.mine.days.sort(function (a, b) { return a - b; }); }
      else A.mine.days = A.mine.days.filter(function (d) { return d !== t.day; });
      A.mine.done = A.mine.days.length;
      A.mine.juju = r.juju != null ? r.juju : A.mine.juju;
      // 기수 완독! 안내
      if (r.credited) toast('🎉 ' + A.mine.juju + '독 완료! 누적 기록에 남았습니다');
      else toast(on ? t.day + '일차 완독을 기록했습니다' : t.day + '일차 기록을 취소했습니다');
      render();
    }).catch(function (e) {
      if (e && e.server) { btn.disabled = false; render(); toast(e.message); return; }
      btn.disabled = false;
      render();
      queueAdd({ name: A.me.name, day: t.day, date: iso(t.date), on: on, token: A.me.token || '' });
      toast('연결이 불안정해 저장함에 담아 두었습니다. 다시 시도합니다.');
    });
  }

  /* ── 필사노트 ───────────────────────── */
  function noteCard(t) {
    var sec = el('section', 'at-card');
    sec.appendChild(el('h3', null, '필사노트 올리기'));
    sec.appendChild(el('p', 'at-hint', '사진이나 PDF를 올리면 구글 드라이브 「천산 성경통독 / ' + A.me.name + '」 폴더에 저장되고, 시트에도 기록됩니다.'));
    var inp = el('input');
    inp.type = 'file';
    inp.accept = 'image/*,application/pdf';
    inp.id = 'atFile';
    inp.style.display = 'none';
    var btn = el('button', 'at-soft-btn', '사진 · PDF 선택');
    btn.onclick = function () { inp.click(); };
    var state = el('div', 'at-upload');
    state.id = 'atUpload';
    inp.onchange = function () { if (this.files && this.files[0]) upload(this.files[0], t, state); };
    sec.appendChild(inp); sec.appendChild(btn); sec.appendChild(state);
    return sec;
  }

  function resizeImage(file, maxSide, quality) {
    return new Promise(function (resolve) {
      if (!/^image\//.test(file.type)) return resolve(file);
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.width, h = img.height;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        if (scale >= 1 && file.size < 1.2e6) { URL.revokeObjectURL(url); return resolve(file); }
        var c = document.createElement('canvas');
        c.width = Math.round(w * scale); c.height = Math.round(h * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (blob) {
          URL.revokeObjectURL(url);
          if (!blob) return resolve(file);
          resolve(new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', quality || 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || '');
        resolve(s.slice(s.indexOf(',') + 1));
      };
      fr.onerror = function () { reject(new Error('파일을 읽지 못했습니다')); };
      fr.readAsDataURL(file);
    });
  }

  function upload(file, t, stateEl) {
    if (gasBlocked()) { toast(GUARD.msg); return; }
    var maxBytes = 8 * 1024 * 1024;
    var key = 'u' + Date.now() + Math.floor(Math.random() * 1000);
    stateEl.textContent = '준비 중…';
    resizeImage(file, 1800, 0.86).then(function (f) {
      if (f.size > maxBytes) throw new Error('파일이 너무 큽니다 (8MB 이하). 사진은 자동으로 줄이지만 PDF는 8MB 이하만 올릴 수 있습니다.');
      stateEl.textContent = '올리는 중… (창을 닫지 마세요)';
      return fileToBase64(f).then(function (b64) {
        var payload = {
          action: 'upload', key: key, name: A.me.name, pinToken: A.me.token || '',
          day: t.day || '', range: rangeLabel(t.day),
          filename: f.name || ('필사_' + A.me.name + '.jpg'),
          mime: f.type || 'application/octet-stream', data: b64
        };
        return fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        }).then(function (r) {
          return r.json();
        }).then(function (res) {
          if (res && res.ok) {
            showUploaded(stateEl, res);
            return res;
          }
          if (res && /본인 확인/.test(String(res.error || ''))) { pinLost('다시 본인 확인해 주세요'); return res; }
          throw new Error((res && res.error) || '업로드에 실패했습니다');
        }, function () {
          return pollUpload(key, 0, stateEl);   // 응답을 잃으면 상태를 다시 확인
        });
      });
    }).catch(function (e) {
      stateEl.textContent = '';
      toast(e.message || '업로드에 실패했습니다');
    });
  }

  function showUploaded(stateEl, res) {
    stateEl.innerHTML = '';
    stateEl.appendChild(el('div', 'at-ok', '✓ 드라이브에 저장되었습니다'));
    var a = el('a', 'at-link', '파일 열기');
    a.href = res.url; a.target = '_blank'; a.rel = 'noopener';
    stateEl.appendChild(a);
    toast('필사노트를 저장했습니다');
  }

  function pollUpload(key, n, stateEl) {
    return api('uploadStatus', { key: key }).then(function (r) {
      if (r && r.ok) { showUploaded(stateEl, r); return r; }
      if (r && r.error) throw new Error(r.error);
      if (n > 24) throw new Error('저장이 지연되고 있습니다. 잠시 뒤 필사노트 기록을 확인해 주세요.');
      return new Promise(function (res) { setTimeout(res, 2500); }).then(function () { return pollUpload(key, n + 1, stateEl); });
    });
  }

  function myDaysCard(m) {
    var sec = el('section', 'at-card');
    sec.appendChild(el('h3', null, '내 완독 기록'));
    if (!m || !m.days || !m.days.length) {
      sec.appendChild(el('p', 'at-hint', '아직 기록이 없습니다. 오늘 분을 읽고 위 버튼을 눌러 주세요.'));
      return sec;
    }
    sec.appendChild(el('p', 'at-hint', '완독 ' + m.days.length + '일 · 최근 기록부터'));
    var wrap = el('div', 'at-days');
    m.days.slice().reverse().slice(0, 60).forEach(function (d) {
      wrap.appendChild(el('span', 'at-day', d));
    });
    sec.appendChild(wrap);
    return sec;
  }

  function recentNotesCard() {
    var sec = el('section', 'at-card');
    sec.appendChild(el('h3', null, '최근 필사노트'));
    var box = el('div', 'at-notes');
    box.id = 'atNotes';
    box.appendChild(el('p', 'at-hint', '불러오는 중…'));
    sec.appendChild(box);
    api('notes', { limit: 5 }).then(function (r) {
      box.innerHTML = '';
      if (!r || !r.ok || !r.list || !r.list.length) {
        box.appendChild(el('p', 'at-hint', '아직 올린 필사노트가 없습니다.'));
        return;
      }
      r.list.forEach(function (n) {
        var row = el('div', 'at-note-row');
        row.appendChild(el('b', null, n.name));
        row.appendChild(el('span', null, (n.day || '') + (n.range ? ' · ' + n.range : '') + ' · ' + n.at));
        if (n.url) {
          var a = el('a', 'at-link', '열기');
          a.href = n.url; a.target = '_blank'; a.rel = 'noopener';
          row.appendChild(a);
        }
        box.appendChild(row);
      });
    }).catch(function () { box.innerHTML = ''; box.appendChild(el('p', 'at-hint', '불러오지 못했습니다.')); });
    return sec;
  }

  /* ── 미전송 큐 ───────────────────────── */
  function queueAdd(item) {
    var q = load(LS_QUEUE, []) || [];
    q.push(item); save(LS_QUEUE, q);
  }
  function flushQueue() {
    var q = load(LS_QUEUE, []) || [];
    if (!q.length) return;
    var item = q[0];
    api(item.on ? 'check' : 'uncheck', { name: item.name, day: item.day, date: item.date, pinToken: item.token || '' })
      .then(function (r) {
        if (r && r.ok) {
          var rest = q.slice(1); save(LS_QUEUE, rest);
          if (A.me && A.me.name === item.name) refreshMe().then(function () { render(); }).catch(function () {});
          if (rest.length) setTimeout(flushQueue, 800);
        }
      }).catch(function () {});
  }

  /* ── 관리자 ─────────────────────────── */
  function openAdmin() {
    var ad = load(LS_ADMIN, null);
    if (ad && ad.token && ad.exp > Date.now()) {
      A.admin = ad.token; A.view = 'admin'; A.adminTab = 'today';
      render(); loadAdminData();
      return;
    }
    A.view = 'admin'; A.admin = null; A.adminTab = 'login';
    render();
  }

  function renderAdmin(body, t) {
    if (!A.admin || A.adminTab === 'login') return renderLogin(body);
    var back = el('button', 'at-link', '← 내 출석으로');
    back.onclick = function () { A.view = 'home'; render(); };
    body.appendChild(back);
    var tabs = [
      ['today', '완독 현황'], ['juju', '누적 독수'], ['roster', '명단'], ['set', '설정']
    ];
    var bar = el('div', 'at-tabs');
    tabs.forEach(function (x) {
      var b = el('button', 'at-tab' + (A.adminTab === x[0] ? ' on' : ''), x[1]);
      b.onclick = function () { A.adminTab = x[0]; render(); loadAdminData(); };
      bar.appendChild(b);
    });
    body.appendChild(bar);
    var pane = el('div', 'at-admin');
    pane.id = 'atAdminPane';
    body.appendChild(pane);
    pane.appendChild(el('p', 'at-hint', '불러오는 중…'));
  }

  function renderLogin(body) {
    var sec = el('section', 'at-card');
    sec.appendChild(el('h3', null, '관리자'));
    sec.appendChild(el('p', 'at-hint', '관리자 비밀번호를 넣어 주세요. (기본 1004 · 설정에서 바꿀 수 있습니다)'));
    var inp = el('input', 'at-input');
    inp.type = 'password';
    inp.id = 'atPw';
    inp.placeholder = '비밀번호';
    var b = el('button', 'at-main-btn', '들어가기');
    var msg = el('p', 'at-hint');
    b.onclick = function () {
      b.disabled = true;
      api('adminLogin', { pw: inp.value }).then(function (r) {
        b.disabled = false;
        if (!r || !r.ok) { msg.textContent = (r && r.error) || '비밀번호가 맞지 않습니다'; return; }
        A.admin = r.token;
        save(LS_ADMIN, { token: r.token, exp: Date.now() + (r.ttl || 21600) * 1000 });
        A.adminTab = 'today';
        render(); loadAdminData();
      }).catch(function (e) { b.disabled = false; msg.textContent = e.message; });
    };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') b.click(); });
    sec.appendChild(inp); sec.appendChild(b); sec.appendChild(msg);
    var back = el('button', 'at-link', '← 내 출석으로');
    back.onclick = function () { A.view = 'home'; render(); };
    sec.appendChild(back);
    body.appendChild(sec);
  }

  var adminCache = {};
  function loadAdminData() {
    if (!A.admin) return;
    var tab = A.adminTab;
    if (tab === 'today') {
      var t = dayForToday();
      var from = A.adminRange === 'week' ? Math.max(1, t.day - ((t.day - 1) % 6)) : t.day;
      var to = A.adminRange === 'week' ? Math.min(A.total, from + 5) : t.day;
      if (!t.day) { adminCache.today = { from: 0, to: 0, list: [] }; paintAdminPane(); return; }
      api('range', { from: from, to: to }).then(function (r) {
        adminCache.today = { from: from, to: to, list: sortRoster_((r && r.list) || []) };
        paintAdminPane();
      }).catch(function () { paintAdminPane('명단을 불러오지 못했습니다'); });
    }
    if (tab === 'juju') {
      // 명예의 전당: 누적완독기록 탭 전체(jujuList). 시트 새 버전 배포 전(알 수 없는 action)이면
      // 자동으로 Supabase 1~4기 누적 기록으로 같은 화면을 띄운다.
      adminCache.jujuFallback = false;
      api('jujuList').then(function (r) {
        if (!r || !r.ok) {
          var em = String((r && r.error) || '');
          if (/알 수 없는 action/.test(em)) return jujuFromSupabase_();
          throw new Error(em || '누적 기록을 불러오지 못했습니다');
        }
        adminCache.juju = mapJujuRows_(r.list || []);
        adminCache.jujuFallback = false;
        paintAdminPane();
      }).catch(function (e) { paintAdminPane((e && e.message) || '불러오지 못했습니다'); });
    }
    if (tab === 'set') {
      api('ping').then(function (r) {
        adminCache.ping = r || {};
        paintAdminPane();
      }).catch(function () { paintAdminPane('연동 상태를 확인하지 못했습니다'); });
    }
    if (tab === 'roster') {
      paintAdminPane();
      if (!A.rosterTs || Date.now() - A.rosterTs > 60000) {
        refreshRoster().then(function () { paintAdminPane(); }).catch(function () {});
      }
    }
  }

  function paintAdminPane(err) {
    var pane = $('atAdminPane');
    if (!pane) return;
    pane.innerHTML = '';
    if (err) { pane.appendChild(el('p', 'at-hint', err)); }
    if (A.adminTab === 'today') return paintToday(pane);
    if (A.adminTab === 'juju') return paintJuju(pane);
    if (A.adminTab === 'roster') return paintRoster(pane);
    if (A.adminTab === 'set') return paintSettings(pane);
  }

  function paintToday(pane) {
    var d = adminCache.today;
    var seg = el('div', 'at-seg');
    [['today', '오늘'], ['week', '이번 주']].forEach(function (x) {
      var b = el('button', 'at-seg-btn' + (A.adminRange === x[0] ? ' on' : ''), x[1]);
      b.onclick = function () { A.adminRange = x[0]; loadAdminData(); };
      seg.appendChild(b);
    });
    pane.appendChild(seg);

    if (!d) return;
    if (!d.from) { pane.appendChild(el('p', 'at-hint', '개강 전입니다.')); return; }

    var list = sortRoster_(d.list);
    var done = list.filter(function (m) { return m.cnt > 0; });
    var miss = list.filter(function (m) { return m.cnt === 0; });

    var head = el('div', 'at-counts');
    head.appendChild(el('span', 'at-cnt ok', '완독 ' + done.length));
    head.appendChild(el('span', 'at-cnt no', '미독 ' + miss.length));
    head.appendChild(el('span', 'at-cnt', '전체 ' + list.length));
    pane.appendChild(head);

    var lbl = d.from === d.to ? (d.from + '일차') : (d.from + '~' + d.to + '일차');
    pane.appendChild(el('p', 'at-hint', lbl + ' 기준 · 한 번이라도 완독한 사람'));

    pane.appendChild(nameGrid('완독', done, 'ok'));
    pane.appendChild(nameGrid('미독', miss, 'no'));

    var btn = el('button', 'at-soft-btn', '미독자 명단 복사');
    btn.onclick = function () {
      var txt = miss.map(function (m) { return m.n; }).join(', ');
      copyText(txt || '미독자 없음');
    };
    pane.appendChild(btn);
  }

  function nameGrid(title, arr, cls) {
    var box = el('div', 'at-grp');
    box.appendChild(el('div', 'at-grp-head ' + cls, title + ' ' + arr.length + '명'));
    var g = el('div', 'at-namechips');
    arr.forEach(function (m) {
      var c = el('span', 'at-nchip ' + cls, m.n);
      g.appendChild(c);
    });
    box.appendChild(g);
    return box;
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('복사했습니다'); },
        function () { fallbackCopy(txt); });
    } else fallbackCopy(txt);
  }
  function fallbackCopy(txt) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('복사했습니다'); } catch (e) { toast('복사하지 못했습니다'); }
    document.body.removeChild(ta);
  }

  /* ── 누적 독수 · 완주 명예의 전당 ───────── */
  var HALL = { lv: 'all', q: '', addOpen: false, addName: '', addCount: '' };
  function normName_(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  function jujuBucket(c) { c = Math.max(0, Number(c) || 0); return c >= 5 ? 5 : c; }
  function jujuLevelLabel(lv) { return lv >= 5 ? '5독 이상' : lv + '독'; }
  function jujuSorted(list) {
    return (list || []).slice().sort(function (a, b) {
      return (b.c || 0) - (a.c || 0) || cmpName_(a.n, b.n);
    });
  }
  function jujuDateShort(d) {
    d = String(d || '');
    return d.length >= 10 ? Number(d.slice(5, 7)) + '.' + d.slice(8, 10) : d;
  }
  function mapJujuRows_(rows) {
    return (rows || []).map(function (j) {
      return {
        n: String((j && (j.n != null ? j.n : j.name)) || '').trim(),
        c: Number(j && (j.c != null ? j.c : j.count)) || 0,
        date: String((j && (j.date || j.updated_at)) || '').slice(0, 10),
        cohort: String((j && j.cohort) || '')
      };
    }).filter(function (j) { return j.n; });
  }
  /* 시트 새 버전(jujuList) 배포 전에는 Supabase 1~4기 누적 기록으로 같은 화면을 띄운다 */
  function jujuFromSupabase_() {
    return sbGet('chunsan_juju', '?select=name,count,updated_at').then(function (list) {
      adminCache.juju = mapJujuRows_(list);
      adminCache.jujuFallback = true;
      paintAdminPane();
    });
  }

  function paintJuju(pane) {
    var source = adminCache.juju;
    if (!source) return;
    var sorted = jujuSorted(source);
    var people = sorted.filter(function (m) { return (m.c || 0) > 0; });
    var dist = {};
    people.forEach(function (m) { var b = jujuBucket(m.c); dist[b] = (dist[b] || 0) + 1; });
    var levels = Object.keys(dist).map(Number).sort(function (a, b) { return b - a; });
    if (HALL.lv !== 'all' && levels.indexOf(Number(HALL.lv)) < 0) HALL.lv = 'all';

    var hall = el('section', 'at-hall');
    hall.id = 'atHall';

    var top = el('div', 'at-hall-top');
    var title = el('div', 'at-hall-title');
    title.appendChild(el('span', 'at-hall-cup', '🏆'));
    var tbox = el('div', 'at-hall-tbox');
    tbox.appendChild(el('h3', null, '완주 명예의 전당'));
    tbox.appendChild(el('p', 'at-hall-sub', '성경을 끝까지 완주한 분들'));
    title.appendChild(tbox);
    top.appendChild(title);
    var total = el('div', 'at-hall-total');
    total.appendChild(el('b', null, String(people.length)));
    total.appendChild(el('span', null, '명'));
    top.appendChild(total);
    hall.appendChild(top);

    if (adminCache.jujuFallback) {
      hall.appendChild(el('p', 'at-hall-note', '※ 시트 새 버전 배포 전이라 1~4기 누적 기준으로 표시 중입니다'));
    }

    var chipWrap = el('div', 'at-hall-chips');
    chipWrap.setAttribute('role', 'tablist');
    var chipBtns = [];
    var defs = [{ key: 'all', label: '전체', n: people.length }];
    levels.forEach(function (lv) { defs.push({ key: String(lv), label: jujuLevelLabel(lv), n: dist[lv] }); });
    defs.forEach(function (d) {
      var b = el('button', 'at-hch' + (HALL.lv === d.key ? ' on' : ''));
      b.type = 'button';
      b.appendChild(document.createTextNode(d.label + ' '));
      b.appendChild(el('i', null, String(d.n)));
      b.setAttribute('aria-pressed', HALL.lv === d.key ? 'true' : 'false');
      b.onclick = function () {
        HALL.lv = d.key;
        chipBtns.forEach(function (x) {
          x.btn.classList.toggle('on', x.key === HALL.lv);
          x.btn.setAttribute('aria-pressed', x.key === HALL.lv ? 'true' : 'false');
        });
        draw();
      };
      chipBtns.push({ key: d.key, btn: b });
      chipWrap.appendChild(b);
    });
    hall.appendChild(chipWrap);

    var tools = el('div', 'at-hall-tools');
    var inp = el('input', 'at-hall-search');
    inp.type = 'search';
    inp.id = 'atHallSearch';
    inp.placeholder = '이름 검색';
    inp.setAttribute('aria-label', '명예의 전당 이름 검색');
    inp.value = HALL.q;
    var count = el('span', 'at-hall-count');
    count.id = 'atHallCount';
    tools.appendChild(inp);
    tools.appendChild(count);
    hall.appendChild(tools);

    /* 빠진 이름 추가 — 누적완독기록에 없는 이름이면 adjust_ 가 새 행으로 넣는다 */
    var addWrap = el('div', 'at-hall-add');
    var addToggle = el('button', 'at-hall-addtoggle' + (HALL.addOpen ? ' on' : ''));
    addToggle.type = 'button';
    addToggle.id = 'atHallAddToggle';
    addToggle.setAttribute('aria-expanded', HALL.addOpen ? 'true' : 'false');
    addToggle.setAttribute('aria-controls', 'atHallAddBox');
    addToggle.textContent = HALL.addOpen ? '− 닫기' : '+ 성도 추가';
    addToggle.onclick = function () {
      HALL.addOpen = !HALL.addOpen;
      if (!HALL.addOpen) { HALL.addName = ''; HALL.addCount = ''; }
      paintAdminPane();
      if (HALL.addOpen) {
        var f = $('atHallAddName');
        if (f) { try { f.focus(); } catch (e) {} }
      }
    };
    addWrap.appendChild(addToggle);
    hall.appendChild(addWrap);

    if (HALL.addOpen) {
      var box = el('div', 'at-hall-addbox');
      box.id = 'atHallAddBox';
      var form = el('div', 'at-hall-addrow');
      var nameInp = el('input', 'at-hall-addname');
      nameInp.type = 'text';
      nameInp.id = 'atHallAddName';
      nameInp.placeholder = '이름';
      nameInp.setAttribute('aria-label', '추가할 성도 이름');
      nameInp.setAttribute('autocomplete', 'off');
      nameInp.value = HALL.addName;
      var countSel = el('select', 'at-hall-addcount');
      countSel.id = 'atHallAddCount';
      countSel.setAttribute('aria-label', '독수 선택');
      var defCount = (HALL.lv !== 'all' && Number(HALL.lv) >= 1 && Number(HALL.lv) <= 5) ? Number(HALL.lv) : 1;
      if (HALL.addCount && Number(HALL.addCount) >= 1 && Number(HALL.addCount) <= 5) defCount = Number(HALL.addCount);
      for (var lv = 1; lv <= 5; lv++) {
        var opt = el('option', null, lv + '독');
        opt.value = String(lv);
        if (lv === defCount) opt.selected = true;
        countSel.appendChild(opt);
      }
      var addBtn = el('button', 'at-hall-addgo', '추가');
      addBtn.type = 'button';
      addBtn.id = 'atHallAddSubmit';
      form.appendChild(nameInp); form.appendChild(countSel); form.appendChild(addBtn);
      box.appendChild(form);
      box.appendChild(el('p', 'at-hall-addhint', '이미 명예의 전당에 있는 이름은 덮어쓰지 않고 안내합니다.'));
      hall.appendChild(box);

      var revealRow = function (nm) {
        try {
          var cards = document.querySelectorAll('#atHallGrid .at-hall-card');
          var node = null;
          for (var i = 0; i < cards.length; i++) if (cards[i].getAttribute('data-n') === nm) { node = cards[i]; break; }
          var rows = document.querySelectorAll('#atJujuTable .at-trow');
          var row = null;
          for (var j = 0; j < rows.length; j++) if (rows[j].getAttribute('data-n') === nm) { row = rows[j]; break; }
          if (node) { node.classList.add('flash'); try { node.scrollIntoView({ block: 'center' }); } catch (e) {} }
          if (row) row.classList.add('flash');
          setTimeout(function () {
            if (node) node.classList.remove('flash');
            if (row) row.classList.remove('flash');
          }, 2200);
        } catch (e) {}
      };
      var submitAdd = function () {
        var name = String(nameInp.value || '').trim();
        var cnt = Number(countSel.value) || 1;
        HALL.addName = nameInp.value; HALL.addCount = String(cnt);
        if (!name) { toast('이름을 입력해 주세요'); try { nameInp.focus(); } catch (e) {} return; }
        var key = normName_(name);
        var list = adminCache.juju || [];
        var dup = null;
        for (var i = 0; i < list.length; i++) if (normName_(list[i].n) === key) { dup = list[i]; break; }
        if (dup) {
          toast('이미 ' + (dup.c || 0) + '독으로 등록된 이름입니다');
          HALL.q = dup.n;
          if (HALL.lv !== 'all' && Number(HALL.lv) !== jujuBucket(dup.c)) HALL.lv = 'all';
          paintAdminPane();
          revealRow(dup.n);
          return;
        }
        if (addBtn.disabled) return;
        addBtn.disabled = true;
        addBtn.textContent = '추가 중…';
        api('adjust', { token: A.admin, name: name, count: cnt, note: '수동 추가' }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || '추가하지 못했습니다');
          var arr = adminCache.juju || (adminCache.juju = []);
          var hit = null;
          for (var j = 0; j < arr.length; j++) if (normName_(arr[j].n) === key) { hit = arr[j]; break; }
          if (hit) hit.c = cnt; else arr.push({ n: name, c: cnt, date: '', cohort: '' });
          HALL.addOpen = false; HALL.addName = ''; HALL.addCount = '';
          HALL.q = '';
          if (HALL.lv !== 'all' && Number(HALL.lv) !== jujuBucket(cnt)) HALL.lv = 'all';
          paintAdminPane();
          revealRow(name);
          toast(adminCache.jujuFallback
            ? '시트에 추가했습니다 (Apps Script 새 버전 배포 후에는 새로고침해도 그대로 보입니다)'
            : (name + ' 님을 ' + cnt + '독으로 추가했습니다'));
        }).catch(function (e) {
          if (addBtn && addBtn.parentNode) { addBtn.disabled = false; addBtn.textContent = '추가'; }
          toast((e && e.message) || '추가하지 못했습니다');
        });
      };
      nameInp.addEventListener('input', function () { HALL.addName = this.value; });
      countSel.addEventListener('change', function () { HALL.addCount = this.value; });
      addBtn.onclick = function () { submitAdd(); };
      nameInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitAdd(); } });
    }

    var grid = el('div', 'at-hall-grid');
    grid.id = 'atHallGrid';
    hall.appendChild(grid);
    pane.appendChild(hall);

    var manual = el('div', 'at-manual');
    manual.appendChild(el('h4', 'at-h4', '누적 독수 직접 고치기'));
    manual.appendChild(el('p', 'at-hint', '−/+ 로 고치거나 × 로 누적 기록에서 지웁니다. 위 칩 필터·검색에 맞춰 함께 좁혀집니다.'));
    var tbl = el('div', 'at-table');
    tbl.id = 'atJujuTable';
    manual.appendChild(tbl);
    var mcount = el('p', 'at-hint');
    mcount.id = 'atJujuCount';
    manual.appendChild(mcount);
    pane.appendChild(manual);

    function draw() {
      var q = HALL.q.trim();
      var shown = sorted.filter(function (m) {
        if (HALL.lv !== 'all' && jujuBucket(m.c) !== Number(HALL.lv)) return false;
        if (q && String(m.n).indexOf(q) < 0) return false;
        return true;
      });
      var cards = shown.filter(function (m) { return (m.c || 0) > 0; });
      count.textContent = cards.length + '명';

      grid.innerHTML = '';
      if (!cards.length) {
        grid.appendChild(el('p', 'at-empty', q ? ('‘' + q + '’에 해당하는 분이 없습니다.')
          : (HALL.lv !== 'all' ? '이 독수에 해당하는 분이 아직 없습니다.' : '아직 완주한 분이 없습니다.')));
      }
      cards.forEach(function (m) {
        var card = el('div', 'at-hall-card lv' + jujuBucket(m.c));
        card.setAttribute('data-n', m.n);
        card.title = m.n + ' · ' + (m.c || 0) + '독' + (m.date ? ' · 최근 완독 ' + m.date : '');
        card.appendChild(el('span', 'at-hall-nm', m.n));
        var sub = (m.c || 0) + '독';
        if (m.date) sub += ' · ' + jujuDateShort(m.date);
        card.appendChild(el('span', 'at-hall-sub2', sub));
        grid.appendChild(card);
      });

      tbl.innerHTML = '';
      shown.forEach(function (m) {
        var row = el('div', 'at-trow');
        row.setAttribute('data-n', m.n);
        row.title = (m.date ? '최근 완독 ' + m.date : '') + (m.cohort ? ' · ' + m.cohort : '');
        row.appendChild(el('span', 'at-tname', m.n));
        var ctrl = el('div', 'at-jctrl');
        var minus = el('button', 'at-mini', '−');
        var val = el('b', 'at-jval', (m.c || 0) + '독');
        var plus = el('button', 'at-mini', '+');
        minus.onclick = function () { adjust(m.n, Math.max(0, (m.c || 0) - 1)); };
        plus.onclick = function () { adjust(m.n, (m.c || 0) + 1); };
        ctrl.appendChild(minus); ctrl.appendChild(val); ctrl.appendChild(plus);
        row.appendChild(ctrl);
        var del = el('button', 'at-mini at-mini-del', '×');
        del.title = '누적 기록에서 지우기';
        del.onclick = function () { delJuju(m.n); };
        row.appendChild(del);
        tbl.appendChild(row);
      });
      if (!shown.length) tbl.appendChild(el('p', 'at-hint', '해당하는 이름이 없습니다.'));
      mcount.textContent = '고치기 목록 ' + shown.length + '명 · 전체 ' + source.length + '명';
    }

    inp.addEventListener('input', function () { HALL.q = this.value; draw(); });
    draw();
  }

  function adjust(name, count) {
    api('adjust', { token: A.admin, name: name, count: count }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '수정하지 못했습니다');
      var list = adminCache.juju || [];
      list.forEach(function (m) { if (m.n === name) m.c = count; });
      paintAdminPane();
      toast(name + ' ' + count + '독');
    }).catch(function (e) { toast(e.message); });
  }

  function delJuju(name) {
    api('delJuju', { token: A.admin, name: name }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '지우지 못했습니다');
      adminCache.juju = (adminCache.juju || []).filter(function (m) { return m.n !== name; });
      paintAdminPane();
      toast(name + ' 누적 기록을 지웠습니다');
    }).catch(function (e) { toast(e.message); });
  }

  function paintRoster(pane) {
    pane.appendChild(el('p', 'at-hint', '카톡·엑셀 명단을 그대로 붙여 넣으세요. 한 줄에 한 이름이면 됩니다.'));
    var ta = el('textarea', 'at-textarea');
    ta.id = 'atRosterText';
    ta.placeholder = '김철수\n이영희\n박민수\n…';
    pane.appendChild(ta);
    var prev = el('p', 'at-hint');
    prev.id = 'atParsePrev';
    var btn = el('button', 'at-main-btn', '명단 등록');
    var btnDel = el('button', 'at-soft-btn', '명단 전체 새로 시작 (기수 초기화)');
    pane.appendChild(btn);
    pane.appendChild(prev);
    pane.appendChild(importButtons(ta, pane));

    ta.addEventListener('input', function () {
      var parsed = parseRoster(this.value);
      prev.textContent = parsed.length ? parsed.length + '명 인식 · ' + parsed.slice(0, 4).map(function (p) {
        return p.name;
      }).join(', ') + (parsed.length > 4 ? ' …' : '') : '';
    });

    btn.onclick = function () {
      var parsed = parseRoster(ta.value);
      if (!parsed.length) { toast('등록할 이름이 없습니다'); return; }
      btn.disabled = true;
      api('register', { token: A.admin, list: parsed }).then(function (r) {
        btn.disabled = false;
        if (!r || !r.ok) throw new Error((r && r.error) || '등록하지 못했습니다');
        toast('등록 완료 · 새로 ' + r.added + '명, 갱신 ' + r.updated + '명, 전체 ' + r.total + '명');
        ta.value = ''; prev.textContent = '';
        // refreshRoster 가 A.roster 를 가나다순으로 정리하므로, 다시 그리면 새 이름이 맨 뒤가 아니라
        // 제 가나다순 자리에 바로 들어간다.
        return refreshRoster().then(function () { render(); loadAdminData(); });
      }).catch(function (e) { btn.disabled = false; toast(e.message); });
    };

    // 기수 초기화
    var box = el('div', 'at-danger');
    box.appendChild(el('h4', null, '기수 초기화'));
    box.appendChild(el('p', 'at-hint', '출석표의 명단과 일일 진도만 지웁니다. 누적 완독 기록(1독·2독…)은 그대로 남습니다.'));
    var row = el('div', 'at-two');
    var i1 = el('input', 'at-input'); i1.placeholder = '새 기수 (예: 6기)'; i1.value = A.cohort;
    var i2 = el('input', 'at-input'); i2.type = 'date'; i2.value = A.startISO;
    row.appendChild(i1); row.appendChild(i2);
    box.appendChild(row);
    var cInp = el('input', 'at-input'); cInp.placeholder = '확인을 위해 RESET 입력';
    box.appendChild(cInp);
    var dBtn = el('button', 'at-danger-btn', '초기화 실행');
    dBtn.onclick = function () {
      if (cInp.value.trim().toUpperCase() !== 'RESET') { toast('확인 문구 RESET 을 입력해 주세요'); return; }
      dBtn.disabled = true;
      api('reset', { token: A.admin, confirm: 'RESET', cohort: i1.value.trim(), start: i2.value }).then(function (r) {
        dBtn.disabled = false;
        if (!r || !r.ok) throw new Error((r && r.error) || '초기화하지 못했습니다');
        toast('초기화했습니다 · ' + r.cohort + ' 시작 ' + r.start);
        A.cohort = r.cohort; A.startISO = r.start; A.me = null; save(LS_ME, null);
        A.view = 'pick';
        return refreshRoster().then(function () { render(); });
      }).catch(function (e) { dBtn.disabled = false; toast(e.message); });
    };
    box.appendChild(dBtn);
    pane.appendChild(box);

    // 개별 삭제
    pane.appendChild(el('h4', 'at-h4', '개별 삭제'));
    var del = el('input', 'at-input');
    del.placeholder = '이름';
    var delBtn = el('button', 'at-soft-btn', '삭제');
    delBtn.onclick = function () {
      if (!del.value.trim()) return;
      api('delMember', { token: A.admin, name: del.value.trim() }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || '삭제하지 못했습니다');
        toast(r.name + ' 삭제 · 전체 ' + r.total + '명');
        del.value = '';
        return refreshRoster().then(function () { paintAdminPane(); });
      }).catch(function (e) { toast(e.message); });
    };
    var row2 = el('div', 'at-two');
    row2.appendChild(del); row2.appendChild(delBtn);
    pane.appendChild(row2);

    // 회원 비밀번호(PIN) 관리
    pane.appendChild(el('h4', 'at-h4', '회원 비밀번호 (휴대폰 뒤 4자리)'));
    pane.appendChild(el('p', 'at-hint', '성도가 처음 이름을 고를 때 정한 4자리입니다. 잊었다고 하면 「비번 초기화」를 누르세요. 다음 접속 때 새로 정합니다.'));
    var pf = el('input', 'at-input');
    pf.placeholder = '이름 검색';
    pane.appendChild(pf);
    var plist = el('div', 'at-table at-pinlist');
    pane.appendChild(plist);

    function drawPins(q) {
      plist.innerHTML = '';
      var items = sortRoster_(A.roster.filter(function (m) { return !q || m.n.indexOf(q) >= 0; }));
      if (!items.length) {
        plist.appendChild(el('p', 'at-hint', A.roster.length ? '해당하는 이름이 없습니다.' : '등록된 이름이 없습니다.'));
        return;
      }
      items.forEach(function (m) {
        var row = el('div', 'at-trow');
        var nm = el('div', 'at-pinrow-nm');
        nm.appendChild(el('span', 'at-tname', m.n));
        nm.appendChild(el('span', 'at-pinstat' + (m.hasPin ? ' on' : ''), m.hasPin ? 'PIN 설정됨' : '아직 없음'));
        row.appendChild(nm);
        var b = el('button', 'at-mini at-pinreset', '비번 초기화');
        b.disabled = !m.hasPin;
        b.onclick = function () { resetMemberPin(m); };
        row.appendChild(b);
        plist.appendChild(row);
      });
    }
    drawPins('');
    pf.addEventListener('input', function () { drawPins(this.value.trim()); });

    pane.appendChild(el('p', 'at-hint', '현재 ' + A.roster.length + '명'));
  }

  function resetMemberPin(m) {
    if (!window.confirm(m.n + ' 님의 비밀번호를 초기화할까요?\n다음 접속 때 휴대폰 뒤 4자리를 새로 정합니다.')) return;
    api('resetPin', { token: A.admin, name: m.n }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '초기화하지 못했습니다');
      m.hasPin = false;
      toast(m.n + ' 님의 비밀번호를 초기화했습니다');
      return refreshRoster().then(function () { paintAdminPane(); });
    }).catch(function (e) { toast(e.message); });
  }

  /* ── 지난 기수(4기) 자료 읽어 오기 ───────── */
  var SB = 'https://xgkskkwpmukfjlcbgylv.supabase.co/rest/v1';
  var SBK = 'sb_publishable_KTG9l2yhPQOD9r89n3GmwA_CNH5QQNk';
  function sbGet(table, query) {
    if (gasBlocked()) return Promise.reject(new Error(GUARD.msg));
    return fetch(SB + '/' + table + (query || ''), {
      headers: { apikey: SBK, Authorization: 'Bearer ' + SBK }
    }).then(function (r) {
      if (!r.ok) throw new Error('4기 자료를 읽지 못했습니다 (' + r.status + ')');
      return r.json();
    });
  }

  function importButtons(ta, pane) {
    var box = el('div', 'at-two');
    var b1 = el('button', 'at-soft-btn', '4기 명단 가져오기');
    b1.onclick = function () {
      b1.disabled = true; b1.textContent = '불러오는 중…';
      sbGet('chunsan_members', '?select=name').then(function (list) {
        var names = list.map(function (m) { return String(m.name || '').trim(); })
          .filter(function (n) { return n && !/테스트|확인용/.test(n); });
        ta.value = names.join('\n');
        ta.dispatchEvent(new Event('input'));
        b1.disabled = false; b1.textContent = names.length + '명 불러옴';
      }).catch(function (e) {
        b1.disabled = false; b1.textContent = '4기 명단 가져오기';
        toast(e.message);
      });
    };
    var b2 = el('button', 'at-soft-btn', '1~4기 전체 누적 독수 가져오기');
    var loaded = null;
    b2.onclick = function () {
      if (loaded) {
        b2.disabled = true; b2.textContent = '적용 중…';
        api('seedJuju', { token: A.admin, list: loaded }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || '적용하지 못했습니다');
          toast('누적 독수 반영 · 새로 ' + r.added + '명, 갱신 ' + r.updated + '명');
          loadAdminData();
        }).catch(function (e) { b2.disabled = false; b2.textContent = '1~4기 전체 누적 독수 가져오기'; toast(e.message); });
        return;
      }
      b2.disabled = true; b2.textContent = '불러오는 중…';
      sbGet('chunsan_juju', '?select=name,count,updated_at').then(function (list) {
        loaded = list.map(function (j) {
          return { name: String(j.name || '').trim(), count: Number(j.count) || 0,
                   date: String(j.updated_at || '').slice(0, 10), cohort: '4기 이전' };
        }).filter(function (j) { return j.name && j.count > 0; });
        b2.disabled = false;
        b2.textContent = loaded.length + '명 적용하기';
      }).catch(function (e) {
        b2.disabled = false; b2.textContent = '1~4기 전체 누적 독수 가져오기';
        toast(e.message);
      });
    };
    box.appendChild(b1); box.appendChild(b2);
    return box;
  }

  function parseRoster(text) {
    var out = [], seen = {};
    var TEAM = /^(?:\d+조|[가-힣]조|조\d+|.{1,4}팀|.{1,4}반)$/;
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      line = line.replace(/^\d+[\.\)]\s*/, '');
      var parts = line.split(/[,\t|]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (parts.length === 1) parts = parts[0].split(/\s+/).filter(Boolean);
      // 예전 「1조 김철수」 표기가 붙어 있어도 이름만 남긴다.
      var teamIdx = -1, teamCount = 0;
      parts.forEach(function (p, i) {
        if (TEAM.test(p)) { teamCount++; if (teamIdx < 0) teamIdx = i; }
      });
      var nameParts = teamCount === 1 ? parts.filter(function (p, i) { return i !== teamIdx; }) : parts;
      var name = nameParts.join('').replace(/\s+/g, '');
      if (!name) return;
      if (seen[name]) return;
      seen[name] = 1;
      out.push({ name: name });
    });
    return out;
  }

  function paintSettings(pane) {
    var p = adminCache.ping || {};
    var card = el('div', 'at-card');
    card.appendChild(el('h3', null, '연동 상태'));
    var rows = [
      ['기수', p.cohort || A.cohort],
      ['시작일', p.start || A.startISO],
      ['총 일차', (p.total || A.total) + '일'],
      ['등록 인원', (p.members != null ? p.members : A.roster.length) + '명'],
      ['오늘', p.today || '', ],
      ['오늘 일차', p.todayDay ? p.todayDay + '일차' : '개강 전'],
      ['마지막 기록', p.updated ? String(p.updated) : '-']
    ];
    rows.forEach(function (r) {
      var row = el('div', 'at-kv');
      row.appendChild(el('span', null, r[0]));
      row.appendChild(el('b', null, String(r[1])));
      card.appendChild(row);
    });
    if (p.sheetUrl) {
      var a = el('a', 'at-soft-btn', '구글 시트 열기');
      a.href = p.sheetUrl; a.target = '_blank'; a.rel = 'noopener';
      a.style.display = 'block'; a.style.textAlign = 'center'; a.style.textDecoration = 'none';
      card.appendChild(a);
    }
    pane.appendChild(card);

    var pw = el('div', 'at-card');
    pw.appendChild(el('h3', null, '관리자 비밀번호 변경'));
    var inp = el('input', 'at-input');
    inp.type = 'password'; inp.placeholder = '새 비밀번호 (4자 이상)';
    var b = el('button', 'at-soft-btn', '바꾸기');
    b.onclick = function () {
      api('changePw', { token: A.admin, pw: inp.value }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || '변경하지 못했습니다');
        toast('비밀번호를 바꿨습니다'); inp.value = '';
      }).catch(function (e) { toast(e.message); });
    };
    pw.appendChild(inp); pw.appendChild(b);
    pane.appendChild(pw);

    var out = el('button', 'at-link', '관리자 로그아웃');
    out.onclick = function () {
      A.admin = null; save(LS_ADMIN, null); A.view = 'home'; render();
    };
    pane.appendChild(out);
  }

  /* ── 연결 ───────────────────────────── */
  function bind() {
    var open = $('btnAttend');
    if (open) open.addEventListener('click', openPane);
    $('atClose').addEventListener('click', closePane);
    $('atAdminBtn').addEventListener('click', function () {
      if (A.admin) { A.view = 'admin'; A.adminTab = 'today'; render(); loadAdminData(); }
      else openAdmin();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('attendPane').classList.contains('open')) closePane();
    });
  }

  function boot() {
    var s = load('td5.settings.v1', {}) || {};
    A.startISO = s.startDate || '2027-01-04';
    A.cohort = s.cohort || '5기';
    bind();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
