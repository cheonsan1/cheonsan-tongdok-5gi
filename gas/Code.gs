/**
 * 천산 성경통독 — 출석 · 누적완독 · 필사노트 API (Google Apps Script)
 * 시트: 천산 성경통독 5기 출석·누적표  (admin@cheonsan.org 드라이브)
 * 앱: https://cheonsan1.github.io/cheonsan-tongdok-5gi/
 *
 * 통신은 JSONP(GET) 로 합니다.  ?action=...&p=<base64(JSON)>&cb=<callback>
 * 파일 업로드만 POST(text/plain) 로 보내고, 결과는 action=uploadStatus 로 받아 갑니다.
 */

var SHEET_ID = '1jyUExLPJGXdowlPqksae5hxlaW1PAQoeSVAw4WT0YGc';
var ROOT_FOLDER_ID = '1tyjIUbH-IZSAGJ5vN8kDVyTAcyqGfNkU';

var SH = { dash: '대시보드', main: '출석표', juju: '누적완독기록', notes: '필사노트', conf: '설정', pin: '회원PIN' };
var DAY_COL_START = 6;      // F열 = 1일차
var FIX_COLS = 5;           // A 이름 · B 누적독수 · C 완독일수 · D 진도율 · E 최근완독일
var MAX_ROWS = 400;
var DEFAULT_PW = '1004';

/* ───────────────────────── 공통 ───────────────────────── */

function ss_() { return SpreadsheetApp.openById(SHEET_ID); }
function sh_(name) {
  var s = ss_().getSheetByName(name);
  if (!s) throw new Error('시트를 찾지 못했습니다: ' + name);
  return s;
}
function norm_(s) { return String(s == null ? '' : s).replace(/\s+/g, '').trim(); }
function iso_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}
function now_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}
function num_(v) { var n = Number(v); return isNaN(n) ? 0 : n; }

function confMap_() {
  var v = sh_(SH.conf).getDataRange().getValues();
  var m = {};
  for (var i = 1; i < v.length; i++) if (v[i][0]) m[String(v[i][0]).trim()] = v[i][1];
  return m;
}
function setConf_(key, val) {
  var s = sh_(SH.conf);
  var last = s.getLastRow();
  var v = last > 1 ? s.getRange(2, 1, last - 1, 2).getValues() : [];
  for (var i = 0; i < v.length; i++) {
    if (String(v[i][0]).trim() === key) { s.getRange(i + 2, 2).setValue(val); return; }
  }
  s.appendRow([key, val]);
}
function cohort_() { return String(confMap_()['기수'] || '5기'); }
function startDate_() {
  var v = confMap_()['시작일'];
  if (v instanceof Date) return v;
  var d = new Date(String(v));
  return isNaN(d.getTime()) ? new Date('2027-01-04T00:00:00') : d;
}
function totalDays_() { return num_(confMap_()['총일차'] || 150); }

/** 시작일부터 주일(일요일)을 빼고 총일차만큼의 날짜 배열 */
function planDates_() {
  var out = [], d = new Date(startDate_().getTime()), total = totalDays_(), guard = 0;
  while (out.length < total && guard++ < 1000) {
    if (d.getDay() !== 0) out.push(new Date(d.getTime()));
    d.setDate(d.getDate() + 1);
  }
  return out;
}
/** 'YYYY-MM-DD' → 일차(1~) · 계획 밖이면 0 */
function dayOf_(isoStr) {
  var dates = planDates_();
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr || ''));
  if (!m) return 0;
  var t = new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  for (var i = 0; i < dates.length; i++) {
    var d = dates[i];
    if (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() === t) return i + 1;
  }
  return 0;
}
function todayISO_() { return iso_(new Date()); }

/* ───────────────────────── 라우팅 ───────────────────────── */

function jsonOut_(obj, cb) {
  var body = JSON.stringify(obj);
  if (cb) return ContentService.createTextOutput(cb + '(' + body + ')')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var q = (e && e.parameter) || {};
  var payload = {};
  if (q.p) {
    try { payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(q.p)).getDataAsString()); }
    catch (err) { payload = {}; }
  }
  for (var k in q) if (k !== 'p' && k !== 'cb' && k !== 'action') payload[k] = q[k];
  var out;
  try { out = route_(q.action || 'ping', payload); }
  catch (err) { out = { ok: false, error: String((err && err.message) || err) }; }
  return jsonOut_(out, q.cb);
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { body = {}; }
  var out;
  try { out = route_(body.action || 'upload', body); }
  catch (err) { out = { ok: false, error: String((err && err.message) || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function route_(action, p) {
  switch (action) {
    case 'ping': return ping_();
    case 'roster': return roster_();
    case 'jujuList': return jujuList_();   // 누적완독기록 전체(명예의 전당) — roster 와 같이 공개 GET
    case 'me': return me_(p);
    case 'range': return range_(p);
    case 'notes': return notes_(p);
    case 'check': return check_(p, true);
    case 'uncheck': return check_(p, false);
    case 'setPin': return setPin_(p);
    case 'verifyPin': return verifyPin_(p);
    case 'resetPin': return withAdmin_(p, resetPin_);
    case 'adminLogin': return adminLogin_(p);
    case 'reset': return withAdmin_(p, reset_);
    case 'register': return withAdmin_(p, register_);
    case 'delMember': return withAdmin_(p, delMember_);
    case 'adjust': return withAdmin_(p, adjust_);
    case 'delJuju': return withAdmin_(p, delJuju_);
    case 'seedJuju': return withAdmin_(p, seedJuju_);
    case 'changePw': return withAdmin_(p, changePw_);
    case 'upload': return upload_(p);
    case 'uploadMemo': return uploadMemo_(p);   // 은혜메모 백업 — 필사노트 시트에는 남기지 않는다
    case 'uploadStatus': return uploadStatus_(p);
    case 'setup': return setup();          // 편집기에서 한 번 실행
    case 'test': return test_();
    default: return { ok: false, error: '알 수 없는 action: ' + action };
  }
}

/* ───────────────────────── 읽기 ───────────────────────── */

function ping_() {
  var c = confMap_();
  var members = 0;
  try { members = rosterRows_().length; } catch (e) { members = -1; }
  var upd = c['마지막갱신'];
  if (upd instanceof Date) upd = Utilities.formatDate(upd, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  return {
    ok: true, cohort: cohort_(), start: iso_(startDate_()), total: totalDays_(),
    members: members, today: todayISO_(), todayDay: dayOf_(todayISO_()),
    updated: upd ? String(upd) : '',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit',
    version: 'v3'
  };
}

function rosterRows_() {
  var s = sh_(SH.main);
  var last = s.getLastRow();
  if (last < 2) return [];
  var vals = s.getRange(2, 1, last - 1, FIX_COLS).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var n = String(vals[i][0] == null ? '' : vals[i][0]).trim();
    if (!n) continue;
    out.push({
      row: i + 2, name: n,
      juju: num_(vals[i][1]), done: num_(vals[i][2])
    });
  }
  return out;
}

function roster_() {
  var list = rosterRows_();
  var pins = pinMap_();
  var out = list.map(function (m) {
    var p = pins[norm_(m.name)];
    return { n: m.name, c: m.juju, d: m.done, hasPin: !!p };
  });
  return { ok: true, cohort: cohort_(), total: totalDays_(), list: out };
}

function me_(p) {
  var name = norm_(p.name);
  var s = sh_(SH.main);
  var rows = rosterRows_();
  var hit = null;
  for (var i = 0; i < rows.length; i++) if (norm_(rows[i].name) === name) { hit = rows[i]; break; }
  if (!hit) return { ok: false, error: '명단에 없는 이름입니다: ' + p.name };
  var total = totalDays_();
  var vals = s.getRange(hit.row, DAY_COL_START, 1, total).getValues()[0];
  var days = [];
  for (var d = 0; d < vals.length; d++) if (String(vals[d]).trim() === '완독') days.push(d + 1);
  return {
    ok: true, name: hit.name, juju: hit.juju, done: days.length,
    total: total, days: days, todayDay: dayOf_(todayISO_())
  };
}

function range_(p) {
  var total = totalDays_();
  var from = Math.max(1, num_(p.from) || 1);
  var to = Math.min(total, num_(p.to) || total);
  if (to < from) { var t = from; from = to; to = t; }
  var s = sh_(SH.main);
  var rows = rosterRows_();
  if (!rows.length) return { ok: true, from: from, to: to, list: [] };
  var firstRow = rows[0].row;
  var lastRow = rows[rows.length - 1].row;
  var width = to - from + 1;
  var block = s.getRange(firstRow, DAY_COL_START + from - 1, lastRow - firstRow + 1, width).getValues();
  var list = rows.map(function (m) {
    var r = block[m.row - firstRow] || [];
    var days = [], cnt = 0;
    for (var i = 0; i < r.length; i++) if (String(r[i]).trim() === '완독') { days.push(from + i); cnt++; }
    return { n: m.name, c: m.juju, days: days, cnt: cnt };
  });
  return { ok: true, from: from, to: to, total: total, list: list };
}

function notes_(p) {
  var s = sh_(SH.notes);
  var last = s.getLastRow();
  var limit = Math.min(60, num_(p.limit) || 20);
  if (last < 2) return { ok: true, list: [] };
  var start = Math.max(2, last - limit + 1);
  var v = s.getRange(start, 1, last - start + 1, 6).getValues();
  var list = v.reverse().map(function (r) {
    return {
      at: r[0] instanceof Date ? Utilities.formatDate(r[0], Session.getScriptTimeZone(), 'MM-dd HH:mm') : String(r[0]),
      name: String(r[1]), day: String(r[2]), range: String(r[3]),
      file: String(r[4]), url: String(r[5])
    };
  });
  return { ok: true, list: list };
}

/* ───────────────────────── 회원 PIN (휴대폰 뒤 4자리) ─────────────────────────
 * 회원PIN 탭: 이름 | PIN해시 | 설정일시
 * 해시는 절대 앱으로 내려보내지 않는다. 앱에는 hasPin(설정 여부)만 알려 준다.
 * 확인에 성공하면 서명 토큰(pinToken)을 준다 — 회원PIN 행이 지워지면(관리자 초기화) 토큰도 즉시 무효가 된다.
 */

function pinRows_() {
  var s = ss_().getSheetByName(SH.pin);
  if (!s) return [];
  var last = s.getLastRow();
  if (last < 2) return [];
  var v = s.getRange(2, 1, last - 1, 3).getValues();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var n = String(v[i][0] == null ? '' : v[i][0]).trim();
    var h = String(v[i][1] == null ? '' : v[i][1]).trim();
    if (!n || !h) continue;
    out.push({ row: i + 2, name: n, hash: h });
  }
  return out;
}

function pinMap_() {
  var m = {};
  pinRows_().forEach(function (r) { m[norm_(r.name)] = r; });
  return m;
}

function pinOf_(name) {
  var m = pinMap_();
  return m[norm_(name)] || null;
}

function hashPin_(name, pin) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    SHEET_ID + ':PIN:' + norm_(name) + ':' + String(pin), Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}

function pinSecret_() {
  var ps = PropertiesService.getScriptProperties();
  var k = ps.getProperty('PIN_SECRET');
  if (!k) {
    k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    ps.setProperty('PIN_SECRET', k);
  }
  return k;
}

function pinToken_(name, hash) {
  var sig = Utilities.computeHmacSha256Signature(norm_(name) + '|' + hash, pinSecret_());
  var hex = sig.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return Utilities.base64EncodeWebSafe(norm_(name), Utilities.Charset.UTF_8) + '.' + hex.slice(0, 40);
}

function pinTokenOk_(name, token) {
  var rec = pinOf_(name);
  if (!rec) return true;                 // PIN 없는 회원은 그대로 통과
  var t = String(token || '');
  if (!t) return false;
  var want = pinToken_(rec.name, rec.hash);
  if (t.length !== want.length) return false;
  var diff = 0;
  for (var i = 0; i < t.length; i++) diff |= (t.charCodeAt(i) ^ want.charCodeAt(i));
  return diff === 0;
}

/** PIN이 설정된 회원이면 pinToken을 요구한다 */
function requirePin_(name, token) {
  if (!pinOf_(name)) return;
  if (pinTokenOk_(name, token)) return;
  throw new Error('본인 확인이 필요합니다. [출석]에서 내 이름을 다시 고르고 휴대폰 뒤 4자리를 입력해 주세요.');
}

function rosterHit_(name) {
  var rows = rosterRows_();
  for (var i = 0; i < rows.length; i++) if (norm_(rows[i].name) === norm_(name)) return rows[i];
  return null;
}

function ensurePinSheet_() {
  var ss = ss_();
  var s = ss.getSheetByName(SH.pin);
  if (!s) {
    s = ss.insertSheet(SH.pin);
    s.getRange(1, 1, 1, 3).setValues([['이름', 'PIN해시', '설정일시']]);
    s.getRange(1, 1, 1, 3).setBackground('#4a5d7e').setFontColor('#ffffff').setFontWeight('bold')
      .setHorizontalAlignment('center');
    s.setFrozenRows(1);
    s.setColumnWidth(1, 110); s.setColumnWidth(2, 420); s.setColumnWidth(3, 130);
  }
  return s;
}

function setPin_(p) {
  var pin = String(p.pin == null ? '' : p.pin).trim();
  var hit = rosterHit_(p.name);
  if (!hit) return { ok: false, error: '명단에 없는 이름입니다: ' + String(p.name || '') };
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: '휴대폰 뒤 4자리 숫자를 입력해 주세요.' };
  if (pinOf_(hit.name)) {
    return { ok: false, already: true, error: '이미 비밀번호가 설정되어 있습니다. 설정하신 4자리를 입력해 주세요.' };
  }
  return withLock_(function () {
    if (pinOf_(hit.name)) {
      return { ok: false, already: true, error: '이미 비밀번호가 설정되어 있습니다. 설정하신 4자리를 입력해 주세요.' };
    }
    var hash = hashPin_(hit.name, pin);
    ensurePinSheet_().appendRow([hit.name, hash, now_()]);
    setConf_('마지막갱신', now_());
    return { ok: true, name: hit.name, hasPin: true, token: pinToken_(hit.name, hash) };
  });
}

function verifyPin_(p) {
  var pin = String(p.pin == null ? '' : p.pin).trim();
  var rec = pinOf_(p.name);
  if (!rec) return { ok: false, needSet: true, error: '아직 비밀번호가 설정되지 않았습니다.' };
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: '휴대폰 뒤 4자리 숫자를 입력해 주세요.' };
  if (rec.hash !== hashPin_(rec.name, pin)) return { ok: false, error: '비밀번호가 일치하지 않습니다.' };
  return { ok: true, name: rec.name, hasPin: true, token: pinToken_(rec.name, rec.hash) };
}

function resetPin_(p) {
  var name = norm_(p.name);
  if (!name) throw new Error('이름이 없습니다');
  var rows = pinRows_();
  for (var i = 0; i < rows.length; i++) {
    if (norm_(rows[i].name) === name) {
      sh_(SH.pin).deleteRow(rows[i].row);
      setConf_('마지막갱신', now_());
      return { ok: true, name: rows[i].name, hasPin: false, reset: true };
    }
  }
  return { ok: true, name: String(p.name || ''), hasPin: false, reset: false };
}

/* ───────────────────────── 완독 체크 ───────────────────────── */

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('지금 접속이 많습니다. 잠시 뒤 다시 눌러 주세요.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function check_(p, on) {
  return withLock_(function () {
    var name = norm_(p.name);
    if (!name) throw new Error('이름이 없습니다');
    requirePin_(name, p.pinToken);
    var total = totalDays_();
    var day = num_(p.day) || dayOf_(p.date) || dayOf_(todayISO_());
    if (!day || day < 1 || day > total) throw new Error('일차를 확인할 수 없습니다 (입력: ' + day + ')');

    var s = sh_(SH.main);
    var rows = rosterRows_();
    var hit = null;
    for (var i = 0; i < rows.length; i++) if (norm_(rows[i].name) === name) { hit = rows[i]; break; }

    if (!hit) {
      // 명단에 없으면 자동 등록 (이름만)
      var newRow = Math.max(2, s.getLastRow() + 1);
      s.getRange(newRow, 1).setValue(p.name || name);
      writeRowFormulas_(s, newRow);
      hit = { row: newRow, name: p.name || name };
    }

    var col = DAY_COL_START + day - 1;
    if (on) {
      s.getRange(hit.row, col).setValue('완독');
      s.getRange(hit.row, 5).setValue(p.date || iso_(planDates_()[day - 1]));
    } else {
      s.getRange(hit.row, col).clearContent();
    }
    SpreadsheetApp.flush();

    var done = num_(s.getRange(hit.row, 3).getDisplayValue());
    if (!done) done = num_(s.getRange(hit.row, 3).getValue());

    var credited = false, juju = 0;
    if (on && done >= total) {
      var r = creditJuju_(hit.name, p.date || todayISO_());
      credited = r.credited; juju = r.count;
    } else {
      juju = jujuOf_(hit.name);
    }

    setConf_('마지막갱신', now_());
    return {
      ok: true, name: hit.name, day: day, checked: on, done: done, total: total,
      juju: juju, credited: credited, completed: done >= total
    };
  });
}

/* 누적완독기록 탭 전체 → { ok, list: [{ n, c, date, cohort }] }
 * 명예의 전당(관리자 「누적 독수」 탭)에서 1독~4독 이상 인원과 명단을 보여 줄 때 쓴다.
 * roster 와 같은 수준의 공개 읽기(JSONP GET)이며 시트는 읽기만 한다. */
function jujuList_() {
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  if (last < 2) return { ok: true, list: [] };
  var v = s.getRange(2, 1, last - 1, 4).getValues();
  var tz = Session.getScriptTimeZone();
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var n = String(v[i][0] == null ? '' : v[i][0]).trim();
    if (!n) continue;
    var d = v[i][2];
    var date = d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd')
      : String(d == null ? '' : d).trim();
    out.push({
      n: n, c: num_(v[i][1]), date: date,
      cohort: String(v[i][3] == null ? '' : v[i][3]).trim()
    });
  }
  return { ok: true, list: out };
}

function jujuOf_(name) {
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  if (last < 2) return 0;
  var v = s.getRange(2, 1, last - 1, 2).getValues();
  var n = norm_(name);
  for (var i = 0; i < v.length; i++) if (norm_(v[i][0]) === n) return num_(v[i][1]);
  return 0;
}

/** 기수 완독을 누적 기록에 반영 (한 기수에 한 번만) */
function creditJuju_(name, dateISO) {
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  var v = last > 1 ? s.getRange(2, 1, last - 1, 5).getValues() : [];
  var n = norm_(name), co = cohort_();
  for (var i = 0; i < v.length; i++) {
    if (norm_(v[i][0]) !== n) continue;
    var cohorts = String(v[i][3] || '');
    var count = num_(v[i][1]);
    if (cohorts.indexOf(co) >= 0) return { credited: false, count: count };
    s.getRange(i + 2, 2).setValue(count + 1);
    s.getRange(i + 2, 3).setValue(dateISO);
    s.getRange(i + 2, 4).setValue(cohorts ? cohorts + ', ' + co : co);
    return { credited: true, count: count + 1 };
  }
  s.appendRow([name, 1, dateISO, co, '']);
  return { credited: true, count: 1 };
}

function writeRowFormulas_(s, row) {
  var total = totalDays_();
  var lastCol = DAY_COL_START + total - 1;
  var colLetter = colName_(lastCol);
  s.getRange(row, 2).setFormula('=IFERROR(VLOOKUP($A' + row + ',' + SH.juju + '!$A:$B,2,FALSE),0)');
  s.getRange(row, 3).setFormula('=COUNTIF(F' + row + ':' + colLetter + row + ',"완독")');
  s.getRange(row, 4).setFormula('=IF($C' + row + '=0,0,$C' + row + '/' + total + ')');
  s.getRange(row, 4).setNumberFormat('0.0%');
}

function colName_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/* ───────────────────────── 출석표 가나다순 정렬 ─────────────────────────
 * register_ 가 새 이름을 출석표 맨 아래 행에 붙인 뒤, 데이터 행(A2~EY마지막)을 이름
 * 가나다순으로 다시 세운다. 사람과 함께 최근완독일(E)·1~150일차 출석(F~EY) 값이 통째로
 * 옮겨지고, B~D 수식은 새 행 번호에 맞게 다시 쓴다.
 * 비교는 공백을 뺀 이름으로 하고(localeCompare('ko')), 실제 셀 문자열은 그대로 둔다.
 */
function rosterCmp_(a, b) {
  var ka = norm_(a), kb = norm_(b);
  var c = ka.localeCompare(kb, 'ko');
  if (c) return c;
  return ka < kb ? -1 : (ka > kb ? 1 : 0);
}

/** 수식 안의 셀 주소 행 번호만 바꾼다: $A5 · F5:EY5 · $C5/150 에서 5만 (150의 15 같은 숫자는 건드리지 않음) */
function renumberFormula_(f, srcRow, dstRow) {
  var re = new RegExp('(\\$?[A-Za-z]{1,3}\\$?)' + srcRow + '(?![0-9])', 'g');
  return String(f).replace(re, '$1' + dstRow);
}

function sortRosterRows_(s) {
  s = s || sh_(SH.main);
  var last = s.getLastRow();
  if (last < 3) return 0;                      // 데이터가 0~1행이면 정리할 것이 없다
  var total = totalDays_();
  var lastCol = FIX_COLS + total;              // 5 + 150 = 155 (EY열)
  var rg = s.getRange(2, 1, last - 1, lastCol);
  var formulas = rg.getFormulas();
  var values = rg.getValues();
  var n = values.length;

  // 수식은 B~D(2~4열)에만 있어야 한다. A열(이름)이나 E열 이후(출석 체크)에 수식이 있으면
  // 통째로 옮기다 깨질 수 있으므로 손대지 않고 그대로 둔다.
  for (var r0 = 0; r0 < n; r0++) {
    if (formulas[r0][0]) return 0;
    for (var c0 = FIX_COLS; c0 < lastCol; c0++) if (formulas[r0][c0]) return 0;
  }

  var order = [];
  for (var i = 0; i < n; i++) {
    var nm = String(values[i][0] == null ? '' : values[i][0]).trim();
    order.push({ i: i, name: nm, blank: !nm });
  }
  order.sort(function (a, b) {
    if (a.blank !== b.blank) return a.blank ? 1 : -1;   // 빈 이름 행은 맨 아래로
    return rosterCmp_(a.name, b.name) || (a.i - b.i);
  });

  var moved = false;
  for (var j = 0; j < n; j++) if (order[j].i !== j) { moved = true; break; }
  if (!moved) return 0;

  var outNames = [], outExtra = [], outForms = [];
  for (var d = 0; d < n; d++) {
    var si = order[d].i;
    var srcRow = si + 2, dstRow = d + 2;
    var fr = formulas[si];
    outNames.push([values[si][0]]);
    outExtra.push(values[si].slice(FIX_COLS - 1));       // E~EY(최근완독일·1~150일차) 값 — A~D 앞의 사람 데이터
    var forms = [];
    for (var k = 1; k <= 3; k++) forms.push(fr[k] ? renumberFormula_(fr[k], srcRow, dstRow) : '');
    outForms.push(forms);                              // B·C·D
  }
  s.getRange(2, 1, n, 1).setValues(outNames);
  s.getRange(2, FIX_COLS, n, lastCol - FIX_COLS + 1).setValues(outExtra);
  s.getRange(2, 2, n, 3).setFormulas(outForms);
  return n;
}

/* ───────────────────────── 관리자 ───────────────────────── */

function hashPw_(pw) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, SHEET_ID + ':' + String(pw), Utilities.Charset.UTF_8);
  return raw.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}

function adminLogin_(p) {
  var saved = String(confMap_()['관리자비밀번호'] || '');
  var given = hashPw_(p.pw || '');
  if (!saved) { saved = hashPw_(DEFAULT_PW); setConf_('관리자비밀번호', saved); }
  if (given !== saved) return { ok: false, error: '비밀번호가 맞지 않습니다' };
  var token = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('tok_' + token, '1', 21600);
  return { ok: true, token: token, ttl: 21600 };
}

function isAdmin_(token) {
  if (!token) return false;
  return CacheService.getScriptCache().get('tok_' + token) === '1';
}

function withAdmin_(p, fn) {
  if (!isAdmin_(p.token)) return { ok: false, error: '관리자 로그인이 필요합니다 (다시 로그인해 주세요)' };
  return withLock_(function () { return fn(p); });
}

function changePw_(p) {
  if (!p.pw || String(p.pw).length < 4) throw new Error('비밀번호는 4자 이상으로 정해 주세요');
  setConf_('관리자비밀번호', hashPw_(p.pw));
  return { ok: true };
}

function register_(p) {
  var list = p.list || [];
  if (!list.length) throw new Error('등록할 명단이 없습니다');
  var s = sh_(SH.main);
  var rows = rosterRows_();
  var have = {};
  rows.forEach(function (m) { have[norm_(m.name)] = m; });
  var added = 0, updated = 0, skipped = 0;
  var toAppend = [];
  list.forEach(function (it) {
    var name = String((it && it.name) || '').trim();
    if (!name) { skipped++; return; }
    var k = norm_(name);
    if (have[k]) { skipped++; return; }
    toAppend.push([name]);
    have[k] = { name: name };
    added++;
  });
  if (toAppend.length) {
    var r0 = Math.max(2, s.getLastRow() + 1);
    s.getRange(r0, 1, toAppend.length, 1).setValues(toAppend);
    var total = totalDays_();
    var lastCol = colName_(DAY_COL_START + total - 1);
    var forms = [];
    for (var i = 0; i < toAppend.length; i++) {
      var r = r0 + i;
      forms.push([
        '=IFERROR(VLOOKUP($A' + r + ',' + SH.juju + '!$A:$B,2,FALSE),0)',
        '=COUNTIF(F' + r + ':' + lastCol + r + ',"완독")',
        '=IF($C' + r + '=0,0,$C' + r + '/' + total + ')'
      ]);
    }
    s.getRange(r0, 2, toAppend.length, 3).setFormulas(forms);
    s.getRange(r0, 4, toAppend.length, 1).setNumberFormat('0.0%');
    s.getRange(r0, 1, toAppend.length, FIX_COLS).setHorizontalAlignment('center').setFontSize(9);
  }
  // 새 이름을 맨 아래에 붙였으니 출석표 데이터 행을 다시 이름 가나다순으로 세운다.
  if (toAppend.length) sortRosterRows_(s);
  setConf_('마지막갱신', now_());
  return { ok: true, added: added, updated: updated, skipped: skipped, total: rosterRows_().length };
}

function delMember_(p) {
  var name = norm_(p.name);
  var rows = rosterRows_();
  var hit = null;
  for (var i = 0; i < rows.length; i++) if (norm_(rows[i].name) === name) { hit = rows[i]; break; }
  if (!hit) throw new Error('명단에 없는 이름입니다');
  sh_(SH.main).deleteRow(hit.row);
  // 이름을 지우면 본인 확인 4자리도 함께 지운다(남겨 두면 같은 이름을 다시 등록했을 때 옛 4자리에 묶인다).
  var pins = pinRows_();
  for (var j = 0; j < pins.length; j++) {
    if (norm_(pins[j].name) === name) { sh_(SH.pin).deleteRow(pins[j].row); break; }
  }
  setConf_('마지막갱신', now_());
  return { ok: true, name: hit.name, total: rosterRows_().length };
}

function reset_(p) {
  // 기수 초기화: 출석표 명단·일일 진도만 지우고, 누적완독기록은 그대로 둔다.
  if (String(p.confirm || '') !== 'RESET') throw new Error('확인 문구가 필요합니다');
  var s = sh_(SH.main);
  var last = s.getLastRow();
  var cleared = 0;
  if (last >= 2) { cleared = last - 1; s.getRange(2, 1, last - 1, FIX_COLS + totalDays_()).clearContent(); }
  if (p.cohort) setConf_('기수', String(p.cohort));
  if (p.start) setConf_('시작일', p.start);
  setConf_('마지막갱신', now_());
  return { ok: true, cleared: cleared, cohort: cohort_(), start: iso_(startDate_()) };
}

function adjust_(p) {
  var name = String(p.name || '').trim();
  if (!name) throw new Error('이름이 없습니다');
  var count = Math.max(0, num_(p.count));
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  var v = last > 1 ? s.getRange(2, 1, last - 1, 5).getValues() : [];
  var n = norm_(name);
  for (var i = 0; i < v.length; i++) {
    if (norm_(v[i][0]) === n) {
      s.getRange(i + 2, 2).setValue(count);
      if (p.note != null) s.getRange(i + 2, 5).setValue(String(p.note));
      if (p.date) s.getRange(i + 2, 3).setValue(String(p.date));
      return { ok: true, name: name, count: count };
    }
  }
  // 선택 date(YYYY-MM-DD)를 보내면 최근 완독일 칸에 함께 저장한다(앱은 보내지 않으면 그대로 빈 칸).
  s.appendRow([name, count, p.date ? String(p.date) : '', '', p.note ? String(p.note) : '수동 추가']);
  return { ok: true, name: name, count: count };
}

function delJuju_(p) {
  var name = norm_(p.name);
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  if (last < 2) throw new Error('기록이 없습니다');
  var v = s.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) {
    if (norm_(v[i][0]) === name) {
      s.deleteRow(i + 2);
      return { ok: true, name: p.name, deleted: true };
    }
  }
  throw new Error('누적 기록에 없습니다');
}

function seedJuju_(p) {  var list = p.list || [];
  var s = sh_(SH.juju);
  var last = s.getLastRow();
  var v = last > 1 ? s.getRange(2, 1, last - 1, 5).getValues() : [];
  var have = {};
  for (var i = 0; i < v.length; i++) have[norm_(v[i][0])] = i;
  var added = 0, updated = 0;
  list.forEach(function (it) {
    var name = String(it.name || '').trim(); if (!name) return;
    var cnt = num_(it.count); if (cnt <= 0) return;
    var k = norm_(name);
    if (have[k] != null) {
      var i2 = have[k];
      if (num_(v[i2][1]) < cnt) {
        s.getRange(i2 + 2, 2).setValue(cnt);
        if (it.date) s.getRange(i2 + 2, 3).setValue(it.date);
        updated++;
      }
      return;
    }
    s.appendRow([name, cnt, it.date || '', it.cohort || '이전 기수', String(it.note || '')]);
    added++;
  });
  return { ok: true, added: added, updated: updated };
}

/* ───────────────────────── 필사노트 업로드 ───────────────────────── */

function upload_(p) {
  var token = String(p.key || '');
  try {
    var name = String(p.name || '').trim();
    if (!name) throw new Error('이름이 없습니다');
    requirePin_(name, p.pinToken);
    var data = String(p.data || '');
    if (!data) throw new Error('파일이 비어 있습니다');
    var bytes = Utilities.base64Decode(data);
    if (bytes.length > 12 * 1024 * 1024) throw new Error('파일이 너무 큽니다 (12MB 이하)');
    var mime = String(p.mime || 'application/octet-stream');
    var fname = String(p.filename || ('필사_' + name + '.jpg'));

    var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    var folders = root.getFoldersByName(name);
    var folder = folders.hasNext() ? folders.next() : root.createFolder(name);

    var safe = fname.replace(/[\\/:*?"<>|]/g, '_');
    var blob = Utilities.newBlob(bytes, mime, safe);
    var file = folder.createFile(blob);
    file.setDescription((cohort_() + ' ' + name + ' 필사노트 ' + (p.day ? p.day + '일차 ' : '') + (p.range || '')));

    var s = sh_(SH.notes);
    s.appendRow([new Date(), name, p.day ? (p.day + '일차') : '',
      String(p.range || ''), safe, file.getUrl()]);
    setConf_('마지막갱신', now_());

    var res = { ok: true, url: file.getUrl(), name: safe, folder: folder.getName() };
    CacheService.getScriptCache().put('up_' + token, JSON.stringify(res), 900);
    return res;
  } catch (err) {
    var e = { ok: false, error: String((err && err.message) || err) };
    CacheService.getScriptCache().put('up_' + token, JSON.stringify(e), 900);
    return e;
  }
}

/* 은혜메모 백업 파일 — 성도 개인 폴더에만 저장하고 필사노트 시트에는 기록하지 않는다.
 * (앱은 uploadMemo 를 먼저 보내고, 이 동작이 아직 배포되지 않았으면 upload 로 대신한다) */
function uploadMemo_(p) {
  var token = String(p.key || '');
  try {
    var name = String(p.name || '').trim();
    if (!name) throw new Error('이름이 없습니다');
    requirePin_(name, p.pinToken);
    var data = String(p.data || '');
    if (!data) throw new Error('파일이 비어 있습니다');
    var bytes = Utilities.base64Decode(data);
    if (bytes.length > 12 * 1024 * 1024) throw new Error('파일이 너무 큽니다 (12MB 이하)');
    var mime = String(p.mime || 'application/json');
    var fname = String(p.filename || ('은혜메모_백업_' + name + '.json'));

    var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    var folders = root.getFoldersByName(name);
    var folder = folders.hasNext() ? folders.next() : root.createFolder(name);

    var safe = fname.replace(/[\\/:*?"<>|]/g, '_');
    var blob = Utilities.newBlob(bytes, mime, safe);
    var file = folder.createFile(blob);
    file.setDescription(cohort_() + ' ' + name + ' 은혜메모 백업');
    setConf_('마지막갱신', now_());

    var res = { ok: true, url: file.getUrl(), name: safe, folder: folder.getName() };
    CacheService.getScriptCache().put('up_' + token, JSON.stringify(res), 900);
    return res;
  } catch (err) {
    var e = { ok: false, error: String((err && err.message) || err) };
    CacheService.getScriptCache().put('up_' + token, JSON.stringify(e), 900);
    return e;
  }
}

function uploadStatus_(p) {
  var v = CacheService.getScriptCache().get('up_' + String(p.key || ''));
  if (!v) return { ok: false, pending: true };
  return JSON.parse(v);
}

/* ───────────────────────── 시트 만들기(setup) ───────────────────────── */

function setup() {
  var ss = ss_();
  var names = [SH.dash, SH.main, SH.juju, SH.notes, SH.conf, SH.pin];
  names.forEach(function (n) {
    if (!ss.getSheetByName(n)) ss.insertSheet(n);
  });
  var dflt = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
  if (dflt && ss.getSheets().length > 5) ss.deleteSheet(dflt);

  ensureConf_();
  buildConfSheet_();
  buildMainSheet_();
  buildJujuSheet_();
  buildNotesSheet_();
  buildPinSheet_();
  buildDash_();
  setConf_('버전', 'v3 2026-12-11 (회원 PIN 잠금)');
  ss.setSpreadsheetTimeZone('Asia/Seoul');
  return { ok: true, url: ss.getUrl(), tabs: ss.getSheets().map(function (s) { return s.getName(); }) };
}

function ensureConf_() {
  // 설정 탭은 항상 같은 순서·같은 행을 쓴다 (대시보드 수식이 행을 직접 가리키기 때문)
  var s = sh_(SH.conf);
  var cur = confMap_();
  var order = [
    ['기수', '5기'],
    ['시작일', '2027-01-04'],
    ['총일차', 150],
    ['관리자비밀번호', hashPw_(DEFAULT_PW)],
    ['마지막갱신', now_()],
    ['시트ID', SHEET_ID],
    ['버전', 'v3 2026-12-11 (회원 PIN 잠금)'],
    ['비고', '']
  ];
  var rows = [['항목', '값']];
  order.forEach(function (d) {
    var v = cur[d[0]];
    rows.push([d[0], (v == null || v === '') ? d[1] : v]);
  });
  var had = s.getLastRow();
  s.getRange(1, 1, rows.length, 2).setValues(rows);
  if (had > rows.length) s.getRange(rows.length + 1, 1, had - rows.length, 2).clearContent();
}

function buildConfSheet_() {
  var s = sh_(SH.conf);
  s.clearFormats();
  s.getRange(1, 1, 1, 2).setBackground('#1f4d3a').setFontColor('#ffffff').setFontWeight('bold');
  s.getRange(1, 1, 12, 2).setBorder(true, true, true, true, true, true, '#d9d9d9', SpreadsheetApp.BorderStyle.SOLID);
  s.setColumnWidth(1, 170); s.setColumnWidth(2, 220);
  s.setFrozenRows(1);
  s.getRange(2, 1, 11, 1).setFontWeight('bold');
}

function buildMainSheet_() {
  var s = sh_(SH.main);
  s.clear();
  s.clearFormats();
  var total = totalDays_();
  var dates = planDates_();
  var head = ['이름', '누적독수', '완독일수', '진도율', '최근완독일'];
  for (var d = 1; d <= total; d++) {
    var dt = dates[d - 1];
    head.push(d + '일차\n' + (dt.getMonth() + 1) + '/' + dt.getDate());
  }
  s.getRange(1, 1, 1, head.length).setValues([head]);
  s.getRange(1, 1, 1, head.length)
    .setBackground('#1f4d3a').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setFontSize(8).setWrap(true);
  s.setRowHeight(1, 40);

  s.getRange(1, 1, 1, FIX_COLS).setFontSize(10);
  s.setFrozenRows(1);
  s.setFrozenColumns(FIX_COLS);

  s.setColumnWidth(1, 100); s.setColumnWidth(2, 62); s.setColumnWidth(3, 66);
  s.setColumnWidth(4, 58); s.setColumnWidth(5, 90);
  for (var c = DAY_COL_START; c < DAY_COL_START + total; c++) s.setColumnWidth(c, 44);

  // 미리 서식 (명단이 들어올 자리)
  var rows = rosterRows_();
  var n = Math.max(rows.length, 1);
  if (rows.length) {
    for (var i = 0; i < rows.length; i++) writeRowFormulas_(s, rows[i].row);
    s.getRange(2, 1, n, head.length).setHorizontalAlignment('center').setFontSize(9);
    s.getRange(2, 1, n, FIX_COLS).setHorizontalAlignment('center');
  }

  // 완독 표시 조건부 서식
  var rng = s.getRange(2, DAY_COL_START, MAX_ROWS, total);
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo('완독')
    .setBackground('#cfe8d5').setFontColor('#1f4d3a').setBold(true)
    .setRanges([rng]).build();
  s.setConditionalFormatRules([rule]);

  s.getRange(2, 1, MAX_ROWS, head.length).setBorder(false, false, true, false, false, false, '#efefef', SpreadsheetApp.BorderStyle.SOLID);
}

function buildJujuSheet_() {
  var s = sh_(SH.juju);
  // 기존 누적 기록은 지우지 않고 서식만 다시 쓴다.
  var last = s.getLastRow(), lastCol = Math.max(5, s.getLastColumn());
  var keep = last > 1 ? s.getRange(2, 1, last - 1, lastCol).getValues() : [];
  keep = keep.filter(function (r) { return String(r[0] == null ? '' : r[0]).trim() !== ''; });
  s.clear();
  s.clearFormats();
  s.getRange(1, 1, 1, 5).setValues([['이름', '누적독수', '최근 완독일', '완독 기수', '비고']]);
  if (keep.length) s.getRange(2, 1, keep.length, lastCol).setValues(keep);
  s.getRange(1, 1, 1, 5)
    .setBackground('#2f6b52').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center');
  s.setFrozenRows(1);
  s.setColumnWidth(1, 110); s.setColumnWidth(2, 80); s.setColumnWidth(3, 110);
  s.setColumnWidth(4, 150); s.setColumnWidth(5, 160);
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenNumberGreaterThanOrEqualTo(3)
    .setBackground('#fff2cc').setBold(true)
    .setRanges([s.getRange(2, 2, 300, 1)]).build();
  s.setConditionalFormatRules([rule]);
}

function buildPinSheet_() {
  var s = sh_(SH.pin);
  // 기존 PIN은 지우지 않고 서식만 다시 쓴다.
  var last = s.getLastRow(), lastCol = Math.max(3, s.getLastColumn());
  var keep = last > 1 ? s.getRange(2, 1, last - 1, lastCol).getValues() : [];
  keep = keep.filter(function (r) {
    return String(r[0] == null ? '' : r[0]).trim() !== '' && String(r[1] == null ? '' : r[1]).trim() !== '';
  });
  s.clear();
  s.clearFormats();
  s.getRange(1, 1, 1, 3).setValues([['이름', 'PIN해시', '설정일시']]);
  if (keep.length) s.getRange(2, 1, keep.length, 3).setValues(keep.map(function (r) { return [r[0], r[1], r[2]]; }));
  s.getRange(1, 1, 1, 3)
    .setBackground('#4a5d7e').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center');
  s.setFrozenRows(1);
  s.setColumnWidth(1, 110); s.setColumnWidth(2, 420); s.setColumnWidth(3, 130);
  s.getRange(2, 2, Math.max(1, keep.length), 1).setFontSize(8).setFontColor('#7a7a7a');
}

function buildNotesSheet_() {
  var s = sh_(SH.notes);
  s.clear();
  s.clearFormats();
  s.getRange(1, 1, 1, 6).setValues([['제출일시', '이름', '일차', '범위', '파일', '드라이브 링크']]);
  s.getRange(1, 1, 1, 6)
    .setBackground('#4a5d7e').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center');
  s.setFrozenRows(1);
  s.setColumnWidth(1, 130); s.setColumnWidth(2, 90); s.setColumnWidth(3, 70);
  s.setColumnWidth(4, 180); s.setColumnWidth(5, 220); s.setColumnWidth(6, 300);
  s.getRange(2, 1, 400, 1).setNumberFormat('yyyy-mm-dd hh:mm');
}

function buildDash_() {
  var s = sh_(SH.dash);
  s.clear();
  s.clearFormats();
  var total = totalDays_();
  s.getRange('A1:H1').merge();
  s.getRange('A1').setValue('천산 성경통독 ' + cohort_() + ' — 출석 · 누적 완독 현황')
    .setBackground('#1f4d3a').setFontColor('#ffffff').setFontSize(16).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  s.setRowHeight(1, 46);

  var labels = [
    ['기수', 3], ['시작일(1일차)', 4], ['총 인원', 5], ['오늘', 6],
    ['오늘 일차', 7], ['오늘 완독자', 8], ['오늘 미독자', 9], ['평균 진도율', 10]
  ];
  labels.forEach(function (L) { s.getRange(L[1], 1).setValue(L[0]).setFontWeight('bold').setFontColor('#2f4f3f'); });

  s.getRange('B3').setFormula('=' + SH.conf + '!B2');
  s.getRange('B4').setFormula('=' + SH.conf + '!B3').setNumberFormat('yyyy-mm-dd (ddd)');
  s.getRange('B5').setFormula('=COUNTA(' + SH.main + '!A2:A' + MAX_ROWS + ')');
  s.getRange('B6').setFormula('=TODAY()').setNumberFormat('yyyy-mm-dd (ddd)');
  s.getRange('B7').setFormula('=IF($B$6<' + SH.conf + '!B3,0,MIN(' + SH.conf + '!B4,NETWORKDAYS.INTL(' + SH.conf + '!B3,$B$6,"0000001")))').setNumberFormat('0');
  s.getRange('B8').setFormula('=IF($B$7<1,0,COUNTIF(INDEX(' + SH.main + '!$' + colName_(DAY_COL_START) + '$2:' + colName_(DAY_COL_START + total - 1) + '$' + MAX_ROWS + ',0,$B$7),"완독"))');
  s.getRange('B9').setFormula('=IF($B$7<1,$B$5,MAX(0,$B$5-$B$8))');
  s.getRange('B10').setFormula('=IFERROR(AVERAGE(' + SH.main + '!D2:D' + MAX_ROWS + '),0)').setNumberFormat('0.0%');

  s.getRange('A12').setValue('누적 완독 분포').setFontWeight('bold').setFontColor('#ffffff').setBackground('#2f6b52');
  s.getRange('B12').setValue('인원').setFontWeight('bold').setFontColor('#ffffff').setBackground('#2f6b52').setHorizontalAlignment('center');
  var dist = [['5독 이상', '>=5'], ['4독', '=4'], ['3독', '=3'], ['2독', '=2'], ['1독', '=1'], ['아직 없음', '=0']];
  dist.forEach(function (d, i) {
    var r = 13 + i;
    s.getRange(r, 1).setValue(d[0]);
    s.getRange(r, 2).setFormula('=COUNTIF(' + SH.juju + '!B2:B' + MAX_ROWS + ',"' + d[1] + '")');
  });

  s.getRange('A21').setValue('최근 7일 필사노트').setFontWeight('bold').setFontColor('#ffffff').setBackground('#2f6b52');
  s.getRange('B21').setValue('건').setFontWeight('bold').setFontColor('#ffffff').setBackground('#2f6b52').setHorizontalAlignment('center');
  s.getRange('B22').setFormula('=COUNTIFS(' + SH.notes + '!A2:A' + MAX_ROWS + ',">="&(TODAY()-7))');
  s.getRange('B22').setHorizontalAlignment('center').setFontSize(12).setFontWeight('bold');

  s.getRange('D3').setValue('필사노트 제출').setFontWeight('bold').setFontColor('#2f4f3f');
  s.getRange('E3').setFormula('=MAX(0,COUNTA(' + SH.notes + '!A2:A' + MAX_ROWS + '))');
  s.getRange('D4').setValue('시트 갱신').setFontWeight('bold').setFontColor('#2f4f3f');
  s.getRange('E4').setFormula('=' + SH.conf + '!B6');

  s.getRange('A25').setValue('※ 이 시트는 통독 앱에서 자동으로 기록됩니다. 손으로 고치지 마세요.')
    .setFontSize(9).setFontColor('#888888');

  s.setColumnWidth(1, 190); s.setColumnWidth(2, 130);
  s.setColumnWidth(4, 120); s.setColumnWidth(5, 150);
  s.getRange('B3:B10').setHorizontalAlignment('center').setFontSize(12).setFontWeight('bold');
  s.getRange('B3:B10').setBackground('#f3f7f4');
  s.getRange('E3:E4').setHorizontalAlignment('center').setBackground('#f3f7f4');
  s.getRange('A3:B10').setBorder(true, true, true, true, true, true, '#e0e0e0', SpreadsheetApp.BorderStyle.SOLID);
  s.getRange('A12:B18').setBorder(true, true, true, true, true, true, '#e0e0e0', SpreadsheetApp.BorderStyle.SOLID);
}

/* ───────────────────────── 편집기 테스트 ───────────────────────── */

function test_() {
  var out = {};
  out.setup = setup();
  out.ping = ping_();
  out.roster = roster_();
  out.check = check_({ name: '테스트', day: 1 }, true);
  out.me = me_({ name: '테스트' });
  out.juju = jujuOf_('테스트');
  return out;
}
