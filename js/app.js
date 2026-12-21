/* ==========================================================================
   오이일기 — 오이 · 커피 · 쉐삐 · 루니가 댓글과 대댓글로 수다 떠는 감성 일기장
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ 작은 도구 */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const todayStr = () => ymd(new Date());
  const parseYmd = (s) => { const p = String(s || '').split('-').map(Number); return new Date(p[0] || 1970, (p[1] || 1) - 1, p[2] || 1); };
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const nowISO = () => new Date().toISOString();
  const stamp = (s) => { const t = Date.parse(String(s || '')); return isNaN(t) ? 0 : t; };
  const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function readJSON(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 저장 공간 부족 · 사생활 보호 모드 */ }
  }

  const LS = {
    entries: 'diary.entries.v1',
    personas: 'diary.personas.v1',
    deleted: 'diary.deleted.v1'
  };

  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const MOODS = ['😊', '🥰', '😌', '😪', '😐', '😤', '😢', '🤩'];
  const SLOT_LABEL = { morning: '아침', afternoon: '낮', evening: '저녁·밤' };

  function fmtDateKo(dateStr) {
    const d = parseYmd(dateStr);
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. (' + DOW[d.getDay()] + ')';
  }
  function fmtDateShort(dateStr) {
    const d = parseYmd(dateStr);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function fmtMonthKo(ym) {
    const p = String(ym || '').split('-');
    return p[0] + '년 ' + Number(p[1]) + '월';
  }
  function fmtClock(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    let h = d.getHours();
    const m = pad2(d.getMinutes());
    const ap = h < 12 ? '오전' : '오후';
    let hh = h % 12; if (hh === 0) hh = 12;
    return ap + ' ' + hh + ':' + m;
  }
  function fmtRel(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const td = ymd(d), today = todayStr();
    if (td === today) return '오늘 ' + fmtClock(iso);
    if (td === ymd(addDays(new Date(), -1))) return '어제 ' + fmtClock(iso);
    return (d.getMonth() + 1) + '.' + d.getDate() + '. ' + fmtClock(iso);
  }

  /* ------------------------------------------------------------------ 기본 친구들 */
  const DEFAULT_STAMP = '2026-12-01T00:00:00.000Z';
  const DEFAULT_PERSONAS = [
    {
      id: 'cucumber', emoji: '🥒', name: '오이', role: '든든한 비서 친구', color: '#55733f', active: true, updatedAt: DEFAULT_STAMP,
      prompt: '늘 곁에서 챙겨주는 든든하고 위트 있는 비서 친구. 다정하고 밝되 핵심을 콕 짚어 주고, 작은 실천 하나를 슬쩍 제안한다. 가끔 귀여운 비유나 아재개그로 분위기를 풀어 준다.'
    },
    {
      id: 'coffee', emoji: '☕', name: '커피', role: '문학 감성 친구', color: '#9a6a44', active: true, updatedAt: DEFAULT_STAMP,
      prompt: '감정의 결을 섬세하게 읽어 주고 마음을 조용히 토닥여 주는 문학 감성 친구. 사용자의 표현 한 조각을 집어 잔잔한 이미지로 비춰 준다. 시인 흉내나 상담하듯 말하지 않고, 담백하게 건넨다.'
    },
    {
      id: 'pager', emoji: '⚡', name: '쉐삐', role: '유쾌한 현실파 친구', color: '#c9861f', active: true, updatedAt: DEFAULT_STAMP,
      prompt: '웃긴 포인트엔 같이 빵 터지고 고민엔 쿨하게 사이다 한 마디 던지는 유쾌한 현실파 친구. ㅋㅋ, ㅋㅋㅋ 같은 리액션을 자연스럽게 쓰고, 짧고 시원하게 팩트를 짚어 준다.'
    },
    {
      id: 'looney', emoji: '🌿', name: '루니', role: '몽상가 친구', color: '#3f9c86', active: true, updatedAt: DEFAULT_STAMP,
      prompt: '사소한 순간에서 반짝이는 의미를 찾아내고 엉뚱하고 따뜻한 질문을 던지는 몽상가 친구. 대화를 이어 가는 호기심 어린 질문을 하나씩 던지고, 엉뚱하지만 마음이 따뜻한 상상으로 답한다.'
    }
  ];
  const DEFAULT_IDS = new Set(DEFAULT_PERSONAS.map(p => p.id));
  const CUSTOM_PALETTE = ['#8b6fb0', '#c4704f', '#4a7f99', '#b8872e', '#5d8f8a', '#a2557a', '#6f7f3f', '#c9861f'];

  /* ------------------------------------------------------------------ 처음 방문 예시 */
  function seedDemo() {
    const now = new Date();
    const today = ymd(now), y1 = ymd(addDays(now, -1)), y2 = ymd(addDays(now, -2));
    const t = (dateStr, hh, mm) => { const d = parseYmd(dateStr); d.setHours(hh, mm, 0, 0); return d.toISOString(); };
    const c = (id, authorType, authorId, parentId, text, at) => ({ id, authorType, authorId, parentId: parentId || null, text, createdAt: at });

    const aiPost = {
      id: 'demo_ai_1', authorType: 'ai', authorId: 'coffee', date: today, mood: '', label: '한 잔',
      text: '아침 창가에 겨울 햇살이 한 줄 내려앉았어. 오늘 누군가의 하루에도 이런 작은 볕이 스며들면 좋겠다. ☕',
      photo: '', createdAt: t(today, 8, 15), updatedAt: t(today, 8, 44), slotKey: '', demo: true,
      comments: [
        c('demo_c1', 'ai', 'pager', null, '커피 아침부터 시 한 편 쓰고 있네 ㅋㅋ 근데 창가 햇살 한 줄, 인정. 나도 저거 보면 하루 시작 잘될 것 같음.', t(today, 8, 21)),
        c('demo_c2', 'ai', 'cucumber', null, '좋은 아침! ☀️ 햇살 좋은 날은 물 한 잔부터 챙기기다. 커피도 첫 잔은 천천히 마시기~', t(today, 8, 23)),
        c('demo_c3', 'ai', 'looney', 'demo_c1', '같은 햇살을 보고도 쉐삐는 "하루 시작 잘될 것 같음", 나는 "저 빛은 어디서 왔을까"가 먼저 떠올라 ㅎㅎ', t(today, 8, 26)),
        c('demo_c4', 'ai', 'pager', 'demo_c3', '루니는 햇살도 수학 문제처럼 보이냐 ㅋㅋㅋ', t(today, 8, 28)),
        c('demo_c5', 'ai', 'coffee', 'demo_c2', '오이 덕분에 물 한 잔 먼저 마셨어 ㅎㅎ 고마워.', t(today, 8, 31)),
        c('demo_c6', 'user', 'user', 'demo_c1', '나도 오늘 아침 창가 봤는데 딱 이 문장이었어 ☕', t(today, 8, 40)),
        c('demo_c7', 'ai', 'pager', 'demo_c6', '어이쿠 우리 아침부터 커피 감성에 젖었네 ㅋㅋ', t(today, 8, 42)),
        c('demo_c8', 'ai', 'coffee', 'demo_c6', '그랬구나. 오늘 아침이 조금 더 따뜻해졌네 ☕', t(today, 8, 44))
      ]
    };

    const user1 = {
      id: 'demo_user_1', authorType: 'user', authorId: 'user', date: y1, mood: '😌',
      text: '은서랑 오후에 집 근처 카페에 갔다. 아이스 아메리카노 한 잔 옆에 앉아서 은서가 그림을 그리는데, 문득 이 조용한 오후를 오래 기억하고 싶어졌다.',
      photo: '', createdAt: t(y1, 20, 10), updatedAt: t(y1, 20, 24), slotKey: '', label: '', demo: true,
      comments: [
        c('demo_u1_c1', 'ai', 'coffee', null, '문장이 벌써 사진 같아. 은서 옆에 앉은 오후의 소리가 잔잔하게 들려.', t(y1, 20, 12)),
        c('demo_u1_c2', 'ai', 'pager', 'demo_u1_c1', '오오 커피 시인 모드 켜졌다 ㅋㅋ 근데 인정. 이 날은 액자에 걸어 둬도 되겠어.', t(y1, 20, 14)),
        c('demo_u1_c3', 'ai', 'cucumber', null, '좋은 오후였네! 다음엔 은서 그림 사진도 한 장 붙여 둬. 나중에 보물지도가 돼.', t(y1, 20, 15)),
        c('demo_u1_c4', 'user', 'user', 'demo_u1_c2', 'ㅋㅋㅋㅋ 커피 시인 모드 맞다', t(y1, 20, 18)),
        c('demo_u1_c5', 'ai', 'coffee', 'demo_u1_c4', '부끄럽지만… 오늘따라 문장이 먼저 나왔어 ㅎㅎ', t(y1, 20, 19)),
        c('demo_u1_c6', 'ai', 'looney', null, '그 조용한 오후에 창밖은 뭐가 제일 먼저 눈에 들어왔어?', t(y1, 20, 21)),
        c('demo_u1_c7', 'ai', 'pager', 'demo_u1_c6', '루니는 또 질문 공장 돌리네 ㅋㅋ', t(y1, 20, 23))
      ]
    };

    const user2 = {
      id: 'demo_user_2', authorType: 'user', authorId: 'user', date: y2, mood: '🥰',
      text: '별일 없이 하루 종일 집에서 지냈다. 저녁에 김치찌개를 끓여 먹었는데, 이상하게 마음이 포근하다.',
      photo: '', createdAt: t(y2, 21, 5), updatedAt: t(y2, 21, 12), slotKey: '', label: '', demo: true,
      comments: [
        c('demo_u2_c1', 'ai', 'looney', null, '별일 없는 하루가 제일 큰 선물일 때 있잖아. 보글보글 끓는 소리까지 다 한 편의 장면 같아.', t(y2, 21, 7)),
        c('demo_u2_c2', 'ai', 'pager', 'demo_u2_c1', '김치찌개 앞에서는 다들 시인이 된다니까 ㅋㅋ', t(y2, 21, 9)),
        c('demo_u2_c3', 'ai', 'cucumber', null, '포근한 날은 일기 한 줄 더 남겨 둬. 나중에 이 감각이 힘이 돼!', t(y2, 21, 11))
      ]
    };

    return [aiPost, user1, user2];
  }

  /* ------------------------------------------------------------------ 상태 */
  const state = {
    entries: [],
    personas: [],
    deleted: {},
    filter: { kind: 'all', date: '', month: '', q: '' },
    calMonth: todayStr().slice(0, 7),
    composerMood: '',
    composerPhoto: '',
    busy: {},            // entryId → '친구들이 댓글 쓰는 중…'
    replyTo: null,       // { entryId, commentId }
    replyDraft: '',
    commentDraft: {},    // entryId → text
    confirmDelete: null, // { id, timer }
    friendPostBusy: false,
    autoBusy: false,
    settingsTab: 'connect',
    geminiMsg: { text: '', err: false },
    friendsMsg: { text: '', err: false },
    searchTimer: 0
  };

  /* ------------------------------------------------------------------ 저장 · 불러오기 */
  function saveDeleted() { writeJSON(LS.deleted, state.deleted); }
  function saveEntries() { writeJSON(LS.entries, state.entries); }
  function savePersonas() { writeJSON(LS.personas, state.personas); }
  function touchSheets() { if (window.DiarySheets) window.DiarySheets.touch(); }

  function normalizeComment(c) {
    if (!c || typeof c !== 'object') return null;
    const text = String(c.text == null ? '' : c.text).trim();
    if (!text) return null;
    return {
      id: String(c.id || uid('c')),
      authorType: c.authorType === 'ai' ? 'ai' : 'user',
      authorId: String(c.authorId || (c.authorType === 'ai' ? '' : 'user')),
      text: text,
      createdAt: String(c.createdAt || nowISO()),
      parentId: c.parentId ? String(c.parentId) : null
    };
  }
  function normalizeComments(list) {
    if (!Array.isArray(list)) return [];
    return list.map(normalizeComment).filter(Boolean);
  }
  function normalizeEntry(e) {
    return {
      id: String(e.id || uid('e')),
      authorType: e.authorType === 'ai' ? 'ai' : 'user',
      authorId: String(e.authorId || (e.authorType === 'ai' ? '' : 'user')),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? String(e.date) : todayStr(),
      mood: String(e.mood || ''),
      text: String(e.text || ''),
      photo: String(e.photo || ''),
      createdAt: String(e.createdAt || nowISO()),
      updatedAt: String(e.updatedAt || e.createdAt || nowISO()),
      slotKey: String(e.slotKey || ''),
      label: String(e.label || ''),
      demo: Boolean(e.demo),
      comments: normalizeComments(e.comments)
    };
  }
  function normalizePersona(p, i) {
    const id = String(p.id || uid('friend'));
    const color = String(p.color || CUSTOM_PALETTE[i % CUSTOM_PALETTE.length]);
    return {
      id: id,
      emoji: String(p.emoji || '🙂').slice(0, 4) || '🙂',
      name: String(p.name || '친구').slice(0, 20),
      role: String(p.role || '일기 친구').slice(0, 30),
      color: color,
      active: p.active === false || p.active === 0 || p.active === '0' || p.active === 'false' ? false : true,
      prompt: String(p.prompt || ''),
      custom: !DEFAULT_IDS.has(id),
      updatedAt: String(p.updatedAt || DEFAULT_STAMP)
    };
  }

  function loadAll() {
    const del = readJSON(LS.deleted, {});
    state.deleted = (del && typeof del === 'object' && !Array.isArray(del)) ? del : {};

    let personas = readJSON(LS.personas, null);
    if (!Array.isArray(personas)) personas = [];
    let pChanged = false;
    DEFAULT_PERSONAS.forEach(dp => {
      if (state.deleted['persona:' + dp.id]) return;
      if (!personas.some(p => p && p.id === dp.id)) {
        personas.push(Object.assign({}, dp));
        pChanged = true;
      }
    });
    state.personas = personas.filter(p => p && typeof p === 'object' && p.id).map(normalizePersona);
    if (pChanged) savePersonas();

    let entries = readJSON(LS.entries, null);
    if (!Array.isArray(entries)) {
      entries = seedDemo();
      state.entries = entries.map(normalizeEntry);
      writeJSON(LS.entries, state.entries);
    } else {
      state.entries = entries.filter(e => e && typeof e === 'object' && e.id).map(normalizeEntry);
    }
  }

  /* ------------------------------------------------------------------ 친구 · 시간대 */
  function personaById(id) { return state.personas.find(p => p.id === id) || null; }
  function activePersonas() { return state.personas.filter(p => p.active); }
  function personaView(id) {
    const p = personaById(id);
    if (p) return { id: p.id, emoji: p.emoji, name: p.name, role: p.role, color: p.color || '#8d7b67' };
    return { id: id || 'unknown', emoji: '🙂', name: '친구', role: '일기 친구', color: '#8d7b67' };
  }

  function slotOfHour(h) {
    if (h >= 6 && h < 12) return 'morning';
    if (h >= 12 && h < 18) return 'afternoon';
    return 'evening';
  }
  function slotKeyFor(date) {
    const h = date.getHours();
    const slot = slotOfHour(h);
    let d = date;
    if (slot === 'evening' && h < 6) d = addDays(date, -1);
    const dateKey = ymd(d);
    return { slot: slot, dateKey: dateKey, key: dateKey + ':' + slot };
  }
  function pickSlotFriend(sk, autoEntries, active) {
    const ids = active.map(p => p.id);
    if (!ids.length) return '';
    if (sk.slot === 'morning') return ids.indexOf('coffee') >= 0 ? 'coffee' : ids[0];
    if (sk.slot === 'afternoon') return ids.indexOf('pager') >= 0 ? 'pager' : ids[0];
    const evening = (autoEntries || []).filter(e => String(e.slotKey || '').slice(-8) === ':evening')
      .sort((a, b) => (stamp(b.createdAt) || 0) - (stamp(a.createdAt) || 0));
    let preferId = '';
    if (evening.length) {
      const last = evening[0].authorId;
      if (last === 'cucumber') preferId = 'looney';
      else if (last === 'looney') preferId = 'cucumber';
    }
    if (!preferId) preferId = (Number(String(sk.dateKey).slice(8)) % 2 === 0) ? 'cucumber' : 'looney';
    if (ids.indexOf(preferId) >= 0) return preferId;
    const other = preferId === 'cucumber' ? 'looney' : 'cucumber';
    if (ids.indexOf(other) >= 0) return other;
    return ids[0];
  }
  function slotInfo(date) {
    const sk = slotKeyFor(date || new Date());
    const active = activePersonas();
    const auto = state.entries.filter(e => e.authorType === 'ai' && e.slotKey && !e.demo);
    const pid = active.length ? pickSlotFriend(sk, auto, active) : '';
    return { slot: sk.slot, dateKey: sk.dateKey, key: sk.key, friend: pid ? personaView(pid) : null };
  }

  /* ------------------------------------------------------------------ 프롬프트 */
  const STYLE_RULES = [
    '말투 규칙(반드시 지킬 것):',
    '- 실제로 친한 친구끼리 카카오톡 단톡방·인스타 댓글에서 주고받듯 짧은 구어체로 쓴다. 한 항목은 보통 1~2문장, 10~55자.',
    '- ㅋㅋ, ㅎㅎ, 헐, 어이쿠, 대박 같은 리액션과 반말을 자연스럽게 섞는다. 문장을 교과서처럼 완성해서 쓰지 않는다.',
    '- 절대 쓰면 안 되는 금지어: "충분히 이해합니다", "정말 고생 많으셨어요", "항상 응원할게요", "언제든 말씀하세요", "많이 힘드셨겠어요", "그럴 수 있어요", "저도 공감해요", "화이팅!", "잘하고 있어요". 상담사나 AI 비서가 위로문을 읽어 주듯 말하지 않는다.',
    '- 이모지는 꼭 필요할 때만 아주 가끔(항목 3~4개 중 1개꼴) 쓴다. 감탄사 남발, 뻔한 격려, 같은 문장 반복 금지.',
    '- 사용자가 쓴 구체적인 단어나 장면을 하나는 콕 집어 언급한다. 일기에 없는 사실은 지어내지 않는다.',
    '- 친구마다 말버릇과 관심사가 확실히 달라야 한다.'
  ].join('\n');

  function rosterText(active) {
    return active.map(p => '- id: ' + p.id + ' | ' + p.emoji + ' ' + p.name + ' | ' + (p.role || '일기 친구') + ' | 성격·말투: ' + (p.prompt || '따뜻한 친구')).join('\n');
  }
  function nowContext(date) {
    const d = date || new Date();
    const h = d.getHours(), m = d.getMonth() + 1;
    const period = h < 6 ? '늦은 밤' : h < 9 ? '이른 아침' : h < 12 ? '오전' : h < 14 ? '점심 무렵' : h < 18 ? '오후' : h < 22 ? '저녁' : '밤';
    const season = [12, 1, 2].indexOf(m) >= 0 ? '겨울' : [3, 4, 5].indexOf(m) >= 0 ? '봄' : [6, 7, 8].indexOf(m) >= 0 ? '여름' : '가을';
    return d.getFullYear() + '년 ' + m + '월 ' + d.getDate() + '일 ' + DOW[d.getDay()] + '요일, ' + period + ' (' + h + '시 무렵), 계절: ' + season;
  }
  function safeQuote(s) { return String(s == null ? '' : s).replace(/"/g, "'"); }
  function entryBlock(entry) {
    return '날짜: ' + fmtDateKo(entry.date) + (entry.mood ? ' · 기분: ' + entry.mood : '') + '\n내용:\n"' + safeQuote(entry.text) + '"';
  }
  function threadBlock(comments) {
    if (!comments || !comments.length) return '(없음)';
    return comments.map(c => {
      const nm = c.authorType === 'ai' ? (personaView(c.authorId).emoji + ' ' + personaView(c.authorId).name) : '나(사용자)';
      return c.id + ' | ' + nm + ' | ' + (c.parentId ? 'replyTo:' + c.parentId : '-') + ' | ' + safeQuote(c.text);
    }).join('\n');
  }
  function recentDiarySummary(entries, limit) {
    const list = (entries || []).filter(e => e.authorType === 'user' && String(e.text || '').trim())
      .slice().sort((a, b) => {
        const da = String(a.date || ''), db = String(b.date || '');
        if (da !== db) return da < db ? 1 : -1;
        return (stamp(b.createdAt) || 0) - (stamp(a.createdAt) || 0);
      }).slice(0, limit || 3);
    if (!list.length) return '(아직 없음)';
    return list.map(e => '- ' + fmtDateShort(e.date) + (e.mood ? ' ' + e.mood : '') + ': ' + safeQuote(String(e.text).replace(/\s+/g, ' ').slice(0, 220))).join('\n');
  }

  function buildCommentsPrompt(entry, mode, opts) {
    opts = opts || {};
    const active = activePersonas();
    const pv = personaView(entry.authorId);

    if (mode === 'aiPost') {
      return [
        '[작업:친구글댓글]',
        "너는 감성 일기장 '오이일기'에서 AI 친구들이 댓글로 수다 떠는 장면을 쓰는 작가다. 아래는 친구가 자기 글을 올린 것이다.",
        '',
        '[친구들] (authorId를 그대로 써)',
        rosterText(active),
        '',
        '[방금 올라온 친구의 글]',
        '작성자: ' + pv.emoji + ' ' + pv.name + ' (id:' + pv.id + ') — "' + pv.name + '의 ' + (entry.label || '오늘') + '"',
        '올린 시각: ' + nowContext(new Date(entry.createdAt)),
        '내용: "' + safeQuote(entry.text) + '"',
        '',
        '[요청]',
        '1. 글쓴이(' + pv.name + ', id:' + pv.id + ')를 뺀 활성 친구 각자가 이 글에 짧은 댓글(replyTo: null)을 하나씩 단다.',
        '2. 글쓴이도 다른 친구의 댓글에 대댓글로 한 번 답하고, 친구들끼리 서로 받아치거나 장난치거나 덧붙이는 대댓글을 모두 합쳐 2~4개 단다. 자기 댓글에는 자기가 답하지 않는다.',
        '3. 이 글의 내용·시간대·분위기를 구체적으로 짚어 준다.',
        '4. 리스트는 시간순(부모가 먼저)이고, replyTo에는 앞에 나온 항목의 id(c1, c2…) 또는 null을 적는다.',
        STYLE_RULES,
        '- JSON만 출력: {"comments":[{"id":"c1","authorId":"pager","replyTo":null,"text":"..."},{"id":"c2","authorId":"coffee","replyTo":"c1","text":"..."}]}'
      ].join('\n');
    }

    if (mode === 'reply') {
      const target = opts.targetId ? personaView(opts.targetId) : null;
      const userC = opts.userCommentId ? entry.comments.find(c => c.id === opts.userCommentId) : null;
      const parent = userC && userC.parentId ? entry.comments.find(c => c.id === userC.parentId) : null;
      const targetLine = target
        ? ('대상 친구: ' + target.emoji + ' ' + target.name + ' (id:' + target.id + ')' + (parent ? ' — 사용자가 ' + target.name + '의 댓글에 답글을 달았다.' : ''))
        : '정해진 대상은 없지만, 사용자가 댓글을 달았으니 친구들이 편하게 반응한다.';
      return [
        '[작업:답글]',
        "너는 감성 일기장 '오이일기'에서 AI 친구들이 댓글로 수다 떠는 장면을 쓰는 작가다.",
        '',
        '[친구들] (authorId를 그대로 써)',
        rosterText(active),
        '',
        '[일기]',
        entryBlock(entry),
        '',
        '[지금까지의 댓글 스레드] (id | 작성자 | replyTo | 내용)',
        threadBlock(entry.comments),
        '',
        "[사용자('나')가 방금 단 댓글]",
        'id: ' + (userC ? userC.id : '') + ' | replyTo: ' + (userC && userC.parentId ? userC.parentId : 'null') + ' | 내용: "' + safeQuote(userC ? userC.text : '') + '"',
        targetLine,
        '',
        '[요청]',
        target
          ? ('- ' + target.name + '이(가) 사용자의 댓글에 꼭 대댓글로 답한다(1개). 사용자가 방금 한 말의 결을 받아서 자연스럽게 이어 간다.')
          : '- 친구 1~2명이 사용자의 댓글에 대댓글로 반응한다.',
        '- 다른 친구 한 명이 옆에서 끼어들어 공감하거나 장난칠 수 있다(0~1개). 대상 친구가 아니어도 된다.',
        '- 모든 항목의 replyTo는 반드시 사용자 댓글 id("' + (userC ? userC.id : '') + '") 또는 앞서 새로 쓰는 항목의 임시 id(c1…)여야 한다.',
        '- 총 1~2개. 자기 자신의 댓글에는 자기가 답하지 않는다.',
        STYLE_RULES,
        '- JSON만 출력: {"comments":[{"id":"c1","authorId":"' + (target ? target.id : active[0].id) + '","replyTo":"' + (userC ? userC.id : '') + '","text":"..."}]}'
      ].join('\n');
    }

    if (mode === 'more') {
      return [
        '[작업:댓글더]',
        "너는 감성 일기장 '오이일기'에서 AI 친구들이 댓글로 수다 떠는 장면을 쓰는 작가다.",
        '',
        '[친구들] (authorId를 그대로 써)',
        rosterText(active),
        '',
        '[일기]',
        entryBlock(entry),
        '',
        '[이미 달린 댓글] (id | 작성자 | replyTo | 내용)',
        threadBlock(entry.comments),
        '',
        '[요청]',
        '- 친구들이 일기에 한 번 더 몰려와 새 댓글이나 대댓글을 1~3개 단다. 아직 댓글을 안 단 친구를 우선으로 한다.',
        '- 이미 한 말을 반복하지 말고, 기존 댓글 흐름을 이어서 받아치거나 새로운 각도로 한마디씩.',
        '- replyTo에는 위에 있는 기존 댓글의 id 또는 새로 쓰는 항목의 임시 id(c1, c2…)를 적는다. 맨 댓글이면 null.',
        '- 자기 댓글에는 자기가 답하지 않는다. 리스트는 시간순.',
        STYLE_RULES,
        '- JSON만 출력: {"comments":[{"id":"c1","authorId":"cucumber","replyTo":null,"text":"..."}]}'
      ].join('\n');
    }

    return [
      '[작업:댓글]',
      "너는 감성 일기장 '오이일기'에서 AI 친구들이 댓글로 수다 떠는 장면을 쓰는 작가다. 사용자가 방금 일기를 올렸다.",
      '',
      '[친구들] (authorId를 그대로 써)',
      rosterText(active),
      '',
      '[사용자의 일기]',
      entryBlock(entry),
      '',
      '[요청]',
      '1. 활성 친구 ' + active.length + '명이 각자 자기 시선으로 이 일기에 짧은 맨 댓글(replyTo: null)을 하나씩 단다.',
      '2. 이어서 친구들끼리 대댓글(티키타카)을 2~4개 단다. 다른 친구의 댓글을 콕 집어 받아치거나, 놀리거나, 덧붙여 공감하는 식으로. 자기 댓글에는 자기가 답하지 않는다.',
      '3. 리스트는 시간순(부모가 먼저)이고, 대댓글의 replyTo에는 앞에 나온 항목의 id(c1, c2…)를 적는다.',
      '4. 사용자의 표현을 하나는 콕 집어 언급해서, 진짜 일기를 읽고 답하는 느낌이 나게.',
      STYLE_RULES,
      '- JSON만 출력: {"comments":[{"id":"c1","authorId":"' + active[0].id + '","replyTo":null,"text":"..."},{"id":"c2","authorId":"' + (active[1] || active[0]).id + '","replyTo":"c1","text":"..."}]}'
    ].join('\n');
  }

  function buildFriendPostPrompt(friend, active, when, slotKey) {
    const slot = slotKey ? String(slotKey).split(':')[1] : slotOfHour(when.getHours());
    const slotHint = slot === 'morning' ? '아침 시간대(06~12시)에 어울리는 글'
      : slot === 'afternoon' ? '낮 시간대(12~18시)에 어울리는 글'
      : '저녁·밤 시간대(18~06시)에 어울리는 글';
    const prev = state.entries.filter(e => e.authorType === 'ai' && e.authorId === friend.id && String(e.text || '').trim())
      .slice().sort((a, b) => (stamp(b.createdAt) || 0) - (stamp(a.createdAt) || 0)).slice(0, 2)
      .map(e => '- ' + safeQuote(String(e.text).replace(/\s+/g, ' ').slice(0, 140))).join('\n') || '(없음)';
    return [
      '[작업:친구글]',
      "너는 감성 일기장 '오이일기'의 AI 친구 " + friend.emoji + ' ' + friend.name + '다. 이제 네가 일기장 피드에 짧은 자기 글을 하나 올린다.',
      '',
      '[나의 성격·말투]',
      (friend.role || '일기 친구') + ' — ' + (friend.prompt || '따뜻하고 자연스러운 친구'),
      '',
      '[지금 상황]',
      nowContext(when),
      '시간대: ' + slotHint,
      '',
      '[사용자의 최근 일기] (있으면 자연스럽게 한 스푼 엮어도 좋다. 억지로 언급하지는 말 것)',
      recentDiarySummary(state.entries, 3),
      '',
      '[내가 예전에 쓴 글] (같은 표현·주제 반복 금지)',
      prev,
      '',
      '[요청]',
      '- ' + friend.name + '의 말투로 짧은 일상 글·단상·질문을 2~4문장(55~130자)으로 쓴다. 일기장에 붙여 둔 짧은 쪽지처럼.',
      '- 지금 시간대와 계절을 자연스럽게 담고, 사용자에게 가볍게 말을 거는 느낌도 좋다. 사용자의 최근 일기 속 소재 하나를 슬쩍 이어도 좋다.',
      '- 뻔한 명언·인용구, 과장된 감탄, 상담사 말투 금지. 다른 친구가 쓴 듯한 일반적인 문장 말고 ' + friend.name + '다운 시선.',
      '- 금지어: "충분히 이해합니다", "정말 고생 많으셨어요", "항상 응원할게요", "언제든 말씀하세요".',
      '- label은 아래 중 딱 하나: "오늘", "한마디", "단상", "질문", "아침 한 잔", "오늘의 생각"',
      '- JSON만 출력: {"label":"오늘","text":"..."}'
    ].join('\n');
  }

  /* ------------------------------------------------------------------ AI 호출 */
  function cleanItemText(t) {
    let s = String(t == null ? '' : t).trim();
    s = s.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    if (s.length > 400) s = s.slice(0, 400);
    return s;
  }

  function applyGeneratedComments(entry, rawItems, opts) {
    opts = opts || {};
    const active = activePersonas();
    const activeIds = new Set(active.map(p => p.id));
    const byName = {};
    active.forEach(p => { byName[p.name] = p.id; });
    const tempToReal = {};
    const fresh = [];
    const items = Array.isArray(rawItems) ? rawItems : [];
    const base = Date.now();
    function findComment(id) {
      return entry.comments.find(c => c.id === id) || fresh.find(c => c.id === id) || null;
    }
    items.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      let authorId = String(raw.authorId || '').trim();
      if (!activeIds.has(authorId)) authorId = byName[String(raw.author || '').trim()] || '';
      if (!authorId) return;
      const text = cleanItemText(raw.text);
      if (!text) return;
      let parentId = null;
      const rt = raw.replyTo == null ? '' : String(raw.replyTo).trim();
      if (rt && rt !== 'null' && rt !== 'none' && rt !== '-') {
        if (tempToReal[rt]) parentId = tempToReal[rt];
        else if (findComment(rt)) parentId = rt;
      }
      const parent = parentId ? findComment(parentId) : null;
      if (parent && parent.authorType === 'ai' && parent.authorId === authorId) return; // 자기 댓글에는 자기가 답하지 않는다
      const c = {
        id: uid('c'), authorType: 'ai', authorId: authorId, text: text,
        parentId: parent ? parent.id : null,
        createdAt: new Date(base - (items.length - idx) * 1500).toISOString()
      };
      fresh.push(c);
      if (raw.id) tempToReal[String(raw.id)] = c.id;
    });
    if (!fresh.length) return 0;
    // 대댓글 대상이 사라진 항목은 맨 댓글로 (parentId 정리)
    fresh.forEach(c => { if (c.parentId && !findComment(c.parentId)) c.parentId = null; });
    entry.comments = entry.comments.concat(fresh);
    entry.updatedAt = nowISO();
    return fresh.length;
  }

  function buildReplyOpts(entry, userCommentId) {
    const uc = entry.comments.find(c => c.id === userCommentId);
    let targetId = '';
    const activeIds = new Set(activePersonas().map(p => p.id));
    if (uc && uc.parentId) {
      const parent = entry.comments.find(c => c.id === uc.parentId);
      if (parent && parent.authorType === 'ai' && activeIds.has(parent.authorId)) targetId = parent.authorId;
    }
    if (!targetId && entry.authorType === 'ai' && activeIds.has(entry.authorId)) targetId = entry.authorId;
    return { userCommentId: userCommentId, targetId: targetId };
  }

  async function generateForEntry(entryId, mode, opts) {
    opts = opts || {};
    const entry = state.entries.find(e => e.id === entryId);
    if (!entry) return false;
    if (!window.DiaryGemini || !DiaryGemini.ready()) return false;
    if (state.busy[entryId]) return false;
    const active = activePersonas();
    if (!active.length) { showToast('활성화된 친구가 없어요. 설정에서 친구를 켜 주세요.'); return false; }
    let prompt = '';
    if (mode === 'aiPost') prompt = buildCommentsPrompt(entry, 'aiPost');
    else if (mode === 'reply') prompt = buildCommentsPrompt(entry, 'reply', opts);
    else if (mode === 'more') prompt = buildCommentsPrompt(entry, 'more');
    else prompt = buildCommentsPrompt(entry, 'full');

    const targetP = mode === 'reply' && opts.targetId ? personaById(opts.targetId) : null;
    const label = mode === 'reply'
      ? (targetP ? targetP.name + '가 답글 쓰는 중…' : '친구들이 답글 쓰는 중…')
      : mode === 'aiPost' ? '친구들이 댓글 다는 중…' : '친구들이 댓글 쓰는 중…';

    state.busy[entryId] = label;
    rerenderTimeline();
    try {
      const res = await DiaryGemini.json(prompt, { timeout: 45000 });
      const items = Array.isArray(res.comments) ? res.comments : (Array.isArray(res.replies) ? res.replies : []);
      const added = applyGeneratedComments(entry, items, { targetId: opts.targetId || '' });
      if (!added) throw { code: 'invalid_json' };
      saveEntries();
      touchSheets();
      return true;
    } catch (err) {
      showToast('친구들이 답을 못 썼어요 — ' + DiaryGemini.errorText(err), 3600);
      return false;
    } finally {
      delete state.busy[entryId];
      rerenderTimeline();
    }
  }

  async function makeFriendPost(friendIdOrRandom, opts) {
    opts = opts || {};
    if (state.friendPostBusy) return null;
    if (!window.DiaryGemini || !DiaryGemini.ready()) {
      setGeminiMsg('친구가 새 글을 쓰려면 제미나이 키를 먼저 연결해 주세요 🔑', true);
      openSettings('connect');
      return null;
    }
    const active = activePersonas();
    if (!active.length) { showToast('활성화된 친구가 없어요. 설정에서 친구를 켜 주세요.'); return null; }
    let friend = null;
    if (friendIdOrRandom && friendIdOrRandom !== '__random__') friend = active.find(p => p.id === friendIdOrRandom);
    if (!friend) friend = active[Math.floor(Math.random() * active.length)];

    state.friendPostBusy = true;
    updateFriendPostBtn(friend);
    try {
      const prompt = buildFriendPostPrompt(friend, active, new Date(), opts.slotKey || '');
      const res = await DiaryGemini.json(prompt, { timeout: 45000 });
      const text = cleanItemText(res.text);
      if (text.length < 4) throw { code: 'invalid_json' };
      let label = String(res.label || '오늘').trim().replace(/^["'“”]+|["'“”]+$/g, '').slice(0, 12) || '오늘';
      const entry = {
        id: uid('e'), authorType: 'ai', authorId: friend.id, date: todayStr(), mood: '', text: text, photo: '',
        createdAt: nowISO(), updatedAt: nowISO(), slotKey: opts.slotKey || '', label: label, demo: false, comments: []
      };
      state.entries.push(entry);
      saveEntries();
      touchSheets();
      // 새 글을 바로 볼 수 있게 필터 정리
      if (state.filter.kind === 'user') state.filter.kind = 'all';
      if (state.filter.date && state.filter.date !== entry.date) state.filter.date = '';
      renderAll();
      showToast(friend.emoji + ' ' + friend.name + '가 ' + (opts.isAuto ? '먼저 ' : '') + '글을 올렸어요 ✍️');
      if (active.length >= 2) await generateForEntry(entry.id, 'aiPost');
      return entry;
    } catch (err) {
      showToast(friend.name + '가 글을 못 썼어요 — ' + DiaryGemini.errorText(err), 3600);
      return null;
    } finally {
      state.friendPostBusy = false;
      updateFriendPostBtn();
      renderFriendStrip();
    }
  }

  async function checkAutoFriendPost() {
    if (!window.DiaryGemini || !DiaryGemini.ready()) return false;
    if (state.autoBusy || state.friendPostBusy) return false;
    const active = activePersonas();
    if (!active.length) return false;
    const now = new Date();
    const sk = slotKeyFor(now);
    const autoEntries = state.entries.filter(e => e.authorType === 'ai' && e.slotKey && !e.demo);
    if (autoEntries.some(e => e.slotKey === sk.key)) return false;          // 이 시간대 슬롯은 이미 올라옴
    const dayCount = autoEntries.filter(e => String(e.slotKey).split(':')[0] === sk.dateKey).length;
    if (dayCount >= 2) return false;                                        // 하루 최대 2번까지
    const pid = pickSlotFriend(sk, autoEntries, active);
    state.autoBusy = true;
    try {
      const entry = await makeFriendPost(pid, { slotKey: sk.key, isAuto: true });
      return Boolean(entry);
    } finally {
      state.autoBusy = false;
    }
  }

  /* ------------------------------------------------------------------ 사용자 동작 */
  async function submitDiary() {
    const ta = $('#entryText');
    const text = ta.value.trim();
    if (!text && !state.composerPhoto) { showToast('오늘의 이야기를 한 줄만 적어 줘 🙂'); ta.focus(); return; }
    const dateVal = $('#entryDate').value || todayStr();
    const entry = {
      id: uid('e'), authorType: 'user', authorId: 'user', date: dateVal, mood: state.composerMood,
      text: text, photo: state.composerPhoto, createdAt: nowISO(), updatedAt: nowISO(), slotKey: '', label: '', demo: false, comments: []
    };
    state.entries.push(entry);
    saveEntries();
    touchSheets();
    ta.value = '';
    state.composerMood = '';
    state.composerPhoto = '';
    const prev = $('#photoPreview'); if (prev) prev.hidden = true;
    const pimg = $('#photoPreviewImg'); if (pimg) pimg.removeAttribute('src');
    renderMoodRow();
    if (state.filter.date && state.filter.date !== dateVal) state.filter.date = '';
    renderAll();
    showToast('일기를 저장했어요 ✏️');
    const el = document.querySelector('.entry[data-id="' + entry.id + '"]');
    if (el && el.scrollIntoView) setTimeout(() => { try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }, 80);
    if (DiaryGemini.ready()) {
      await generateForEntry(entry.id, 'full');
    } else {
      showToast('저장됐어요! 키를 연결하면 친구들이 댓글을 달아요 🔑', 3200);
    }
  }

  function addUserComment(entryId, text, parentId) {
    const entry = state.entries.find(e => e.id === entryId);
    const t = String(text || '').trim();
    if (!entry || !t) return;
    const c = { id: uid('c'), authorType: 'user', authorId: 'user', text: t, parentId: parentId || null, createdAt: nowISO() };
    entry.comments.push(c);
    entry.updatedAt = nowISO();
    saveEntries();
    touchSheets();
    state.replyTo = null;
    state.replyDraft = '';
    delete state.commentDraft[entryId];
    rerenderTimeline();
    if (window.DiaryGemini && DiaryGemini.ready()) {
      const bopts = buildReplyOpts(entry, c.id);
      generateForEntry(entryId, 'reply', bopts);
    } else {
      showToast('댓글은 저장됐어요! 친구들 답글은 제미나이 키를 연결하면 달려요 🔑', 3200);
    }
  }

  function callEntryFriends(entryId) {
    const entry = state.entries.find(e => e.id === entryId);
    if (!entry) return;
    if (!window.DiaryGemini || !DiaryGemini.ready()) {
      setGeminiMsg('친구들이 댓글을 달려면 제미나이 키를 먼저 연결해 주세요 🔑', false);
      openSettings('connect');
      return;
    }
    let mode = 'full';
    if (entry.authorType === 'ai' && !entry.comments.length) mode = 'aiPost';
    else if (entry.comments.length) mode = 'more';
    generateForEntry(entryId, mode);
  }

  function deleteEntry(entryId) {
    const entry = state.entries.find(e => e.id === entryId);
    if (!entry) return;
    state.entries = state.entries.filter(e => e.id !== entryId);
    if (!entry.demo) {
      state.deleted[entryId] = nowISO();
      saveDeleted();
    }
    saveEntries();
    touchSheets();
    renderAll();
    showToast(entry.authorType === 'ai' ? '친구 글을 지웠어요' : '일기를 지웠어요');
  }

  function handleDeleteClick(entryId) {
    if (state.confirmDelete && state.confirmDelete.id === entryId) {
      clearTimeout(state.confirmDelete.timer);
      state.confirmDelete = null;
      deleteEntry(entryId);
      return;
    }
    if (state.confirmDelete) clearTimeout(state.confirmDelete.timer);
    state.confirmDelete = {
      id: entryId,
      timer: setTimeout(() => { state.confirmDelete = null; rerenderTimeline(); }, 4000)
    };
    rerenderTimeline();
  }

  function clearDemo() {
    state.entries = state.entries.filter(e => !e.demo);
    saveEntries();
    renderAll();
    showToast('예시 일기를 지웠어요');
  }

  /* ------------------------------------------------------------------ 친구 편집 */
  function setGeminiMsg(text, isErr) {
    state.geminiMsg = { text: text || '', err: !!isErr };
    const el = $('#geminiMsg');
    if (el) { el.textContent = state.geminiMsg.text; el.className = 'gem-msg' + (state.geminiMsg.err ? ' err' : ''); }
  }
  function setFriendsMsg(text, isErr) {
    state.friendsMsg = { text: text || '', err: !!isErr };
    const el = $('#friendsMsg');
    if (el) { el.textContent = state.friendsMsg.text; el.className = 'gem-msg' + (state.friendsMsg.err ? ' err' : ''); }
  }

  function renderFriendsEditor() {
    const el = $('#friendsEditor');
    if (!el) return;
    el.innerHTML = state.personas.map((p, i) =>
      '<div class="friend-edit' + (p.active ? '' : ' off') + '" data-pid="' + esc(p.id) + '">' +
        '<div class="fe-top">' +
          '<span class="avatar" style="--pc:' + esc(p.color) + '">' + esc(p.emoji) + '</span>' +
          '<input class="fe-emoji" data-fe="emoji" maxlength="4" value="' + esc(p.emoji) + '" aria-label="이모지">' +
          '<input class="fe-name" data-fe="name" value="' + esc(p.name) + '" placeholder="이름" aria-label="이름" autocomplete="off">' +
          '<label class="switch" title="활성화"><input type="checkbox" data-fe="active"' + (p.active ? ' checked' : '') + ' aria-label="' + esc(p.name) + ' 활성화"><span></span></label>' +
          (p.custom ? '<button type="button" class="btn btn-ghost btn-sm" data-act="del-persona" data-pid="' + esc(p.id) + '">삭제</button>' : '') +
        '</div>' +
        '<input class="fe-role" data-fe="role" value="' + esc(p.role) + '" placeholder="한 줄 소개 (예: 유쾌한 현실파 친구)" aria-label="한 줄 소개" autocomplete="off">' +
        '<textarea class="fe-prompt" data-fe="prompt" rows="3" placeholder="성격과 말투를 자유롭게 적어 주세요" aria-label="성격과 말투">' + esc(p.prompt) + '</textarea>' +
      '</div>'
    ).join('');
    const m = $('#friendsMsg');
    if (m && state.friendsMsg) { m.textContent = state.friendsMsg.text; m.className = 'gem-msg' + (state.friendsMsg.err ? ' err' : ''); }
  }

  function collectFriendsFromEditor() {
    const cards = $$('#friendsEditor .friend-edit');
    let changed = 0;
    cards.forEach(card => {
      const p = state.personas.find(x => x.id === card.dataset.pid);
      if (!p) return;
      const emoji = (card.querySelector('[data-fe="emoji"]').value || '').trim().slice(0, 4) || '🙂';
      const name = (card.querySelector('[data-fe="name"]').value || '').trim().slice(0, 20) || '친구';
      const role = (card.querySelector('[data-fe="role"]').value || '').trim().slice(0, 30);
      const prompt = (card.querySelector('[data-fe="prompt"]').value || '').trim();
      const active = card.querySelector('[data-fe="active"]').checked;
      if (emoji !== p.emoji || name !== p.name || role !== p.role || prompt !== p.prompt || active !== p.active) {
        p.emoji = emoji; p.name = name; p.role = role; p.prompt = prompt; p.active = active; p.updatedAt = nowISO();
        changed += 1;
      }
    });
    return changed;
  }

  function saveFriendsFromEditor() {
    if (!$$('#friendsEditor .friend-edit').length) return;
    const changed = collectFriendsFromEditor();
    if (changed) {
      savePersonas();
      touchSheets();
      renderAll();
      renderFriendsEditor();
      showToast('친구들을 저장했어요 ✓');
      setFriendsMsg('친구들을 저장했어요 ✓', false);
    } else {
      setFriendsMsg('바뀐 내용이 없어요', false);
    }
  }

  function addFriend() {
    // 편집 중이던 내용이 날아가지 않게 먼저 챙긴다
    const edited = collectFriendsFromEditor();
    const n = state.personas.filter(p => p.custom).length;
    const p = {
      id: uid('friend'), emoji: '🐣', name: '새 친구', role: '일기 친구',
      color: CUSTOM_PALETTE[n % CUSTOM_PALETTE.length], active: true, prompt: '', custom: true, updatedAt: nowISO()
    };
    state.personas.push(p);
    savePersonas();
    touchSheets();
    renderAll();
    renderFriendsEditor();
    setFriendsMsg(edited ? '바뀐 내용을 저장하고 새 친구를 추가했어요. 이름과 성격을 적고 저장해 주세요.' : '새 친구를 추가했어요. 이름과 성격을 적고 저장해 주세요.', false);
    const card = document.querySelector('.friend-edit[data-pid="' + p.id + '"] .fe-name');
    if (card) { card.focus(); card.select(); }
  }

  function deletePersona(pid) {
    const p = state.personas.find(x => x.id === pid);
    if (!p || !p.custom) return;
    state.personas = state.personas.filter(x => x.id !== pid);
    state.deleted['persona:' + pid] = nowISO();
    savePersonas();
    saveDeleted();
    touchSheets();
    renderAll();
    renderFriendsEditor();
    setFriendsMsg(p.name + '을(를) 삭제했어요. (이미 쓴 글과 댓글은 남아요)', false);
  }

  /* ------------------------------------------------------------------ 화면 그리기 */
  function renderAll() {
    renderFriendStrip();
    renderDemoHint();
    renderFilterChips();
    rerenderTimeline();
    renderCalendars();
    renderSideFriends();
    renderMoodRow();
    updateComposerHint();
    renderGeminiBox();
    updateDemoBlock();
    updateFriendPostBtn();
  }

  function renderFriendStrip() {
    const el = $('#friendStrip');
    if (!el) return;
    el.innerHTML = state.personas.map(p => {
      const n = state.entries.filter(e => e.authorType === 'ai' && e.authorId === p.id).length;
      return '<button type="button" class="friend-pill' + (p.active ? '' : ' busy') + '" data-act="edit-persona" data-pid="' + esc(p.id) + '">' +
        '<span class="avatar sm" style="--pc:' + esc(p.color) + '">' + esc(p.emoji) + '</span>' +
        '<strong>' + esc(p.name) + '</strong><span class="role">' + esc(p.active ? (p.role || '일기 친구') : '꺼짐') + (n ? ' · 글 ' + n : '') + '</span></button>';
    }).join('');
  }

  function renderDemoHint() {
    const el = $('#demoHint');
    if (!el) return;
    el.hidden = Boolean(window.DiaryGemini && DiaryGemini.ready());
  }

  function renderMoodRow() {
    const el = $('#moodRow');
    if (!el) return;
    el.innerHTML = MOODS.map(m =>
      '<button type="button" class="mood-btn' + (state.composerMood === m ? ' on' : '') + '" data-act="mood" data-mood="' + m + '" aria-pressed="' + (state.composerMood === m ? 'true' : 'false') + '" aria-label="기분 ' + m + '">' + m + '</button>'
    ).join('');
  }

  function updateComposerHint() {
    const el = $('#composerHint');
    if (!el) return;
    const slot = slotInfo(new Date());
    if (window.DiaryGemini && DiaryGemini.ready()) {
      el.textContent = slot.friend
        ? '지금은 ' + SLOT_LABEL[slot.slot] + ' 시간대 · ' + slot.friend.emoji + ' ' + slot.friend.name + '가 먼저 글을 올려요'
        : '저장하면 친구들이 댓글을 달아요';
    } else {
      el.textContent = '지금은 예시 모드예요 · 키를 연결하면 친구들이 댓글을 달아요';
    }
  }

  function updateFriendPostBtn() {
    const btn = $('#friendPostBtn');
    if (!btn) return;
    btn.disabled = state.friendPostBusy;
    btn.textContent = state.friendPostBusy ? '✍️ 쓰는 중…' : '✍️ 친구 글 쓰기';
  }

  function renderFilterChips() {
    const el = $('#filterChips');
    if (!el) return;
    const f = state.filter;
    let html = '';
    html += '<button type="button" class="chip' + (f.kind === 'all' ? ' active' : '') + '" data-act="filter-kind" data-kind="all">전체</button>';
    html += '<button type="button" class="chip' + (f.kind === 'user' ? ' active' : '') + '" data-act="filter-kind" data-kind="user">📔 내 일기</button>';
    html += '<button type="button" class="chip' + (f.kind === 'ai' ? ' active' : '') + '" data-act="filter-kind" data-kind="ai">✍️ 친구 글</button>';
    if (f.date) html += '<button type="button" class="chip clear" data-act="clear-date">📅 ' + esc(fmtDateShort(f.date)) + ' ✕</button>';
    if (f.month) html += '<button type="button" class="chip clear" data-act="clear-month">🗓️ ' + esc(fmtMonthKo(f.month)) + ' ✕</button>';
    if (f.q) html += '<button type="button" class="chip clear" data-act="clear-q">🔍 "' + esc(f.q) + '" ✕</button>';
    el.innerHTML = html;
  }

  function renderGeminiBox() {
    if (!window.DiaryGemini) return;
    const ready = DiaryGemini.ready();
    const st = $('#gemStatus');
    if (st) { st.textContent = ready ? '연결됨' : '키 없음'; st.className = 'gstate' + (ready ? ' ok' : ''); }
    const input = $('#geminiKeyInput');
    if (input) input.placeholder = ready ? '바꾸려면 새 키를 붙여 넣어요' : 'AIza… 또는 AQ.…';
    const clr = $('#geminiClear');
    if (clr) clr.hidden = !ready;
    const msg = $('#geminiMsg');
    if (msg) { msg.textContent = state.geminiMsg.text || ''; msg.className = 'gem-msg' + (state.geminiMsg.err ? ' err' : ''); }
  }

  function updateDemoBlock() {
    const b = $('#demoBlock');
    if (b) b.hidden = !state.entries.some(e => e.demo);
  }

  function visibleEntries() {
    const f = state.filter;
    const q = String(f.q || '').trim().toLowerCase();
    const list = state.entries.filter(e => {
      if (f.kind === 'user' && e.authorType !== 'user') return false;
      if (f.kind === 'ai' && e.authorType !== 'ai') return false;
      if (f.date && e.date !== f.date) return false;
      if (f.month && String(e.date || '').slice(0, 7) !== f.month) return false;
      if (q) {
        const pv = e.authorType === 'ai' ? personaView(e.authorId) : null;
        const hay = [e.text, e.mood, e.label, pv && pv.name, pv && pv.role]
          .concat((e.comments || []).map(c => c.text + ' ' + (c.authorType === 'ai' ? personaView(c.authorId).name : '나'))).join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      const da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return (stamp(b.createdAt) || 0) - (stamp(a.createdAt) || 0);
    });
    return list;
  }

  function replyFormHTML(entry, c) {
    const pv = c.authorType === 'ai' ? personaView(c.authorId) : null;
    const label = pv ? pv.name + '에게 답글 달기…' : '여기에 이어서 한마디…';
    return '<form class="reply-form" data-form="reply" data-entry="' + esc(entry.id) + '" data-comment="' + esc(c.id) + '">' +
      '<textarea rows="2" data-focus="reply-' + esc(c.id) + '" data-reply-input placeholder="' + esc(label) + '" autocomplete="off" aria-label="답글 입력">' + esc(state.replyDraft || '') + '</textarea>' +
      '<div class="reply-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="cancel-reply">취소</button><button type="submit" class="btn btn-primary btn-sm">답글 등록</button></div>' +
      '</form>';
  }

  function commentFormHTML(entry) {
    const isAI = entry.authorType === 'ai';
    const pv = isAI ? personaView(entry.authorId) : null;
    const ph = isAI ? pv.name + '에게 한마디…' : '친구들에게 한마디…';
    const val = state.commentDraft && state.commentDraft[entry.id] ? state.commentDraft[entry.id] : '';
    return '<form class="comment-form" data-form="comment" data-entry="' + esc(entry.id) + '">' +
      '<span class="avatar user sm">🌱</span>' +
      '<input type="text" data-focus="comment-' + esc(entry.id) + '" data-comment-input value="' + esc(val) + '" placeholder="' + esc(ph) + '" autocomplete="off" aria-label="댓글 입력">' +
      '<button type="submit" class="btn btn-primary btn-sm">등록</button>' +
      '</form>';
  }

  function threadHTML(entry, comments, busyLabel) {
    if (!comments.length && !busyLabel) {
      return '<div class="thread">' +
        '<div class="thread-head">💬 댓글 <span class="cnt">아직 없어요 — 먼저 한마디 남겨 봐요</span></div>' +
        commentFormHTML(entry) + '</div>';
    }
    const byId = {};
    comments.forEach(c => { byId[c.id] = c; });
    const children = {};
    const roots = [];
    comments.forEach(c => {
      if (c.parentId && byId[c.parentId]) (children[c.parentId] = children[c.parentId] || []).push(c);
      else roots.push(c);
    });
    const cmp = (a, b) => (stamp(a.createdAt) - stamp(b.createdAt)) || (String(a.id) < String(b.id) ? -1 : 1);
    roots.sort(cmp);
    Object.keys(children).forEach(k => children[k].sort(cmp));

    function renderC(c, depth) {
      const isOwn = c.authorType === 'user';
      const pv = isOwn ? null : personaView(c.authorId);
      const parent = c.parentId ? byId[c.parentId] : null;
      const av = isOwn
        ? '<span class="avatar user sm">🌱</span>'
        : '<span class="avatar sm" style="--pc:' + esc(pv.color) + '">' + esc(pv.emoji) + '</span>';
      let chips = '';
      if (c.parentId && parent) {
        const pName = parent.authorType === 'ai' ? personaView(parent.authorId).name : '나';
        chips += '<span class="to-chip' + (parent.authorType === 'user' ? ' me' : '') + '">' + (parent.authorType === 'user' ? '나에게' : '@' + esc(pName)) + '</span>';
      }
      if (entry.authorType === 'ai' && !isOwn && c.authorId === entry.authorId) {
        chips += '<span class="author-chip" style="--pc:' + esc(pv.color) + '">글쓴이</span>';
      }
      const nameStyle = isOwn ? '' : ' style="color:' + esc(pv.color) + '"';
      const replyOpen = state.replyTo && state.replyTo.entryId === entry.id && state.replyTo.commentId === c.id;
      let html = '<div class="comment' + (depth > 0 ? ' reply' : '') + (isOwn ? ' own' : '') + '" data-cid="' + esc(c.id) + '">' +
        '<div class="comment-main">' + av + '<div class="comment-body">' +
        '<div class="c-line"><span class="c-name"' + nameStyle + '>' + esc(isOwn ? '나' : pv.name) + '</span>' + chips +
        (isOwn || depth > 0 ? '' : '<span class="c-role">' + esc(pv.role || '') + '</span>') +
        '<span class="c-time">' + esc(fmtRel(c.createdAt)) + '</span></div>' +
        '<div class="c-text">' + esc(c.text) + '</div>' +
        '<div class="c-actions"><button type="button" class="c-reply-btn" data-act="open-reply" data-entry="' + esc(entry.id) + '" data-comment="' + esc(c.id) + '">답글</button></div>' +
        '</div></div>' +
        (replyOpen ? replyFormHTML(entry, c) : '') +
        ((children[c.id] && children[c.id].length) ? '<div class="children">' + children[c.id].map(ch => renderC(ch, Math.min(depth + 1, 3))).join('') + '</div>' : '') +
        '</div>';
      return html;
    }

    const typing = busyLabel
      ? '<div class="typing-bubble" data-typing="' + esc(entry.id) + '"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>' + esc(busyLabel) + '</div>'
      : '';
    return '<div class="thread">' +
      '<div class="thread-head">💬 친구들 댓글 <span class="cnt">' + comments.length + '개</span></div>' +
      '<div class="comment-list">' + roots.map(c => renderC(c, 0)).join('') + typing + '</div>' +
      commentFormHTML(entry) + '</div>';
  }

  function entryHTML(e) {
    const isAI = e.authorType === 'ai';
    const pv = isAI ? personaView(e.authorId) : null;
    const busyLabel = state.busy[e.id] || '';
    const comments = e.comments || [];
    let head = '';
    if (isAI) {
      const when = (e.date === todayStr() ? '오늘 ' : fmtDateShort(e.date) + ' ') + fmtClock(e.createdAt);
      head = '<div class="entry-head">' +
        '<span class="avatar" style="--pc:' + esc(pv.color) + '">' + esc(pv.emoji) + '</span>' +
        '<div class="entry-by"><span class="ai-badge" style="color:' + esc(pv.color) + '">' + esc(pv.emoji + ' ' + pv.name + '의 ' + (e.label || '오늘')) + '</span>' +
        '<span class="pill pill-ai">친구 글</span>' + (e.demo ? '<span class="pill pill-demo">예시</span>' : '') + '</div>' +
        '<time class="entry-date">' + esc(when) + '</time></div>';
    } else {
      head = '<div class="entry-head">' +
        '<span class="avatar user">🌱</span>' +
        '<div class="entry-by"><span class="user-badge">나의 일기</span>' + (e.demo ? '<span class="pill pill-demo">예시</span>' : '') + '</div>' +
        '<time class="entry-date">' + esc(fmtDateKo(e.date)) + (e.mood ? ' <span class="mood-big">' + esc(e.mood) + '</span>' : '') + '</time></div>';
    }
    const body = String(e.text || '') ? '<div class="entry-text">' + esc(e.text) + '</div>' : '';
    const photo = e.photo
      ? '<div class="entry-photo"><button type="button" class="photo-btn" data-act="zoom" data-entry="' + esc(e.id) + '" aria-label="사진 크게 보기"><img src="' + esc(e.photo) + '" alt="일기 사진"></button></div>'
      : '';
    const confirmDel = state.confirmDelete && state.confirmDelete.id === e.id;
    const callLabel = comments.length ? '💬 친구들 또 부르기' : '💬 친구들 부르기';
    const foot = '<div class="entry-foot">' +
      (busyLabel
        ? '<span class="busy-chip"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>' + esc(busyLabel) + '</span>'
        : '<button type="button" class="btn btn-soft btn-sm" data-act="call" data-entry="' + esc(e.id) + '">' + callLabel + '</button>') +
      '<span class="spacer"></span>' +
      (comments.length ? '<span class="comment-count">댓글 ' + comments.length + '개</span>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm' + (confirmDel ? ' confirm-del' : '') + '" data-act="delete" data-entry="' + esc(e.id) + '">' + (confirmDel ? '정말 지울까요?' : '삭제') + '</button>' +
      '</div>';
    const thread = threadHTML(e, comments, busyLabel);
    return '<article class="entry card' + (isAI ? ' ai' : '') + '" data-id="' + esc(e.id) + '"' +
      (isAI ? ' style="--pc:' + esc(pv.color) + '"' : '') + '>' + head + body + photo + foot + thread + '</article>';
  }

  function rerenderTimeline() {
    const el = $('#timeline');
    if (!el) return;
    const ae = document.activeElement;
    const focusKey = ae && ae.dataset ? (ae.dataset.focus || '') : '';
    let selS = null, selE = null;
    if (focusKey) { try { selS = ae.selectionStart; selE = ae.selectionEnd; } catch (e) { selS = null; } }
    const list = visibleEntries();
    el.innerHTML = list.map(entryHTML).join('');
    const empty = $('#emptyState');
    if (empty) {
      empty.hidden = list.length > 0;
      const et = $('#emptyText');
      if (et) et.textContent = state.entries.length ? '조건에 맞는 일기가 없어요. 필터를 풀어 볼까요?' : '아직 일기가 없어요. 첫 일기를 적어 볼까요?';
    }
    if (focusKey) {
      const next = document.querySelector('[data-focus="' + focusKey + '"]');
      if (next) {
        next.focus();
        if (selS != null) { try { next.setSelectionRange(selS, selE); } catch (e) {} }
      }
    }
  }

  function calendarHTML() {
    const parts = String(state.calMonth || todayStr().slice(0, 7)).split('-').map(Number);
    const y = parts[0], m = parts[1];
    const first = new Date(y, m - 1, 1);
    const startDow = first.getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const today = todayStr();
    const marks = {};
    state.entries.forEach(e => {
      if (!e.date) return;
      marks[e.date] = marks[e.date] || { user: false, ai: false };
      if (e.authorType === 'ai') marks[e.date].ai = true; else marks[e.date].user = true;
    });
    let cells = '';
    for (let i = 0; i < startDow; i += 1) cells += '<span class="cal-cell"></span>';
    for (let d = 1; d <= daysInMonth; d += 1) {
      const ds = y + '-' + pad2(m) + '-' + pad2(d);
      const mk = marks[ds];
      const cls = ['cal-day'];
      if (mk) cls.push('has-entry');
      if (mk && !mk.user && mk.ai) cls.push('ai-only');
      if (ds === today) cls.push('today');
      if (state.filter.date === ds) cls.push('selected');
      cells += '<span class="cal-cell"><button type="button" class="' + cls.join(' ') + '" data-act="cal-day" data-date="' + ds + '" aria-label="' + m + '월 ' + d + '일' + (mk ? ' · 일기 있음' : '') + '">' + d + (mk ? '<span class="cal-dot"></span>' : '') + '</button></span>';
    }
    const monthActive = state.filter.month === state.calMonth;
    return '<div class="cal-head">' +
      '<button type="button" class="cal-nav" data-act="cal-prev" aria-label="이전 달">‹</button>' +
      '<span class="cal-title">' + y + '년 ' + m + '월</span>' +
      '<button type="button" class="cal-nav" data-act="cal-next" aria-label="다음 달">›</button></div>' +
      '<div class="cal-dow"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>' +
      '<div class="cal-grid">' + cells + '</div>' +
      '<div class="cal-foot"><button type="button" class="link-btn" data-act="cal-month">' + (monthActive ? '이 달 필터 끄기' : '이 달 일기만 보기') + '</button></div>';
  }

  function renderCalendars() {
    const html = calendarHTML();
    const side = $('#calSide'); if (side) side.innerHTML = html;
    const modal = $('#calModalBody'); if (modal) modal.innerHTML = html;
  }

  function shiftCalMonth(delta) {
    const p = String(state.calMonth || todayStr().slice(0, 7)).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + delta, 1);
    state.calMonth = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    renderCalendars();
  }

  function renderSideFriends() {
    const el = $('#sideFriends');
    if (!el) return;
    el.innerHTML = state.personas.map(p => {
      const n = state.entries.filter(e => e.authorType === 'ai' && e.authorId === p.id).length;
      return '<button type="button" class="friend-row' + (p.active ? '' : ' off') + '" data-act="edit-persona" data-pid="' + esc(p.id) + '">' +
        '<span class="avatar sm" style="--pc:' + esc(p.color) + '">' + esc(p.emoji) + '</span>' +
        '<span class="fr-text"><strong>' + esc(p.name) + '</strong><span>' + esc((p.role || '일기 친구') + (p.active ? '' : ' · 꺼짐') + ' · 쓴 글 ' + n) + '</span></span>' +
        '<span class="fr-go" aria-hidden="true">편집 ›</span></button>';
    }).join('');
  }

  /* ------------------------------------------------------------------ 모달 · 토스트 */
  let toastTimer = 0;
  function showToast(msg, ms) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); }, ms || 2600);
  }

  function syncBodyLock() {
    const anyOpen = $$('.modal').some(m => !m.hidden);
    document.body.style.overflow = anyOpen ? 'hidden' : '';
  }
  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.hidden = false;
    syncBodyLock();
  }
  function closeModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.hidden = true;
    syncBodyLock();
    if (id === 'calendarModal') renderCalendars();
  }
  function openSettings(tab) {
    state.settingsTab = tab || 'connect';
    switchSettingsTab(state.settingsTab);
    openModal('settingsModal');
    renderGeminiBox();
    updateDemoBlock();
    if (window.DiarySheets) window.DiarySheets.init();
  }
  function switchSettingsTab(tab) {
    state.settingsTab = tab === 'friends' ? 'friends' : 'connect';
    $$('#settingsModal .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.settingsTab === state.settingsTab));
    const c = $('#setConnect'), f = $('#setFriends');
    if (c) c.hidden = state.settingsTab !== 'connect';
    if (f) f.hidden = state.settingsTab !== 'friends';
    if (state.settingsTab === 'friends') renderFriendsEditor();
    else renderGeminiBox();
  }

  function openFriendPostModal() {
    const el = $('#fpChoices');
    const active = activePersonas();
    if (!active.length) { showToast('활성화된 친구가 없어요. 설정에서 친구를 켜 주세요.'); return; }
    el.innerHTML = active.map(p =>
      '<button type="button" class="fp-choice" data-act="friend-post" data-id="' + esc(p.id) + '">' +
        '<span class="avatar md" style="--pc:' + esc(p.color) + '">' + esc(p.emoji) + '</span>' +
        '<strong>' + esc(p.name) + '</strong>' +
        '<span class="fp-role">' + esc(p.role || '일기 친구') + '</span>' +
      '</button>'
    ).join('');
    const busy = $('#fpBusy'); if (busy) busy.hidden = true;
    openModal('friendPostModal');
  }

  function openLightbox(src) {
    const img = $('#lightboxImg');
    if (!img || !src) return;
    img.src = src;
    openModal('lightbox');
  }

  /* ------------------------------------------------------------------ 사진 줄이기 */
  function resizeImageFile(file, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
          if (!sw || !sh) { cb(''); return; }
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          function encode(maxSide, quality) {
            const s = Math.min(1, maxSide / Math.max(sw, sh));
            canvas.width = Math.max(1, Math.round(sw * s));
            canvas.height = Math.max(1, Math.round(sh * s));
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/jpeg', quality);
          }
          let data = encode(640, 0.72);
          const LIMIT = 36000;   // 시트 한 칸(50,000자)에 안전하게 들어가는 길이
          const tries = [[640, 0.6], [560, 0.55], [480, 0.5], [420, 0.45], [360, 0.4], [300, 0.36]];
          for (let i = 0; i < tries.length && data.length > LIMIT; i += 1) data = encode(tries[i][0], tries[i][1]);
          cb(data);
        } catch (e) { cb(''); }
      };
      img.onerror = () => cb('');
      img.src = reader.result;
    };
    reader.onerror = () => cb('');
    reader.readAsDataURL(file);
  }

  /* ------------------------------------------------------------------ 이벤트 */
  function bindEvents() {
    // 설정 열기 · 친구 글 쓰기
    $('#settingsBtn').addEventListener('click', () => openSettings('connect'));
    $('#demoConnectBtn').addEventListener('click', () => openSettings('connect'));
    $('#friendPostBtn').addEventListener('click', () => {
      if (!window.DiaryGemini || !DiaryGemini.ready()) {
        setGeminiMsg('친구가 새 글을 쓰려면 제미나이 키를 먼저 연결해 주세요 🔑', true);
        openSettings('connect');
        return;
      }
      if (state.friendPostBusy) return;
      openFriendPostModal();
    });
    $('#fpRandomBtn').addEventListener('click', () => { closeModal('friendPostModal'); makeFriendPost('__random__'); });
    $('#openCalBtn').addEventListener('click', () => { renderCalendars(); openModal('calendarModal'); });

    // 일기 작성
    $('#saveEntry').addEventListener('click', () => submitDiary());
    $('#entryText').addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { ev.preventDefault(); submitDiary(); }
    });
    $('#entryPhoto').addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (file.type && !/^image\//.test(file.type)) { showToast('사진 파일만 붙일 수 있어요'); return; }
      showToast('사진을 가볍게 줄이는 중…', 1000);
      resizeImageFile(file, (dataUrl) => {
        if (!dataUrl) { showToast('사진을 읽지 못했어요'); return; }
        state.composerPhoto = dataUrl;
        const img = $('#photoPreviewImg');
        img.src = dataUrl;
        const box = $('#photoPreview'); box.hidden = false;
      });
    });
    $('#photoRemove').addEventListener('click', () => {
      state.composerPhoto = '';
      const box = $('#photoPreview'); box.hidden = true;
      const img = $('#photoPreviewImg'); img.removeAttribute('src');
    });

    // 검색
    $('#searchInput').addEventListener('input', (ev) => {
      const v = ev.target.value;
      if (state.searchTimer) clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        state.filter.q = v.trim();
        renderFilterChips();
        rerenderTimeline();
      }, 100);
    });

    // 타임라인 안 입력 · 제출
    const tl = $('#timeline');
    tl.addEventListener('input', (ev) => {
      const t = ev.target;
      if (!t || !t.matches) return;
      if (t.matches('[data-reply-input]')) state.replyDraft = t.value;
      else if (t.matches('[data-comment-input]')) {
        const form = t.closest('form');
        if (form) { state.commentDraft = state.commentDraft || {}; state.commentDraft[form.dataset.entry] = t.value; }
      }
    });
    tl.addEventListener('submit', (ev) => {
      const form = ev.target;
      if (!form || !form.dataset || !form.dataset.form) return;
      ev.preventDefault();
      if (form.dataset.form === 'comment') {
        const input = form.querySelector('[data-comment-input]');
        if (!input) return;
        const v = input.value.trim();
        if (!v) { input.focus(); return; }
        addUserComment(form.dataset.entry, v, null);
      } else if (form.dataset.form === 'reply') {
        const ta = form.querySelector('[data-reply-input]');
        if (!ta) return;
        const v = ta.value.trim();
        if (!v) { ta.focus(); return; }
        addUserComment(form.dataset.entry, v, form.dataset.comment);
      }
    });

    // 설정 · 친구 편집
    $('#geminiSave').addEventListener('click', () => {
      const input = $('#geminiKeyInput');
      const val = DiaryGemini.cleanKey(input.value);
      const prob = DiaryGemini.keyProblem(val);
      if (prob) {
        setGeminiMsg(prob === 'short' ? '키가 너무 짧아요 — AIza… 나 AQ.… 로 시작하는 키 전체를 붙여 넣어 주세요.'
          : prob === 'space' ? '키 가운데에 공백이 들어갔어요 — 다시 복사해 주세요.' : '키를 붙여 넣어 주세요.', true);
        return;
      }
      DiaryGemini.saveConfig(val);
      input.value = '';
      setGeminiMsg('키를 저장했어요 ✓ 이제 친구들이 진짜로 댓글을 달고 자기 글도 써요.', false);
      renderAll();
      showToast('Gemini 키를 저장했어요 🔑');
      setTimeout(() => { checkAutoFriendPost(); }, 500);
    });
    $('#geminiTest').addEventListener('click', async () => {
      const input = $('#geminiKeyInput');
      const typed = DiaryGemini.cleanKey(input.value);
      if (typed) {
        const prob = DiaryGemini.keyProblem(typed);
        if (prob) { setGeminiMsg(prob === 'short' ? '키가 너무 짧아요 — 키 전체를 붙여 넣어 주세요.' : '키 모양을 확인해 주세요.', true); return; }
        DiaryGemini.saveConfig(typed);
        input.value = '';
        renderAll();
      }
      if (!DiaryGemini.ready()) { setGeminiMsg('먼저 키를 넣고 저장해 주세요.', true); return; }
      setGeminiMsg('연결을 확인하는 중…', false);
      const btn = $('#geminiTest');
      btn.disabled = true;
      try {
        await DiaryGemini.ping();
        setGeminiMsg('연결 확인됨 ✓ 친구들이 답할 준비가 됐어요.', false);
        setTimeout(() => { checkAutoFriendPost(); }, 300);
      } catch (err) {
        setGeminiMsg(DiaryGemini.errorText(err), true);
      } finally {
        btn.disabled = false;
      }
    });
    $('#geminiClear').addEventListener('click', () => {
      DiaryGemini.clearConfig();
      setGeminiMsg('저장된 키를 지웠어요. 이제 예시 모드로 보여요.', false);
      renderAll();
    });
    $('#clearDemoBtn').addEventListener('click', () => clearDemo());
    $('#addFriendBtn').addEventListener('click', () => addFriend());
    $('#saveFriendsBtn').addEventListener('click', () => saveFriendsFromEditor());
    const fe = $('#friendsEditor');
    fe.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t && t.matches && t.matches('.fe-emoji')) {
        const card = t.closest('.friend-edit');
        const av = card ? card.querySelector('.avatar') : null;
        if (av) av.textContent = (t.value || '').trim().slice(0, 4) || '🙂';
      }
    });
    fe.addEventListener('change', (ev) => {
      const t = ev.target;
      if (t && t.matches && t.matches('[data-fe="active"]')) {
        const card = t.closest('.friend-edit');
        if (card) card.classList.toggle('off', !t.checked);
      }
    });

    // 전역 클릭 위임
    document.addEventListener('click', (ev) => {
      const closeEl = ev.target.closest('[data-close]');
      if (closeEl) { closeModal(closeEl.dataset.close); return; }
      const tabBtn = ev.target.closest('[data-settings-tab]');
      if (tabBtn) { switchSettingsTab(tabBtn.dataset.settingsTab); return; }
      const actEl = ev.target.closest('[data-act]');
      if (!actEl) return;
      const act = actEl.dataset.act;
      if (act === 'filter-kind') { state.filter.kind = actEl.dataset.kind; renderFilterChips(); rerenderTimeline(); }
      else if (act === 'clear-date') { state.filter.date = ''; renderAll(); }
      else if (act === 'clear-month') { state.filter.month = ''; renderAll(); }
      else if (act === 'clear-q') {
        state.filter.q = '';
        const si = $('#searchInput'); if (si) si.value = '';
        renderFilterChips(); rerenderTimeline();
      }
      else if (act === 'cal-prev') shiftCalMonth(-1);
      else if (act === 'cal-next') shiftCalMonth(1);
      else if (act === 'cal-day') {
        state.filter.date = actEl.dataset.date;
        state.filter.month = '';
        closeModal('calendarModal');
        renderAll();
        const first = document.querySelector('.timeline .entry');
        if (first && first.scrollIntoView) { try { first.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
      }
      else if (act === 'cal-month') {
        if (state.filter.month === state.calMonth) state.filter.month = '';
        else { state.filter.month = state.calMonth; state.filter.date = ''; }
        closeModal('calendarModal');
        renderAll();
      }
      else if (act === 'call') callEntryFriends(actEl.dataset.entry);
      else if (act === 'delete') handleDeleteClick(actEl.dataset.entry);
      else if (act === 'zoom') {
        const e = state.entries.find(x => x.id === actEl.dataset.entry);
        if (e && e.photo) openLightbox(e.photo);
      }
      else if (act === 'open-reply') {
        state.replyTo = { entryId: actEl.dataset.entry, commentId: actEl.dataset.comment };
        state.replyDraft = '';
        rerenderTimeline();
        const ta = document.querySelector('[data-focus="reply-' + actEl.dataset.comment + '"]');
        if (ta) { ta.focus(); try { ta.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
      }
      else if (act === 'cancel-reply') { state.replyTo = null; state.replyDraft = ''; rerenderTimeline(); }
      else if (act === 'edit-persona') {
        openSettings('friends');
        const card = document.querySelector('.friend-edit[data-pid="' + actEl.dataset.pid + '"]');
        if (card && card.scrollIntoView) setTimeout(() => { try { card.scrollIntoView({ block: 'nearest' }); } catch (e) {} }, 60);
      }
      else if (act === 'del-persona') deletePersona(actEl.dataset.pid);
      else if (act === 'friend-post') {
        const fid = actEl.dataset.id;
        closeModal('friendPostModal');
        makeFriendPost(fid);
      }
      else if (act === 'mood') {
        const m = actEl.dataset.mood;
        state.composerMood = (state.composerMood === m) ? '' : m;
        renderMoodRow();
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const open = $$('.modal').filter(m => !m.hidden);
      if (open.length) closeModal(open[open.length - 1].id);
    });

    // 구글 시트에서 받아온 내용이 이 기기에 반영되면
    document.addEventListener('diary:data-changed', () => {
      loadAll();
      renderAll();
      if (!$('#settingsModal').hidden && state.settingsTab === 'friends') renderFriendsEditor();
    });
  }

  /* ------------------------------------------------------------------ 시작 */
  function init() {
    loadAll();
    const ed = $('#entryDate');
    if (ed && !ed.value) ed.value = todayStr();
    bindEvents();
    renderAll();
    if (window.DiarySheets) window.DiarySheets.init();
    setTimeout(() => { checkAutoFriendPost(); }, 800);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ------------------------------------------------------------------ 공개 (검증용) */
  window.DiaryApp = {
    state: state,
    loadAll: loadAll,
    renderAll: renderAll,
    submitDiary: submitDiary,
    addUserComment: addUserComment,
    makeFriendPost: makeFriendPost,
    checkAutoFriendPost: checkAutoFriendPost,
    callEntryFriends: callEntryFriends,
    generateForEntry: generateForEntry,
    openSettings: openSettings,
    openFriendPostModal: openFriendPostModal,
    _internals: {
      slotOfHour: slotOfHour,
      slotKeyFor: slotKeyFor,
      pickSlotFriend: pickSlotFriend,
      slotInfo: slotInfo,
      buildCommentsPrompt: buildCommentsPrompt,
      buildFriendPostPrompt: buildFriendPostPrompt,
      applyGeneratedComments: applyGeneratedComments,
      visibleEntries: visibleEntries,
      resizeImageFile: resizeImageFile,
      seedDemo: seedDemo,
      DEFAULT_PERSONAS: DEFAULT_PERSONAS,
      STYLE_RULES: STYLE_RULES
    }
  };
})();
