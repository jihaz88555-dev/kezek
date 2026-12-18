// ===== НАСТРОЙКИ =====
var PROJECT = "kezek-demo";
var API_KEY = "AIzaSyBEoeGtfq0Z-JIyTvtvsObFIK5cusumxnY"; // публичный ключ веб-приложения Firebase (не секрет)
var DOMAIN = "kezek-demo.com"; // служебные логины сотрудниц: okno1@, okno2@, okno3@
var MIN_PER_PERSON = 15; // сколько минут в среднем на одного человека

// Окошки и темы: [по-русски, по-казахски]
var WINDOWS = [
  { n: 1, topics: [
    ["Оформление паспорта", "Паспортты ресімдеу"],
    ["Оформление свидетельства на возвращение", "Қайтып оралуға арналған куәлікті ресімдеу"],
    ["Справки", "Анықтамалар"] ] },
  { n: 2, topics: [
    ["Регистрация рождения", "Тууды тіркеу"],
    ["Регистрация брака", "Неке қиюды тіркеу"],
    ["Регистрация расторжения брака", "Ажырасуды тіркеу"],
    ["Оформление смерти", "Қайтыс болуды тіркеу"],
    ["Справки", "Анықтамалар"] ] },
  { n: 3, topics: [
    ["Визы", "Визалар"],
    ["Утрата гражданства", "Азаматтықтан айырылу"],
    ["Справки и другие вопросы", "Анықтамалар және басқа сұрақтар"] ] }
];

// Закрытые окошки: {3: 2} значит «окошко 3 не работает, его темы принимает окошко 2». Если работают все три: {}
var CLOSED = {};
function effWindows() {
  var r = [];
  WINDOWS.forEach(function (W) {
    if (CLOSED[W.n]) return;
    var t = W.topics.slice();
    WINDOWS.forEach(function (V) { if (CLOSED[V.n] == W.n) t = t.concat(V.topics); });
    r.push({ n: W.n, topics: t });
  });
  return r;
}

// ===== ВХОД (Firebase Authentication, REST) =====
var SK = "kz_s";   // ключ, под которым страница хранит вход (задаёт сама страница)
var ANON = false;  // true — клиентская страница входит анонимно и невидимо

function jpost(url, body, form) {
  var o = { method: "POST", headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" }, body: form ? body : JSON.stringify(body) };
  return fetch(url, o).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok) { var e = new Error((j.error && (j.error.message || j.error)) || r.status); e.status = r.status; throw e; }
      return j;
    });
  });
}
function saveSess(j) {
  var s = { t: j.idToken || j.id_token, r: j.refreshToken || j.refresh_token, u: j.localId || j.user_id,
            e: Date.now() + (parseInt(j.expiresIn || j.expires_in, 10) - 120) * 1000 };
  try { localStorage.setItem(SK, JSON.stringify(s)); } catch (x) {}
  return s;
}
function loadSess() { try { return JSON.parse(localStorage.getItem(SK)); } catch (e) { return null; } }
function anonLogin() {
  return jpost("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=" + API_KEY, { returnSecureToken: true }).then(saveSess);
}
function staffLogin(w, code) {
  return jpost("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + API_KEY,
    { email: "okno" + w + "@" + DOMAIN, password: code, returnSecureToken: true }).then(saveSess);
}
function sess() {
  var s = loadSess();
  if (s && s.e > Date.now()) return Promise.resolve(s);
  var p = Promise.reject(new Error("login"));
  if (s && s.r) p = jpost("https://securetoken.googleapis.com/v1/token?key=" + API_KEY, "grant_type=refresh_token&refresh_token=" + encodeURIComponent(s.r), true).then(saveSess);
  return p.catch(function () {
    if (ANON) return anonLogin();
    try { localStorage.removeItem(SK); } catch (x) {}
    throw new Error("login");
  });
}

// ===== FIRESTORE (REST) =====
var DOCP = "projects/" + PROJECT + "/databases/(default)/documents";
var BASE = "https://firestore.googleapis.com/v1/" + DOCP;

function api(path, body, method) {
  return sess().then(function (s) {
    var o = { headers: { "Authorization": "Bearer " + s.t } };
    if (body) { o.method = method || "POST"; o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    return fetch(BASE + path, o);
  }).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok) { var e = new Error((j.error && j.error.message) || r.status); e.status = r.status; throw e; }
      return j;
    });
  });
}

function today() {
  var d = new Date();
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}
function val(f) {
  if (!f) return null;
  if (f.integerValue !== undefined) return parseInt(f.integerValue, 10);
  if (f.stringValue !== undefined) return f.stringValue;
  return null;
}
function tid(w, day, n) { return "w" + w + "_" + day + "_" + n; }

// Сводка окошка за день: last — последний выданный номер, serving — кого принимают, gone — номера, покинувшие очередь
function getQueue(w, day) {
  return api("/queue/w" + w + "_" + day).then(function (d) {
    var f = d.fields || {}, g = [];
    ((f.gone && f.gone.arrayValue && f.gone.arrayValue.values) || []).forEach(function (v) { g.push(parseInt(v.integerValue, 10)); });
    return { last: val(f.last) || 0, serving: val(f.serving) || 0, gone: g };
  }, function (e) {
    if (e.status == 404) return { last: 0, serving: 0, gone: [] };
    throw e;
  });
}
function getTicket(id) {
  return api("/tickets/" + id).then(function (d) {
    var f = d.fields || {};
    return { number: val(f.number), status: val(f.status), topic: val(f.topic) };
  }, function (e) { if (e.status == 404) return null; throw e; });
}

// Новый талон: номер выдаётся атомарно
function newTicket(w, topic) {
  var day = today(), qd = DOCP + "/queue/w" + w + "_" + day;
  return api(":commit", { writes: [{ transform: { document: qd,
    fieldTransforms: [{ fieldPath: "last", increment: { integerValue: "1" } }] } }] }
  ).then(function (r) {
    var n = parseInt(r.writeResults[0].transformResults[0].integerValue, 10), id = tid(w, day, n);
    return sess().then(function (s) {
      return api("/tickets?documentId=" + id, { fields: {
        number: { integerValue: String(n) }, window: { integerValue: String(w) }, day: { stringValue: day },
        topic: { stringValue: topic }, status: { stringValue: "waiting" }, owner: { stringValue: s.u },
        createdAt: { timestampValue: new Date().toISOString() } } });
    }).then(function () { return { id: id, n: n, day: day }; });
  });
}

// Клиент отменяет свой талон: статус талона и номер в списке ушедших меняются вместе
function cancelTicket(id) {
  var p = id.split("_"), qd = DOCP + "/queue/" + p[0] + "_" + p[1];
  return api(":commit", { writes: [
    ticketWrite(id, "cancelled", "doneAt"),
    { transform: { document: qd, fieldTransforms: [{ fieldPath: "gone",
      appendMissingElements: { values: [{ integerValue: p[2] }] } }] } }
  ] });
}

// ----- для страницы сотрудницы -----
function ticketWrite(id, status, tsField) {
  var f = { status: { stringValue: status } };
  f[tsField] = { timestampValue: new Date().toISOString() };
  return { update: { name: DOCP + "/tickets/" + id, fields: f }, updateMask: { fieldPaths: ["status", tsField] }, currentDocument: { exists: true } };
}
function queueWrite(w, day, serving, goneAdd) {
  var q = { update: { name: DOCP + "/queue/w" + w + "_" + day, fields: { serving: { integerValue: String(serving) } } }, updateMask: { fieldPaths: ["serving"] } };
  if (goneAdd.length) q.updateTransforms = [{ fieldPath: "gone", appendMissingElements: { values: goneAdd.map(function (n) { return { integerValue: String(n) }; }) } }];
  return q;
}
function waitingList(q) {
  var a = [];
  for (var i = 1; i <= q.last; i++) if (q.gone.indexOf(i) < 0 && i != q.serving) a.push(i);
  return a;
}
