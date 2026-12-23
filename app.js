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
let me = null, peer = null, timer = null;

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
  stopRec(); $('foot').hidden = !chat; $('back').hidden = !back; $('out').hidden = !me || back; $('title').onclick = null;
}
const fail = e => alert(e instanceof TypeError ? 'به سرور وصل نشد. اینترنت یا VPN را بررسی کنید.' : e.message);

function login() {
  me = null; screen('ورود');
  const box = el('div', '', 'col'), name = el('input'), mail = el('input'), pass = el('input');
  name.placeholder = 'نام (برای ثبت‌نام)'; mail.placeholder = 'شماره موبایل (مثلاً 09121234567)'; mail.type = 'tel';
  pass.placeholder = 'رمز (حداقل ۶ نویسه)'; pass.type = 'password';
  mail.autocomplete = 'username'; pass.autocomplete = 'current-password';
  // opt-in: kept readable on this device, so off by default
  const keep = el('input'), keepBox = el('label'); keep.type = 'checkbox';
  keepBox.append(keep, ' ذخیرهٔ شماره و رمز روی این دستگاه');
  if (localStorage.cred) { [mail.value, pass.value] = JSON.parse(localStorage.cred); keep.checked = true; }
  const go = isNew => async () => {
    try {
      if (isNew && !name.value.trim()) throw Error('نام را بنویسید');
      const j = await post(`https://identitytoolkit.googleapis.com/v1/accounts:${isNew ? 'signUp' : 'signInWithPassword'}?key=${API_KEY}`,
        {email: phoneMail(mail.value), password: pass.value, returnSecureToken: true});
      me = {uid: j.localId, token: j.idToken, refresh: j.refreshToken}; save();
      if (keep.checked) localStorage.cred = JSON.stringify([mail.value, pass.value]); else delete localStorage.cred;
      if (name.value.trim()) await db('names/' + me.uid, 'PUT', name.value.trim().slice(0, 40));
      const key = 'emails/' + emailKey(phoneMail(mail.value));
      if (!await db(key)) await db(key, 'PUT', me.uid);
      list();
    } catch (e) { fail(e); }
  };
  const a = el('button', 'ورود'), b = el('button', 'ثبت‌نام'); a.onclick = go(false); b.onclick = go(true);
  box.append(name, mail, pass, a, b, keepBox); $('main').append(box);
}

const names = {};
let alias = {};
const nameOf = async u => alias[u] || names[u] || (names[u] = await db('names/' + u) || 'کاربر');
const isRoom = id => id[0] === '-'; // uids never start with "-"
const button = (text, fn) => { const b = el('button', text); b.onclick = fn; return b; };

function sheet(options) {
  const veil = el('div', '', 'veil'), box = el('div', '', 'sheet');
  veil.onclick = () => veil.remove();
  box.append(...options.map(([t, fn]) => button(t, fn)));
  veil.append(box); document.body.append(veil);
}
function row(name, sub, fn) {
  const r = el('div', '', 'row'), av = el('span', [...name.replace(/^\W+ /u, '')][0] || '؟', 'av'), t = el('div');
  av.style.background = `hsl(${[...name].reduce((n, c) => n + c.codePointAt(0), 0) * 37 % 360} 55% 55%)`;
  t.append(el('b', name), el('small', sub)); r.append(av, t); r.onclick = fn; return r;
}
async function rename(uid) {
  const n = prompt('نامی که می‌خواهید برای این شخص ببینید (خالی = نام خودش):', alias[uid] || '');
  if (n === null) return false;
  const v = n.trim().slice(0, 40);
  await db(`aliases/${me.uid}/${uid}`, v ? 'PUT' : 'DELETE', v || undefined);
  if (v) alias[uid] = v; else delete alias[uid];
  return true;
}
async function myName() {
  const n = (prompt('نام شما:', await db('names/' + me.uid) || '') || '').trim().slice(0, 40);
  if (n) await db('names/' + me.uid, 'PUT', n);
}

async function list() {
  peer = null; screen('امن');
  const search = el('input', '', 'search'), rows = el('div'); search.placeholder = 'جست‌وجو';
  const fab = button('✎', () => sheet([['گفت‌وگوی تازه', newChat], ['گروه تازه', () => newRoom('group')],
    ['کانال تازه', () => newRoom('channel')], ['ویرایش نام من', () => myName().catch(fail)]]));
  fab.className = 'fab'; $('main').append(search, rows, fab);
  let items = [];
  const show = () => rows.replaceChildren(...items.filter(i => i[1].includes(search.value.trim()))
    .map(([id, n, sub]) => row(n, sub, () => open(id, n).catch(fail))));
  search.oninput = show;
  const draw = async () => {
    try {
      alias = await db('aliases/' + me.uid) || {};
      const ids = Object.keys(await db('chats/' + me.uid) || {});
      items = await Promise.all(ids.map(async id => {
        if (!isRoom(id)) return [id, await nameOf(id), 'گفت‌وگوی خصوصی'];
        const r = await db('rooms/' + id);
        return [id, r.name, r.type === 'channel' ? '📢 کانال' : '👥 گروه'];
      }));
      if (!peer) show();
    } catch (e) { rows.textContent = 'اتصال برقرار نشد: ' + e.message; }
  };
  await draw();
  if (!peer) timer = setInterval(draw, 10000);
}

async function members(id, title, room) {
  peer = id; screen('اعضای ' + title, false, true);
  try {
    const owner = room.owner === me.uid;
    const inRoom = Object.keys(await db('members/' + id) || {});
    const add = async u => { await db(`members/${id}/${u}`, 'PUT', true); await db(`chats/${u}/${id}`, 'PUT', true); await members(id, title, room); };
    const rows = await Promise.all(inRoom.map(async u => {
      const n = u === me.uid ? 'شما' : await nameOf(u);
      return row(n, u === room.owner ? 'سازنده' : 'عضو', () => u !== me.uid && rename(u).then(ok => ok && members(id, title, room)).catch(fail));
    }));
    $('main').append(el('h4', inRoom.length + ' عضو'), ...rows);
    if (!owner) return;
    const known = Object.keys(await db('chats/' + me.uid) || {}).filter(u => !isRoom(u) && !inRoom.includes(u));
    const people = await Promise.all(known.map(async u => [u, await nameOf(u)]));
    const search = el('input', '', 'search'), found = el('div'); search.placeholder = 'افزودن عضو: نام را بنویسید';
    const show = () => found.replaceChildren(...people.filter(p => p[1].includes(search.value.trim()))
      .map(([u, n]) => row(n, 'برای افزودن بزنید', () => add(u).catch(fail))));
    search.oninput = show; show();
    $('main').append(search, found, button('افزودن با شماره موبایل', async () => {
      try { const u = await findUser('شماره موبایل:'); if (u) await add(u); } catch (e) { fail(e); }
    }));
  } catch (e) { fail(e); }
}

async function findUser(label) {
  const phone = prompt(label); if (!phone) return null;
  const id = await db('emails/' + emailKey(phoneMail(phone)));
  if (!id || id === me.uid) throw Error('کاربری پیدا نشد');
  return id;
}
async function newChat() {
  try {
    const id = await findUser('شماره موبایل مخاطب:'); if (!id) return;
    await db(`chats/${me.uid}/${id}`, 'PUT', true);
    await open(id, await nameOf(id));
  } catch (e) { fail(e); }
}
async function newRoom(type) {
  const name = (prompt(type === 'group' ? 'نام گروه:' : 'نام کانال:') || '').trim().slice(0, 40); if (!name) return;
  try {
    const id = '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    await db('rooms/' + id, 'PUT', {name, type, owner: me.uid});
    await db(`members/${id}/${me.uid}`, 'PUT', true);
    await db(`chats/${me.uid}/${id}`, 'PUT', true);
    await open(id, name);
  } catch (e) { fail(e); }
}
async function open(id, title) {
  peer = id; screen(title, true, true); $('text').value = '';
  const room = isRoom(id) ? await db('rooms/' + id) : null;
  if (peer !== id) return;
  const cid = room ? id : chatId(me.uid, id), path = 'messages/' + cid;
  const owner = room && room.owner === me.uid;
  $('foot').hidden = !!room && room.type === 'channel' && !owner;
  $('title').onclick = () => room ? members(id, title, room)
    : rename(id).then(async ok => ok && open(id, await nameOf(id))).catch(fail);
  let last = '', rev = null, busy = false, editing = null;
  const changed = () => db('rev/' + cid, 'PUT', Date.now());
  const actions = (k, m) => sheet([
    ...(m.text ? [['ویرایش', () => { editing = k; $('text').value = m.text; $('text').focus(); }]] : []),
    ['حذف', async () => {
      if (!confirm('این پیام برای همه حذف شود؟')) return;
      try { await db(`${path}/${k}`, 'DELETE'); await changed(); await draw(); } catch (e) { fail(e); }
    }]]);
  const draw = async () => {
    if (busy) return; busy = true;
    try {
      // an edit or delete bumps rev, and only then is the history loaded again
      const v = await db('rev/' + cid) || 0;
      if (v !== rev) { rev = v; last = ''; if (peer === id) $('main').replaceChildren(); }
      const q = last ? `&orderBy="$key"&startAt="${last}"` : '&orderBy="$key"&limitToLast=30';
      const data = await db(path, 'GET', undefined, q) || {};
      for (const k of Object.keys(data).sort()) {
        if (k <= last) continue;
        const m = data[k], mine = m.from === me.uid, box = el('div', '', 'm' + (mine ? ' me' : ''));
        if (room && room.type === 'group' && !mine) box.append(el('b', await nameOf(m.from)));
        if (m.text) box.append(el('span', m.text));
        else if (m.img) { const i = el('img'); i.src = m.img; box.append(i); }
        else if (m.audio) { const a = el('audio'); a.controls = true; a.src = m.audio; box.append(a); }
        box.append(el('small', (m.e ? 'ویرایش‌شده ' : '') + new Date(m.t).toLocaleTimeString('fa-IR', {hour: '2-digit', minute: '2-digit'})));
        if (mine) box.onclick = () => actions(k, m);
        if (peer !== id) return;
        $('main').append(box); last = k; $('main').scrollTop = 1e9;
      }
    } catch (e) { $('title').textContent = 'قطع اتصال'; }
    finally { busy = false; }
  };
  const put = async content => {
    try {
      await db(path, 'POST', {from: me.uid, t: Date.now(), ...content});
      if (!room) await db(`chats/${id}/${me.uid}`, 'PUT', true);
      await draw(); return true;
    } catch (e) { fail(e); }
  };
  $('send').onclick = async () => {
    const text = $('text').value.trim(); if (!text) return;
    $('send').disabled = true;
    if (editing) {
      try { await db(`${path}/${editing}`, 'PATCH', {text, e: true}); await changed(); editing = null; $('text').value = ''; await draw(); } catch (e) { fail(e); }
    } else if (await put({text})) $('text').value = '';
    $('send').disabled = false;
  };
  $('photo').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const f = $('file').files[0]; $('file').value = ''; if (!f) return;
    try { await put({img: await shrink(f)}); } catch (e) { fail(Error('عکس خوانده نشد')); }
  };
  $('mic').onclick = () => rec ? rec.stop() : record(put);
  await draw();
  if (peer === id) timer = setInterval(draw, 3000);
}

async function shrink(file) {
  const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
  let size = 1000, out;
  do {
    const k = Math.min(1, size / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = img.width * k; c.height = img.height * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', 0.7); size *= 0.7;
  } while (out.length > 290000);
  URL.revokeObjectURL(img.src); return out;
}

let rec = null;
function stopRec() { if (rec) { rec.cancel = true; rec.stop(); } }
async function record(put) {
  const chat = peer;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    const type = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
    const r = new MediaRecorder(stream, {mimeType: type, audioBitsPerSecond: 24000}), parts = [];
    const limit = setTimeout(() => r.state !== 'inactive' && r.stop(), 60000);
    r.ondataavailable = e => parts.push(e.data);
    r.onstop = () => {
      clearTimeout(limit); stream.getTracks().forEach(t => t.stop()); rec = null; $('mic').textContent = '🎤';
      if (r.cancel || peer !== chat) return;
      const f = new FileReader();
      f.onload = () => f.result.length < 390000 ? put({audio: f.result}) : alert('صدا بیش از حد طولانی است');
      f.readAsDataURL(new Blob(parts, {type}));
    };
    r.start(); rec = r; $('mic').textContent = '⏹';
    if (peer !== chat) stopRec();
  } catch (e) { alert('میکروفون در دسترس نیست. اجازه بدهید و دوباره 🎤 را بزنید.'); }
}

$('send').textContent = '➤';
$('back').onclick = list;
$('out').onclick = () => { localStorage.removeItem('me'); login(); };
window.goBack = () => peer ? (list(), true) : false;
if (localStorage.me) { me = JSON.parse(localStorage.me); list(); }
else login();
