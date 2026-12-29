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
const CACHED = /^(names|rooms|aliases|chats|profiles|photos|members)\//;
function keep(key, value) { try { localStorage[key] = JSON.stringify(value ?? null); } catch (e) {} }
async function db(path, method = 'GET', body, query = '') {
  const key = 'c:' + me.uid + ':' + path;
  if (method !== 'GET') {
    const out = await remote(path, method, body, query);
    delete localStorage[key]; delete localStorage[key.slice(0, key.lastIndexOf('/'))];
    return out;
  }
  if (query || !CACHED.test(path)) return remote(path, method, body, query);
  const fresh = () => remote(path).then(v => { keep(key, v); return v; });
  if (localStorage[key] === undefined) return fresh();
  fresh().catch(() => {});
  return JSON.parse(localStorage[key]);
}
async function remote(path, method = 'GET', body, query = '', retry = true) {
  const r = await fetch(`${DB_URL}/${path}.json?auth=${me.token}${query}`, {method, body: body === undefined ? undefined : JSON.stringify(body)});
  if (r.status === 401 && retry) { await refresh(); return remote(path, method, body, query, false); }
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
  $('menu').hidden = !(me && title === 'امن' && !wide());
  Array.from($('nav').children || []).forEach((b, i) => b.className = b.className.replace(' on', '') + (i === ['امن', 'مخاطبان', 'تنظیمات', 'نمایهٔ من'].indexOf(title) ? ' on' : '')); $('back').onclick = list; $('find').hidden = !chat; $('more').hidden = !chat;
  $('side').hidden = !me || !wide();
  if (!me) { clearInterval(sideTimer); $('side').replaceChildren(); }
  if (live) { live.close(); live = null; }
  clearInterval(timer); $('main').replaceChildren(); $('title').textContent = title;
  stopRec(); $('foot').hidden = !chat; $('back').hidden = !back; $('out').hidden = true; $('nav').hidden = !me || chat || back; $('title').onclick = null; $('calls').hidden = true; setReply(null);
  $('main').className = chat ? 'chat' : '';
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
  av.style.background = `hsl(${[...name].reduce((n, c) => n + c.codePointAt(0), 0) * 37 % 360} 88% 60%)`;
  t.append(el('b', name), el('small', sub, {'عکس': 'ic i-cam', 'پیام صوتی': 'ic i-mic', 'فایل': 'ic i-folder'}[sub])); r.append(av, t); if (time) r.append(el('i', time)); r.onclick = fn; return r;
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
  let items = read('items:' + me.uid, []), round = 0;
  const last = read('prev:' + me.uid, {});
  const favs = () => read('fav:' + me.uid, []);
  const unread = id => unreadCount(id) > 0;
  const test = key => ([id, , , kind, own]) => key === 'all' || key === kind || (key === 'admin' && own) ||
    (key === 'unread' && unread(id)) || (key === 'fav' && favs().includes(id)) || (folders()[key]?.ids.includes(id));
  const show = () => {
    const tabs = [['all', 'chat', 'همه'], ['private', 'user', 'خصوصی'], ['channel', 'channel', 'کانال'], ['group', 'group', 'گروه'],
      ['admin', 'crown', 'مدیر'], ['unread', 'chat', 'نخوانده'], ['fav', 'star', 'برگزیده'], ...folders().map((f, i) => [String(i), 'folder', f.name])];
    rail.replaceChildren(iconButton('menu|منو', drawer), ...tabs.map(([key, icon, label]) => {
      const b = iconButton(icon + '|' + label, () => { folder = key; show(); });
      if (folder === key) b.className += ' on';
      const n = items.filter(i => unread(i[0]) && test(key)(i)).length;
      if (n && look_().counts !== false) b.append(el('s', String(n)));
      return b;
    }).filter((b, i) => !(look_().hide || []).includes(tabs[i][0])), iconButton('save|ذخیره', () => open(me.uid, 'پیام‌های ذخیره‌شده').catch(fail)));
    rows.replaceChildren(...items.filter(i => !blocked().includes(i[0]) && i[1].includes(search.value.trim()) && test(folder)(i))
      .sort((a, b) => (last[b[0]]?.t || 0) - (last[a[0]]?.t || 0))
      .map(([id, n, sub]) => {
        const r = row(n, last[id] ? snippet(last[id]) : sub, () => open(id, n).catch(fail), last[id] ? clock(last[id].t) : '');
        
        if (!isRoom(id)) profileOf(id).then(p => paint(r.children[0], p.photo));
        if (isRoom(id)) r.children[1].children[0].className = 'ic ' + (sub === 'کانال' ? 'i-channel' : 'i-group');
        const count = unreadCount(id);
        if (count && look_().badge !== false) r.append(el('s', String(count), 'count'));
        const go = r.onclick;
        if (two && peer === id) r.className = 'row sel';
        r.onclick = () => { for (const x of rows.children) x.className = 'row'; r.className = 'row sel'; go(); };
        r.oncontextmenu = e => {
          e.preventDefault();
          const has = favs().includes(id);
          sheet([[has ? 'حذف از برگزیده‌ها' : 'افزودن به برگزیده‌ها',
            () => { localStorage['fav:' + me.uid] = JSON.stringify(has ? favs().filter(x => x !== id) : [...favs(), id]); show(); }]]);
        };
        return r;
      }));
  };
  search.oninput = show; redraw = show; show();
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
      keep('items:' + me.uid, items);
      keep('prev:' + me.uid, Object.fromEntries(Object.entries(last).filter(e => e[1]).map(([k, m]) => [k, {t: m.t, from: m.from, text: m.text, img: !!m.img, audio: !!m.audio, file: !!m.file}])));
    } catch (e) { rows.textContent = 'اتصال برقرار نشد: ' + e.message; }
  };
  await draw();
  if (two) sideTimer = setInterval(() => document.hidden || !me || draw(), look_().eco ? 90000 : 30000);
  else if (!peer) timer = setInterval(() => document.hidden || draw(), look_().eco ? 90000 : 30000);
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
  const dark = l.auto && typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)').matches : l.dark;
  document.body.className = (dark ? 'dark ' : '') + (l.still ? 'still ' : '') + (l.big === false ? '' : 'big ') + 't' + (l.theme ?? 4);
  document.body.style.fontSize = (l.size || 16) + 'px';
  document.body.style.fontFamily = l.family || '';
  if (l.file && typeof deviceFontReady !== 'undefined') deviceFont(l.file);
  if (document.body.style.setProperty) document.body.style.setProperty('--k', (l.size || 16) / 16);
  const [, accent, bubble, g1, g2, g3] = SKINS[l.skin || 0];
  if (document.body.style.setProperty) for (const [k, v] of Object.entries({'--c': accent, '--l': bubble, '--g1': g1, '--g2': g2, '--g3': g3})) document.body.style.setProperty(k, v);
  if (l.wall) document.body.className += ' custom';
  document.body.className += ' w' + (l.w || 0);
  document.body.style.backgroundImage = l.wall ? `url(${l.wall})` : '';
  if (localStorage.fontfile && typeof FontFace !== 'undefined') new FontFace('userfont', `url(${localStorage.fontfile})`).load().then(f => document.fonts.add(f)).catch(() => {});
}
const setLook = change => { localStorage.look = JSON.stringify({...read('look', {}), ...change}); look(); paintPattern(); };

async function old_contacts() {
  peer = null; screen('مخاطبان');
  $('main').append(row('افزودن مخاطب', 'با شماره موبایل', newChat));
  try {
    const all = (await myChats()).filter(c => !isRoom(c[0]));
    $('main').append(...all.map(([id, n]) => row(n, 'گفت‌وگو', () => open(id, n).catch(fail))));
  } catch (e) { fail(e); }
}
async function old_profile() {
  peer = null; screen('نمایهٔ من');
  try {
    const n = await db('names/' + me.uid) || 'بدون نام';
    $('main').append(row(n, 'برای ویرایش نام بزنید', () => myName().then(profile).catch(fail)));
  } catch (e) { fail(e); }
}
const clock = t => new Date(t).toLocaleTimeString('fa-IR', {hour: '2-digit', minute: '2-digit'});
const snippet = m => (m.text || (m.img ? 'عکس' : m.audio ? 'پیام صوتی' : m.file ? 'فایل' : '')).slice(0, 40);
let replyTo = null;
function setReply(r) {
  replyTo = r; $('reply').hidden = !r;
  $('reply').textContent = r ? '↩ ' + r.n + ': ' + r.t + '  ✕' : '';
  $('reply').onclick = () => setReply(null);
}
async function forward(m) {
  const {from, t, r, e, ...content} = m;
  chooseChats({...content, fw: content.fw || (from === me.uid ? 'شما' : await nameOf(from))});
}
async function chooseChats(content) {
  try {
    const chats = (await Promise.all((await myChats()).map(async ([id, n]) => {
      if (!isRoom(id)) return [id, id === me.uid ? 'پیام‌های ذخیره‌شده' : n, 'شخص'];
      const room = await db('rooms/' + id);
      return room.type === 'channel' && room.owner !== me.uid ? null : [id, n, room.type === 'channel' ? 'کانال' : 'گروه'];
    }))).filter(Boolean);
    const picked = new Set(), veil = el('div', '', 'veil mid'), box = el('div', '', 'dialog'), rows = el('div'), search = el('input', '', 'search');
    search.placeholder = 'جست‌وجو';
    const send = button('ارسال', async () => {
      if (!picked.size) return alert('دست‌کم یک گیرنده انتخاب کنید');
      send.disabled = true;
      try {
        for (const id of picked) {
          await db('messages/' + (isRoom(id) ? id : chatId(me.uid, id)), 'POST', {...content, from: me.uid, t: Date.now()});
          if (!isRoom(id)) await db(`chats/${id}/${me.uid}`, 'PUT', true);
          picked.delete(id);
        }
        veil.remove(); alert('ارسال شد');
      } catch (x) { send.disabled = false; fail(x); }
    });
    const show = () => {
      send.textContent = picked.size ? `ارسال (${picked.size})` : 'ارسال';
      rows.replaceChildren(...chats.filter(c => c[1].includes(search.value.trim())).map(([id, n, kind]) =>
        row(n, kind, () => { picked.has(id) ? picked.delete(id) : picked.add(id); show(); }, picked.has(id) ? '✓' : '○')));
    };
    search.oninput = show; show();
    veil.onclick = e => e && e.target === veil && veil.remove();
    send.className = 'primary';
    box.append(el('h4', 'ارسال به…'), search, rows, send, button('لغو', () => veil.remove()));
    veil.append(box); document.body.append(veil);
  } catch (x) { fail(x); }
}
function fontMenu(again) {
  const use = (family, familyName, file) => { setLook({family, familyName, file: file || ''}); again(); };
  pickList('فونت', [['پیش‌فرض گوشی', () => use('', '')], ...FONTS.map(([f, n]) => [n, () => use(f, n), f]),
    ['همهٔ فونت‌های دستگاه…', () => deviceFonts(use)],
    ['انتخاب فایل فونت…', () => {
      const input = el('input'); input.type = 'file'; input.accept = '.ttf,.otf,.woff,.woff2';
      input.onchange = async () => {
        try { localStorage.fontfile = await asDataUrl(input.files[0]); delete loadedFonts.userfont; use('userfont', input.files[0].name); } catch (e) { alert('فایل فونت بیش از حد بزرگ است'); }
      };
      input.click();
    }]]);
}
const myPhone = () => {
  try { const d = atob(me.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')).match(/"email":"(\d+)@/); return d ? '+' + d[1] : ''; } catch (e) { return ''; }
};
function meHeader() {
  const box = el('div', '', 'me-head'), av = el('span', '؟', 'av'), name = el('b', '…');
  box.append(av, name, el('small', myPhone()));
  db('names/' + me.uid).then(async n => { name.textContent = n || 'بدون نام'; av.textContent = [...(n || '؟')][0]; paint(av, (await profileOf(me.uid)).photo); }).catch(() => {});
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
function desktopSettings() {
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
    item('battery', 'باتری و انیمیشن‌ها', () => { batteryPage(); }),
    item('lang', 'زبان', langPage, 'فارسی'),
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
  box.append(el('small', 'امن — نسخهٔ ۳٫۷', 'ver'));
}
async function editFolder(i) {
  const all = await myChats(), f = folders();
  peer = 'folders'; screen(f[i].name, false, true);
  $('main').append(...all.map(([id, n]) => row(n, f[i].ids.includes(id) ? '✓ در پوشه' : 'برای افزودن بزنید', () => {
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
let openSeq = 0;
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
  let last = '', rev = null, busy = false, again = false, editing = null, day = '', loaded = false, all = {};
  const seq = ++openSeq;
  const ck = 'm:' + me.uid + ':' + cid;
  let stored = read(ck, null);
  const bottom = () => { if (peer === id && seq === openSeq) $('main').scrollTop = 1e9; };
  const changed = () => db('rev/' + cid, 'PUT', Date.now());
  const hiddenKey = 'hidden:' + me.uid + ':' + cid;
  const hidden = () => read(hiddenKey, []);
  const actions = (k, m, box) => sheet([
    ['پاسخ', async () => { setReply({n: m.from === me.uid ? 'شما' : await nameOf(m.from), t: snippet(m)}); $('text').focus(); }],
    ['بازارسال', () => forward(m)],
    ...(m.img ? [['نمایش کامل عکس', () => {
      const v = el('div', '', 'viewer'), i = el('img'); i.src = m.img; v.append(i); v.onclick = () => v.remove(); document.body.append(v);
    }]] : []),
    ...(m.text ? [['کپی متن', () => navigator.clipboard.writeText(m.text).catch(() => prompt('متن پیام:', m.text))]] : []),
    ...(m.text && m.from === me.uid ? [['ویرایش', () => { editing = k; $('text').value = m.text; $('text').focus(); }]] : []),
    ['حذف فقط برای من', () => { localStorage[hiddenKey] = JSON.stringify([...hidden(), k]); box.remove(); }],
    ...(m.from === me.uid ? [['حذف برای همه', async () => {
      if (!confirm('همین یک پیام برای همه حذف شود؟')) return;
      try { await db(`${path}/${k}`, 'DELETE'); delete all[k]; box.remove(); keep(ck, {rev: null, data: all}); await changed(); await draw(); } catch (e) { fail(e); }
    }]] : [])]);
  const draw = async () => {
    if (busy) { again = true; return; } busy = true;
    try {
      // an edit or delete bumps rev, and only then is the history loaded again
      const fetchNew = () => db(path, 'GET', undefined, last ? `&orderBy="$key"&startAt="${last}"` : '&orderBy="$key"&limitToLast=30');
      const fromStore = stored; stored = null;
      if (fromStore) { again = true; rev = fromStore.rev; }
      let [v, data] = fromStore ? [fromStore.rev, fromStore.data] : await Promise.all([db('rev/' + cid), fetchNew()]);
      if ((v || 0) !== rev) {
        const reload = rev !== null; rev = v || 0;
        if (reload) { last = ''; all = {}; if (peer === id) $('main').replaceChildren(); data = await fetchNew(); }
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
        if (m.text) box.append(el('span', m.text, /^(\p{Extended_Pictographic}|\uFE0F){1,6}$/u.test(m.text) ? 'emo' : ''));
        else if (m.img) { const i = el('img'); i.onload = bottom; i.src = m.img; box.append(i); }
        else if (m.file) {
          const f = iconButton('folder|' + m.file.name, () => {}); f.className += ' file';
          f.onclick = e => { if (e) e.stopPropagation(); saveFile(m.file); };
          box.append(f);
        }
        else if (m.audio) { const a = el('audio'); a.controls = true; a.src = m.audio; box.append(a); }
        box.append(el('small', (m.e ? 'ویرایش‌شده ' : '') + new Date(m.t).toLocaleTimeString('fa-IR', {hour: '2-digit', minute: '2-digit'}) + (mine ? ' ✓' : '')));
        box.onclick = box.oncontextmenu = e => {
          if (e && e.target && e.target.tagName === 'AUDIO') return;
          if (e && e.preventDefault) e.preventDefault();
          if (!document.querySelector || !document.querySelector('.veil')) actions(k, m, box);
        };
        if (peer !== id || seq !== openSeq) return;
        const d = new Date(m.t).toLocaleDateString('fa-IR', {month: 'long', day: 'numeric'});
        if (d !== day) { day = d; $('main').append(el('div', d, 'day')); }
        if (loaded && !mine) notify(room, title, m);
        if (!mine && blocked().includes(m.from)) { last = k; continue; }
        $('main').append(box); last = k;
        $('main').scrollTop = 1e9;
      }
      if (typeof setTimeout !== 'undefined') { setTimeout(bottom, 100); if (!loaded) setTimeout(bottom, 600); }
      if (peer === id && !document.hidden) markRead(id, last);
      all = {...all, ...data};
      const recent = {rev, data: Object.fromEntries(Object.keys(all).sort().slice(-30).map(k => [k, all[k]]))};
      try { localStorage[ck] = JSON.stringify(recent); }
      catch (e) { for (const k of Object.keys(localStorage)) if (k.startsWith('m:')) delete localStorage[k]; keep(ck, recent); }
    } catch (e) { $('title').textContent = 'قطع اتصال'; }
    finally { loaded = !again; busy = false; if (again && peer === id) { again = false; draw(); } }
  };
  const put = async content => {
    try {
      await db(path, 'POST', {from: me.uid, t: Date.now(), ...(replyTo && {r: replyTo}), ...content});
      if (!room) notifyPush(id, 'msg');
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
  $('photo').onclick = () => sheet([['cam|عکس', () => $('file').click()], ['folder|فایل', () => pickFile(put)], ['pin|موقعیت مکانی', () => {
    if (!navigator.geolocation) return alert('موقعیت در دسترس نیست');
    navigator.geolocation.getCurrentPosition(p => put({text: `موقعیت مکانی: https://maps.google.com/?q=${p.coords.latitude},${p.coords.longitude}`}),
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
    const stream = await navigator.mediaDevices.getUserMedia(media(false));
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
  } catch (e) { alert('میکروفون در دسترس نیست. اجازه بدهید و دوباره دکمهٔ میکروفون را بزنید.'); }
}

$('send').textContent = '';
$('back').onclick = list;
$('out').onclick = () => {
  for (const k of Object.keys(localStorage)) if (/^(c|m|items|prev):/.test(k)) delete localStorage[k];
  localStorage.removeItem('me'); login();
};
window.goBack = () => peer ? (list(), true) : false;

// ---- calls: WebRTC media goes device to device, the database only carries the invitation ----
// shortcut: STUN only; add a TURN server if calls fail to connect on mobile data or VPN
let call = null;
async function setupCall(c, video) {
  c.stream = await navigator.mediaDevices.getUserMedia(media(video));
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
  stopRing();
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
        if (d.answer && !c.answered) { c.answered = true; stopRing(); c.status.textContent = 'در حال اتصال…'; await c.pc.setRemoteDescription(JSON.parse(d.answer)); }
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
  startRing(false);
  try {
    await setupCall(c, video); if (call !== c) return;
    const offer = await localSdp(c.pc, await c.pc.createOffer()); if (call !== c) return;
    try { await db('calls/' + peerId, 'PUT', {from: me.uid, id: c.id, video, offer, t: {'.sv': 'timestamp'}}); }
    catch (e) { c.invite = false; endCall(true); return alert('تماس برقرار نشد؛ شاید مخاطب مشغول است'); }
    if (call !== c) return db('calls/' + peerId, 'DELETE');
    notifyPush(peerId, 'call');
    watch(c);
  } catch (e) { endCall(true); alert('دوربین یا میکروفون در دسترس نیست. اجازه بدهید و دوباره تماس بگیرید.'); }
}
async function checkCall() {
  if (!me || call) return;
  try {
    const d = await db('calls/' + me.uid);
    if (!d || call || Date.now() - d.t > 60000) return;
    if (await refused(d.from)) return db('calls/' + me.uid, 'DELETE');
    const c = call = {callee: me.uid, id: d.id};
    const caller = await nameOf(d.from);
    logCall({n: caller, video: d.video});
    callScreen(c, caller, d.video ? 'تماس تصویری ورودی' : 'تماس صوتی ورودی', d.video);
    startRing(true);
    if (native()) window.Android.notify(caller, d.video ? 'تماس تصویری ورودی' : 'تماس صوتی ورودی');
    const answer = iconButton('call|پاسخ', async () => {
      answer.remove();
      try {
        stopRing();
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
$('menu').onclick = drawer;

// ---- settings sub-pages ----
const look_ = () => read('look', {});
let dlgEl = null;
// options from the requested layout that do not work yet
const LATER = {
  'مشخصات': 'نام کاربری|افزودن حساب کاربری',
  'اعلان‌ها و صداها': 'چشمک زدن آیکن در نوار وظیفه|مخاطب به امن پیوست|پیام‌های سنجاق شده|گفتگوهای بی‌صدا در شمارنده|گفتگوهای بی‌صدا در شمارندهٔ پوشه|اعلان‌های ویندوز|محل قرارگیری در صفحه|تعداد اعلان‌ها',
  'حریم خصوصی و امنیت': 'تأیید دو مرحله‌ای|نشست‌های فعال|آخرین بازدید و آنلاین بودن|گروه‌ها و کانال‌ها|پیشنهاد مخاطبین پرتکرار',
  'تنظیمات گفتگو': 'انتخاب پس‌زمینه از فایل|جایگزینی خودکار ایموجی|پیشنهاد ایموجی|پیشنهاد استیکر|استیکرهای متحرک|مدیریت بسته‌های استیکر',
  'پیشرفته': 'مسیر دانلود|دانلودها|دانلود خودکار در گفتگوهای خصوصی|دانلود خودکار در گروه‌ها|دانلود خودکار در کانال‌ها|نوار عنوان پنجره|آیکن در نوار ساعت|آیکن تک رنگ|اجرا هنگام شروع سیستم|منوی Send to|شتاب سخت‌افزاری ویدیو|بک‌اند گرافیک|به‌روزرسانی خودکار|بررسی به‌روزرسانی|تنظیمات آزمایشی',
  'بلندگوها و دوربین': 'دستگاه خروجی|دستگاه‌های یکسان برای تماس‌ها|تنظیمات صدای سیستم',
  'مصرف انرژی': 'استیکرهای متحرک|ایموجی‌های متحرک|انیمیشن در گفتگوها|انیمیشن در تماس‌ها|ذخیرهٔ انرژی هنگام کم بودن باتری'
};
function dlg(title, ...parts) {
  if (dlgEl) dlgEl.remove();
  const veil = dlgEl = el('div', '', 'veil mid'), box = el('div', '', 'dialog'), head = el('div', '', 'dhead');
  const close = () => { stopTest(); veil.remove(); };
  head.append(button('→', () => { close(); settings(); }), el('b', title), button('✕', close));
  const later = (LATER[title] || '').split('|').filter(Boolean);
  if (later.length) parts.push(sec('به‌زودی تکمیل می‌شود'), ...later.map(t => item('gear', t, () => alert('این گزینه به‌زودی تکمیل می‌شود.'), 'به‌زودی')));
  box.append(head, ...parts.filter(Boolean)); veil.append(box); document.body.append(veil);
}
const sec = t => el('h4', t);
function tog(icon, label, key, def, again) {
  const on = look_()[key] ?? def;
  const b = item(icon, label, () => { setLook({[key]: !on}); again(); });
  b.className += on ? ' sw on' : ' sw'; return b;
}
function radio(label, key, value, again) {
  const on = (look_()[key] ?? 0) === value;
  return button((on ? '◉ ' : '○ ') + label, () => { setLook({[key]: value}); again(); });
}
function picker(accept, done) {
  const f = el('input'); f.type = 'file'; f.accept = accept;
  f.onchange = () => f.files[0] && done(f.files[0]).catch(() => alert('عکس ذخیره نشد. قوانین Firebase را بررسی کنید.')); f.click();
}
async function small(file, size, q) {
  const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
  const k = Math.min(1, size / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
const profiles = {};
const profileOf = async u => profiles[u] || (profiles[u] = await db('profiles/' + u).catch(() => null) || {});
const paint = (av, url) => { if (url) { av.style.backgroundImage = `url(${url})`; av.style.backgroundSize = 'cover'; av.textContent = ''; } };

async function accountPage() {
  const p = await profileOf(me.uid), name = await db('names/' + me.uid) || '';
  const head = el('div', '', 'hero'), av = el('span', [...(name || '؟')][0], 'av'); paint(av, p.photo);
  const save = async (k, v) => { await db(`profiles/${me.uid}/${k}`, 'PUT', v); delete profiles[me.uid]; await accountPage(); };
  head.append(av, item('cam', 'تغییر عکس نمایه', () => picker('image/*', async f => save('photo', await small(f, 160, 0.7)))), el('b', name));
  dlg('مشخصات', head,
    item('edit', 'بیوگرافی', () => { const v = prompt('بیوگرافی:', p.bio || ''); if (v !== null) save('bio', v.slice(0, 70)).catch(fail); }, p.bio || 'افزودن'),
    item('user', 'نام', () => myName().then(accountPage).catch(fail), name),
    item('call', 'شماره تلفن', () => {}, myPhone()),
    item('end', 'خروج از حساب', () => confirm('خارج می‌شوید؟') && $('out').onclick()));
}
function notify(room, name, m) {
  const l = look_(), kind = !room ? 'nPriv' : room.type === 'channel' ? 'nChan' : 'nGroup';
  if (l[kind] === false) return;
  if (l.sound !== false) beep();
  if (native()) return window.Android.notify(l.nName === false ? 'امن' : name, l.nText === false ? 'پیام تازه' : snippet(m));
  if (l.desk !== false && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted')
    new Notification(l.nName === false ? 'امن' : name, {body: l.nText === false ? 'پیام تازه' : snippet(m)});
}
function soundPage() {
  const again = soundPage;
  dlg('اعلان‌ها و صداها', item('bell', 'وضعیت اعلان فشاری', pushInfo), sec('تنظیمات سراسری'),
    typeof Notification !== 'undefined' && item('bell', 'اعلان دسکتاپ (گفت‌وگوی باز)', () => Notification.requestPermission().then(r => {
      setLook({desk: r === 'granted' && !look_().desk}); again(); }), look_().desk ? 'روشن' : 'خاموش'),
    tog('speaker', 'اجازهٔ صدا', 'sound', true, again), tog('user', 'نمایش نام در اعلان', 'nName', true, again), tog('chat', 'نمایش متن در اعلان', 'nText', true, again),
    sec('اعلان‌های گفت‌وگوها'), tog('user', 'گفت‌وگوهای خصوصی', 'nPriv', true, again), tog('group', 'گروه‌ها', 'nGroup', true, again), tog('channel', 'کانال‌ها', 'nChan', true, again),
    sec('نشانگر شمارنده'), tog('folder', 'شمارش پیام‌های خوانده‌نشده', 'counts', true, again));
}
const blocked = () => read('block:' + me.uid, []);
function lockScreen() {
  const box = el('div', '', 'call'), inp = el('input'); inp.type = 'password'; inp.placeholder = 'گذرواژهٔ محلی';
  inp.oninput = () => inp.value === look_().pin && box.remove();
  box.append(el('b', 'امن قفل است'), inp, button('فراموش کردم (خروج)', () => { setLook({pin: ''}); delete localStorage.cred; box.remove(); $('out').onclick(); }));
  document.body.append(box);
}
async function privacyPage() {
  const who = ['همه', 'مخاطبین من', 'هیچ‌کس'];
  dlg('حریم خصوصی و امنیت', sec('امنیت'),
    item('lock', 'گذرواژهٔ محلی', () => { const v = prompt('گذرواژهٔ تازه (خالی = غیرفعال):'); if (v !== null) { setLook({pin: v}); privacyPage(); } }, look_().pin ? 'فعال' : 'غیرفعال'),
    item('end', 'کاربران مسدود', () => blockPage().catch(fail), String(blocked().length)),
    item('lock', 'پاک کردن رمز ذخیره‌شده', () => { delete localStorage.cred; alert('پاک شد'); }),
    sec('حریم خصوصی'), item('call', 'چه کسی تماس بگیرد', () => { setLook({callers: ((look_().callers || 0) + 1) % 3}); privacyPage(); }, who[look_().callers || 0]),
    el('small', 'پیام‌ها رمزنگاری سرتاسری ندارند و برای مدیر سرور قابل خواندن‌اند.', 'note'));
}
async function blockPage() {
  const all = (await myChats()).filter(c => !isRoom(c[0]) && c[0] !== me.uid);
  dlg('کاربران مسدود', el('small', 'مسدودسازی فقط روی همین دستگاه است.', 'note'), ...all.map(([id, n]) => {
    const on = blocked().includes(id);
    return item('user', n, () => { localStorage['block:' + me.uid] = JSON.stringify(on ? blocked().filter(x => x !== id) : [...blocked(), id]); blockPage().catch(fail); }, on ? 'مسدود' : 'آزاد');
  }));
}
function chatPage() {
  const l = look_(), again = chatPage, cards = el('div', '', 'themes');
  cards.append(...SKINS.map(([n, c, l_, g1, g2, g3], i) => {
    const b = button('', () => { setLook({skin: i, wall: ''}); again(); });
    b.className = 'skin' + ((l.skin || 0) === i ? ' on' : ''); b.style.background = `linear-gradient(160deg,${g1},${g2},${g3})`;
    const mine = el('i'); mine.style.background = l_;
    b.append(mine, el('i'), el('span', n)); return b;
  }));
  const fonts = ['پیش‌فرض', 'Tahoma', 'serif'];
  dlg('تنظیمات گفتگو', sec('پوسته‌ها'), cards, sec('تنظیمات پوسته‌ها'),
    tog('moon', 'حالت شب خودکار (مطابق دستگاه)', 'auto', false, again),
    sizeSlider(again),
    item('edit', 'فونت', () => fontMenu(again), look_().familyName || look_().family || 'پیش‌فرض'),
    sec('پس‌زمینهٔ گفتگو'),
    item('cam', 'انتخاب از گالری', () => picker('image/*', async f => { setLook({wall: await small(f, 1000, 0.6)}); again(); })),
    item('star', 'پس‌زمینه‌های آماده', () => { setLook({w: ((l.w || 0) + 1) % 4, wall: ''}); again(); }, l.wall ? 'عکس شما' : ['ساده', 'سپیده‌دم', 'دریا', 'جنگل'][l.w || 0]),
    sec('ایموجی‌ها'), tog('smile', 'ایموجی بزرگ', 'big', true, again),
    sec('پیام‌ها'), radio('ارسال با Enter', 'ctrl', 0, again), radio('ارسال با Ctrl+Enter', 'ctrl', 1, again));
}
async function folderList() {
  const all = await myChats(), l = look_(), hide = l.hide || [];
  const count = {private: all.filter(c => !isRoom(c[0])).length};
  const built = [['private', 'user', 'خصوصی'], ['channel', 'channel', 'کانال'], ['group', 'group', 'گروه'], ['admin', 'crown', 'مدیر'], ['unread', 'chat', 'نخوانده'], ['fav', 'star', 'برگزیده']];
  dlg('پوشه‌ها', el('small', 'پوشه‌ها را برای دسته‌بندی گفت‌وگوها بسازید.', 'note'), sec('پوشه‌های من'),
    ...built.map(([k, icon, n]) => item(icon, n, () => { setLook({hide: hide.includes(k) ? hide.filter(x => x !== k) : [...hide, k]}); folderList(); },
      hide.includes(k) ? 'پنهان' : count[k] !== undefined ? count[k] + ' گفتگو' : 'نمایان')),
    ...folders().map((f, i) => item('folder', f.name, () => sheet([['انتخاب گفت‌وگوها', () => { dlgEl.remove(); editFolder(i).catch(fail); }],
      ['حذف پوشه', () => { saveFolders(folders().filter((_, j) => j !== i)); folder = 'all'; folderList(); }]]), f.ids.length + ' گفتگو')),
    item('edit', 'ایجاد پوشهٔ جدید', () => { const n = (prompt('نام پوشه:') || '').trim().slice(0, 20); if (n) { saveFolders([...folders(), {name: n, ids: []}]); folderList(); } }),
    item('gear', 'بازنشانی تمام پوشه‌ها', () => { if (confirm('همهٔ پوشه‌ها بازنشانی شوند؟')) { saveFolders([]); setLook({hide: []}); folder = 'all'; folderList(); } }));
}
function advancedPage() {
  const used = Math.round(Object.keys(localStorage).reduce((n, k) => n + String(localStorage[k]).length, 0) / 1024);
  dlg('پیشرفته', sec('داده‌ها و ذخیره‌سازی'), item('send', 'نوع اتصال', () => {}, 'HTTPS از واسط'),
    item('save', 'فضای ذخیرهٔ محلی', () => {}, used + ' کیلوبایت'),
    item('end', 'پاک کردن داده‌های موقت', () => { if (!confirm('فهرست خوانده‌شده‌ها و پیام‌های پنهان‌شده پاک شود؟')) return;
      for (const k of Object.keys(localStorage)) if (/^(seen|hidden|calls):/.test(k)) delete localStorage[k]; advancedPage(); }),
    sec('نسخه'), item('help', 'نسخهٔ برنامه', () => {}, '۳٫۷'));
}
function stopTest() { if (testStream) { testStream.getTracks().forEach(t => t.stop()); testStream = null; } }
const media = video => { const l = look_(); return {audio: l.mic ? {deviceId: l.mic} : true, video: video && (l.camId ? {deviceId: l.camId} : true)}; };
async function deviceTest() {
  stopTest();
  const video = el('video', '', 'preview'), level = el('meter'); video.autoplay = video.muted = video.playsInline = true; level.max = 100;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia(media(true)); } catch (e) { setLook({mic: '', camId: ''}); throw e; }
  testStream = video.srcObject = stream;
  const list = await navigator.mediaDevices.enumerateDevices();
  const choose = (kind, key, label) => {
    const all = list.filter(d => d.kind === kind), i = all.findIndex(d => d.deviceId === look_()[key]);
    return item(key === 'mic' ? 'mic' : 'video', label, () => { setLook({[key]: all[(i + 1) % all.length]?.deviceId || ''}); deviceTest().catch(fail); }, all[i]?.label || 'پیش‌فرض');
  };
  dlg('بلندگوها و دوربین', sec('میکروفون'), choose('audioinput', 'mic', 'دستگاه ورودی'), level,
    sec('دوربین'), choose('videoinput', 'camId', 'دستگاه ورودی'), video,
    sec('سایر تنظیمات'), tog('call', 'قبول تماس‌ها در این دستگاه', 'accept', true, () => deviceTest().catch(fail)));
  try {
    const a = new AudioContext(), an = a.createAnalyser(), data = new Uint8Array(an.fftSize);
    a.createMediaStreamSource(stream).connect(an);
    const tick_ = () => { if (testStream !== stream) return a.close(); an.getByteTimeDomainData(data); level.value = Math.max(...data.map(x => Math.abs(x - 128))) * 2; requestAnimationFrame(tick_); };
    tick_();
  } catch (e) {}
}
function batteryPage() {
  dlg('مصرف انرژی', sec('گزینه‌های ذخیرهٔ انرژی'), tog('battery', 'بدون انیمیشن رابط کاربری', 'still', false, batteryPage),
    tog('battery', 'ذخیرهٔ انرژی (فهرست دیرتر تازه شود)', 'eco', false, batteryPage));
}
function langPage() {
  dlg('زبان', button((look_().lang === 'en' ? '○' : '◉') + ' فارسی — Persian', () => { setLook({lang: ''}); location.reload(); }),
    button((look_().lang === 'en' ? '◉' : '○') + ' English', () => { setLook({lang: 'en'}); location.reload(); }));
}
async function refused(from) {
  const l = look_();
  return l.accept === false || l.callers === 2 || blocked().includes(from) || (l.callers === 1 && !(await db('chats/' + me.uid) || {})[from]);
}


// ---- notifications, ringtone, files and Android share ----
const native = () => typeof window !== 'undefined' && window.Android;
const PUSH = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
const keyTime = k => [...k.slice(0, 8)].reduce((n, c) => n * 64 + PUSH.indexOf(c), 0);
const keysOf = {}, newestOf = {};
let redraw = null;
const readMarks = {};
const marks = () => readMarks[me.uid] || (readMarks[me.uid] = read('rd:' + me.uid, {}));
const unreadCount = id => (keysOf[id] || []).filter(k => marks()[id] ? k > marks()[id] : keyTime(k) > (read('seen:' + me.uid, {})[id] || 0) + 120000).length;
function markRead(id, k) {
  if (native() && window.Android.clear) window.Android.clear();
  if (!k || marks()[id] >= k) return;
  marks()[id] = k;
  const save = () => { localStorage['rd:' + me.uid] = JSON.stringify(marks()); };
  try { save(); } catch (e) { // storage full: drop cached copies, they can be downloaded again
    for (const x of Object.keys(localStorage)) if (/^(m|c):/.test(x)) delete localStorage[x];
    try { save(); } catch (e2) {}
  }
  if (redraw) redraw();
}
// shortcut: polls key lists, so it only works while the app is alive; closed-app alerts need push (FCM)
async function watchInbox() {
  if (!me) return;
  try {
    for (const id of Object.keys(await db('chats/' + me.uid) || {})) {
      const cid = isRoom(id) ? id : chatId(me.uid, id);
      const keys = Object.keys(await db('messages/' + cid, 'GET', undefined, '&shallow=true') || {}).sort();
      const newest = keys[keys.length - 1] || '', before = newestOf[id];
      keysOf[id] = keys; newestOf[id] = newest;
      if (before === undefined || newest <= before || peer === id) continue;
      const m = await db(`messages/${cid}/${newest}`);
      if (!m || m.from === me.uid || blocked().includes(m.from)) continue;
      const room = isRoom(id) ? await db('rooms/' + id) : null;
      notify(room, room ? room.name : await nameOf(id), m);
    }
    if (redraw) redraw();
  } catch (e) {}
}
let ringer = null;
function startRing(incoming) {
  stopRing();
  try {
    const a = new AudioContext(); a.resume();
    const play = () => {
      for (const [f, at] of incoming ? [[880, 0], [1175, .25], [880, .5], [1175, .75]] : [[425, 0]]) {
        const o = a.createOscillator(), g = a.createGain(); g.gain.value = incoming ? .25 : .08; o.frequency.value = f;
        o.connect(g); g.connect(a.destination); o.start(a.currentTime + at); o.stop(a.currentTime + at + (incoming ? .2 : 1));
      }
      if (incoming && navigator.vibrate) navigator.vibrate([400, 200, 400]);
    };
    play(); ringer = {a, timer: setInterval(play, incoming ? 2000 : 4000)};
  } catch (e) {}
}
function stopRing() { if (ringer) { clearInterval(ringer.timer); ringer.a.close(); ringer = null; } }
const asDataUrl = file => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(file); });
function pickFile(put) {
  const input = el('input'); input.type = 'file';
  input.onchange = async () => {
    const file = input.files[0]; if (!file) return;
    if (file.size > 700 * 1024) return alert('حجم فایل باید کمتر از ۷۰۰ کیلوبایت باشد.');
    await put({file: {name: file.name.slice(0, 150), data: await asDataUrl(file)}});
  };
  input.click();
}
function saveFile(f) {
  if (!String(f.data).startsWith('data:')) return;
  if (native()) return window.Android.saveFile(f.name, f.data.split(',')[1]);
  const a = document.createElement('a'); a.href = f.data; a.download = f.name; a.click();
}
async function checkShared() {
  if (!me || !native()) return;
  const raw = window.Android.takeShared(); if (!raw) return;
  try {
    const s = JSON.parse(raw); if (s.error) return alert(s.error);
    let content = s.data ? {file: {name: s.name, data: s.data}} : {text: (s.text || '').slice(0, 1900)};
    if (s.data && s.data.startsWith('data:image/')) content = {img: await shrink(await (await fetch(s.data)).blob())};
    await chooseChats(content);
  } catch (e) { fail(e); }
}

// ---- phone layout and colour themes ----
const SKINS = [['آسمان', '#2196e3', '#e3f2ff', '#a8e0e8', '#9cc3f2', '#b9b4f0'], ['جنگل', '#3f9a4e', '#e6fbd9', '#d5dc92', '#74a983', '#dbdfa9'],
  ['غروب', '#e8722c', '#fff0d9', '#ffd59a', '#e9a36f', '#c9b77d'], ['ارغوانی', '#8a4fd0', '#f1e4ff', '#d9b4f0', '#b9a2ee', '#f0b8d8'],
  ['گل', '#d8458a', '#ffe6f1', '#ffc3d8', '#e59ad0', '#f7c6a8'], ['دریا', '#0f9d9a', '#dcf7f3', '#9fe3d6', '#6fc0d8', '#b8e6b0'],
  ['شکلات', '#8d5f46', '#f6e8da', '#e6cfae', '#c3a084', '#e9dcc2'], ['شفق', '#5a63d8', '#e6e8ff', '#e68ad0', '#8f9df0', '#6fd6c8'],
  ['سیاه‌وسفید', '#333333', '#e9e9e9', '#ffffff', '#ffffff', '#ffffff']];
function card(icon, color, title, sub, fn) {
  const b = button('', fn), sq = el('span', '', 'sq'), t = el('span', '', 'txt');
  b.className = 'line'; sq.style.background = color; sq.append(el('span', '', 'ic i-' + icon));
  t.append(el('b', title)); if (sub) t.append(el('small', sub)); b.append(sq, t); return b;
}
const group = (...rows) => { const g = el('div', '', 'group'); g.append(...rows); return g; };
function hero(sub) {
  const box = el('div', '', 'hero2'), av = el('span', '؟', 'av'), name = el('b', '…');
  box.append(av, name, el('small', sub));
  db('names/' + me.uid).then(n => { name.textContent = n || 'بدون نام'; av.textContent = [...(n || '؟')][0]; }).catch(() => {});
  profileOf(me.uid).then(p => paint(av, p.photo)).catch(() => {});
  return box;
}
function settings() {
  if (wide()) return desktopSettings();
  if (document.querySelectorAll) document.querySelectorAll('.veil').forEach(v => v.remove());
  peer = null; screen('تنظیمات');
  $('main').append(hero(myPhone()), group(
    card('user', '#2196e3', 'حساب کاربری', 'شماره، نام، بیوگرافی', () => accountPage()),
    card('chat', '#f0961e', 'تنظیمات گفتگو', 'تم، پس‌زمینه، حالت شب', () => chatPage()),
    card('key', '#38b54a', 'حریم خصوصی و امنیت', 'گذرواژه، کاربران مسدود', () => privacyPage()),
    card('speaker', '#ec4a5a', 'اعلان‌ها', 'صدا، تماس، شمارنده', () => soundPage()),
    card('gear', '#4a72e8', 'داده‌ها و ذخیره‌سازی', 'حافظه و پیشرفته', () => advancedPage()),
    card('folder', '#1e9be0', 'پوشه‌ها', 'دسته‌بندی گفت‌وگوها', () => folderList()),
    card('video', '#22aec2', 'بلندگوها و دوربین', 'آزمایش دستگاه‌ها', () => deviceTest().catch(() => alert('دسترسی داده نشد'))),
    card('battery', '#f07c28', 'باتری و انیمیشن‌ها', '', () => batteryPage()),
    card('lang', '#a45ad8', 'زبان', 'فارسی', () => langPage())));
}
async function profile() {
  if (document.querySelectorAll) document.querySelectorAll('.veil').forEach(v => v.remove());
  peer = null; screen('نمایهٔ من');
  const tiles = el('div', '', 'tiles');
  tiles.append(iconButton('cam|تغییر عکس', () => accountPage()), iconButton('edit|ویرایش نام', () => myName().then(profile).catch(fail)), iconButton('gear|تنظیمات', settings));
  const phone = el('div', '', 'group pad'); phone.append(el('b', myPhone()), el('small', 'شماره موبایل'));
  $('main').append(hero('آنلاین'), tiles, phone);
}
async function contacts() {
  peer = null; screen('مخاطبان');
  const list_ = group();
  $('main').append(group(card('user', '#2196e3', 'افزودن مخاطب', '', newChat), card('call', '#38b54a', 'تماس‌های اخیر', '', () => callsPage())), list_);
  try {
    const all = (await myChats()).filter(c => !isRoom(c[0]) && c[0] !== me.uid);
    list_.append(...all.map(([id, n]) => {
      const r = row(n, 'برای گفت‌وگو بزنید', () => open(id, n).catch(fail));
      profileOf(id).then(p => paint(r.children[0], p.photo)).catch(() => {});
      return r;
    }));
  } catch (e) { fail(e); }
}


// ---- fonts, window size, saved session, English ----
const FONTS = [['vazirmatn', 'وزیرمتن'], ['cairo', 'Cairo'], ['rubik', 'Rubik'], ['noto-naskh-arabic', 'نسخ'], ['amiri', 'امیری'], ['markazi-text', 'مرکزی'], ['lalezar', 'لاله‌زار']];
const loadedFonts = {};
function deviceFont(file) {
  const family = 'd_' + file.replace(/\W/g, '_');
  if (!loadedFonts[family] && typeof FontFace !== 'undefined') loadedFonts[family] = new FontFace(family, `url("file:///system/fonts/${encodeURIComponent(file)}")`).load().then(f => document.fonts.add(f)).catch(() => {});
  return family;
}
function pickList(title, items) {
  const veil = el('div', '', 'veil mid'), box = el('div', '', 'dialog'), rows = el('div'), search = el('input', '', 'search');
  search.placeholder = 'جست‌وجو';
  const show = () => rows.replaceChildren(...items.filter(i => i[0].toLowerCase().includes(search.value.trim().toLowerCase())).map(([label, fn, family]) => {
    const b = button(label, () => { veil.remove(); fn(); }); b.className = 'pick'; if (family) b.style.fontFamily = family; return b;
  }));
  search.oninput = show; show();
  veil.onclick = e => e && e.target === veil && veil.remove();
  box.append(el('h4', title), search, rows); veil.append(box); document.body.append(veil);
}
async function deviceFonts(use) {
  try {
    if (native() && window.Android.listFonts) return pickList('فونت‌های دستگاه', JSON.parse(window.Android.listFonts()).sort().map(f => [f.replace(/\.[ot]tf$/i, ''), () => use(deviceFont(f), f.replace(/\.[ot]tf$/i, ''), f), deviceFont(f)]));
    const names = [...new Set((await window.queryLocalFonts()).map(f => f.family))].sort();
    if (!names.length) throw Error();
    pickList('فونت‌های دستگاه', names.map(n => [n, () => use(`"${n}"`, n), `"${n}"`]));
  } catch (e) { alert('فهرست فونت‌ها در دسترس نیست. اجازهٔ دسترسی به فونت‌ها را بدهید یا فایل فونت را انتخاب کنید.'); }
}
function sizeSlider(again) {
  const box = el('div', '', 'scale-box'), size = look_().size || 16, pct = el('i', Math.round(size / .16) + '%'), input = el('input', '', 'scale');
  input.type = 'range'; input.min = 13; input.max = 24; input.value = size;
  input.oninput = () => { setLook({size: +input.value}); pct.textContent = Math.round(input.value / .16) + '%'; };
  box.append(el('span', 'اندازهٔ نوشته'), pct, input); return box;
}
// keep the Windows window where the person left it
if (typeof navigator !== 'undefined' && /Win/.test(navigator.platform || '') && !native() && typeof window !== 'undefined' && window.resizeTo) {
  const w = read('win', null);
  if (w) { window.resizeTo(w[0], w[1]); window.moveTo(w[2], w[3]); }
  setInterval(() => { if (window.outerWidth > 300 && window.screenX > -10000) localStorage.win = JSON.stringify([window.outerWidth, window.outerHeight, window.screenX, window.screenY]); }, 1500);
}
// Android keeps a copy of the session outside the web storage, so an app update does not ask for the password
if (native() && window.Android.put) {
  for (const k of ['me', 'cred', 'look']) if (!localStorage[k] && window.Android.get(k)) localStorage[k] = window.Android.get(k);
  setInterval(() => ['me', 'cred', 'look'].forEach(k => window.Android.put(k, localStorage[k] || '')), 2000);
}
const EN = Object.fromEntries(`امن=Amn|ورود=Log in|ثبت‌نام=Sign up|خروج=Log out|نام (برای ثبت‌نام)=Name (for sign up)|شماره موبایل (مثلاً 09121234567)=Mobile number|رمز (حداقل ۶ نویسه)=Password (6+ characters)|ذخیرهٔ شماره و رمز روی این دستگاه=Save number and password on this device|همه=All|خصوصی=Private|کانال=Channel|گروه=Group|مدیر=Admin|نخوانده=Unread|برگزیده=Favorite|ذخیره=Saved|منو=Menu|گفت‌وگوها=Chats|مخاطبان=Contacts|تنظیمات=Settings|نمایه=Profile|نمایهٔ من=My Profile|گروه تازه=New Group|کانال تازه=New Channel|گفت‌وگوی تازه=New Chat|تماس‌ها=Calls|پیام‌های ذخیره‌شده=Saved Messages|حالت شب=Night Mode|جست‌وجو=Search|یک گفت‌وگو را انتخاب کنید=Select a chat|پیامی بنویسید…=Write a message…|حساب کاربری=Account|حساب کاربری من=My Account|تنظیمات گفتگو=Chat Settings|حریم خصوصی و امنیت=Privacy and Security|اعلان‌ها=Notifications|اعلان‌ها و صداها=Notifications and Sounds|داده‌ها و ذخیره‌سازی=Data and Storage|پیشرفته=Advanced|پوشه‌ها=Folders|بلندگوها و دوربین=Speakers and Camera|باتری و انیمیشن‌ها=Battery and Animations|زبان=Language|فارسی=English|شماره، نام، بیوگرافی=Number, name, bio|تم، پس‌زمینه، حالت شب=Theme, wallpaper, night mode|گذرواژه، کاربران مسدود=Passcode, blocked users|صدا، تماس، شمارنده=Sounds, calls, badges|حافظه و پیشرفته=Storage|دسته‌بندی گفت‌وگوها=Sort chats into folders|آزمایش دستگاه‌ها=Test devices|موبایل=Mobile|تغییر عکس=Set Photo|ویرایش نام=Edit Name|تم‌ها=Themes|پوسته‌ها=Themes|فونت=Font|اندازهٔ نوشته=Text size|انتخاب از گالری=Choose from gallery|عکس=Photo|فایل=File|پیام صوتی=Voice message|موقعیت مکانی=Location|پاسخ=Reply|بازارسال=Forward|کپی متن=Copy text|ویرایش=Edit|حذف فقط برای من=Delete for me|حذف برای همه=Delete for everyone|ارسال=Send|لغو=Cancel|ارسال به…=Send to…|اعضا=Members|تماس تصویری=Video call|پایان=End|بی‌صدا=Mute|دوربین=Camera|خصوصی است=Private|گفت‌وگوی خصوصی=Private chat|نمایش کامل عکس=View photo|شخص=Person`.split('|').map(p => p.split('=')));
function english(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const t = n.nodeValue.trim(), own = n.parentElement && n.parentElement.closest('.m span, .m blockquote, .row b, .hero2 b');
    if (!own && EN[t]) n.nodeValue = n.nodeValue.replace(t, EN[t]);
  }
  for (const i of document.querySelectorAll('input[placeholder]')) if (EN[i.placeholder]) i.placeholder = EN[i.placeholder];
}
if (look_().lang === 'en' && typeof MutationObserver !== 'undefined') {
  document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr';
  new MutationObserver(() => english(document.body)).observe(document.body, {subtree: true, childList: true, characterData: true});
  english(document.body);
}


// ---- chat wallpaper: the app bird and its parts, repeated, turned and mirrored ----
// chat wallpaper, geometry taken from the owner's birds.dwg: rows of birds, every other row mirrored
const BIRD = 'M0 0L4.5 2.4 3.4-2.1 7.9 3.1 9.1.8 11 1.6 9.8 1.7 7 5.4 5.4 4.7-.4 6.9 2.5 4.4 3.7 3.2ZM4.5 2.4L7 3.6M9.3 1.2h.01';
const CELL = {w: 15.416, h: 27.224, mirrorX: -11.11, mirrorY: 13.612};
function doodle(color) {
  const mode = look_().mode, dark = /\bdark\b/.test(String(document.body.className));
  const [stroke, line, fill] = dark ? ['#ffffff', .15, .035] : mode === 'day' ? [color, .45, .1] : mode === 'ice' ? ['#7a6a55', .34, .08] : [color, .34, .08];
  let out = '';
  for (let i = -1; i <= 2; i++) for (let j = -1; j <= 1; j++) {
    const x = 1 + i * CELL.w, y = 4 + j * CELL.h;
    out += `<use href="#b" transform="translate(${x} ${y})"/><use href="#b" transform="translate(${x + 22 + CELL.mirrorX} ${y + CELL.mirrorY}) scale(-1 1)"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(CELL.w * 3.4).toFixed(2)}" height="${(CELL.h * 3.4).toFixed(2)}" viewBox="0 0 ${CELL.w} ${CELL.h}" fill="${stroke}" fill-opacity="${fill}" stroke="${stroke}" stroke-opacity="${line}" stroke-linejoin="round" stroke-linecap="round"><defs><path id="b" vector-effect="non-scaling-stroke" stroke-width="1" d="${BIRD}"/></defs>${out}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
function paintPattern() {
  const set = document.body.style.setProperty;
  if (set) set.call(document.body.style, '--doodle', doodle((SKINS[look_().skin || 0] || SKINS[0])[1]));
}


// ---- chat settings page: font, size, colours, corners, list layout ----
function readable(ink) {
  if (!ink) return false;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(ink.slice(i, i + 2), 16)), light = (r * 3 + g * 6 + b) / 2550;
  return / dark/.test(' ' + document.body.className + (look_().mode === 'night' ? ' dark' : '')) ? light > .5 : light < .75;
}
function paintExtra() {
  const l = look_(), set = document.body.style.setProperty;
  if (set) for (const [k, v] of [['--ink', readable(l.ink) ? l.ink : ''], ['--r', (l.radius ?? 17) + 'px']]) set.call(document.body.style, k, v);
  document.body.className += (readable(l.ink) ? ' inked' : '') + (l.lines === 3 ? ' three' : '') + (l.mode ? ' th-' + l.mode : '') + (l.mode === 'night' ? ' dark' : '');
}
function slider(key, min, max, def) {
  const box = el('div', '', 'slide'), input = el('input', '', 'scale'), out = el('i', String(look_()[key] ?? def));
  input.type = 'range'; input.min = min; input.max = max; input.value = look_()[key] ?? def;
  input.oninput = () => { setLook({[key]: +input.value}); out.textContent = input.value; };
  box.append(input, out); return box;
}
const block = (title, ...n) => { const c = el('div', '', 'block'); if (title) c.append(el('h4', title)); c.append(...n); return c; };
chatPage = () => {
  const l = look_(), again = chatPage;
  const use = (family, familyName, file) => { setLook({family, familyName, file: file || ''}); again(); };
  const fonts = el('div', '', 'wheel');
  fonts.append(...[['', 'پیش‌فرض'], ...FONTS].map(([f, n]) => {
    const b = button(n, () => use(f, f ? n : '')); b.className = (l.family || '') === f ? 'on' : ''; if (f) b.style.fontFamily = f; return b;
  }), button('همهٔ فونت‌های دستگاه…', () => deviceFonts(use)), button('انتخاب فایل فونت…', () => fontMenu(again)));
  const demo = el('div', '', 'demo'), a = el('div', '', 'm'), b = el('div', '', 'm me');
  a.append(el('blockquote', 'امیر: صبح بخیر! 👋'), el('span', 'می‌دونی ساعت چنده؟')); b.append(el('span', 'تو تهران صبحه 😎'));
  demo.append(a, b);
  const pick = el('input'); pick.type = 'file'; pick.accept = 'image/*'; pick.hidden = true;
  pick.onchange = async () => { try { setLook({wall: await shrink(pick.files[0])}); again(); } catch (e) { alert('عکس ذخیره نشد'); } };
  const modes = el('div', '', 'modes');
  modes.append(...[['', 'کلاسیک'], ['day', 'روز'], ['dim', 'تاریک'], ['night', 'شب'], ['ice', 'یخی']].map(([m, n]) => {
    const c = button('', () => { setLook({mode: m, dark: m === 'dim', autoNight: false, wall: ''}); again(); });
    c.className = 'mode md-' + (m || 'classic') + ((l.mode || '') === m ? ' on' : ''); c.append(el('i'), el('i'), el('u'), el('span', n)); return c;
  }));
  const dots = (items, now, choose, key) => {
    const box = el('div', '', 'dots');
    box.append(...items.map(([value, colour]) => { const d = button('', () => { choose(value); again(); }); d.style.background = colour; d.className = now === value ? 'on' : ''; return d; }));
    const own = el('input'); own.type = 'color'; own.value = l[key] || '#2f97e6';
    own.onchange = () => { setLook({[key]: own.value}); again(); };
    if (key) box.append(own);
    return box;
  };
  const view = el('div', '', 'views');
  view.append(...[[2, 'دو خطی'], [3, 'سه خطی']].map(([n, t]) => { const v = button((( l.lines || 2) === n ? '◉ ' : '○ ') + t, () => { setLook({lines: n}); again(); }); return v; }));
  dlg('تنظیمات گفتگو',
    block('فونت', fonts), block('اندازه متن پیام', slider('size', 13, 28, 16), demo, item('cam', 'تغییر پس‌زمینه گفتگو', () => pick.click()), pick),
    block('پوسته رنگی', modes, dots(SKINS.map((s, i) => [i, s[1]]), l.skin || 0, i => setLook({skin: i, wall: ''}))),
    block('رنگ فونت پیام', dots([['', 'linear-gradient(135deg,#fff 50%,#222 50%)'], ['#111111', '#111'], ['#0b4f9c', '#0b4f9c'], ['#0f6b38', '#0f6b38'], ['#8a1c5c', '#8a1c5c'], ['#a3360b', '#a3360b']], l.ink || '', ink => setLook({ink}), 'ink')),
    block('گوشه‌های پیام', slider('radius', 0, 24, 17)), block('نمای لیست گفتگوها', view),
    block('', item('send', 'کلید ارسال', () => { setLook({ctrl: !l.ctrl}); again(); }, l.ctrl ? 'Ctrl + Enter' : 'Enter')));
};

// every repaint resets the body classes, so the extra ones are added right after it
const baseLook = look;
look = () => { baseLook(); paintExtra(); paintPattern(); };
const deviceFontReady = true;
paintPattern();
if (look_().file) deviceFont(look_().file);
// ---- push: tell the other phone there is a call or a message, even if its app is closed ----
function notifyPush(to, type) {
  if (to === me.uid || isRoom(to) || typeof RELAY === 'undefined') return;
  fetch(RELAY + '/push', {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + me.token}, body: JSON.stringify({to, type})}).catch(() => {});
}
let savedPush = '';
async function savePush() {
  if (!me || !native() || !window.Android.get) return;
  const token = window.Android.get('pushToken');
  if (!token || savedPush === me.uid + token) return;
  try { await db('pushTokens/' + me.uid, 'PUT', token); savedPush = me.uid + token; } catch (e) {}
}
setInterval(savePush, 5000);
const plainLogout = $('out').onclick;
$('out').onclick = async () => { try { if (me && native()) await db('pushTokens/' + me.uid, 'DELETE'); } catch (e) {} savedPush = ''; plainLogout(); };
function pushInfo() {
  const state = native() ? window.Android.get('pushStatus') || 'شروع نشده' : 'فقط در اندروید';
  alert('وضعیت اعلان فشاری: ' + state + (savedPush ? ' (روی سرور ثبت شد)' : ''));
  if (native() && window.Android.register) window.Android.register();
}

// start only after every declaration above exists
look();
$('nav').replaceChildren(...[['chat|گفت‌وگوها', list], ['user|مخاطبان', contacts], ['gear|تنظیمات', settings], ['user|نمایه', profile]]
  .map(([t, fn]) => iconButton(t, fn)));
if (localStorage.me) { me = JSON.parse(localStorage.me); list(); }
else login();
setInterval(listenCalls, 60000);
listenCalls();
if (localStorage.me && look_().pin) lockScreen();
setInterval(watchInbox, 30000);
watchInbox(); checkShared();
