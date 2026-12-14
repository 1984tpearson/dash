/*
 * dash_ai.js — the ONLY way pages reach Claude, Deepgram and Hume.
 *
 * The API keys live in Supabase Edge Function secrets (ANTHROPIC_API_KEY,
 * DEEPGRAM_API_KEY, HUME_API_KEY) and never reach a browser. Pages call the
 * edge functions `ai`, `deepgram-token` and `hume` through this file.
 * See CLAUDE.md, "AI and voice keys".
 *
 * Who may call: a signed-in user (their access token is read from
 * supabase-js's own localStorage entry), or a guest patient device that has
 * joined a live sim session — sim_patient.html calls
 * DashAI.setSessionCode(code) when it connects.
 *
 * DashAI.messages(init, opts) takes the same init object a page used to pass
 * to fetch('https://api.anthropic.com/v1/messages', init) and returns the
 * same Response (status, JSON or SSE stream), so callers parse it as before.
 * init.headers is ignored. opts.purpose === 'generate' marks a scenario
 * generation, which the server counts against the 5-a-day limit.
 */
(function () {
  var SUPABASE_URL = 'https://befsjenbaruxqrntuhpn.supabase.co';
  var SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJlZnNqZW5iYXJ1eHFybnR1aHBuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI2MjA5MjAsImV4cCI6MjA4ODE5NjkyMH0.hOFFbIvd1wAgu-QyghupQ-7ttSpg7sxz_UsJbXyXztA';
  var FN = SUPABASE_URL + '/functions/v1/';
  var AUTH_STORAGE_KEY = 'sb-befsjenbaruxqrntuhpn-auth-token';
  var _sessionCode = null;

  function accessToken() {
    try {
      var raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      var sess = s && (s.access_token ? s : s.currentSession);
      if (!sess || !sess.access_token) return null;
      // Expired tokens would be refused; fall back to the session code path.
      if (sess.expires_at && sess.expires_at * 1000 < Date.now() + 5000) return null;
      return sess.access_token;
    } catch (e) { return null; }
  }

  function headers(extra) {
    var h = {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + (accessToken() || SUPABASE_KEY)
    };
    if (_sessionCode) h['x-dash-session'] = _sessionCode;
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }

  function messages(init, opts) {
    init = init || {};
    var extra = { 'Content-Type': 'application/json' };
    if (opts && opts.purpose) extra['x-dash-purpose'] = opts.purpose;
    return fetch(FN + 'ai', { method: 'POST', headers: headers(extra), body: init.body, signal: init.signal });
  }

  // Fresh 30-second Deepgram token for one WebSocket open. Open the socket
  // with new WebSocket(url, ['bearer', token]).
  async function deepgramToken() {
    var res = await fetch(FN + 'deepgram-token', { method: 'POST', headers: headers() });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.access_token) {
      throw new Error((data.error && data.error.message) || ('Realtime Voice token failed (' + res.status + ')'));
    }
    return data.access_token;
  }

  async function humeConfigured() {
    try {
      var res = await fetch(FN + 'hume?op=status', { headers: headers() });
      if (!res.ok) return false;
      var data = await res.json();
      return !!data.configured;
    } catch (e) { return false; }
  }
  // query: the Hume /v0/tts/voices query string, without a leading '?'.
  function humeVoices(query) {
    return fetch(FN + 'hume?op=voices&' + query, { headers: headers() });
  }
  // body: the Hume /v0/tts/stream/file JSON body (object). Returns the mp3 Response.
  function humeTts(body, signal) {
    return fetch(FN + 'hume?op=tts', {
      method: 'POST', headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body), signal: signal
    });
  }

  window.DashAI = {
    messages: messages,
    deepgramToken: deepgramToken,
    humeConfigured: humeConfigured,
    humeVoices: humeVoices,
    humeTts: humeTts,
    setSessionCode: function (code) { _sessionCode = code ? String(code) : null; }
  };
})();
