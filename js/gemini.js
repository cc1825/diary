/* 오이일기 — Gemini 호출 모듈
   검증된 ml-repo / library-app 패턴을 그대로 이어받았다.
   · 2025년부터 Google 이 주는 새 형식(AQ.…)과 예전 형식(AIza…)을 모두 받는다.
   · 키는 localStorage 에만 저장하고 Google(generativelanguage.googleapis.com)로만 보낸다.
   · JSON 응답(responseMimeType: application/json)만 받는다. */
(function (root) {
  'use strict';

  var GEMINI_LS = 'diary.gemini.v1';
  var GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
  var GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models/';

  function readLS(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeLS(key, val) {
    try { root.localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 저장 불가 */ }
  }
  function cleanKey(key) { return String(key == null ? '' : key).trim(); }

  function geminiConfig() {
    var cfg = readLS(GEMINI_LS, null) || {};
    return {
      key: cleanKey(cfg.key),
      model: String(cfg.model || GEMINI_DEFAULT_MODEL)
    };
  }
  function geminiReady() { return Boolean(geminiConfig().key); }

  /** 키 모양 검사 — 막는 것은 셋뿐: 비어 있음, 가운데 공백, 너무 짧음 */
  function geminiKeyProblem(key) {
    var k = String(key == null ? '' : key).trim();
    if (!k) return 'empty';
    if (/\s/.test(k)) return 'space';
    if (k.length < 8) return 'short';
    return '';
  }
  function saveConfig(key, model) {
    writeLS(GEMINI_LS, {
      key: cleanKey(key),
      model: String(model || GEMINI_DEFAULT_MODEL),
      savedAt: new Date().toISOString()
    });
  }
  function clearConfig() {
    try { root.localStorage.removeItem(GEMINI_LS); } catch (e) { /* 무시 */ }
  }

  /** Gemini 오류를 화면에 보여 줄 짧은 우리말로 */
  function errorText(err) {
    var c = (err && err.code) || '';
    if (c === 'no_key') return 'API 키가 없어요';
    if (c === 'bad_key') {
      var s = Number(err && err.status) || 0;
      if (s === 404) return '모델 이름이 맞지 않아요 — 모델 칸을 확인해 주세요';
      return 'API 키가 맞지 않아요 — 설정에서 키를 다시 확인해 주세요';
    }
    if (c === 'rate') return '잠깐 사용량이 넘었어요 — 1분 뒤에 다시 시도해 주세요';
    if (c === 'network') return 'Gemini에 연결하지 못했어요 — 인터넷을 확인해 주세요';
    if (c === 'invalid_json') return 'Gemini 응답을 읽지 못했어요 — 한 번 더 눌러 주세요';
    return 'Gemini가 응답하지 못했어요' + (err && err.status ? ' (HTTP ' + err.status + ')' : '');
  }

  function parseJsonLoose(text) {
    var cleaned = String(text || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
    try { return JSON.parse(cleaned); } catch (e) {
      var a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
      if (a >= 0 && b > a) {
        try { return JSON.parse(cleaned.slice(a, b + 1)); } catch (e2) { return null; }
      }
      return null;
    }
  }

  /** Gemini generateContent 호출 — JSON 객체만 돌려준다. opts: { timeout, temperature } */
  function geminiJson(prompt, opts) {
    var cfg = geminiConfig();
    if (!cfg.key) return Promise.reject({ code: 'no_key' });
    var ctl = null;
    var timer = null;
    try { ctl = root.AbortController ? new root.AbortController() : null; } catch (e) { ctl = null; }
    if (ctl) timer = root.setTimeout(function () { try { ctl.abort(); } catch (e) { /* 이미 끝남 */ } }, (opts && opts.timeout) || 45000);
    var body = {
      contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: (opts && typeof opts.temperature === 'number') ? opts.temperature : 0.85
      }
    };
    return root.fetch(GEMINI_API + encodeURIComponent(cfg.model || GEMINI_DEFAULT_MODEL) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify(body),
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      if (timer) root.clearTimeout(timer);
      if (!res.ok) {
        return res.text().then(function (text) {
          throw {
            code: res.status === 429 ? 'rate' : (res.status >= 400 && res.status < 500 ? 'bad_key' : 'failed'),
            status: res.status,
            detail: String(text || '').slice(0, 200)
          };
        });
      }
      return res.json();
    }).catch(function (err) {
      if (timer) root.clearTimeout(timer);
      if (err && err.name === 'AbortError') throw { code: 'network' };
      if (err && (err.code || err.status)) throw err;
      throw { code: 'network', detail: String((err && err.message) || err) };
    }).then(function (json) {
      var text = '';
      try {
        text = ((json.candidates[0].content.parts) || []).map(function (p) { return p.text || ''; }).join('');
      } catch (e) { text = ''; }
      var parsed = parseJsonLoose(text);
      if (!parsed || typeof parsed !== 'object') throw { code: 'invalid_json' };
      return parsed;
    });
  }

  /** 연결 확인용 아주 작은 핑 */
  function ping() {
    return geminiJson('[작업:핑]\nJSON만 출력해: {"ok":true}', { timeout: 20000, temperature: 0 }).then(function (res) {
      if (!res || res.ok !== true) throw { code: 'invalid_json' };
      return true;
    });
  }

  root.DiaryGemini = {
    DEFAULT_MODEL: GEMINI_DEFAULT_MODEL,
    config: geminiConfig,
    ready: geminiReady,
    keyProblem: geminiKeyProblem,
    cleanKey: cleanKey,
    saveConfig: saveConfig,
    clearConfig: clearConfig,
    errorText: errorText,
    json: geminiJson,
    ping: ping
  };
})(typeof window !== 'undefined' ? window : globalThis);
