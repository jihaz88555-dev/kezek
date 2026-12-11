// ===== НАСТРОЙКИ =====
var PROJECT = "kezek-demo";
var MIN_PER_PERSON = 15; // сколько минут в среднем на одного человека
var API_KEY = ""; // если Firestore вернёт ошибку 403 — вставьте сюда apiKey из настроек Firebase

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

// ===== РАБОТА С FIRESTORE (REST) =====
var DOCP = "projects/" + PROJECT + "/databases/(default)/documents";
var BASE = "https://firestore.googleapis.com/v1/" + DOCP;

function api(path, body, method) {
  var url = BASE + path;
  if (API_KEY) url += (url.indexOf("?") > -1 ? "&" : "?") + "key=" + API_KEY;
  var o = body ? { method: method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
  return fetch(url, o).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok) throw new Error((j.error && j.error.message) || r.status);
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

function lastPart(s) { var p = s.split("/"); return p[p.length - 1]; }

// Все талоны окошка за сегодня, по порядку номеров
function listTickets(w) {
  return api(":runQuery", { structuredQuery: {
    from: [{ collectionId: "tickets" }],
    where: { compositeFilter: { op: "AND", filters: [
      { fieldFilter: { field: { fieldPath: "window" }, op: "EQUAL", value: { integerValue: String(w) } } },
      { fieldFilter: { field: { fieldPath: "day" }, op: "EQUAL", value: { stringValue: today() } } }
    ] } }
  } }).then(function (rows) {
    var a = [];
    rows.forEach(function (r) {
      if (r.document) {
        var f = r.document.fields;
        a.push({ id: lastPart(r.document.name), number: val(f.number), status: val(f.status) });
      }
    });
    a.sort(function (x, y) { return x.number - y.number; });
    return a;
  });
}

// Новый талон: номер выдаётся атомарно (два человека не получат один номер)
function newTicket(w, topicText) {
  var day = today();
  var counter = DOCP + "/counters/w" + w + "_" + day;
  return api(":commit", { writes: [{ transform: { document: counter,
    fieldTransforms: [{ fieldPath: "last", increment: { integerValue: "1" } }] } }] }
  ).then(function (r) {
    var n = parseInt(r.writeResults[0].transformResults[0].integerValue, 10);
    return api("/tickets", { fields: {
      number: { integerValue: String(n) }, window: { integerValue: String(w) },
      day: { stringValue: day }, topic: { stringValue: topicText }, status: { stringValue: "waiting" }
    } }).then(function (d) { return { id: lastPart(d.name), number: n }; });
  });
}

function setStatus(id, st) {
  return api("/tickets/" + id + "?updateMask.fieldPaths=status", { fields: { status: { stringValue: st } } }, "PATCH");
}
