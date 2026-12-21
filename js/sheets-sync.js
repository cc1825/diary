/**
 * 오이일기 — Google 시트 동기화 (GitHub Pages 정적 판)
 *
 * 다국어 놀이터(drive-sync.js) · CNN 5 Things(sheets-sync.js)에서 검증한 구조를 그대로 이어받았다.
 *  · Google Identity Services (accounts.google.com/gsi/client) — OAuth 토큰만 받는다
 *  · Drive REST API — `오이일기` 스프레드시트 찾기 (files.list)
 *  · Sheets API — 시트 만들기 / 탭 만들기 / 표 읽기·쓰기
 *  · 권한: drive.file 하나 (앱이 직접 만든 시트는 이 권한만으로 Sheets API 읽기/쓰기 가능)
 *
 * 시트 모양
 *  · `일기` 탭      : id | authorType | authorId | date | mood | text | photo | createdAt | updatedAt | slotKey | label | comments(JSON)
 *  · `친구들` 탭    : id | emoji | name | role | prompt | color | active | updatedAt
 *  · `_deleted` 탭(숨김) : key | deletedAt — 다른 기기에서 지운 일기·친구가 되살아나지 않게
 *
 * 규칙
 *  · 이 기기(localStorage)가 원본이고 시트는 동기화 사본이다. 시트가 사라져도 일기는 남는다.
 *  · 토큰은 메모리에만 둔다. 연결 표시(connected·sheetId·lastSyncAt·pendingAt)만 localStorage 에 남기고,
 *    새로고침·1시간 만료 뒤에는 GIS prompt:'' 로 창 없이 다시 받는다.
 *  · 오프라인에서 바꾼 것은 pendingAt 에 남겨 두고, online 이벤트·화면 복귀·주기 확인 때 다시 시도한다.
 */
(function (root) {
  'use strict';

  var GOOGLE_CLIENT_ID = '401223802817-8nd69s4dmfpaeod2l6122h41a523ral3.apps.googleusercontent.com';
  var SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
  var SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
  var SHEET_URL = 'https://docs.google.com/spreadsheets/d/';
  var SHEET_NAME = '오이일기';

  var TAB_ENTRIES = '일기';
  var TAB_PERSONAS = '친구들';
  var TAB_DEAD = '_deleted';
  var ENTRY_HEADER = ['id', 'authorType', 'authorId', 'date', 'mood', 'text', 'photo', 'createdAt', 'updatedAt', 'slotKey', 'label', 'comments'];
  var PERSONA_HEADER = ['id', 'emoji', 'name', 'role', 'prompt', 'color', 'active', 'updatedAt'];
  var DEAD_HEADER = ['key', 'deletedAt'];

  var LS_ENTRIES = 'diary.entries.v1';
  var LS_PERSONAS = 'diary.personas.v1';
  var LS_DEAD = 'diary.deleted.v1';
  var LS_STATE = 'diary.gsheet.state.v1';
  var SAVE_DELAY = 1600;
  var PHOTO_CELL_LIMIT = 46000;   // 구글 시트 한 칸(50,000자) 안에 안전하게 들어가는 사진 길이

  var state = {
    phase: 'idle',          // idle | connecting | syncing | synced | error
    connected: false,
    token: '',
    tokenUntil: 0,
    client: null,
    gis: null,
    pending: null,
    sheetId: '',
    sheetReady: false,
    lastSyncAt: 0,
    pendingAt: '',
    lastError: '',
    note: '',
    busy: false,
    timer: 0,
    retryTimer: 0,
    inited: false,
    applying: false
  };

  /* ------------------------------------------------------------ 작은 도구 */
  function $(sel) { return root.document ? root.document.querySelector(sel) : null; }
  function readJSON(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 사생활 보호 모드 */ }
    return fallback;
  }
  function writeJSON(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 용량 초과 */ }
  }
  function nowISO() { return new Date().toISOString(); }
  function stamp(value) {
    if (!value) return 0;
    var t = Date.parse(String(value));
    return isNaN(t) ? 0 : t;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clockText(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function isTruthy(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'y' || s === 'yes' || s === 'on' || s === '활성';
  }

  /* --------------------------------------------------------------- 데이터 */
  function rawEntries() {
    var list = readJSON(LS_ENTRIES, []);
    return Array.isArray(list) ? list.filter(function (e) { return e && typeof e === 'object' && e.id; }) : [];
  }
  function localEntries() { return rawEntries().filter(function (e) { return !e.demo; }); }
  function localDemoEntries() { return rawEntries().filter(function (e) { return !!e.demo; }); }

  function localPersonas() {
    var list = readJSON(LS_PERSONAS, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (p) { return p && typeof p === 'object' && p.id; });
  }
  function localDead() {
    var map = readJSON(LS_DEAD, {});
    return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
  }
  function stateData() {
    var saved = readJSON(LS_STATE, {}) || {};
    return {
      connected: Boolean(saved.connected),
      sheetId: String(saved.sheetId || ''),
      lastSyncAt: Number(saved.lastSyncAt) || 0,
      pendingAt: String(saved.pendingAt || '')
    };
  }
  function persistState() {
    writeJSON(LS_STATE, {
      connected: state.connected ? 1 : 0,
      sheetId: state.sheetId,
      lastSyncAt: state.lastSyncAt,
      pendingAt: state.pendingAt || ''
    });
  }

  /* --------------------------------------------------------- 표 행 ↔ 데이터 */
  function cleanComment(c) {
    if (!c || typeof c !== 'object') return null;
    var text = String(c.text == null ? '' : c.text).trim();
    if (!text) return null;
    return {
      id: String(c.id || ('c_' + Math.random().toString(36).slice(2, 9))),
      authorType: c.authorType === 'ai' ? 'ai' : 'user',
      authorId: String(c.authorId || (c.authorType === 'ai' ? '' : 'user')),
      text: text,
      createdAt: String(c.createdAt || ''),
      parentId: c.parentId ? String(c.parentId) : null
    };
  }
  function cleanComments(list) {
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (c) { var cc = cleanComment(c); if (cc) out.push(cc); });
    return out;
  }
  function commentsText(list) {
    var s = JSON.stringify(cleanComments(list));
    return s.length > 44000 ? '[]' : s;   // 한 칸 한도를 넘으면 댓글만 비운다(일기 본문은 남긴다)
  }
  function clipPhoto(photo) {
    var p = String(photo || '');
    if (!p) return '';
    return p.length <= PHOTO_CELL_LIMIT ? p : '';
  }

  function rowFromEntry(v) {
    return [
      v.id || '', v.authorType === 'ai' ? 'ai' : 'user', v.authorId || '', v.date || '', v.mood || '',
      v.text || '', clipPhoto(v.photo), v.createdAt || '', v.updatedAt || '',
      v.slotKey || '', v.label || '', commentsText(v.comments)
    ];
  }

  function entryFromRow(row) {
    var o = {};
    (row || []).forEach(function (cell, i) { o[ENTRY_HEADER[i] || ('c' + i)] = cell; });
    var id = String(o.id == null ? '' : o.id).trim();
    if (!id) return null;
    var text = String(o.text == null ? '' : o.text);
    var photo = String(o.photo == null ? '' : o.photo);
    if (!text.trim() && !photo) return null;
    return {
      id: id,
      authorType: String(o.authorType || '').trim() === 'ai' ? 'ai' : 'user',
      authorId: String(o.authorId == null ? '' : o.authorId),
      date: String(o.date == null ? '' : o.date).slice(0, 10),
      mood: String(o.mood == null ? '' : o.mood),
      text: text,
      photo: photo,
      createdAt: String(o.createdAt == null ? '' : o.createdAt),
      updatedAt: String(o.updatedAt == null ? '' : o.updatedAt),
      slotKey: String(o.slotKey == null ? '' : o.slotKey),
      label: String(o.label == null ? '' : o.label),
      comments: cleanComments(o.comments)
    };
  }

  function entriesFromValues(values) {
    var out = [];
    if (!Array.isArray(values) || !values.length) return out;
    var start = 0;
    if (String((values[0] || [])[0] || '').trim().toLowerCase() === 'id') start = 1;
    for (var i = start; i < values.length; i += 1) {
      var e = entryFromRow(values[i]);
      if (e) out.push(e);
    }
    return out;
  }

  function rowFromPersona(p) {
    return [p.id || '', p.emoji || '', p.name || '', p.role || '', p.prompt || '', p.color || '', p.active === false ? '0' : '1', p.updatedAt || ''];
  }
  function personaFromRow(row) {
    var o = {};
    (row || []).forEach(function (cell, i) { o[PERSONA_HEADER[i] || ('c' + i)] = cell; });
    var id = String(o.id == null ? '' : o.id).trim();
    if (!id) return null;
    return {
      id: id,
      emoji: String(o.emoji == null ? '' : o.emoji) || '🙂',
      name: String(o.name == null ? '' : o.name) || '친구',
      role: String(o.role == null ? '' : o.role),
      prompt: String(o.prompt == null ? '' : o.prompt),
      color: String(o.color == null ? '' : o.color),
      active: isTruthy(o.active),
      updatedAt: String(o.updatedAt == null ? '' : o.updatedAt)
    };
  }
  function personasFromValues(values) {
    var out = [];
    if (!Array.isArray(values) || !values.length) return out;
    var start = 0;
    if (String((values[0] || [])[0] || '').trim().toLowerCase() === 'id') start = 1;
    for (var i = start; i < values.length; i += 1) {
      var p = personaFromRow(values[i]);
      if (p) out.push(p);
    }
    return out;
  }

  function deadFromValues(values) {
    var out = {};
    var rows = (values || []).slice();
    if (rows.length) {
      var first = rows[0] || [];
      if (String(first[0] == null ? '' : first[0]).trim().toLowerCase() === 'key') rows = rows.slice(1);
    }
    rows.forEach(function (row) {
      if (!row || !row.length) return;
      var key = String(row[0] == null ? '' : row[0]).trim();
      var at = String(row[1] == null ? '' : row[1]).trim();
      if (!key) return;
      if (!out[key] || stamp(at) > stamp(out[key])) out[key] = at || nowISO();
    });
    return out;
  }
  function deadRows(map) {
    return [DEAD_HEADER].concat(Object.keys(map || {}).map(function (k) { return [k, map[k]]; }));
  }

  /* ---------------------------------------------------------------- 병합 */
  function mergeComments(a, b) {
    var slots = {}, order = [];
    function offer(c) {
      if (!c || !c.id) return;
      if (!slots[c.id]) { slots[c.id] = c; order.push(c.id); return; }
      if (stamp(c.createdAt) > stamp(slots[c.id].createdAt)) slots[c.id] = c;
    }
    cleanComments(a).forEach(offer);
    cleanComments(b).forEach(offer);
    return order.map(function (k) { return slots[k]; }).sort(function (x, y) {
      var d = stamp(x.createdAt) - stamp(y.createdAt);
      if (d !== 0) return d;
      return String(x.id) < String(y.id) ? -1 : (String(x.id) > String(y.id) ? 1 : 0);
    });
  }

  function mergeList(local, remote, dead, kind) {
    var slots = {}, order = [];
    function keyOf(o) { return kind === 'persona' ? 'persona:' + o.id : String(o.id); }
    function offer(obj) {
      if (!obj || !obj.id) return;
      var key = keyOf(obj);
      var t = stamp(obj.updatedAt) || stamp(obj.createdAt) || 0;
      if (dead[key] && stamp(dead[key]) >= t) return;
      var cur = slots[key];
      if (!cur) { slots[key] = obj; order.push(key); return; }
      var a = cur, b = obj;
      var base = (stamp(b.updatedAt) || 0) > (stamp(a.updatedAt) || 0) ? b : a;
      var other = base === b ? a : b;
      var merged = {};
      Object.keys(base).forEach(function (k) { merged[k] = base[k]; });
      var maxT = Math.max(stamp(a.updatedAt) || 0, stamp(b.updatedAt) || 0);
      if (kind === 'entry') {
        merged.comments = mergeComments(a.comments, b.comments);
        if (!merged.photo && other.photo) merged.photo = other.photo;
        if (!merged.mood && other.mood) merged.mood = other.mood;
        merged.comments.forEach(function (c) { maxT = Math.max(maxT, stamp(c.createdAt) || 0); });
      }
      if (maxT > 0) merged.updatedAt = new Date(maxT).toISOString();
      slots[key] = merged;
    }
    (local || []).forEach(offer);
    (remote || []).forEach(offer);
    return order.map(function (k) { return slots[k]; });
  }

  function sortEntries(entries) {
    return entries.slice().sort(function (a, b) {
      var da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return (stamp(b.createdAt) || 0) - (stamp(a.createdAt) || 0);
    });
  }

  function merge(localE, localP, localDeadMap, remote) {
    var dead = {};
    [localDeadMap, remote.dead].forEach(function (map) {
      Object.keys(map || {}).forEach(function (k) {
        var t = stamp(map[k]);
        if (!dead[k] || t > stamp(dead[k])) dead[k] = map[k] || nowISO();
      });
    });
    var entries = mergeList(localE, remote.entries, dead, 'entry');
    var personas = mergeList(localP, remote.personas, dead, 'persona');
    return { entries: sortEntries(entries), personas: personas, dead: dead };
  }

  /* ----------------------------------------------------------- 화면에 알림 */
  function notifyApp() {
    if (!root.document || !root.CustomEvent) return;
    try {
      root.document.dispatchEvent(new root.CustomEvent('diary:data-changed', { detail: { source: 'gsheet' } }));
    } catch (e) { /* 예전 브라우저 */ }
  }

  function applyLocal(entries, personas, dead) {
    state.applying = true;
    try {
      var demo = localDemoEntries();
      writeJSON(LS_ENTRIES, sortEntries(entries || []).concat(demo));
      if (Array.isArray(personas)) writeJSON(LS_PERSONAS, personas);
      writeJSON(LS_DEAD, dead || {});
    } finally {
      state.applying = false;
    }
    notifyApp();
  }

  /* ---------------------------------------------------------------- 인증 */
  function loadGis() {
    if (state.gis) return state.gis;
    var existing = root.google && root.google.accounts && root.google.accounts.oauth2;
    if (existing) { state.gis = Promise.resolve(root.google); return state.gis; }
    state.gis = new Promise(function (resolve, reject) {
      if (!root.document) { reject({ code: 'gis' }); return; }
      var s = root.document.createElement('script');
      s.src = GIS_SRC;
      s.async = true;
      s.defer = true;
      s.onload = function () {
        if (root.google && root.google.accounts && root.google.accounts.oauth2) resolve(root.google);
        else reject({ code: 'gis' });
      };
      s.onerror = function () { reject({ code: 'gis' }); };
      root.document.head.appendChild(s);
    }).catch(function (err) {
      state.gis = null;
      throw err;
    });
    return state.gis;
  }

  function isSignedIn() { return Boolean(state.token) && Date.now() < state.tokenUntil - 60 * 1000; }
  function clearToken() { state.token = ''; state.tokenUntil = 0; }

  function onToken(resp) {
    var pending = state.pending;
    state.pending = null;
    if (pending && pending.timer) root.clearTimeout(pending.timer);
    if (resp && resp.access_token) {
      state.token = String(resp.access_token);
      var life = Number(resp.expires_in) || 3600;
      state.tokenUntil = Date.now() + Math.max(60, life) * 1000;
      if (pending) pending.resolve(state.token);
      return;
    }
    if (pending) pending.reject({ code: 'auth', detail: (resp && resp.error) || 'no_token' });
  }
  function onTokenError(err) {
    var pending = state.pending;
    state.pending = null;
    if (pending && pending.timer) root.clearTimeout(pending.timer);
    if (pending) pending.reject({ code: 'auth', detail: (err && (err.type || err.message)) || 'auth' });
  }

  function ensureClient() {
    if (state.client) return Promise.resolve(state.client);
    return loadGis().then(function (google) {
      if (state.client) return state.client;
      state.client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: SCOPE,
        callback: onToken,
        error_callback: onTokenError
      });
      return state.client;
    });
  }

  function getToken(opts) {
    opts = opts || {};
    var silent = Boolean(opts.silent);
    if (isSignedIn()) return Promise.resolve(state.token);
    return ensureClient().then(function (client) {
      return new Promise(function (resolve, reject) {
        var timer = root.setTimeout(function () {
          if (!state.pending) return;
          state.pending = null;
          reject({ code: silent ? 'silent' : 'timeout' });
        }, silent ? 9000 : 120000);
        state.pending = { resolve: resolve, reject: reject, timer: timer };
        try { client.requestAccessToken(silent ? { prompt: '' } : undefined); }
        catch (e) {
          state.pending = null;
          root.clearTimeout(timer);
          reject({ code: 'gis' });
        }
      });
    });
  }

  function refreshSilently() {
    clearToken();
    return getToken({ silent: true }).catch(function (err) {
      throw { code: 'auth', silent: true, detail: (err && err.code) || 'silent' };
    });
  }

  /* --------------------------------------------------------- 구글 API */
  function api(url, opts, retried) {
    opts = opts || {};
    var headers = {};
    Object.keys(opts.headers || {}).forEach(function (k) { headers[k] = opts.headers[k]; });
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return root.fetch(url, { method: opts.method || 'GET', headers: headers, body: opts.body })
      .then(function (res) {
        if (res.status === 401) {
          clearToken();
          if (!retried) {
            return refreshSilently().then(function () { return api(url, opts, true); });
          }
          throw { code: 'auth', status: 401 };
        }
        if (!res.ok) {
          return res.text().then(function (body) {
            throw { code: 'http', status: res.status, detail: String(body || '').slice(0, 300) };
          });
        }
        return res.text().then(function (body) {
          if (!body) return null;
          try { return JSON.parse(body); } catch (e) { return null; }
        });
      }, function (err) {
        throw { code: 'network', detail: String((err && err.message) || err) };
      });
  }

  function sheetRef(title, a1) {
    return "'" + String(title).replace(/'/g, "''") + "'!" + a1;
  }

  function sheetMeta(sheetId) {
    return api(SHEETS_API + '/' + encodeURIComponent(sheetId) + '?fields=spreadsheetId,sheets.properties');
  }

  function findSheet() {
    var q = "name='" + SHEET_NAME.replace(/'/g, "\\'") + "' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
    return api(DRIVE_FILES + '?pageSize=5&orderBy=modifiedTime desc&fields=' +
      encodeURIComponent('files(id,name)') + '&q=' + encodeURIComponent(q)).then(function (json) {
      var file = json && Array.isArray(json.files) ? json.files[0] : null;
      return file ? String(file.id) : '';
    });
  }

  function createSheet() {
    return api(SHEETS_API + '?fields=spreadsheetId', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ properties: { title: SHEET_NAME, locale: 'ko_KR' } })
    }).then(function (json) {
      if (!json || !json.spreadsheetId) throw { code: 'http', status: 0, detail: 'no spreadsheetId' };
      return String(json.spreadsheetId);
    });
  }

  function ensureTabs(sheetId) {
    return sheetMeta(sheetId).then(function (meta) {
      var props = ((meta && meta.sheets) || []).map(function (s) { return (s && s.properties) || {}; });
      var titles = props.map(function (p) { return p.title; });
      var requests = [];
      if (titles.indexOf(TAB_ENTRIES) < 0) {
        var sheet1 = null;
        props.forEach(function (p) { if (!sheet1 && p.title === 'Sheet1') sheet1 = p; });
        if (sheet1) {
          requests.push({ updateSheetProperties: { properties: { sheetId: sheet1.sheetId, title: TAB_ENTRIES }, fields: 'title' } });
        } else {
          requests.push({ addSheet: { properties: { title: TAB_ENTRIES, gridProperties: { frozenRowCount: 1 } } } });
        }
      }
      if (titles.indexOf(TAB_PERSONAS) < 0) {
        requests.push({ addSheet: { properties: { title: TAB_PERSONAS, gridProperties: { frozenRowCount: 1 } } } });
      }
      if (titles.indexOf(TAB_DEAD) < 0) {
        requests.push({ addSheet: { properties: { title: TAB_DEAD, hidden: true, gridProperties: { frozenRowCount: 1 } } } });
      }
      if (!requests.length) return null;
      return api(SHEETS_API + '/' + encodeURIComponent(sheetId) + ':batchUpdate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ requests: requests })
      });
    });
  }

  function ensureSheet() {
    if (state.sheetReady && state.sheetId) return Promise.resolve(state.sheetId);
    var open = state.sheetId
      ? sheetMeta(state.sheetId).then(function () { return state.sheetId; })
      : Promise.reject({ code: 'http', status: 404 });
    return open.catch(function (err) {
      if (err && err.code === 'http' && err.status !== 404) throw err;
      state.sheetId = '';
      state.sheetReady = false;
      return findSheet().then(function (id) { return id || createSheet(); });
    }).then(function (id) {
      state.sheetId = String(id);
      persistState();
      return ensureTabs(state.sheetId).then(function () {
        state.sheetReady = true;
        return state.sheetId;
      });
    });
  }

  function readAll(sheetId) {
    var ranges = [
      sheetRef(TAB_ENTRIES, 'A1:L2000'),
      sheetRef(TAB_PERSONAS, 'A1:H500'),
      sheetRef(TAB_DEAD, 'A1:B5000')
    ];
    var url = SHEETS_API + '/' + encodeURIComponent(sheetId) + '/values:batchGet?' +
      ranges.map(function (r) { return 'ranges=' + encodeURIComponent(r); }).join('&') +
      '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
    return api(url).then(function (json) {
      var vr = (json && json.valueRanges) || [];
      return {
        entries: entriesFromValues(vr[0] && vr[0].values),
        personas: personasFromValues(vr[1] && vr[1].values),
        dead: deadFromValues(vr[2] && vr[2].values)
      };
    });
  }

  function writeAll(sheetId, entries, personas, dead) {
    var ranges = [
      sheetRef(TAB_ENTRIES, 'A1:L2000'),
      sheetRef(TAB_PERSONAS, 'A1:H500'),
      sheetRef(TAB_DEAD, 'A1:B5000')
    ];
    return api(SHEETS_API + '/' + encodeURIComponent(sheetId) + '/values:batchClear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ ranges: ranges })
    }).then(function () {
      return api(SHEETS_API + '/' + encodeURIComponent(sheetId) + '/values:batchUpdate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [
            { range: sheetRef(TAB_ENTRIES, 'A1'), values: [ENTRY_HEADER].concat((entries || []).map(rowFromEntry)) },
            { range: sheetRef(TAB_PERSONAS, 'A1'), values: [PERSONA_HEADER].concat((personas || []).map(rowFromPersona)) },
            { range: sheetRef(TAB_DEAD, 'A1'), values: deadRows(dead) }
          ]
        })
      });
    });
  }

  /* ------------------------------------------------------------- 동기화 */
  function errorText(err) {
    var code = (err && err.code) || '';
    if (code === 'auth') {
      if (String(err && err.detail) === 'popup_closed') return '로그인 창을 닫았어요 — 다시 눌러 주세요.';
      return 'Google 로그인이 끝나지 않았어요 — 다시 눌러 주세요.';
    }
    if (code === 'timeout') return 'Google 응답이 늦어요 — 한 번 더 눌러 주세요.';
    if (code === 'network') return '인터넷에 연결하지 못했어요 — 연결되면 다시 시도할게요.';
    if (code === 'gis') return 'Google 로그인을 불러오지 못했어요 — 잠시 뒤 다시 해 주세요.';
    if (code === 'http') {
      var status = Number(err && err.status) || 0;
      var detail = String((err && err.detail) || '');
      if (status === 403 && /SERVICE_DISABLED|has not been used|is disabled/i.test(detail)) {
        return 'Google 시트 기능이 아직 켜지지 않았어요 — 잠시 뒤 다시 해 주세요.';
      }
      if (status === 403) return '드라이브·시트 권한이 없어요 — 다시 로그인해 주세요.';
      if (status === 404) return '시트를 찾지 못했어요 — 다시 동기화하면 새로 만들어요.';
      return 'Google 시트에 저장하지 못했어요 (HTTP ' + status + ')';
    }
    return 'Google 시트와 연결하지 못했어요';
  }

  function syncNow(opts) {
    opts = opts || {};
    if (!isSignedIn()) {
      if (state.connected && !opts.interactive) {
        return refreshSilently().then(function () { return syncNow(opts); })
          .catch(function () {
            if (!isSignedIn()) setPhase('idle', '');
            return false;
          });
      }
      return login();
    }
    if (state.busy) { state.dirty = true; return Promise.resolve(false); }
    state.busy = true;
    state.dirty = false;
    var pendingSnapshot = state.pendingAt || nowISO();
    if (!state.pendingAt) { state.pendingAt = pendingSnapshot; persistState(); }
    setPhase('syncing');
    return ensureSheet().then(function (sheetId) {
      return readAll(sheetId).then(function (remote) {
        var merged = merge(localEntries(), localPersonas(), localDead(), remote);
        applyLocal(merged.entries, merged.personas, merged.dead);
        return writeAll(sheetId, merged.entries, merged.personas, merged.dead).then(function () {
          state.lastSyncAt = Date.now();
          state.connected = true;
          state.busy = false;
          if (!state.dirty && state.pendingAt === pendingSnapshot) state.pendingAt = '';
          persistState();
          setPhase('synced', '');
          if (state.dirty) scheduleSync(120);
          return true;
        });
      });
    }).catch(function (err) {
      state.busy = false;
      state.dirty = false;
      setPhase('error', errorText(err));
      return false;
    });
  }

  function login() {
    setPhase('connecting');
    return getToken().then(function () {
      state.connected = true;
      persistState();
      return syncNow();
    }).then(function (done) {
      if (done) setPhase('synced', '');
      return done;
    }).catch(function (err) {
      setPhase('error', errorText(err));
      return false;
    });
  }

  /** 새로고침 뒤: 이 기기에서 연결한 적이 있으면 창 없이 토큰을 다시 받아 조용히 맞춘다 */
  function resume() {
    if (!state.connected || isSignedIn()) return Promise.resolve(false);
    return refreshSilently().then(function () {
      return syncNow({ quiet: true });
    }).catch(function () {
      state.phase = 'idle';
      state.note = '';
      render();
      return false;
    });
  }

  /** 오프라인 pendingAt 재시도 — online·화면 복귀·주기 확인 때 불린다 */
  function retryPending() {
    if (!state.connected || !state.pendingAt || state.busy) return Promise.resolve(false);
    if (isSignedIn()) return syncNow({ quiet: true });
    return refreshSilently().then(function () { return syncNow({ quiet: true }); })
      .catch(function () { return false; });
  }

  function logout() {
    var token = state.token;
    clearToken();
    state.connected = false;
    state.sheetId = '';
    state.sheetReady = false;
    state.busy = false;
    state.dirty = false;
    if (state.timer) { root.clearTimeout(state.timer); state.timer = 0; }
    persistState();
    setPhase('idle', '연결을 끊었어요. 이 기기의 일기는 그대로 남아 있어요.');
    var google = root.google;
    if (token && google && google.accounts && google.accounts.oauth2 && google.accounts.oauth2.revoke) {
      try { google.accounts.oauth2.revoke(token, function () {}); } catch (e) { /* 무시 */ }
    }
  }

  /* ------------------------------------------------- 일기가 바뀌면 자동 저장 */
  function scheduleSync(ms) {
    if (state.timer) root.clearTimeout(state.timer);
    state.timer = root.setTimeout(function () {
      state.timer = 0;
      syncNow({ quiet: true });
    }, ms == null ? SAVE_DELAY : ms);
  }

  function touch() {
    state.pendingAt = nowISO();
    persistState();
    if (state.applying) return;
    if (!state.connected) { render(); return; }
    if (state.busy) { state.dirty = true; return; }
    scheduleSync();
  }

  /* ---------------------------------------------------------------- 화면 */
  var PHASE = {
    idle: '연결 전',
    connecting: '연결 중…',
    syncing: '동기화 중…',
    synced: '저장됨',
    error: '오류'
  };

  function setPhase(phase, note) {
    state.phase = phase;
    state.lastError = phase === 'error' ? String(note || '') : '';
    state.note = String(note || '');
    render();
  }

  function badgeText() {
    if (state.phase === 'connecting') return '연결 중…';
    if (state.phase === 'syncing') return '동기화 중…';
    if (state.phase === 'error') return '오류';
    if (isSignedIn()) return (state.lastSyncAt ? '저장됨 ' + clockText(state.lastSyncAt) : '연결됨');
    if (state.connected) return '연결됨';
    return '연결 전';
  }
  function badgeClass() {
    if (state.phase === 'error') return 'err';
    if (state.phase === 'connecting' || state.phase === 'syncing') return 'busy';
    if (isSignedIn() || state.connected) return 'ok';
    return '';
  }
  function message() {
    if (!state.inited) return '';
    if (state.phase === 'connecting') return 'Google 로그인 창을 기다리고 있어요…';
    if (state.phase === 'syncing') return '시트에서 일기를 받아 이 기기와 맞추고 있어요…';
    if (state.phase === 'error') {
      var base = state.lastError || 'Google 시트와 연결하지 못했어요.';
      if (state.connected && state.pendingAt) base += ' 바뀐 내용은 이 기기에 남아 있고 연결되면 다시 저장할게요.';
      return base;
    }
    if (!isSignedIn() && state.note) return state.note;
    if (isSignedIn()) {
      var extra = state.pendingAt ? ' 바뀐 내용을 저장하는 중이에요…' : ' 바뀌면 잠시 뒤 자동으로 저장해요.';
      return '일기 ' + localEntries().length + '편과 친구 ' + localPersonas().length + '명을 내 드라이브의 「' + SHEET_NAME + '」 시트와 함께 두고 있어요.' + extra;
    }
    if (state.connected) {
      return '이 기기는 Google 시트에 연결되어 있어요. 새로고침하면 조용히 다시 이어 붙고, Google 로그인이 풀렸을 때만 다시 눌러 주세요.';
    }
    if (state.lastSyncAt) {
      return '마지막 저장 ' + clockText(state.lastSyncAt) + ' · 다시 연결하면 이어서 저장해요.';
    }
    return '일기를 내 Google 시트에 저장하면 아이폰·갤탭·PC에서 이어서 볼 수 있어요.';
  }

  function render() {
    var s = $('#gState');
    if (s) {
      s.textContent = badgeText();
      s.className = 'gstate ' + badgeClass();
    }
    var m = $('#gMsg');
    if (m && state.inited) m.textContent = message();
    var loginBtn = $('#gLogin');
    if (loginBtn) {
      loginBtn.hidden = isSignedIn();
      loginBtn.textContent = state.connected ? 'Google 다시 연결' : 'Google 시트 연결';
      loginBtn.disabled = state.busy || state.phase === 'connecting' || state.phase === 'syncing';
    }
    var syncBtn = $('#gSync');
    if (syncBtn) { syncBtn.hidden = !isSignedIn(); syncBtn.disabled = state.busy; }
    var open = $('#gOpen');
    if (open) {
      open.hidden = !(state.sheetId && (isSignedIn() || state.connected));
      if (state.sheetId) open.href = SHEET_URL + encodeURIComponent(state.sheetId) + '/edit';
    }
    var out = $('#gLogout');
    if (out) out.hidden = !(isSignedIn() || state.connected);
  }

  function bind() {
    var loginBtn = $('#gLogin');
    if (loginBtn) loginBtn.addEventListener('click', function () { login(); });
    var syncBtn = $('#gSync');
    if (syncBtn) syncBtn.addEventListener('click', function () { syncNow(); });
    var out = $('#gLogout');
    if (out) out.addEventListener('click', function () { logout(); });
    if (root.document) {
      root.document.addEventListener('visibilitychange', function () {
        if (root.document.hidden && state.timer && isSignedIn()) {
          root.clearTimeout(state.timer);
          state.timer = 0;
          syncNow({ quiet: true });
        }
        if (!root.document.hidden) {
          if (state.connected && !isSignedIn()) resume();
          if (state.connected && state.pendingAt) retryPending();
        }
      });
    }
    if (root.addEventListener) {
      root.addEventListener('online', function () { if (state.connected && state.pendingAt) retryPending(); });
    }
    if (state.retryTimer) root.clearInterval(state.retryTimer);
    state.retryTimer = root.setInterval(function () {
      if (state.connected && state.pendingAt && !state.busy && root.navigator && root.navigator.onLine !== false) retryPending();
    }, 15000);
  }

  function init() {
    if (state.inited) return;
    if (!root.document || !$('#gCard')) return;
    state.inited = true;
    var saved = stateData();
    state.connected = saved.connected;
    state.sheetId = saved.sheetId;
    state.lastSyncAt = saved.lastSyncAt;
    state.pendingAt = saved.pendingAt;
    bind();
    render();
    if (state.connected) {
      root.setTimeout(function () { resume(); }, 900);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  /* ---------------------------------------------------------------- 공개 */
  root.DiarySheets = {
    init: init,
    login: login,
    logout: logout,
    syncNow: syncNow,
    touch: touch,
    retryPending: retryPending,
    signedIn: isSignedIn,
    connected: function () { return Boolean(state.connected); },
    resume: resume,
    status: function () {
      return {
        phase: state.phase,
        signedIn: isSignedIn(),
        connected: Boolean(state.connected),
        sheetId: state.sheetId,
        lastSyncAt: state.lastSyncAt,
        pendingAt: state.pendingAt,
        lastError: state.lastError,
        entries: localEntries().length,
        personas: localPersonas().length
      };
    },
    _internals: {
      state: state,
      merge: merge,
      mergeComments: mergeComments,
      rowFromEntry: rowFromEntry,
      entryFromRow: entryFromRow,
      entriesFromValues: entriesFromValues,
      rowFromPersona: rowFromPersona,
      personaFromRow: personaFromRow,
      personasFromValues: personasFromValues,
      deadFromValues: deadFromValues,
      localEntries: localEntries,
      localPersonas: localPersonas,
      localDead: localDead,
      applyLocal: applyLocal,
      scope: SCOPE,
      sheetName: SHEET_NAME,
      entryHeader: ENTRY_HEADER,
      personaHeader: PERSONA_HEADER,
      tabs: { entries: TAB_ENTRIES, personas: TAB_PERSONAS, dead: TAB_DEAD }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
