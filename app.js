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
  const j = await post(TOKEN_URL + '/v1/token?key=' + API_KEY, {grant_type: 'refresh_token', refresh_token: me.refresh});
  me.token = j.id_token; me.refresh = j.refresh_token; save();
}
const save = () => localStorage.me = JSON.stringify(me);

function el(tag, text, cls) { const e = document.createElement(tag); e.textContent = text || ''; if (cls) e.className = cls; return e; }
let live = null;
const wide = () => typeof matchMedia !== 'undefined' && matchMedia('(min-width:800px)').matches;
let sideTimer = null, testStream = null;
function screen(title, chat, back) {
  if (testStream) { testStream.getTracks().forEach(t => t.stop()); testStream = null; }
  $('menu').hidden = true; $('back').onclick = list; $('find').hidden = !chat; $('more').hidden = !chat;
  $('side').hidden = !me || !wide();
  if (!me) { clearInterval(sideTimer); $('side').replaceChildren(); }
  if (live) { live.close(); live = null; }
  clearInterval(timer); $('main').replaceChildren(); $('title').textContent = title;
  stopRec(); $('foot').hidden = !chat; $('back').hidden = !back; $('out').hidden = true; $('nav').hidden = !me || chat || back; $('title').onclick = null; $('calls').hidden = true; setReply(null);
  $('main').className = chat ? 'chat w' + (read('look', {}).w || 0) : '';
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
      const j = await post(`${AUTH_URL}/v1/accounts:${isNew ? 'signUp' : 'signInWithPassword'}?key=${API_KEY}`,
        {email: phoneMail(mail.value), password: pass.value, returnSecureToken: true});
      me = {uid: j.localId, token: j.idToken, refresh: j.refreshToken}; save();
      if (keep.checked) localStorage.cred = JSON.stringify([mail.value, pass.value]); else delete localStorage.cred;
      if (name.value.trim()) await db('names/' + me.uid, 'PUT', name.value.trim().slice(0, 40));
      const key = 'emails/' + emailKey(phoneMail(mail.value));
      if (!await db(key)) await db(key, 'PUT', me.uid);
      list(); listenCalls();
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

function iconButton(t, fn) {
  const [a, b] = t.split('|'), e = button(b || a, fn);
  if (b) e.className = 'ic i-' + a;
  return e;
}
function sheet(options, cls) {
  const veil = el('div', '', 'veil'), box = el('div', '', cls || 'sheet');
  veil.onclick = () => veil.remove();
  box.append(...options.map(([t, fn]) => iconButton(t, fn)));
  veil.append(box); document.body.append(veil); return box;
}
function row(name, sub, fn, time) {
  const r = el('div', '', 'row'), av = el('span', [...name.replace(/^\W+ /u, '')][0] || '؟', 'av'), t = el('div');
  av.style.background = `hsl(${[...name].reduce((n, c) => n + c.codePointAt(0), 0) * 37 % 360} 55% 55%)`;
  t.append(el('b', name), el('small', sub)); r.append(av, t); if (time) r.append(el('i', time)); r.onclick = fn; return r;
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
  const two = wide(), host = two ? $('side') : $('main');
  if (two) { clearInterval(sideTimer); host.replaceChildren(); $('main').append(el('div', 'یک گفت‌وگو را انتخاب کنید', 'empty')); }
  const pane = el('div', '', 'pane'), rail = el('div', '', 'rail'), col = el('div', '', 'colm');
  const search = el('input', '', 'search'), rows = el('div'); search.placeholder = 'جست‌وجو';
  const fab = iconButton('', () => sheet([['گفت‌وگوی تازه', newChat], ['گروه تازه', () => newRoom('group')], ['کانال تازه', () => newRoom('channel')]]));
  fab.className = 'fab'; col.append(search, rows); pane.append(rail, col); host.append(pane, fab);
  let items = [], round = 0;
  const last = {};
  const favs = () => read('fav:' + me.uid, []);
  const unread = id => last[id] && last[id].from !== me.uid && last[id].t > (read('seen:' + me.uid, {})[id] || 0);
  const test = key => ([id, , , kind, own]) => key === 'all' || key === kind || (key === 'admin' && own) ||
    (key === 'unread' && unread(id)) || (key === 'fav' && favs().includes(id)) || (folders()[key]?.ids.includes(id));
  const show = () => {
    const tabs = [['all', 'chat', 'همه'], ['private', 'user', 'خصوصی'], ['channel', 'channel', 'کانال'], ['group', 'group', 'گروه'],
      ['admin', 'crown', 'مدیر'], ['unread', 'chat', 'نخوانده'], ['fav', 'star', 'برگزیده'], ...folders().map((f, i) => [String(i), 'folder', f.name])];
    rail.replaceChildren(iconButton('menu|منو', drawer), ...tabs.map(([key, icon, label]) => {
      const b = iconButton(icon + '|' + label, () => { folder = key; show(); });
      if (folder === key) b.className += ' on';
      const n = items.filter(i => unread(i[0]) && test(key)(i)).length;
      if (n) b.append(el('s', String(n)));
      return b;
    }), iconButton('save|ذخیره', () => open(me.uid, 'پیام‌های ذخیره‌شده').catch(fail)));
    rows.replaceChildren(...items.filter(i => i[1].includes(search.value.trim()) && test(folder)(i))
      .sort((a, b) => (last[b[0]]?.t || 0) - (last[a[0]]?.t || 0))
      .map(([id, n, sub]) => {
        const r = row(n, last[id] ? snippet(last[id]) : sub, () => open(id, n).catch(fail), last[id] ? clock(last[id].t) : '');
        if (unread(id)) r.append(el('s', '●'));
        r.oncontextmenu = e => {
          e.preventDefault();
          const has = favs().includes(id);
          sheet([[has ? 'حذف از برگزیده‌ها' : 'افزودن به برگزیده‌ها',
            () => { localStorage['fav:' + me.uid] = JSON.stringify(has ? favs().filter(x => x !== id) : [...favs(), id]); show(); }]]);
        };
        return r;
      }));
  };
  search.oninput = show; show();
  const draw = async () => {
    try {
      alias = await db('aliases/' + me.uid) || {};
      const ids = Object.keys(await db('chats/' + me.uid) || {});
      items = await Promise.all(ids.map(async id => {
        if (id === me.uid) return [id, 'پیام‌های ذخیره‌شده', 'یادداشت‌های خودم', 'private'];
        if (!isRoom(id)) return [id, await nameOf(id), 'گفت‌وگوی خصوصی', 'private'];
        const r = await db('rooms/' + id);
        return [id, r.name, r.type === 'channel' ? 'کانال' : 'گروه', r.type, r.owner === me.uid];
      }));
      // previews cost one request per chat, so they refresh every 2 minutes only
      if (round++ % 4 === 0) await Promise.all(items.map(async ([id]) => {
        const d = await db('messages/' + (isRoom(id) ? id : chatId(me.uid, id)), 'GET', undefined, '&orderBy="$key"&limitToLast=1');
        last[id] = Object.values(d || {})[0];
      }));
      if (two || !peer) show();
    } catch (e) { rows.textContent = 'اتصال برقرار نشد: ' + e.message; }
  };
  await draw();
  if (two) sideTimer = setInterval(() => document.hidden || !me || draw(), 30000);
  else if (!peer) timer = setInterval(() => document.hidden || draw(), 30000);
}

let folder = 'all';
// shortcut: folders and appearance are kept per device; move to the server if they must sync
const read = (k, d) => localStorage[k] ? JSON.parse(localStorage[k]) : d;
const folders = () => read('folders:' + me.uid, []);
const saveFolders = f => localStorage['folders:' + me.uid] = JSON.stringify(f);
const myChats = async () => {
  alias = await db('aliases/' + me.uid) || {};
  return Promise.all(Object.keys(await db('chats/' + me.uid) || {}).map(async id =>
    [id, isRoom(id) ? (await db('rooms/' + id)).name : await nameOf(id)]));
};
function look() {
  const l = read('look', {});
  document.body.className = (l.dark ? 'dark ' : '') + (l.still ? 'still ' : '') + 't' + (l.theme || 0);
  document.body.style.fontSize = (l.size || 16) + 'px';
}
const setLook = change => { localStorage.look = JSON.stringify({...read('look', {}), ...change}); look(); };

async function contacts() {
  peer = null; screen('مخاطبان');
  $('main').append(row('افزودن مخاطب', 'با شماره موبایل', newChat));
  try {
    const all = (await myChats()).filter(c => !isRoom(c[0]));
    $('main').append(...all.map(([id, n]) => row(n, 'گفت‌وگو', () => open(id, n).catch(fail))));
  } catch (e) { fail(e); }
}
async function profile() {
  peer = null; screen('نمایهٔ من');
  try {
    const n = await db('names/' + me.uid) || 'بدون نام';
    $('main').append(row(n, 'برای ویرایش نام بزنید', () => myName().then(profile).catch(fail)));
  } catch (e) { fail(e); }
}
const clock = t => new Date(t).toLocaleTimeString('fa-IR', {hour: '2-digit', minute: '2-digit'});
const snippet = m => (m.text || (m.img ? '📷 عکس' : m.audio ? '🎤 پیام صوتی' : '')).slice(0, 40);
let replyTo = null;
function setReply(r) {
  replyTo = r; $('reply').hidden = !r;
  $('reply').textContent = r ? '↩ ' + r.n + ': ' + r.t + '  ✕' : '';
  $('reply').onclick = () => setReply(null);
}
async function forward(m) {
  try {
    const all = await myChats();
    sheet(all.map(([id, n]) => [n, async () => {
      try {
        const {from, t, r, e, ...content} = m;
        await db('messages/' + (isRoom(id) ? id : chatId(me.uid, id)), 'POST',
          {...content, fw: content.fw || (from === me.uid ? 'شما' : await nameOf(from)), from: me.uid, t: Date.now()});
        if (!isRoom(id)) await db(`chats/${id}/${me.uid}`, 'PUT', true);
        alert('بازارسال شد');
      } catch (x) { fail(x); }
    }]));
  } catch (x) { fail(x); }
}
const myPhone = () => {
  try { const d = atob(me.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')).match(/"email":"(\d+)@/); return d ? '+' + d[1] : ''; } catch (e) { return ''; }
};
function meHeader() {
  const box = el('div', '', 'me-head'), av = el('span', '؟', 'av'), name = el('b', '…');
  box.append(av, name, el('small', myPhone()));
  db('names/' + me.uid).then(n => { name.textContent = n || 'بدون نام'; av.textContent = [...(n || '؟')][0]; }).catch(() => {});
  return box;
}
function item(icon, label, fn, value) {
  const b = iconButton(icon + '|' + label, fn); b.className += ' item';
  if (value) b.append(el('i', value));
  return b;
}
function page(title, ...parts) {
  peer = 'sub'; screen(title, false, true); $('back').onclick = () => { list(); settings(); };
  $('main').append(...parts);
}
const flip = (key, again, def) => () => { setLook({[key]: !(read('look', {})[key] ?? def)}); again(); };
const cycle = (key, n, again) => () => { setLook({[key]: ((read('look', {})[key] || 0) + 1) % n}); again(); };
const onOff = v => v ? 'روشن' : 'خاموش';
function accountPage() {
  page('حساب کاربری من', meHeader(), item('edit', 'ویرایش نام', () => myName().then(accountPage).catch(fail)),
    item('end', 'خروج از حساب', () => confirm('خارج می‌شوید؟') && $('out').onclick()));
}
function soundPage() {
  const on = read('look', {}).sound !== false;
  page('اعلان‌ها و صداها', item('bell', 'صدای پیام تازه', flip('sound', soundPage, true), onOff(on)));
}
function privacyPage() {
  page('حریم خصوصی و امنیت', item('lock', 'پاک کردن رمز ذخیره‌شده', () => { delete localStorage.cred; alert('پاک شد'); }),
    item('help', 'رمزنگاری پیام‌ها', () => alert('پیام‌ها رمزنگاری سرتاسری ندارند و برای مدیر سرور قابل خواندن‌اند.')));
}
function chatPage() {
  const l = read('look', {});
  page('تنظیمات گفتگو',
    item('star', 'رنگ برنامه', cycle('theme', 5, chatPage), ['بنفش', 'آبی', 'سبز', 'صورتی', 'نارنجی'][l.theme || 0]),
    item('cam', 'پس‌زمینهٔ گفتگو', cycle('w', 4, chatPage), ['ساده', 'سپیده‌دم', 'دریا', 'جنگل'][l.w || 0]),
    item('moon', 'حالت شب', flip('dark', chatPage), onOff(l.dark)),
    item('send', 'کلید ارسال', flip('ctrl', chatPage), l.ctrl ? 'Ctrl + Enter' : 'Enter'));
}
function advancedPage() {
  page('پیشرفته', item('gear', 'پاک کردن داده‌های موقت این دستگاه', () => {
    if (!confirm('فهرست خوانده‌شده‌ها و پیام‌های پنهان‌شده پاک شود؟')) return;
    for (const k of Object.keys(localStorage)) if (/^(seen|hidden):/.test(k)) delete localStorage[k];
    alert('پاک شد');
  }));
}
function settings() {
  const veil = el('div', '', 'veil mid'), box = el('div', '', 'dialog');
  veil.onclick = () => veil.remove();
  const stay = e => e && e.stopPropagation && e.stopPropagation();
  const head = el('div', '', 'dhead');
  const dots = button('⋮', () => sheet([['ویرایش نام', () => myName().then(settings).catch(fail)],
    ['خروج از حساب', () => confirm('خارج می‌شوید؟') && $('out').onclick()]]));
  head.append(el('b', 'تنظیمات'), dots, button('✕', () => veil.remove()));
  head.onclick = stay;
  const me_ = meHeader(), user = el('small', 'افزودن نام کاربری', 'user');
  user.onclick = () => alert('نام کاربری هنوز اضافه نشده است.'); me_.append(user); me_.onclick = stay;
  const look_ = read('look', {}), size = look_.size || 16;
  const scale = el('div', '', 'scale-box'), sw = button('', () => { setLook({size: 16, custom: !look_.custom}); veil.remove(); settings(); });
  sw.className = look_.custom ? 'toggle' : 'toggle on';
  const pct = el('i', Math.round(size / 16 * 100) + '%'), slider = el('input', '', 'scale');
  slider.type = 'range'; slider.min = 14; slider.max = 24; slider.value = size; slider.disabled = !look_.custom;
  slider.oninput = () => { setLook({size: +slider.value}); pct.textContent = Math.round(slider.value / 16 * 100) + '%'; };
  scale.append(el('span', '', 'ic i-eye'), el('span', 'اندازه رابط کاربری پیش‌فرض', 'grow'), sw, slider, pct); scale.onclick = stay;
  box.append(head, me_,
    item('user', 'حساب کاربری من', accountPage), item('bell', 'اعلان‌ها و صداها', soundPage), item('lock', 'حریم خصوصی و امنیت', privacyPage),
    item('bubble', 'تنظیمات گفتگو', chatPage), item('folder', 'پوشه‌ها', folderList), item('sliders', 'پیشرفته', advancedPage),
    item('speaker', 'بلندگوها و دوربین', () => deviceTest().catch(() => alert('دسترسی داده نشد'))),
    item('battery', 'باتری و انیمیشن‌ها', () => { flip('still', settings)(); }, look_.still ? 'بدون انیمیشن' : ''),
    item('lang', 'زبان', () => alert('فعلاً فقط فارسی در دسترس است.'), 'فارسی'),
    el('hr'), scale, el('hr'),
    item('help', 'راهنمای امن', () => alert('☰ منو را باز می‌کند. روی هر پیام بزنید تا منوی آن باز شود. گفت‌وگو را نگه دارید تا برگزیده شود.')),
    item('bulb', 'امکانات امن', () => alert('گفت‌وگو، گروه، کانال، عکس، پیام صوتی، تماس صوتی و تصویری، پوشه و برگزیده.')),
    item('ask', 'پرسیدن سؤال', () => alert('نشانی پشتیبانی هنوز تعیین نشده است.')));
  veil.append(box); document.body.append(veil);
}
function drawer() {
  const dark = read('look', {}).dark;
  const box = sheet([['user|نمایهٔ من', profile], ['group|گروه تازه', () => newRoom('group')], ['channel|کانال تازه', () => newRoom('channel')],
    ['user|مخاطبان', contacts], ['call|تماس‌ها', callsPage], ['save|پیام‌های ذخیره‌شده', () => open(me.uid, 'پیام‌های ذخیره‌شده').catch(fail)],
    ['gear|تنظیمات', settings], ['moon|حالت شب', () => setLook({dark: !dark})]], 'drawer');
  box.prepend(meHeader()); box.children[box.children.length - 1].className += dark ? ' sw on' : ' sw';
  box.append(el('small', 'امن — نسخهٔ ۲٫۳', 'ver'));
}
function folderList() {
  peer = 'folders'; screen('پوشه‌ها', false, true);
  $('main').append(row('+ پوشهٔ تازه', 'ساختن', () => {
    const name = (prompt('نام پوشه:') || '').trim().slice(0, 20); if (!name) return;
    saveFolders([...folders(), {name, ids: []}]); folderList();
  }), ...folders().map((f, i) => row(f.name, f.ids.length + ' گفت‌وگو', () => sheet([
    ['انتخاب گفت‌وگوها', () => editFolder(i).catch(fail)],
    ['حذف پوشه', () => { saveFolders(folders().filter((_, j) => j !== i)); folder = 'all'; folderList(); }]]))));
}
async function editFolder(i) {
  const all = await myChats(), f = folders();
  peer = 'folders'; screen(f[i].name, false, true);
  $('main').append(...all.map(([id, n]) => row(n, f[i].ids.includes(id) ? '✅ در پوشه' : 'برای افزودن بزنید', () => {
    f[i].ids = f[i].ids.includes(id) ? f[i].ids.filter(x => x !== id) : [...f[i].ids, id];
    saveFolders(f); editFolder(i).catch(fail);
  })));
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
  $('calls').hidden = !!room || id === me.uid;
  $('voice').onclick = () => startCall(id, title, false);
  $('video').onclick = () => startCall(id, title, true);
  if (id !== me.uid) $('title').onclick = () => room ? members(id, title, room)
    : rename(id).then(async ok => ok && open(id, await nameOf(id))).catch(fail);
  let last = '', rev = null, busy = false, again = false, editing = null, day = '', loaded = false;
  const changed = () => db('rev/' + cid, 'PUT', Date.now());
  const hiddenKey = 'hidden:' + me.uid + ':' + cid;
  const hidden = () => read(hiddenKey, []);
  const actions = (k, m, box) => sheet([
    ['پاسخ', async () => { setReply({n: m.from === me.uid ? 'شما' : await nameOf(m.from), t: snippet(m)}); $('text').focus(); }],
    ['بازارسال', () => forward(m)],
    ...(m.text ? [['کپی متن', () => navigator.clipboard.writeText(m.text).catch(() => prompt('متن پیام:', m.text))]] : []),
    ...(m.text && m.from === me.uid ? [['ویرایش', () => { editing = k; $('text').value = m.text; $('text').focus(); }]] : []),
    ['حذف فقط برای من', () => { localStorage[hiddenKey] = JSON.stringify([...hidden(), k]); box.remove(); }],
    ...(m.from === me.uid ? [['حذف برای همه', async () => {
      if (!confirm('همین یک پیام برای همه حذف شود؟')) return;
      try { await db(`${path}/${k}`, 'DELETE'); await changed(); await draw(); } catch (e) { fail(e); }
    }]] : [])]);
  const draw = async () => {
    if (busy) { again = true; return; } busy = true;
    try {
      // an edit or delete bumps rev, and only then is the history loaded again
      const fetchNew = () => db(path, 'GET', undefined, last ? `&orderBy="$key"&startAt="${last}"` : '&orderBy="$key"&limitToLast=30');
      let [v, data] = await Promise.all([db('rev/' + cid), fetchNew()]);
      if ((v || 0) !== rev) {
        const reload = rev !== null; rev = v || 0;
        if (reload) { last = ''; if (peer === id) $('main').replaceChildren(); data = await fetchNew(); }
      }
      data = data || {};
      if (!last) day = '';
      for (const k of Object.keys(data).sort()) {
        if (k <= last) continue;
        if (hidden().includes(k)) { last = k; continue; }
        const m = data[k], mine = m.from === me.uid, box = el('div', '', 'm' + (mine ? ' me' : ''));
        if (room && room.type === 'group' && !mine) box.append(el('b', await nameOf(m.from)));
        if (m.fw) box.append(el('em', 'بازارسال از ' + m.fw));
        if (m.r) box.append(el('blockquote', m.r.n + ': ' + m.r.t));
        if (m.text) box.append(el('span', m.text));
        else if (m.img) { const i = el('img'); i.src = m.img; box.append(i); }
        else if (m.audio) { const a = el('audio'); a.controls = true; a.src = m.audio; box.append(a); }
        box.append(el('small', (m.e ? 'ویرایش‌شده ' : '') + new Date(m.t).toLocaleTimeString('fa-IR', {hour: '2-digit', minute: '2-digit'})));
        box.onclick = box.oncontextmenu = e => {
          if (e && e.target && e.target.tagName === 'AUDIO') return;
          if (e && e.preventDefault) e.preventDefault();
          if (!document.querySelector || !document.querySelector('.veil')) actions(k, m, box);
        };
        if (peer !== id) return;
        const d = new Date(m.t).toLocaleDateString('fa-IR', {month: 'long', day: 'numeric'});
        if (d !== day) { day = d; $('main').append(el('div', d, 'day')); }
        if (loaded && !mine && read('look', {}).sound !== false) beep();
        $('main').append(box); last = k;
        localStorage['seen:' + me.uid] = JSON.stringify({...read('seen:' + me.uid, {}), [id]: m.t}); $('main').scrollTop = 1e9;
      }
    } catch (e) { $('title').textContent = 'قطع اتصال'; }
    finally { loaded = true; busy = false; if (again && peer === id) { again = false; draw(); } }
  };
  const put = async content => {
    try {
      await db(path, 'POST', {from: me.uid, t: Date.now(), ...(replyTo && {r: replyTo}), ...content});
      setReply(null);
      if (!room) await db(`chats/${id}/${me.uid}`, 'PUT', true);
      await draw(); return true;
    } catch (e) { fail(e); }
  };
  $('send').onclick = async () => {
    const text = $('text').value.trim(); if (!text) return;
    $('send').disabled = true;
    if (editing) {
      try { await db(`${path}/${editing}`, 'PATCH', {text, e: true}); await changed(); editing = null; $('text').value = ''; await draw(); } catch (e) { fail(e); }
    } else {
      $('text').value = ''; $('text').oninput();
      const pending = el('div', text + ' ⏳', 'm me'); $('main').append(pending); $('main').scrollTop = 1e9;
      const ok = await put({text});
      pending.remove();
      if (!ok) $('text').value = text;
    }
    $('send').disabled = false;
  };
  $('text').onkeydown = e => { if (e.key === 'Enter' && (!read('look', {}).ctrl || e.ctrlKey)) $('send').onclick(); };
  $('find').onclick = () => {
    const q = prompt('جست‌وجو در این گفت‌وگو (خالی = همه):'); if (q === null) return;
    for (const b of $('main').children) b.style.display = !q || b.textContent.includes(q) ? '' : 'none';
  };
  const sync = () => { const has = !!$('text').value.trim(); $('send').hidden = !has; $('mic').hidden = has; };
  $('text').oninput = $('text').onfocus = sync; sync();
  $('photo').onclick = () => sheet([['cam|عکس', () => $('file').click()], ['pin|موقعیت مکانی', () => {
    if (!navigator.geolocation) return alert('موقعیت در دسترس نیست');
    navigator.geolocation.getCurrentPosition(p => put({text: `📍 https://maps.google.com/?q=${p.coords.latitude},${p.coords.longitude}`}),
      () => alert('اجازهٔ موقعیت داده نشد'));
  }]]);
  $('emo').onclick = () => sheet([...'😀😂😍🥰😊😉😎🤔😢😭😡👍👎👏🙏💪❤️🔥🎉🌹✅❌'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)]
    .map(([e]) => [e, () => { $('text').value += e; sync(); }]), 'sheet grid');
  $('more').onclick = () => sheet([
    ...(id === me.uid ? [] : [[room ? 'group|اعضا' : 'edit|تغییر نام مخاطب', () => $('title').onclick()]]),
    ...(room ? [] : [['video|تماس تصویری', () => $('video').onclick()]]),
    ['find|جست‌وجو', () => $('find').onclick()], ['gear|پس‌زمینه و رنگ', settings]]);
  $('file').onchange = async () => {
    const f = $('file').files[0]; $('file').value = ''; if (!f) return;
    try { await put({img: await shrink(f)}); } catch (e) { fail(Error('عکس خوانده نشد')); }
  };
  $('mic').onclick = () => rec ? rec.stop() : record(put);
  await draw();
  if (peer !== id) return;
  timer = setInterval(() => document.hidden || draw(), 20000); // fallback if the stream drops
  if (typeof EventSource !== 'undefined') {
    // the server pushes an event as soon as the newest message changes
    live = new EventSource(`${DB_URL}/${path}.json?auth=${me.token}&orderBy="$key"&limitToLast=1`);
    live.addEventListener('put', draw);
    live.addEventListener('patch', draw);
  }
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
      clearTimeout(limit); stream.getTracks().forEach(t => t.stop()); rec = null; $('mic').className = '';
      if (r.cancel || peer !== chat) return;
      const f = new FileReader();
      f.onload = () => f.result.length < 390000 ? put({audio: f.result}) : alert('صدا بیش از حد طولانی است');
      f.readAsDataURL(new Blob(parts, {type}));
    };
    r.start(); rec = r; $('mic').className = 'rec';
    if (peer !== chat) stopRec();
  } catch (e) { alert('میکروفون در دسترس نیست. اجازه بدهید و دوباره 🎤 را بزنید.'); }
}

$('send').textContent = '➤';
$('back').onclick = list;
$('out').onclick = () => { localStorage.removeItem('me'); login(); };
window.goBack = () => peer ? (list(), true) : false;
look();
$('nav').replaceChildren(...[['chat|گفت‌وگوها', list], ['user|مخاطبان', contacts], ['gear|تنظیمات', settings], ['user|نمایه', profile]]
  .map(([t, fn]) => iconButton(t, fn)));
if (localStorage.me) { me = JSON.parse(localStorage.me); list(); }
else login();

// ---- calls: WebRTC media goes device to device, the database only carries the invitation ----
// shortcut: STUN only; add a TURN server if calls fail to connect on mobile data or VPN
let call = null;
async function setupCall(c, video) {
  c.stream = await navigator.mediaDevices.getUserMedia({audio: true, video});
  if (call !== c) return c.stream.getTracks().forEach(t => t.stop());
  c.pc = new RTCPeerConnection({iceServers: [{urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}]});
  c.stream.getTracks().forEach(t => c.pc.addTrack(t, c.stream));
  c.local.srcObject = c.stream; if (video) c.local.className = 'mine';
  c.pc.ontrack = e => { c.remote.srcObject = e.streams[0]; if (video) c.remote.className = 'full'; };
  c.pc.onconnectionstatechange = () => {
    if (c.pc.connectionState === 'connected') c.status.textContent = 'متصل';
    if (c.pc.connectionState === 'failed') { alert('اتصال تماس برقرار نشد (شبکه یا VPN)'); endCall(); }
  };
}
// wait until the network addresses are collected, so one message is enough
async function localSdp(pc, desc) {
  await pc.setLocalDescription(desc);
  await new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && done();
    setTimeout(done, 3000);
  });
  return JSON.stringify(pc.localDescription);
}
function callScreen(c, name, status, video) {
  c.box = el('div', '', 'call'); c.status = el('small', status);
  c.remote = el('video', '', 'off'); c.local = el('video', '', 'off'); c.bar = el('div', '', 'bar');
  for (const v of [c.remote, c.local]) { v.autoplay = true; v.playsInline = true; }
  c.local.muted = true;
  const toggle = (b, kind) => { for (const t of c.stream ? c.stream.getTracks() : []) if (t.kind === kind) { t.enabled = !t.enabled; b.className = b.className.replace(' on', '') + (t.enabled ? '' : ' on'); } };
  const mute = iconButton('mic|بی‌صدا', () => toggle(mute, 'audio')), end = iconButton('end|پایان', () => endCall());
  end.className += ' end'; c.bar.append(mute);
  if (video) { const cam = iconButton('video|دوربین', () => toggle(cam, 'video')); c.bar.append(cam); }
  c.bar.append(end);
  c.box.append(c.remote, c.local, el('span', [...name][0], 'av'), el('b', name), c.status, c.bar); document.body.append(c.box);
}
async function endCall(keepRemote) {
  const c = call; if (!c) return;
  call = null; clearInterval(c.poll);
  if (c.stream) c.stream.getTracks().forEach(t => t.stop());
  if (c.pc) c.pc.close();
  c.box.remove();
  if (!keepRemote) try { await db('calls/' + c.callee, 'DELETE'); } catch (e) {}
}
async function readCall(callee) {
  try { return await db('calls/' + callee); }
  catch (e) { if (e.message.includes('401')) return null; throw e; } // 401 = entry removed
}
function watch(c) {
  let ticks = 0;
  c.poll = setInterval(async () => {
    try {
      const d = await readCall(c.callee);
      if (call !== c) return;
      if (!d || d.id !== c.id) return endCall(true);
      if (c.caller) {
        if (d.answer && !c.answered) { c.answered = true; c.status.textContent = 'در حال اتصال…'; await c.pc.setRemoteDescription(JSON.parse(d.answer)); }
        if (!c.answered && ++ticks > 30) return endCall();
        if (++c.beat % 10 === 0) await db('calls/' + c.callee, 'PATCH', {t: {'.sv': 'timestamp'}});
      }
    } catch (e) {}
  }, 1500);
}
async function startCall(peerId, name, video) {
  if (call) return;
  logCall({n: name, video, out: true});
  const c = call = {caller: true, callee: peerId, id: String(Date.now()), beat: 0};
  callScreen(c, name, video ? 'در حال تماس تصویری…' : 'در حال تماس…', video);
  try {
    await setupCall(c, video); if (call !== c) return;
    const offer = await localSdp(c.pc, await c.pc.createOffer()); if (call !== c) return;
    try { await db('calls/' + peerId, 'PUT', {from: me.uid, id: c.id, video, offer, t: {'.sv': 'timestamp'}}); }
    catch (e) { c.invite = false; endCall(true); return alert('تماس برقرار نشد؛ شاید مخاطب مشغول است'); }
    if (call !== c) return db('calls/' + peerId, 'DELETE');
    watch(c);
  } catch (e) { endCall(true); alert('دوربین یا میکروفون در دسترس نیست. اجازه بدهید و دوباره تماس بگیرید.'); }
}
async function checkCall() {
  if (!me || call) return;
  try {
    const d = await db('calls/' + me.uid);
    if (!d || call || Date.now() - d.t > 60000) return;
    const c = call = {callee: me.uid, id: d.id};
    const caller = await nameOf(d.from);
    logCall({n: caller, video: d.video});
    callScreen(c, caller, d.video ? 'تماس تصویری ورودی' : 'تماس صوتی ورودی', d.video);
    const answer = iconButton('call|پاسخ', async () => {
      answer.remove();
      try {
        await setupCall(c, d.video); if (call !== c) return;
        await c.pc.setRemoteDescription(JSON.parse(d.offer));
        const sdp = await localSdp(c.pc, await c.pc.createAnswer());
        if (call === c) await db(`calls/${me.uid}/answer`, 'PUT', sdp);
      } catch (e) { endCall(); alert('پاسخ دادن ممکن نشد. دسترسی میکروفون و دوربین را بررسی کنید.'); }
    });
    answer.className += ' ok'; c.bar.append(answer); watch(c);
  } catch (e) {}
}
// incoming calls arrive on a stream; it is reopened once a minute because tokens expire
let ring = null;
async function listenCalls() {
  if (ring) { ring.close(); ring = null; }
  if (!me) return;
  await checkCall();
  if (typeof EventSource === 'undefined' || !me) return;
  ring = new EventSource(`${DB_URL}/calls/${me.uid}.json?auth=${me.token}`);
  ring.addEventListener('put', checkCall);
  ring.addEventListener('patch', checkCall);
}
setInterval(listenCalls, 60000);
listenCalls();

function beep() {
  try {
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain();
    g.gain.value = 0.08; o.frequency.value = 880; o.connect(g); g.connect(a.destination);
    o.start(); o.stop(a.currentTime + 0.15); o.onended = () => a.close();
  } catch (e) {}
}
const callLog = () => read('calls:' + me.uid, []);
const logCall = c => localStorage['calls:' + me.uid] = JSON.stringify([{...c, t: Date.now()}, ...callLog()].slice(0, 50));
function callsPage() {
  peer = null; screen('تماس‌ها');
  $('main').append(...callLog().map(c => row(c.n, (c.out ? '↗ خروجی ' : '↙ ورودی ') + (c.video ? 'تصویری' : 'صوتی'), () => {}, clock(c.t))));
}
async function deviceTest() {
  peer = 'test'; screen('میکروفون و دوربین', false, true);
  const v = el('video', '', 'preview'); v.autoplay = v.muted = v.playsInline = true; $('main').append(v);
  const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: true});
  if (peer !== 'test') return stream.getTracks().forEach(t => t.stop());
  testStream = v.srcObject = stream;
}
$('menu').onclick = drawer;
