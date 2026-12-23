const demo = !API_KEY || !DB_URL;
const $ = id => document.getElementById(id);
const chatId = (a, b) => [a, b].sort().join('_');
const emailKey = e => e.trim().toLowerCase().replace(/\./g, ',');
// shortcut: the number is not verified by SMS; add verification before public release
function phoneMail(v) {
  let d = v.replace(/[۰-۹]/g, c => c.charCodeAt(0) - 1776).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 1632).replace(/[\s\-()]/g, '');
  d = d.replace(/^(\+|00)/, '').replace(/^0/, '98');
  if (!/^\d{10,15}$/.test(d)) throw Error('شماره موبایل نادرست است');
  return d + '@phone.example.com';
}
let me = null, peer = null, timer = null, mem = {chats: {demo: true}, msgs: [{from: 'demo', text: 'سلام! این حالت نمایشی است؛ پیام‌ها جایی ارسال نمی‌شوند.'}]};

// blocked or filtered networks answer with an HTML page: report which server and status
async function readJson(r) {
  try { return await r.json(); }
  catch (e) { throw Error(`پاسخ نامعتبر از ${new URL(r.url).host} (کد ${r.status}). اتصال یا VPN را تغییر دهید.`); }
}
async function post(url, body) {
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const j = await readJson(r);
  if (!r.ok) throw Error(j.error && j.error.message || r.status);
  return j;
}
async function db(path, method = 'GET', body, query = '', retry = true) {
  const r = await fetch(`${DB_URL}/${path}.json?auth=${me.token}${query}`, {method, body: body === undefined ? undefined : JSON.stringify(body)});
  if (r.status === 401 && retry) { await refresh(); return db(path, method, body, query, false); }
  if (!r.ok) throw Error('خطای سرور ' + r.status);
  return readJson(r);
}
async function refresh() {
  const j = await post('https://securetoken.googleapis.com/v1/token?key=' + API_KEY, {grant_type: 'refresh_token', refresh_token: me.refresh});
  me.token = j.id_token; me.refresh = j.refresh_token; save();
}
const save = () => localStorage.me = JSON.stringify(me);

function el(tag, text, cls) { const e = document.createElement(tag); e.textContent = text || ''; if (cls) e.className = cls; return e; }
function screen(title, chat, back) {
  clearInterval(timer); $('main').replaceChildren(); $('title').textContent = title;
  $('foot').hidden = !chat; $('back').hidden = !back; $('out').hidden = demo || !me || back;
}
const fail = e => alert(e instanceof TypeError ? 'به سرور وصل نشد. اینترنت یا VPN را بررسی کنید.' : e.message);

function login() {
  me = null; screen('ورود');
  const box = el('div', '', 'col'), name = el('input'), mail = el('input'), pass = el('input');
  name.placeholder = 'نام (برای ثبت‌نام)'; mail.placeholder = 'شماره موبایل (مثلاً 09121234567)'; mail.type = 'tel';
  pass.placeholder = 'رمز (حداقل ۶ نویسه)'; pass.type = 'password';
  const go = isNew => async () => {
    try {
      if (isNew && !name.value.trim()) throw Error('نام را بنویسید');
      const j = await post(`https://identitytoolkit.googleapis.com/v1/accounts:${isNew ? 'signUp' : 'signInWithPassword'}?key=${API_KEY}`,
        {email: phoneMail(mail.value), password: pass.value, returnSecureToken: true});
      me = {uid: j.localId, token: j.idToken, refresh: j.refreshToken}; save();
      if (name.value.trim()) await db('names/' + me.uid, 'PUT', name.value.trim().slice(0, 40));
      const key = 'emails/' + emailKey(phoneMail(mail.value));
      if (!await db(key)) await db(key, 'PUT', me.uid);
      list();
    } catch (e) { fail(e); }
  };
  const a = el('button', 'ورود'), b = el('button', 'ثبت‌نام'); a.onclick = go(false); b.onclick = go(true);
  box.append(name, mail, pass, a, b); $('main').append(box);
}

async function list() {
  peer = null; screen('گفت‌وگوها');
  const add = el('button', '+ گفت‌وگوی تازه'), rows = el('div'); add.onclick = newChat;
  if (!demo) $('main').append(add);
  $('main').append(rows);
  const draw = async () => {
    try {
      const chats = demo ? mem.chats : await db('chats/' + me.uid) || {};
      const items = await Promise.all(Object.keys(chats).map(async id => [id, demo ? 'دوست نمایشی' : await db('names/' + id)]));
      if (peer) return;
      rows.replaceChildren(...items.map(([id, n]) => { const r = el('div', n || 'کاربر', 'row'); r.onclick = () => open(id, n); return r; }));
    } catch (e) { rows.textContent = 'اتصال برقرار نشد: ' + e.message; }
  };
  await draw();
  if (!demo && !peer) timer = setInterval(draw, 10000);
}

async function newChat() {
  const mail = prompt('شماره موبایل مخاطب:'); if (!mail) return;
  try {
    const id = await db('emails/' + emailKey(phoneMail(mail)));
    if (!id || id === me.uid) throw Error('کاربری پیدا نشد');
    await db(`chats/${me.uid}/${id}`, 'PUT', true);
    open(id, await db('names/' + id));
  } catch (e) { fail(e); }
}

async function open(id, name) {
  peer = id; screen(name || 'کاربر', true, true); $('text').value = '';
  let last = '';
  const draw = async () => {
    try {
      // shortcut: polls the last 50 messages every 3s; switch to Firebase SDK listeners before public release
      const data = demo ? mem.msgs : await db('messages/' + chatId(me.uid, id), 'GET', undefined, '&orderBy="$key"&limitToLast=50') || {};
      const msgs = Object.keys(data).sort().map(k => data[k]), sig = JSON.stringify(msgs);
      if (peer !== id || sig === last) return;
      last = sig;
      $('main').replaceChildren(...msgs.map(m => el('div', m.text, 'm' + (m.from === me.uid ? ' me' : ''))));
      $('main').scrollTop = 1e9;
    } catch (e) { $('title').textContent = 'قطع اتصال'; }
  };
  $('send').onclick = async () => {
    const text = $('text').value.trim(); if (!text) return;
    $('send').disabled = true;
    try {
      const m = {from: me.uid, text, t: Date.now()};
      if (demo) mem.msgs.push(m);
      else { await db('messages/' + chatId(me.uid, id), 'POST', m); await db(`chats/${id}/${me.uid}`, 'PUT', true); }
      $('text').value = ''; await draw();
    } catch (e) { fail(e); }
    $('send').disabled = false;
  };
  await draw();
  if (!demo && peer === id) timer = setInterval(draw, 3000);
}

$('send').textContent = 'ارسال';
$('back').onclick = list;
$('out').onclick = () => { localStorage.removeItem('me'); login(); };
window.goBack = () => peer ? (list(), true) : false;
if (demo) { me = {uid: 'me'}; list(); }
else if (localStorage.me) { me = JSON.parse(localStorage.me); list(); }
else login();
