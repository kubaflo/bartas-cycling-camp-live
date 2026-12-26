/* Organizer panel */
const { esc, $, $$, api, dateRange, stayRange, fmtDay, ago, time, initials, profileSvg, wpInfo, icon, kindIcon, baseLayers, riderIcon, toast, readFile, photoDataUrl } = CC;
const PHOTOS = ['roque', 'fataga', 'soria', 'temisas', 'nieves', 'guayadeque', 'ayagaures', 'artenara', 'tunte', 'group'].map((n) => `../img/${n}.webp`);
const TZS = ['Atlantic/Canary', 'Europe/Madrid', 'Europe/Warsaw', 'Europe/Paris', 'Europe/Rome', 'Asia/Nicosia', 'Europe/Athens', 'Europe/Lisbon'];

const S = { me: null, camps: [], regions: [], showArch: false, campId: null, tab: 'routes', d: null, people: [], es: null, alerts: [], live: null };

// ---------- boot / auth ----------
async function boot() {
  try {
    S.me = await api('/api/admin/me');
    $('#login').hidden = true; $('#shell').hidden = false;
    $('#whoName').textContent = S.me.name;
    if (S.me.panel) $('#logout').hidden = true;
    $('#fbOpen').onclick = () => CCFeedback.open({ app: 'admin', campId: S.campId });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
    await loadCamps();
    route();
  } catch (e) {
    if (e.status === 401 && !/Zaloguj/.test(e.message)) {
      $('#shell').hidden = true; $('#login').hidden = false;
      $('#loginForm').innerHTML = `<img src="../img/logo.png" alt="Bartas Cycling Camp" class="login-logo"><h1>Panel organizatora</h1><p class="keymsg">${esc(e.message)}</p>
        <label class="field"><span>Link do panelu</span><input name="panelLink" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Wklej link od Kuby"></label>
        <p class="err" id="loginErr" role="alert"></p><button class="btn pri block">Otwórz panel</button>`;
      $('#loginForm').onsubmit = (ev) => {
        ev.preventDefault();
        const m = $('#loginForm [name=panelLink]').value.trim().match(/(?:^|[#&?]k=)([A-Za-z0-9_-]{12,})\s*$/);
        if (!m) { $('#loginErr').textContent = 'To nie wygląda na link do panelu. Skopiuj cały link od Kuby.'; return; }
        localStorage.ccPanelKey = m[1]; location.reload();
      };
      return;
    }
    if (e.status === 401 || e.status === 403) {
      $('#shell').hidden = true; $('#login').hidden = false;
      if (e.status === 403) { $('#loginErr').innerHTML = esc(e.message) + (/Potwierdź/.test(e.message) ? ' <button type="button" class="link" id="reVerify">Wyślij link ponownie</button>' : ''); $('#reVerify')?.addEventListener('click', () => api('/api/admin/verify', { body: {} }).then(() => toast('Wysłano link'))); }
      $('#loginForm [name=email]').focus();
    } else toast(e.message, 'err');
  }
}
let loginMode = 'login';
function setLoginMode(m) {
  loginMode = m;
  $('#loginBtn').textContent = { login: 'Zaloguj się', signup: 'Załóż konto', reset: 'Wyślij link do zmiany hasła' }[m];
  $('#loginForm [name=password]').closest('.field').hidden = m === 'reset';
  $('#loginForm [name=password]').required = m !== 'reset';
  $('#loginForm [name=password]').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
  $('#toSignup').textContent = m === 'login' ? 'Załóż konto' : 'Mam konto — zaloguj';
  $('#toReset').hidden = m !== 'login';
  $('#loginErr').textContent = ''; $('#loginOk').textContent = '';
}
$('#toSignup').onclick = () => setLoginMode(loginMode === 'login' ? 'signup' : 'login');
$('#toReset').onclick = () => setLoginMode('reset');
$('#loginForm').onsubmit = async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const body = { email: f.get('email'), password: f.get('password') };
  $('#loginErr').textContent = ''; $('#loginOk').textContent = '';
  try {
    if (loginMode === 'signup') { await api('/api/admin/signup', { body }); setLoginMode('login'); $('#loginOk').textContent = `Konto założone. Kliknij link, który wysłaliśmy na ${body.email}, a potem zaloguj się.`; return; }
    if (loginMode === 'reset') { await api('/api/admin/reset', { body }); $('#loginOk').textContent = 'Jeśli konto istnieje, wysłaliśmy link do zmiany hasła.'; return; }
    await api('/api/admin/login', { body }); boot();
  } catch (e) { $('#loginErr').textContent = e.message; }
};
$('#logout').onclick = async () => { await api('/api/admin/logout', { body: {} }); location.hash = ''; location.reload(); };
$('#showArch').onchange = (e) => { S.showArch = e.target.checked; renderNav(); };
$('#newCamp').onclick = () => campSheet();

async function loadCamps() {
  const r = await api('/api/admin/camps');
  S.camps = r.camps; S.regions = r.regions;
  renderNav();
}

function renderNav() {
  const regions = [...new Set([...S.regions, ...S.camps.map((c) => c.region)])];
  $('#campNav').innerHTML = `<button class="camp ${location.hash === '#feedback' ? 'on' : ''}" data-go="feedback">${icon('chat')} Uwagi o aplikacji${S.fbNew ? `<small class="pill acc" style="margin-left:auto">${S.fbNew}</small>` : ''}</button>` +
    (S.me.role === 'developer' && !S.me.panel ? `<button class="camp ${location.hash === '#team' ? 'on' : ''}" data-go="team">${icon('users')} Zespół panelu</button>` : '') + regions.map((rg) => {
    const cs = S.camps.filter((c) => c.region === rg && (S.showArch || !c.archived));
    if (!cs.length) return '';
    return `<div class="grp">${esc(rg)}</div>` + cs.map((c) => {
      const [, m1, d1] = (c.arriveDate || c.startDate).split('-'), [, m2, d2] = (c.departDate || c.endDate).split('-');
      return `<button class="camp ${c.id === S.campId ? 'on' : ''} ${c.archived ? 'arch' : ''}" data-id="${c.id}"><span class="cn">${c.today.during ? '<span class="dot live"></span>' : ''}<span class="nm">${esc(c.name)}</span></span><small>${+d1}.${m1} – ${+d2}.${m2}${c.today.during ? ' · trwa' : ''}</small></button>`;
    }).join('');
  }).join('');
  $$('#campNav .camp[data-id]').forEach((b) => (b.onclick = () => (location.hash = `camp/${b.dataset.id}/${S.tab}`)));
  const cur = S.camps.find((c) => c.id === S.campId);
  $('#navCur').textContent = location.hash === '#feedback' ? 'Uwagi o aplikacji' : cur ? cur.name : 'Obozy';
  $$('#campNav [data-go]').forEach((b) => (b.onclick = () => (location.hash = b.dataset.go)));
}

window.addEventListener('hashchange', route);
// small screens: the camp list folds into a menu under the top bar
$('#navToggle').onclick = () => { const o = $('.side').classList.toggle('open'); $('#navToggle').setAttribute('aria-expanded', o); };
window.addEventListener('hashchange', () => $('.side').classList.toggle('open', false));
function route() {
  if (location.hash === '#feedback') return feedbackDesk();
  if (location.hash === '#team') return teamPage();
  const [, id, tab] = location.hash.match(/^#camp\/([\w-]+)\/?(\w+)?/) || [];
  if (!id) return dashboard();
  openCamp(id, tab || 'routes');
}

function dashboard() {
  S.campId = null; renderNav(); stream(null);
  const t = new Date().toISOString().slice(0, 10);
  const up = S.camps.filter((c) => !c.archived && c.endDate >= t);
  $('#main').innerHTML = `<div class="dash"><h1>Cześć, ${esc(S.me.name)}</h1><p class="lead" style="color:var(--muted)">Wybierz obóz z listy albo utwórz nowy. Każdy obóz ma własny kod dostępu dla uczestników.</p>
    <div class="cards">${up.map((c) => `<div class="ccard" data-id="${c.id}"><div class="ph" style="background-image:url('${esc(c.cover)}')"></div><div class="in"><b>${esc(c.name)}</b><small>${stayRange(c)} · ${c.participants} os. · ${c.routes} tras</small> ${c.today.during ? '<span class="pill green">trwa</span>' : ''}</div></div>`).join('') || '<p class="empty">Brak nadchodzących obozów.</p>'}</div></div>`;
  $$('.ccard').forEach((c) => (c.onclick = () => (location.hash = `camp/${c.dataset.id}/routes`)));
}

// ---------- camp ----------
async function openCamp(id, tab) {
  const changed = S.campId !== id;
  S.campId = id; S.tab = tab;
  if (changed || !S.d) { S.d = await api(`/api/admin/camps/${id}`).catch((e) => { toast(e.message, 'err'); return null; }); if (!S.d) return; stream(id); S.alerts = []; }
  renderNav();
  const c = S.d.camp;
  $('#main').innerHTML = `
    <header class="hero" style="background-image:url('${esc(c.cover)}')"><div class="hero-in">
      <div><h1>${esc(c.name)}</h1><div class="meta"><span>${stayRange(c)}</span>${c.arriveDate || c.departDate ? `<span>· jazda ${dateRange(c.startDate, c.endDate)}</span>` : ''}${c.place ? `<span>· ${esc(c.place)}</span>` : ''}
        ${c.today.during ? `<span class="pill live"><i class="dotl on" style="background:#fff;box-shadow:none"></i>Dzień ${c.today.day} z ${c.today.length}</span>` : c.today.day < 1 ? `<span class="pill">za ${1 - c.today.day} dni</span>` : '<span class="pill">zakończony</span>'}
        ${c.archived ? '<span class="pill">archiwum</span>' : ''}</div>
        <button class="btn sm herophoto" id="heroPhoto">${icon('image')}Zmień zdjęcie obozu</button></div>
      <div class="codecard"><div class="lbl">Kod dla uczestników</div><div class="code" id="code">${esc(c.accessCode)}</div>
        <button class="btn sm" id="copyInv">Kopiuj zaproszenie</button> <button class="btn sm" id="newCode" title="Stary kod przestanie działać">Nowy kod</button></div>
    </div></header>
    <div class="tabs"><div class="seg" role="tablist">${[['routes', 'Dni i trasy'], ['people', 'Uczestnicy'], ['live', 'Na żywo'], ['notif', 'Powiadomienia'], ['settings', 'Ustawienia']].map(([k, l]) => `<button role="tab" class="${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div></div>
    <section class="page" id="page"></section>`;
  $$('.tabs .seg button').forEach((b) => (b.onclick = () => (location.hash = `camp/${id}/${b.dataset.t}`)));
  $('#heroPhoto').onclick = () => {
    // the picture shown on the camp's card in the list, in the app and at the top here
    const s = sheet(`<h2>Zdjęcie obozu</h2><p class="lead">Widać je na liście obozów, w aplikacji uczestników i tutaj na górze. Wybierz z albumu albo wgraj własne.</p><div class="coverpick" id="hcp"></div>
      <div class="acts"><button class="btn" id="hx">Anuluj</button><button class="btn pri" id="hs">Zapisz</button></div>`);
    const get = coverPicker(S.d.camp.cover, $('#hcp', s.el));
    $('#hx', s.el).onclick = s.close;
    $('#hs', s.el).onclick = async () => {
      try { S.d.camp = await api(`/api/admin/camps/${S.campId}`, { method: 'PATCH', body: { cover: get() } }); s.close(); await loadCamps(); openCamp(S.campId, S.tab); toast('Zapisano zdjęcie obozu'); }
      catch (e) { toast(e.message, 'err'); }
    };
  };
  $('#copyInv').onclick = () => {
    const link = 'https://apps.apple.com/app/id6849663440';
    const text = `Cześć! Na obozie ${c.name} używamy aplikacji Bartas Live na iPhone'a — trasy na każdy dzień, mapa grupy na żywo i komunikaty.\n\n1. Zainstaluj aplikację: ${link}\n2. Wpisz kod obozu: ${c.accessCode}\n3. Zezwól na powiadomienia, żeby dostawać wiadomości od organizatora.`;
    navigator.clipboard.writeText(text).then(() => toast('Skopiowano zaproszenie z kodem i linkiem do App Store'));
  };
  $('#newCode').onclick = async () => {
    if (!confirm('Wygenerować nowy kod? Stary przestanie działać dla nowych osób (dołączeni uczestnicy zostają).')) return;
    const nc = await api(`/api/admin/camps/${id}/code`, { body: {} }); S.d.camp = nc; $('#code').textContent = nc.accessCode; toast('Nowy kod: ' + nc.accessCode);
  };
  ({ routes: renderRoutes, people: renderPeople, live: renderLive, notif: renderNotif, settings: renderSettings }[tab] || renderRoutes)();
}
async function reloadCamp() { S.d = await api(`/api/admin/camps/${S.campId}`); }

// ---------- routes tab ----------
function renderRoutes() {
  const { camp, days, routes } = S.d;
  // every day of the camp is listed from its dates, with or without a route
  const len = Math.max(1, Math.round((Date.parse(camp.endDate) - Date.parse(camp.startDate)) / 864e5) + 1);
  const dayNums = [...new Set([...Array.from({ length: len }, (_, i) => i + 1), ...days.map((d) => d.day), ...routes.map((r) => r.day)])].sort((a, b) => a - b);
  $('#page').innerHTML = `
    <h2>Dni i trasy</h2><p class="lead">Dni obozu są tu od razu, według dat. „Edytuj” dodaje tytuł, opis i zdjęcie, a „Dodaj trasę” przy dniu wgrywa GPX. Możesz też wrzucić wszystkie pliki naraz — nazwa „D.2 v.1 - Tytuł” sama ustawi dzień i wariant.</p>
    ${camp.photoAlbum ? `<div class="albumbar"><span class="ic">${icon('image')}</span><div class="grow"><b>Zdjęcia dodają się same</b><div class="sub" id="albumWatch">Wrzucaj zdjęcia do albumu w Google Photos. Aplikacja sprawdza go co 10 minut, przypisuje zdjęcia do dni według daty zrobienia i wysyła uczestnikom powiadomienie.</div></div><button class="btn sm" id="albumNow">Sprawdź teraz</button></div>` : ''}
    <div class="drop" id="drop"><b>Przeciągnij tutaj pliki GPX</b>możesz wrzucić wszystkie naraz<br><button class="btn pri sm" id="pick">Wybierz pliki…</button><input type="file" id="file" accept=".gpx,application/gpx+xml" multiple hidden><div class="uplog" id="uplog"></div></div>
    ${dayNums.map((n) => dayCard(n, days.find((d) => d.day === n), routes.filter((r) => r.day === n), camp)).join('') || '<p class="empty">Nie ma jeszcze tras. Dodaj pierwsze pliki GPX.</p>'}
    <button class="btn" id="addDay">＋ Dodaj kolejny dzień</button><input type="file" id="dayfile" accept=".gpx,application/gpx+xml" multiple hidden>`;
  const drop = $('#drop'), file = $('#file');
  $('#pick').onclick = () => file.click();
  file.onchange = () => uploadFiles([...file.files]).finally(() => (file.value = ''));
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); uploadFiles([...e.dataTransfer.files].filter((f) => /\.gpx$/i.test(f.name))); };
  $$('[data-route]').forEach((b) => (b.onclick = () => routeSheet(b.dataset.route)));
  $$('[data-dl]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); CC.download(`/api/routes/${b.dataset.dl}/gpx`).then(CC.saveBlob).catch((err) => toast(err.message, 'err')); }));
  $$('[data-editday]').forEach((b) => (b.onclick = () => daySheet(+b.dataset.editday)));
  // GPX for one specific day: the day comes from the button, not from the file name
  const dayfile = $('#dayfile'); let forDay = 0;
  $$('[data-addgpx]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); forDay = +b.dataset.addgpx; dayfile.click(); }));
  dayfile.onchange = () => uploadFiles([...dayfile.files], forDay).finally(() => (dayfile.value = ''));
  $$('.daycard .dt').forEach((t) => (t.onclick = () => daySheet(+t.closest('.daycard').querySelector('[data-editday]').dataset.editday)));
  $('#addDay').onclick = () => daySheet((dayNums.at(-1) || 0) + 1);
  $$('[data-dpedit]').forEach((b) => (b.onclick = () => dayPhotosSheet(+b.dataset.dpedit)));
  // a click anywhere on the thumbnails opens the same manager
  $$('.dphotos .dstrip').forEach((st) => (st.onclick = () => dayPhotosSheet(+st.closest('.dphotos').dataset.dp)));
  const now = $('#albumNow');
  if (now) now.onclick = async () => {
    now.disabled = true; now.textContent = 'Sprawdzam…';
    await loadDayPhotos(true);
    now.disabled = false; now.textContent = 'Sprawdź teraz';
    const ck = S.dp?.check;
    toast(ck?.announced ? `${ck.announced.title}: wysłano powiadomienie` : ck?.first ? 'Album podłączony. Od teraz nowe zdjęcia będą ogłaszane' : 'Brak nowych zdjęć');
  };
  loadDayPhotos();
}

// ---------- photos of each day: links to the camp's Google Photos album (nothing uploaded) ----------
async function loadDayPhotos(fresh) {
  const camp = S.d.camp;
  if (!camp.photoAlbum) return;
  try { S.dp = await api(`/api/admin/camps/${camp.id}/dayphotos`, { body: { fresh } }); }
  catch (e) { $$('.dphotos .sub').forEach((x) => (x.textContent = e.message)); return; }
  const w = S.dp.watch, aw = $('#albumWatch');
  if (aw && w?.checkedAt) {
    const hm = (t) => new Date(t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    const ln = w.lastNew ? ` Ostatnio nowe: ${w.lastNew.total} (${new Date(w.lastNew.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}, ${hm(w.lastNew.at)}).` : '';
    aw.textContent = `Aplikacja sprawdza album co 10 minut, przypisuje zdjęcia do dni według daty zrobienia i wysyła uczestnikom powiadomienie. Ostatnie sprawdzenie: ${hm(w.checkedAt)}.${ln}`;
  }
  $$('.dphotos').forEach((el) => {
    const v = S.dp.days[el.dataset.dp] || { photos: [], picked: false };
    $('.sub', el).textContent = v.photos.length ? `${v.photos.length} ${v.picked ? '· wybrane przez Ciebie' : '· z dnia zdjęcia'}` : 'brak zdjęć z tego dnia';
    $('[data-dpedit]', el).textContent = v.photos.length ? 'Zarządzaj' : 'Dodaj z albumu';
    $('.dstrip', el).innerHTML = v.photos.slice(0, 12).map((p) => `<img referrerpolicy="no-referrer" data-src="${esc(p.u)}=w200-h200-c" alt="">`).join('') + (v.photos.length > 12 ? `<span class="more">+${v.photos.length - 12}</span>` : '');
    lazyThumbs(el, document);
  });
}

async function dayPhotosSheet(n) {
  const camp = S.d.camp;
  const v = S.dp?.days[n] || { photos: [], picked: false };
  let list = v.photos.slice();
  const s = sheet(`<h2>Zdjęcia · Dzień ${n} · ${fmtDay(camp.startDate, n)}</h2>
    <p class="lead">Uczestnicy zobaczą te zdjęcia przy tym dniu i mogą je pobrać. Zdjęcia zostają w albumie Google Photos — aplikacja zapisuje tylko linki.</p>
    <div class="toolbar" style="margin-bottom:12px"><button class="btn pri" id="dpadd">${icon('image')}Dodaj z albumu…</button><button class="btn" id="dpauto">Wg daty zdjęcia</button><button class="btn" id="dpclear">Usuń wszystkie</button><span class="grow"></span><span class="sub" id="dpcount"></span></div>
    <div class="albumgrid sel" id="dpg"></div>
    <div class="acts"><button class="btn" id="dpx">Anuluj</button><button class="btn pri" id="dpsave">Zapisz</button></div>`, { wide: true });
  const draw = () => {
    $('#dpcount', s.el).textContent = `${list.length} zdjęć`;
    $('#dpg', s.el).innerHTML = list.map((p, i) => `<div class="dpcell"><img referrerpolicy="no-referrer" data-src="${esc(p.u)}=w360-h240-c" alt=""><button class="rm" data-rm="${i}" aria-label="Usuń">${icon('x')}</button></div>`).join('') || '<div class="empty" style="grid-column:1/-1">Brak zdjęć — dodaj je z albumu.</div>';
    $$('[data-rm]', s.el).forEach((b) => (b.onclick = () => { list.splice(+b.dataset.rm, 1); draw(); }));
    lazyThumbs($('#dpg', s.el));
  };
  $('#dpadd', s.el).onclick = async () => { const add = await albumMultiPicker(camp.photoAlbum, list.map((p) => p.u)); if (add) { list = list.concat(add).sort((a, b) => a.t - b.t); draw(); } };
  $('#dpclear', s.el).onclick = () => { list = []; draw(); };
  let auto = false;
  $('#dpauto', s.el).onclick = () => { auto = true; s.close(); saveDayPhotos(n, null); };
  $('#dpx', s.el).onclick = s.close;
  $('#dpsave', s.el).onclick = () => { s.close(); saveDayPhotos(n, list); };
  draw();
}
async function saveDayPhotos(n, photos) {
  try { await api(`/api/admin/camps/${S.campId}/days/${n}/photos`, { method: 'PUT', body: { photos } }); toast(photos ? `Zapisano zdjęcia dnia ${n}` : `Dzień ${n}: zdjęcia z albumu wg daty`); await loadDayPhotos(); }
  catch (e) { toast(e.message, 'err'); }
}
// choose many photos from the album; resolves to the chosen photo objects or null
function albumMultiPicker(link, already) {
  return new Promise((resolve) => {
    let done = false; const chosen = new Set();
    const s = sheet(`<h2 id="amt">Album Google Photos</h2><p class="lead" id="amsub">Ładuję zdjęcia z albumu…</p><div class="albumgrid multi" id="amg"></div>
      <div class="acts"><button class="btn" id="amx">Anuluj</button><span style="flex:1"></span><button class="btn pri" id="amok" disabled>Dodaj</button></div>`, { wide: true });
    const finish = (v) => { if (!done) { done = true; resolve(v); } s.close(); };
    $('#amx', s.el).onclick = () => finish(null);
    api('/api/admin/album', { body: { url: link } }).then((a) => {
      $('#amt', s.el).textContent = a.title;
      const byDay = new Map(); a.photos.forEach((p) => { const k = new Date(p.t).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'long' }); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(p); });
      $('#amsub', s.el).textContent = `${a.photos.length} zdjęć · zaznacz kilka i naciśnij Dodaj`;
      $('#amg', s.el).innerHTML = [...byDay].map(([k, ps]) => `<div class="amday">${esc(k)} · ${ps.length}</div>` + ps.map((p) => { const has = already.includes(p.u); return `<button type="button" class="${has ? 'had' : ''}" data-i="${a.photos.indexOf(p)}" ${has ? 'disabled' : ''}><img referrerpolicy="no-referrer" data-src="${esc(p.u)}=w360-h240-c" alt=""><i>${icon('check')}</i></button>`; }).join('')).join('');
      lazyThumbs($('#amg', s.el));
      $$('#amg button[data-i]', s.el).forEach((b) => (b.onclick = () => { const i = +b.dataset.i; chosen.has(i) ? chosen.delete(i) : chosen.add(i); b.classList.toggle('on'); const ok = $('#amok', s.el); ok.disabled = !chosen.size; ok.textContent = chosen.size ? `Dodaj (${chosen.size})` : 'Dodaj'; }));
      $('#amok', s.el).onclick = () => finish([...chosen].map((i) => a.photos[i]));
    }).catch((e) => { $('#amsub', s.el).textContent = e.message; });
  });
}

function dayCard(n, d = {}, rs, camp) {
  const today = camp.today.during && camp.today.day === n;
  const empty = !rs.length && !d.title && !d.note && !d.cover;
  if (empty) return `<article class="daycard empty ${today ? 'today' : ''}">
    <div class="dayhead"><div class="dn">Dzień ${n} · ${fmtDay(camp.startDate, n)}${today ? ' · dziś' : ''}</div><div class="dt">Dzień ${n}</div></div>
    <div class="dayadd"><span class="hint">Pusty dzień</span><button class="btn sm" data-editday="${n}">${icon('chat')}Dodaj opis</button><button class="btn sm" data-addgpx="${n}">${icon('map')}Dodaj trasę (GPX)</button></div>
    ${camp.photoAlbum ? `<div class="dphotos" data-dp="${n}"><div class="dph"><b>${icon('image')}Zdjęcia</b><span class="sub">ładuję…</span><button class="link" data-dpedit="${n}">Zarządzaj</button></div><div class="dstrip"></div></div>` : ''}
  </article>`;
  const cover = d.cover || (rs.length ? PHOTOS[(n - 1) % PHOTOS.length] : '');
  return `<article class="daycard ${today ? 'today' : ''}">
    <div class="daycover ${cover ? '' : 'nocover'}" style="${cover ? `background-image:url('${esc(cover)}')` : ''}"><button class="edit" data-editday="${n}">Edytuj</button>
      <div class="dn">Dzień ${n} · ${fmtDay(camp.startDate, n)}${today ? ' · dziś' : ''}</div><div class="dt">${esc(d.title || (d.rest ? 'Odpoczynek' : 'Dzień ' + n))}</div></div>
    <div class="dayroutes">${d.note ? `<div class="dnote">${esc(d.note)}</div>` : ''}
      ${rs.map((r) => `<div class="vrow" data-route="${r.id}" style="cursor:pointer">
        <div class="vbadge">W${r.variant}</div>
        <div><div class="t">${esc(r.title)} ${r.version > 1 ? `<span class="pill acc">wersja ${r.version}</span>` : ''} ${r.group ? `<span class="pill">${esc(r.group)}</span>` : ''}</div>
          <div class="s num">${r.km} km · ↑ ${r.gain} m · max ${r.maxEle ?? '—'} m · ${r.wpts.length} pkt</div></div>
        <div class="mini">${profileSvg(r.profile, { h: 34, w: 150 })}</div>
        <div class="acts"><button class="btn" data-dl="${r.id}" title="Pobierz GPX">${icon('download')}GPX</button></div>
      </div>`).join('')}
      <div class="dayadd">${rs.length ? '' : `<span class="hint">${d.rest ? 'Dzień wolny — bez trasy' : 'Bez trasy'}</span>`}<button class="btn sm" data-addgpx="${n}">${icon('map')}${rs.length ? 'Dodaj wariant (GPX)' : 'Dodaj trasę (GPX)'}</button></div>
      ${camp.photoAlbum ? `<div class="dphotos" data-dp="${n}"><div class="dph"><b>${icon('image')}Zdjęcia</b><span class="sub">ładuję…</span><button class="link" data-dpedit="${n}">Zarządzaj</button></div><div class="dstrip"></div></div>` : ''}
    </div></article>`;
}

async function uploadFiles(files, forceDay = 0) {
  const log = $('#uplog');
  if (!files.length) return;
  log.innerHTML = '';
  const line = (h) => { const d = document.createElement('div'); d.innerHTML = h; log.appendChild(d); };
  for (const f of files) {
    try {
      const gpx = await readFile(f);
      // added at a day: that day, next free variant (W1, W2…), whatever the file is called
      const next = forceDay ? Math.max(0, ...S.d.routes.filter((r) => r.day === forceDay).map((r) => r.variant)) + 1 : 0;
      const pv = await api(`/api/admin/camps/${S.campId}/gpx/preview`, { body: { gpx, filename: f.name, ...(forceDay ? { day: forceDay, variant: next } : {}) } });
      if (forceDay) S.d.routes.push({ day: forceDay, variant: next });
      if (!pv.day) {
        const day = +prompt(`Nie rozpoznano dnia w nazwie „${f.name}”. Podaj numer dnia:`, '1');
        if (!day) { line(`${icon('skip')} ${esc(f.name)} — pominięto`); continue; }
        pv.day = day;
      }
      if (!pv.existing) {
        const r = await api(`/api/admin/camps/${S.campId}/routes`, { body: { gpx, filename: f.name, day: pv.day, variant: pv.variant } });
        line(`${icon('check')} Dzień ${r.route.day}, wariant ${r.route.variant}: <b>${esc(r.route.title)}</b> · ${r.route.km} km · ↑ ${r.route.gain} m`);
      } else if (pv.diff.same) {
        line(`＝ ${esc(f.name)} — identyczna z obecną wersją, pominięto`);
      } else {
        const res = await changeSheet(pv, gpx, f.name);
        line(res ? `${icon('repeat')} Dzień ${pv.day}, wariant ${pv.variant} — nowa wersja ${res.version}${res.notification ? ', powiadomienie wysłane' : ''}` : `${icon('skip')} ${esc(f.name)} — anulowano zmianę`);
      }
    } catch (e) { line(`${icon('x')} ${esc(f.name)}: ${esc(e.message)}`); }
  }
  await reloadCamp();
  const keep = log.innerHTML; renderRoutes(); $('#uplog').innerHTML = keep;
}

function sheet(html, { wide } = {}) {
  const b = document.createElement('div');
  b.className = 'backdrop';
  b.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" ${wide ? 'style="max-width:860px"' : ''}><div class="grab"></div><button class="sheet-x" aria-label="Zamknij">${icon('x')}</button>${html}</div>`;
  document.body.appendChild(b);
  const close = () => b.remove();
  b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('.sheet-x')) close(); });
  document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  return { el: b, close };
}

function trackMap(el, layers) {
  const map = L.map(el, { zoomControl: true, attributionControl: true });
  const bl = baseLayers(L); bl['Teren'].addTo(map); L.control.layers(bl, null, { position: 'topright' }).addTo(map);
  const group = L.featureGroup(layers);
  map.fitBounds(group.getBounds(), { padding: [20, 20] }); // the map needs a view before layers are added
  group.addTo(map);
  setTimeout(() => { map.invalidateSize(); map.fitBounds(group.getBounds(), { padding: [20, 20] }); }, 50);
  return map;
}
const ll = (track) => track.map((p) => [p[0], p[1]]);

function changeSheet(pv, gpx, filename) {
  return new Promise((resolve) => {
    const ex = pv.existing, d = pv.diff;
    const groups = [...new Set(S.people.map((p) => p.group).filter(Boolean))];
    const sgn = (v, u) => `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '+' : ''}${v} ${u}</span>`;
    const s = sheet(`<h2>Zmiana trasy · dzień ${pv.day}, wariant ${pv.variant}</h2>
      <div class="diff"><div><small>Dystans</small><b class="num">${pv.km} km</b>${sgn(d.km, 'km')} <small>było ${ex.km}</small></div>
        <div><small>Przewyższenie</small><b class="num">${pv.gain} m</b>${sgn(d.gain, 'm')} <small>było ${ex.gain}</small></div>
        <div><small>Zmieniony fragment</small><b class="num">${Math.round(d.changedShare * 100)}%</b><small>${d.firstChangeKm != null ? 'od ok. ' + d.firstChangeKm.toFixed(1) + ' km' : ''}</small></div></div>
      <div id="cmap"></div><div class="legend"><span><i style="background:#8E8E93"></i>Obecna wersja ${ex.version}</span><span><i style="background:var(--acc)"></i>Nowa wersja ${ex.version + 1}</span></div>
      <label class="field"><span>Wiadomość do uczestników (co się zmieniło i dlaczego)</span><textarea id="cmsg" placeholder="np. Droga GC-60 zamknięta po osuwisku — objazd przez Fataga."></textarea></label>
      <div class="sec-h" style="margin-left:4px">Powiadom</div>
      <div class="radios"><label><input type="radio" name="tg" value="all" checked> Wszystkich</label>${groups.map((g) => `<label><input type="radio" name="tg" value="group:${esc(g)}"> Grupa ${esc(g)}</label>`).join('')}<label><input type="radio" name="tg" value="none"> Nikogo (cicha poprawka)</label></div>
      <div class="acts"><button class="btn" id="cno">Anuluj</button><button class="btn pri" id="cok">Opublikuj nową wersję</button></div>`, { wide: true });
    trackMap($('#cmap', s.el), [L.polyline(ll(ex.track), { color: '#8E8E93', weight: 6, opacity: .7 }), L.polyline(ll(pv.track), { color: '#FF5A1F', weight: 4 })]);
    $('#cno', s.el).onclick = () => { s.close(); resolve(null); };
    $('#cok', s.el).onclick = async (e) => {
      e.target.disabled = true;
      const tg = $('input[name=tg]:checked', s.el).value;
      try {
        const r = await api(`/api/admin/camps/${S.campId}/routes`, { body: { gpx, filename, day: pv.day, variant: pv.variant, message: $('#cmsg', s.el).value, notify: tg !== 'none', target: tg === 'none' ? 'all' : tg } });
        s.close(); resolve(r);
      } catch (err) { toast(err.message, 'err'); e.target.disabled = false; }
    };
  });
}

async function routeSheet(id) {
  const r = await api(`/api/admin/routes/${id}`);
  const s = sheet(`<h2>Dzień ${r.day} · wariant ${r.variant}</h2>
    <div id="rmap"></div>
    <div style="height:90px;margin-bottom:14px">${profileSvg(r.profile, { h: 90, marks: r.wpts, km: r.km })}</div>
    <div class="grid2"><label class="field"><span>Nazwa</span><input id="rt" value="${esc(r.title)}"></label><label class="field"><span>Dla grupy (opcjonalnie)</span><input id="rg" value="${esc(r.group)}" placeholder="np. Szybka"></label>
    <label class="field"><span>Dzień</span><input id="rd" type="number" min="1" value="${r.day}"></label><label class="field"><span>Wariant</span><input id="rv" type="number" min="1" value="${r.variant}"></label></div>
    <label class="field"><span>Trasa w Strava (opcjonalnie)</span><input id="rs" type="url" inputmode="url" value="${esc(r.stravaRoute || '')}" placeholder="https://www.strava.com/routes/…"></label>
    <p class="sec-f" style="margin:-6px 4px 14px">Uczestnicy otworzą ją w Strava jednym przyciskiem i zapiszą na licznik.</p>
    <div class="sec-h" style="margin-left:4px">Punkty na trasie</div>
    <div class="list">${r.wpts.map((w) => { const [ic, c, l] = wpInfo(w); return `<div class="row"><span class="wp" style="--c:${c}">${ic}</span><div class="grow">${esc(w.name)}${l !== w.name ? `<div class="sub">${l}</div>` : ''}</div><span class="num sub">${w.km} km</span></div>`; }).join('') || '<div class="row sub">Brak punktów w pliku GPX</div>'}</div>
    <div class="sec-h" style="margin-left:4px">Historia wersji</div>
    <div class="list">${r.versions.map((v) => `<div class="row"><b>v${v.version}</b><div class="grow">${v.km} km · ↑ ${v.gain} m<div class="sub">${esc(v.note || '')}</div></div><span class="sub">${new Date(v.created_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</span></div>`).join('')}</div>
    <div class="acts"><button class="btn red" id="rdel">Usuń trasę</button><span style="flex:1"></span>
      <button class="btn" id="rrep">Wgraj nową wersję…</button><input type="file" id="rfile" accept=".gpx" hidden>
      <button class="btn" id="rgpx">Pobierz GPX</button>${r.stravaRoute ? `<a class="btn" target="_blank" rel="noopener" href="${esc(r.stravaRoute)}">Strava</a>` : ''}
      <button class="btn pri" id="rsave">Zapisz</button></div>`, { wide: true });
  const layers = [L.polyline(ll(r.track), { color: '#FF5A1F', weight: 4 })];
  r.wpts.forEach((w) => { const [ic, c] = wpInfo(w); layers.push(L.marker([w.lat, w.lon], { icon: L.divIcon({ className: 'wp-ic', html: `<div class="wp" style="--c:${c}">${ic}</div>`, iconSize: [26, 26] }) }).bindTooltip(esc(w.name))); });
  layers.push(L.circleMarker(r.track[0], { radius: 7, color: '#fff', weight: 3, fillColor: '#34C759', fillOpacity: 1 }).bindTooltip('Start'));
  trackMap($('#rmap', s.el), layers);
  $('#rsave', s.el).onclick = async () => {
    try { await api(`/api/admin/routes/${id}`, { method: 'PATCH', body: { title: $('#rt', s.el).value, group: $('#rg', s.el).value, day: +$('#rd', s.el).value, variant: +$('#rv', s.el).value, stravaRoute: $('#rs', s.el).value.trim() } }); s.close(); await reloadCamp(); renderRoutes(); toast('Zapisano'); }
    catch (e) { toast(e.message, 'err'); }
  };
  $('#rdel', s.el).onclick = async () => { if (!confirm(`Usunąć trasę „${r.title}”? Uczestnicy przestaną ją widzieć.`)) return; await api(`/api/admin/routes/${id}`, { method: 'DELETE' }); s.close(); await reloadCamp(); renderRoutes(); toast('Usunięto trasę'); };
  $('#rgpx', s.el).onclick = () => CC.download(`/api/routes/${id}/gpx`).then(CC.saveBlob).catch((e) => toast(e.message, 'err'));
  $('#rrep', s.el).onclick = () => $('#rfile', s.el).click();
  $('#rfile', s.el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const gpx = await readFile(f);
      const pv = await api(`/api/admin/camps/${S.campId}/gpx/preview`, { body: { gpx, filename: f.name, day: r.day, variant: r.variant } });
      if (pv.diff?.same) return toast('Ten plik jest identyczny z obecną wersją');
      s.close();
      const res = await changeSheet(pv, gpx, f.name);
      if (res) { toast(`Opublikowano wersję ${res.version}${res.notification ? ' i wysłano powiadomienie' : ''}`); await reloadCamp(); renderRoutes(); }
    } catch (err) { toast(err.message, 'err'); }
  };
}

// Google throttles bursts of image requests (HTTP 429): load only visible thumbnails, 6 at a time, retrying failures
const thumbQ = { queue: [], busy: 0 };
function pumpThumbs() {
  while (thumbQ.busy < 6 && thumbQ.queue.length) {
    const img = thumbQ.queue.shift(); if (!img.isConnected) continue; thumbQ.busy++;
    const tries = +(img.dataset.tries || 0);
    img.onload = () => { thumbQ.busy--; pumpThumbs(); };
    img.onerror = () => { thumbQ.busy--; img.dataset.tries = tries + 1; if (tries < 4) setTimeout(() => { thumbQ.queue.push(img); pumpThumbs(); }, 800 * (tries + 1)); pumpThumbs(); };
    img.src = img.dataset.src + (tries ? `#r${tries}` : '');
  }
}
function lazyThumbs(root, scrollRoot = root) {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); thumbQ.queue.push(e.target); pumpThumbs(); } }), { root: scrollRoot === document ? null : scrollRoot, rootMargin: '300px' });
  $$('img[data-src]', root).forEach((im) => io.observe(im));
}

// pick a photo from the camp's shared Google Photos album; resolves to an image link (2048 px wide) or null
function albumPicker(links) {
  if (typeof links === 'string') links = [{ label: 'Album', link: links }];
  let link = links[0].link;
  return new Promise((resolve) => {
    let done = false;
    const s = sheet(`<h2 id="alt">Album Google Photos</h2><p class="lead" id="alsub">Ładuję zdjęcia z albumu…</p>${links.length > 1 ? `<div class="seg" id="alsw">${links.map((l, i) => `<button type="button" class="${i ? '' : 'on'}" data-i="${i}">${esc(l.label)}</button>`).join('')}</div>` : ''}<div class="albumgrid" id="alg"></div>
      <div class="acts"><button class="btn" id="alref">Odśwież album</button><span style="flex:1"></span><button class="btn" id="alx">Zamknij</button></div>`, { wide: true });
    const finish = (v) => { if (!done) { done = true; resolve(v); } s.close(); };
    $('#alx', s.el).onclick = () => finish(null);
    const load = async (fresh) => {
      $('#alsub', s.el).textContent = 'Ładuję zdjęcia z albumu…'; $('#alg', s.el).innerHTML = '';
      try {
        const a = await api('/api/admin/album', { body: { url: link, fresh } });
        $('#alt', s.el).textContent = a.title;
        const tab = $(`#alsw button[data-i="${links.findIndex((l) => l.link === link)}"]`, s.el); if (tab) tab.textContent = a.title;
        $('#alsub', s.el).innerHTML = `${a.photos.length} zdjęć · kliknij, żeby wybrać · <a href="${esc(a.link)}" target="_blank" rel="noopener">otwórz album</a>`;
        $('#alg', s.el).innerHTML = a.photos.map((p) => `<button type="button" data-u="${esc(p.u)}" aria-label="Zdjęcie z albumu"><img referrerpolicy="no-referrer" decoding="async" data-src="${esc(p.u)}=w360-h240-c" alt=""></button>`).join('');
        lazyThumbs($('#alg', s.el));
        $$('#alg button', s.el).forEach((b) => (b.onclick = () => finish(b.dataset.u + '=w2048')));
      } catch (e) { $('#alsub', s.el).textContent = e.message; }
    };
    $('#alref', s.el).onclick = () => load(true);
    links.forEach((l, i) => { if (i) api('/api/admin/album', { body: { url: l.link } }).then((a) => { const t = $(`#alsw button[data-i="${i}"]`, s.el); if (t) t.textContent = a.title; }).catch(() => {}); });
    $$('#alsw button', s.el).forEach((b) => (b.onclick = () => { $$('#alsw button', s.el).forEach((x) => x.classList.toggle('on', x === b)); link = links[+b.dataset.i].link; load(false); }));
    load(false);
  });
}

// small preview of a Google Photos image (the saved link is the 2048 px one)
const thumb = (u) => String(u).replace(/=w2048$/, '=w360-h240-c');

function coverPicker(current, el, albumLinks = () => albumsOf()) {
  let val = current;
  const draw = () => {
    // old stock photos are gone from the choice: covers come from the camp's album or an own upload
    el.innerHTML = `<label class="fromalbum">${icon('image')}Z albumu…</label>` + [].map((p) => `<button type="button" class="${p === val ? 'on' : ''}" style="background-image:url('${p}')" data-p="${p}" aria-label="Zdjęcie"></button>`).join('') +
      (val ? `<button type="button" class="on" style="background-image:url('${esc(thumb(val))}')"></button>` : '') +
      `<label>Własne zdjęcie…<input type="file" accept="image/*" hidden></label>`;
    $$('button[data-p]', el).forEach((b) => (b.onclick = () => { val = b.dataset.p; draw(); }));
    $('.fromalbum', el).onclick = async () => {
      const links = albumLinks();
      if (!links.length) { toast('Najpierw wklej link do albumu Google Photos w ustawieniach obozu', 'err'); return; }
      const u = await albumPicker(links); if (u) { val = u; draw(); }
    };
    $('input', el).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const { url } = await api('/api/admin/upload', { body: { dataUrl: await photoDataUrl(f) } }); val = url; draw(); }
      catch (err) { toast(err.message, 'err'); }
    };
  };
  draw();
  return () => val;
}

function daySheet(n) {
  const d = S.d.days.find((x) => x.day === n) || { day: n };
  const s = sheet(`<h2>Dzień ${n} · ${fmtDay(S.d.camp.startDate, n)}</h2>
    <label class="field"><span>Tytuł dnia</span><input id="dt" value="${esc(d.title || '')}" placeholder="np. Dach wyspy"></label>
    <label class="field"><span>Opis dla uczestników</span><textarea id="dn" placeholder="Co warto wiedzieć: kawa, woda, ubiór, trudne zjazdy…">${esc(d.note || '')}</textarea></label>
    <div class="list"><div class="row"><div class="grow">Dzień odpoczynku</div><input type="checkbox" class="sw" id="dr" ${d.rest ? 'checked' : ''}></div></div>
    <div class="sec-h" style="margin-left:4px">Zdjęcie</div><div class="coverpick" id="cp"></div>
    <div class="acts"><button class="btn" id="dx">Anuluj</button><button class="btn pri" id="ds">Zapisz</button></div>`);
  const getCover = coverPicker(d.cover, $('#cp', s.el));
  $('#dx', s.el).onclick = s.close;
  $('#ds', s.el).onclick = async () => {
    try { S.d.days = await api(`/api/admin/camps/${S.campId}/days/${n}`, { method: 'PUT', body: { title: $('#dt', s.el).value, note: $('#dn', s.el).value, rest: $('#dr', s.el).checked, cover: getCover() } }); s.close(); renderRoutes(); toast('Zapisano dzień ' + n); }
    catch (e) { toast(e.message, 'err'); }
  };
}

// ---------- people tab ----------
async function renderPeople() {
  $('#page').innerHTML = `<h2>Uczestnicy</h2><p class="lead">Uczestnicy dołączają sami: instalują aplikację Bartas Live na iPhonie i wpisują kod obozu. Tu ustawisz grupę, rolę obsługi i telefon.</p>
    <div class="toolbar"><input class="input" id="pq" placeholder="Szukaj…" style="max-width:260px"><span class="grow"></span><button class="btn" id="padd">Kopiuj zaproszenie z kodem</button></div>
    <div id="ptbl"><p class="empty">Ładowanie…</p></div>`;
  await loadPeople();
  $('#pq').oninput = drawPeople;
  $('#padd').onclick = () => $('#copyInv').click();
}
async function loadPeople() { S.people = await api(`/api/admin/camps/${S.campId}/participants`); drawPeople(); }
function drawPeople() {
  const qv = ($('#pq')?.value || '').toLowerCase();
  const list = S.people.filter((p) => p.name.toLowerCase().includes(qv));
  const groups = [...new Set(S.people.map((p) => p.group).filter(Boolean))];
  $('#ptbl').innerHTML = list.length ? `<datalist id="grps">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="tblwrap"><table class="tbl ptbl"><thead><tr><th>Osoba</th><th>Grupa</th><th>Rola</th><th>Telefon</th><th>Pozycja</th><th class="r">Bateria</th><th class="r">Km</th><th>Push</th><th>Strava</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr data-id="${p.id}"><td style="white-space:nowrap"><span class="av" style="background:${p.color}">${esc(initials(p.name))}</span><input data-f="name" value="${esc(p.name)}" class="nm"></td>
      <td><input data-f="group" list="grps" value="${esc(p.group)}" placeholder="—"></td>
      <td><select data-f="role"><option value="rider" ${p.role === 'rider' ? 'selected' : ''}>uczestnik</option><option value="staff" ${p.role === 'staff' ? 'selected' : ''}>obsługa</option></select></td>
      <td><input data-f="phone" value="${esc(p.phone)}" placeholder="—"></td>
      <td>${!p.sharing ? '<span class="pill">ukryta</span>' : p.position ? `<span class="pill ${p.position.stale ? 'red' : 'green'}">${ago(p.position.ts)}</span>` : '<span class="sub" style="color:var(--muted)">jeszcze brak</span>'}</td>
      <td class="num r">${p.position?.battery != null ? Math.round(p.position.battery * 100) + '%' : '—'}</td>
      <td class="num r">${(+p.km || 0).toFixed(1)}</td><td>${p.push ? 'tak' : '—'}</td>
      <td>${p.strava ? `<a href="${esc(p.strava)}" target="_blank" rel="noopener">${esc(p.stravaName || 'profil')}</a>` : '—'}</td>
      <td class="r"><button class="iconbtn" data-del="${p.id}" title="Usuń uczestnika" aria-label="Usuń uczestnika">${icon('x')}</button></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty">Nikt jeszcze nie dołączył. Wyślij uczestnikom zaproszenie z kodem (przycisk u góry).</p>';
  $$('#ptbl [data-f]').forEach((inp) => (inp.onchange = async () => {
    const id = inp.closest('tr').dataset.id;
    try { await api(`/api/admin/participants/${id}`, { method: 'PATCH', body: { [inp.dataset.f]: inp.value } }); const p = S.people.find((x) => x.id === id); p[inp.dataset.f] = inp.value; toast('Zapisano'); }
    catch (e) { toast(e.message, 'err'); }
  }));
  $$('#ptbl [data-del]').forEach((b) => (b.onclick = async () => {
    const p = S.people.find((x) => x.id === b.dataset.del);
    if (!confirm(`Usunąć ${p.name} z obozu? Straci dostęp do aplikacji.`)) return;
    await api(`/api/admin/participants/${p.id}`, { method: 'DELETE' }); loadPeople();
  }));
}

// ---------- live tab ----------
async function renderLive() {
  const data = await api(`/api/admin/camps/${S.campId}/live`);
  $('#page').outerHTML = `<section class="livewrap" id="page"><div id="lmap"></div><aside>
    <div class="lhead"><b>${data.day.during ? `Dzień ${data.day.day}` : 'Poza dniami obozu'}</b><span class="sub" id="lcount" style="color:var(--muted)"></span></div>
    <div class="alerts" id="alerts"></div><div id="lrows"></div></aside></section>`;
  const map = L.map('lmap').setView([27.93, -15.6], 10);
  const bl = baseLayers(L); bl['Mapa'].addTo(map); L.control.layers(bl, null, { position: 'topright' }).addTo(map);
  const colors = ['#FF5A1F', '#7048e8', '#1971c2', '#2f9e44'];
  const routeLayers = data.routes.map((r, i) => L.polyline(ll(r.track), { color: colors[i % 4], weight: 4, opacity: .75 }).bindTooltip(esc(r.title)).addTo(map));
  S.live = { map, markers: new Map(), pos: new Map(data.positions.map((p) => [p.id, p])) };
  const pts = data.positions.filter((p) => p.lat != null).map((p) => [p.lat, p.lon]);
  const all = L.featureGroup([...routeLayers, ...pts.map((p) => L.marker(p))]);
  if (all.getLayers().length) map.fitBounds(all.getBounds(), { padding: [30, 30], maxZoom: 14 }); else map.setView([27.93, -15.6], 10);
  drawLive();
  drawAlerts();
}
function drawLive() {
  if (!S.live || !$('#lrows')) return;
  const { map, markers, pos } = S.live;
  const list = [...pos.values()].map((p) => ({ ...p, stale: p.ts ? (Date.now() - p.ts) / 60000 > 10 : null }));
  for (const p of list) {
    if (p.lat == null || !p.sharing) { markers.get(p.id)?.remove(); markers.delete(p.id); continue; }
    let m = markers.get(p.id);
    if (!m) { m = L.marker([p.lat, p.lon], { icon: riderIcon(L, p, { stale: p.stale }) }).addTo(map); markers.set(p.id, m); }
    else { m.setLatLng([p.lat, p.lon]); m.setIcon(riderIcon(L, p, { stale: p.stale })); }
    m.bindTooltip(`<b>${esc(p.name)}</b><br>${ago(p.ts)}${p.speed != null ? ` · ${Math.round(p.speed * 3.6)} km/h` : ''}${p.battery != null ? ` · bateria ${Math.round(p.battery * 100)}%` : ''}`);
  }
  list.sort((a, b) => (b.stale === true) - (a.stale === true) || (b.ts || 0) - (a.ts || 0));
  const on = list.filter((p) => p.ts && !p.stale && p.sharing).length;
  $('#lcount').textContent = `${on} z ${list.length} na mapie`;
  $('#lrows').innerHTML = list.map((p) => `<div class="lrow ${p.stale ? 'stale' : ''}" data-id="${p.id}"><span class="av" style="background:${p.color}">${esc(initials(p.name))}</span>
    <div class="grow"><div class="n">${esc(p.name)} ${p.role === 'staff' ? '<span class="pill">obsługa</span>' : ''}</div><div class="s">${!p.sharing ? 'lokalizacja ukryta' : !p.ts ? 'brak pozycji' : (p.stale ? 'brak sygnału · ' : '') + ago(p.ts) + (p.speed != null && !p.stale ? ` · ${Math.round(p.speed * 3.6)} km/h` : '')}${p.battery != null ? ` · bateria ${Math.round(p.battery * 100)}%` : ''}</div></div>
    ${p.phone ? `<a class="btn sm" href="tel:${esc(p.phone)}" onclick="event.stopPropagation()" aria-label="Zadzwoń">${icon('phone')}</a>` : ''}</div>`).join('');
  $$('#lrows .lrow').forEach((r) => (r.onclick = () => { const p = pos.get(r.dataset.id); if (p?.lat != null) { map.setView([p.lat, p.lon], 15); markers.get(p.id)?.openTooltip(); showTrail(p.id); } }));
}
let trailLayer;
async function showTrail(id) {
  const pts = await api(`/api/admin/participants/${id}/trail`);
  trailLayer?.remove();
  if (pts.length > 1 && S.live) trailLayer = L.polyline(pts.map((p) => [p[0], p[1]]), { color: S.live.pos.get(id)?.color || '#000', weight: 3, dashArray: '4 6' }).addTo(S.live.map);
}
function drawAlerts() {
  const el = $('#alerts'); if (!el) return;
  el.innerHTML = S.alerts.slice(0, 8).map((a, i) => `<div class="alert ${a.kind}" data-i="${i}"><b>${esc(a.title)}</b>${esc(a.body || '')}<br><small>${time(a.ts)}</small></div>`).join('');
  $$('.alert', el).forEach((d) => (d.onclick = () => { const a = S.alerts[+d.dataset.i]; if (a.lat != null && S.live) S.live.map.setView([a.lat, a.lon], 15); if (a.pid) showTrail(a.pid); }));
}
setInterval(() => { if (S.tab === 'live') drawLive(); }, 30000);

// ---------- live stream ----------
function stream(campId) {
  S.es?.close(); S.es = null;
  if (!campId) return;
  const es = new EventSource(`/api/admin/stream?camp=${campId}`);
  S.es = es;
  es.addEventListener('position', (e) => { const p = JSON.parse(e.data); if (S.live) { S.live.pos.set(p.id, { ...(S.live.pos.get(p.id) || {}), ...p, sharing: true }); if (S.tab === 'live') drawLive(); } });
  es.addEventListener('hidden', (e) => { const { id } = JSON.parse(e.data); const p = S.live?.pos.get(id); if (p) { p.sharing = false; drawLive(); } });
  es.addEventListener('left', (e) => { const { id } = JSON.parse(e.data); S.live?.pos.delete(id); S.live?.markers.get(id)?.remove(); drawLive(); });
  es.addEventListener('joined', (e) => { const p = JSON.parse(e.data); toast(`${p.name} dołączył(a) do obozu`); if (S.tab === 'people') loadPeople(); if (S.live) S.live.pos.set(p.id, { ...p, sharing: true }); });
  es.addEventListener('alert', (e) => {
    const a = { ...JSON.parse(e.data), ts: Date.now() };
    S.alerts.unshift(a); drawAlerts();
    toast(`${a.title}`, a.kind === 'sos' ? 'err' : '');
    if (document.hidden && Notification.permission === 'granted') new Notification(a.title, { body: a.body, icon: '../img/icon-192.png', requireInteraction: a.kind === 'sos' });
    if (a.kind === 'sos') { try { new AudioContext().resume(); } catch {} }
  });
  es.addEventListener('read', () => { if (S.tab === 'notif') loadHistory(); });
  es.addEventListener('notification', () => { if (S.tab === 'notif') loadHistory(); });
}

// ---------- notifications tab ----------
const TEMPLATES = [
  ['meeting', 'Zbiórka', 'Zbiórka za 15 minut', 'Spotykamy się przed hotelem. Pełne bidony, naładowane telefony!'],
  ['regroup', 'Czekamy', 'Czekamy na wszystkich', 'Grupa czeka na szczycie — nie spiesz się, jedź bezpiecznie.'],
  ['coffee', 'Kawa', 'Postój na kawę', 'Zatrzymujemy się na kawę w najbliższej miejscowości.'],
  ['weather', 'Pogoda', 'Zmiana pogody', 'Na górze wieje i jest chłodno — zabierz kurtkę i rękawki.'],
  ['info', 'Bus', 'Bus wsparcia', 'Bus czeka na rozjeździe tras. Można zostawić rzeczy.'],
];
async function renderNotif() {
  if (!S.people.length) S.people = await api(`/api/admin/camps/${S.campId}/participants`);
  const groups = [...new Set(S.people.map((p) => p.group).filter(Boolean))];
  const rules = S.d.camp.rules;
  const RULES = [
    ['routeChange', 'Zmiana trasy', 'Gdy wgrasz nową wersję GPX — z opisem zmian'],
    ['morning', 'Poranny plan dnia', 'Godzinę przed zbiórką: trasa, warianty, miejsce'],
    ['stale', 'Brak pozycji uczestnika', 'Alert dla Ciebie i obsługi, gdy ktoś w ruchu znika na 10 min'],
    ['offRoute', 'Zjazd z trasy', 'Alert, gdy ktoś jest ponad 300 m od tras dnia'],
    ['battery', 'Ostrzeżenie o baterii', 'Alert, gdy telefon uczestnika ma ≤ 15%'],
    ['finish', 'Podsumowanie dnia', 'O 19:00: ile km przejechała grupa'],
  ];
  $('#page').innerHTML = `<div class="ncols"><div>
    <h2>Wyślij wiadomość</h2><p class="lead">Trafia na telefony jako powiadomienie i zostaje w aplikacji. Garmin pokaże ją na liczniku. Wahoo pokazuje tylko SMS-y i komunikatory — dla nich użyj „Wyślij też na WhatsApp” przy wysłanej wiadomości.</p>
    <div class="tpl">${TEMPLATES.map((t, i) => `<button class="btn sm" data-tpl="${i}">${t[1]}</button>`).join('')}</div>
    <label class="field"><span>Tytuł</span><input id="nt" maxlength="80"></label>
    <label class="field"><span>Treść</span><textarea id="nb" maxlength="500"></textarea></label>
    <label class="field"><span>Do kogo</span><select id="ntg"><option value="all">Wszyscy (${S.people.length})</option>${groups.map((g) => `<option value="group:${esc(g)}">Grupa ${esc(g)}</option>`).join('')}<option value="staff">Tylko obsługa</option>${S.people.map((p) => `<option value="p:${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
    <div class="list"><div class="row"><div class="grow">Pilne<div class="sub">Dźwięk i wibracja, zostaje na ekranie blokady</div></div><input type="checkbox" class="sw" id="nu"></div></div>
    <button class="btn pri" id="nsend">Wyślij</button>
    <h2 style="margin-top:34px">Automatyczne powiadomienia</h2><p class="lead">Aplikacja wysyła je sama, na podstawie lokalizacji telefonów i planu dnia.</p>
    <div class="list rules">${RULES.map(([k, t, d]) => `<div class="row"><div class="grow">${t}<div class="sub">${d}</div></div><input type="checkbox" class="sw" data-rule="${k}" ${rules[k] ? 'checked' : ''}></div>`).join('')}
      <div class="row"><div class="grow">SOS od uczestnika<div class="sub">Zawsze włączone — natychmiast do Ciebie i obsługi, z pozycją</div></div><input type="checkbox" class="sw" checked disabled></div></div>
    </div><div><h2>Wysłane</h2><p class="lead">Ile osób przeczytało.</p><div class="list hist" id="hist"></div></div></div>`;
  $$('[data-tpl]').forEach((b) => (b.onclick = () => { const t = TEMPLATES[+b.dataset.tpl]; $('#nt').value = t[2]; $('#nb').value = t[3]; $('#nt').dataset.kind = t[0]; }));
  $('#nsend').onclick = async (e) => {
    e.target.disabled = true;
    try { await api(`/api/admin/camps/${S.campId}/notifications`, { body: { title: $('#nt').value, body: $('#nb').value, target: $('#ntg').value, urgent: $('#nu').checked, kind: $('#nt').dataset.kind || 'info' } }); $('#nt').value = $('#nb').value = ''; delete $('#nt').dataset.kind; toast('Wysłano'); loadHistory(); }
    catch (err) { toast(err.message, 'err'); }
    e.target.disabled = false;
  };
  $$('[data-rule]').forEach((c) => (c.onchange = async () => { S.d.camp.rules = await api(`/api/admin/camps/${S.campId}/rules`, { method: 'PUT', body: { [c.dataset.rule]: c.checked } }); toast(c.checked ? 'Włączono' : 'Wyłączono'); }));
  loadHistory();
}
async function loadHistory() {
  const h = await api(`/api/admin/camps/${S.campId}/notifications`);
  const el = $('#hist'); if (!el) return;
  el.innerHTML = h.map((n) => `<div class="row"><span class="k">${kindIcon(n.kind)}</span><div class="grow"><b>${esc(n.title)}</b> ${n.urgent ? '<span class="pill red">pilne</span>' : ''} ${n.sender === 'auto' ? '<span class="pill">auto</span>' : ''}<div class="sub">${esc(n.body)}</div>
    <div class="bar"><i style="width:${n.recipients ? Math.round((n.reads / n.recipients) * 100) : 0}%"></i></div><div class="sub">przeczytało ${n.reads} z ${n.recipients} · ${new Date(n.created_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</div>${n.sender === 'auto' ? '' : `<a class="btn sm" style="margin-top:8px" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`*${n.title}*${n.body ? '\n' + n.body : ''}`)}">Wyślij też na WhatsApp</a>`}</div></div>`).join('') || '<div class="row sub">Jeszcze nic nie wysłano.</div>';
}

// ---------- settings ----------
function campForm(c = {}) {
  return `<label class="field"><span>Nazwa</span><input id="cn" value="${esc(c.name || '')}" placeholder="np. Gran Canaria · marzec 2027"></label>
    <div class="grid2"><label class="field"><span>Grupa w menu</span><input id="cr" list="regs" value="${esc(c.region || S.regions[0])}"><datalist id="regs">${S.regions.map((r) => `<option value="${esc(r)}">`).join('')}</datalist></label>
    <label class="field"><span>Miejsce</span><input id="cpl" value="${esc(c.place || '')}"></label>
    <label class="field"><span>Przylot (początek obozu)</span><input id="ca" type="date" value="${esc(c.arriveDate || '')}"></label><label class="field"><span>Wylot (koniec obozu)</span><input id="cw" type="date" value="${esc(c.departDate || '')}"></label>
    <label class="field"><span>Pierwszy dzień jazdy (Dzień 1)</span><input id="cs" type="date" value="${esc(c.startDate || '')}"></label><label class="field"><span>Ostatni dzień jazdy</span><input id="ce" type="date" value="${esc(c.endDate || '')}"></label>
    <p class="sec-f span2" style="margin:-6px 4px 6px">Dni jazdy ustawiają się same: dzień po przylocie i dzień przed wylotem. Możesz je zmienić.</p>
    <label class="field"><span>Strefa czasowa</span><select id="ctz">${TZS.map((t) => `<option ${t === (c.tz || 'Europe/Madrid') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="field"><span>Telefon alarmowy organizatora</span><input id="cph" type="tel" value="${esc(c.emergencyPhone || '')}"></label>
    <label class="field"><span>Godzina zbiórki</span><input id="cmt" type="time" value="${esc(c.meetingTime || '08:30')}"></label><label class="field"><span>Miejsce zbiórki</span><input id="cmp" value="${esc(c.meetingPoint || '')}"></label></div>
    <label class="field"><span>Opis</span><textarea id="cd">${esc(c.description || '')}</textarea></label>
    <label class="field"><span>Album z tego wyjazdu (Google Photos)</span><input id="cal" type="url" inputmode="url" value="${esc(c.photoAlbum || '')}" placeholder="Wklej link „Udostępnij” do albumu (photos.app.goo.gl/… albo photos.google.com/share/…)"></label>
    <p class="sec-f" style="margin:-6px 4px 14px">Wrzucasz tu zdjęcia w trakcie obozu. Same trafiają do dni według daty zrobienia, a uczestnicy dostają powiadomienie. Możesz dodać później.</p>
    <div class="field"><span>Albumy ze zdjęciami do wyboru (np. z poprzednich obozów w tym miejscu)</span><div id="cal2list">${coverAlbumRows(c)}</div>
    <button type="button" class="btn sm" id="cal2add" style="margin-top:8px">＋ Dodaj kolejny album</button></div>
    <p class="sec-f" style="margin:6px 4px 14px">Tylko do wybierania zdjęcia obozu i zdjęć dni. Możesz dodać kilka. Uczestnicy nie dostają zdjęć z tych albumów.</p>
    <div class="sec-h" style="margin-left:4px">Zdjęcie obozu</div><div class="coverpick" id="ccp"></div>`;
}
function wireDates(el) {
  const ca = $('#ca', el), cw = $('#cw', el), cs = $('#cs', el), ce = $('#ce', el);
  const shift = (v, n) => { const d = new Date(v + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  let sTouched = !!cs.value && !!ca.value && cs.value !== shift(ca.value, 1), eTouched = !!ce.value && !!cw.value && ce.value !== shift(cw.value, -1);
  cs.oninput = () => (sTouched = true); ce.oninput = () => (eTouched = true);
  ca.onchange = () => { if (ca.value && (!sTouched || !cs.value)) cs.value = shift(ca.value, 1); if (ca.value && !cw.value) cw.value = shift(ca.value, 7); cw.onchange(); };
  cw.onchange = () => { if (cw.value && (!eTouched || !ce.value)) ce.value = shift(cw.value, -1); };
}
// pickers: this trip's album and the one kept for choosing photos
const coverLinks = (camp) => (camp.coverAlbums?.length ? camp.coverAlbums : camp.coverAlbum ? [camp.coverAlbum] : []);
const albumRow = (v = '') => `<div class="albrow"><input class="cal2" type="url" inputmode="url" value="${esc(v)}" placeholder="Link do albumu Google Photos"><button type="button" class="btn sm ghost" data-delalb title="Usuń">${icon('x')}</button></div>`;
const coverAlbumRows = (c) => (coverLinks(c).length ? coverLinks(c) : ['']).map(albumRow).join('');
function wireAlbums(el) {
  const list = $('#cal2list', el);
  const wire = () => $$('[data-delalb]', list).forEach((b) => (b.onclick = () => { if ($$('.albrow', list).length > 1) b.closest('.albrow').remove(); else $('input', b.closest('.albrow')).value = ''; }));
  $('#cal2add', el).onclick = () => { list.insertAdjacentHTML('beforeend', albumRow()); wire(); $$('input', list).at(-1).focus(); };
  wire();
}
const formCoverAlbums = (el) => $$('#cal2list .cal2', el).map((i) => i.value.trim()).filter(Boolean);
// pickers: every album for choosing photos, then this trip's album
const albumsOf = (camp = S.d?.camp || {}) => {
  const picks = coverLinks(camp).map((link, i, all) => ({ label: all.length > 1 ? `Do wyboru ${i + 1}` : 'Do wyboru', link }));
  return [...picks, { label: 'Z tego wyjazdu', link: camp.photoAlbum || '' }].filter((a) => a.link);
};
const readCampForm = (el, cover) => ({ name: $('#cn', el).value, region: $('#cr', el).value, place: $('#cpl', el).value, startDate: $('#cs', el).value, endDate: $('#ce', el).value, arriveDate: $('#ca', el).value, departDate: $('#cw', el).value, coverAlbums: formCoverAlbums(el), tz: $('#ctz', el).value, emergencyPhone: $('#cph', el).value, photoAlbum: $('#cal', el).value.trim(), meetingTime: $('#cmt', el).value, meetingPoint: $('#cmp', el).value, description: $('#cd', el).value, cover });

function campSheet() {
  const s = sheet(`<h2>Nowy obóz</h2>${campForm()}<div class="acts"><button class="btn" id="nx">Anuluj</button><button class="btn pri" id="no">Utwórz obóz</button></div>`);
  const getCover = coverPicker('', $('#ccp', s.el), () => albumsOf({ coverAlbums: formCoverAlbums(s.el), photoAlbum: $('#cal', s.el).value.trim() }));
  wireAlbums(s.el);
  wireDates(s.el);
  $('#nx', s.el).onclick = s.close;
  $('#no', s.el).onclick = async () => {
    try { const c = await api('/api/admin/camps', { body: readCampForm(s.el, getCover()) }); s.close(); await loadCamps(); location.hash = `camp/${c.id}/routes`; toast(`Utworzono. Kod dla uczestników: ${c.accessCode}`); }
    catch (e) { toast(e.message, 'err'); }
  };
}

function renderSettings() {
  const c = S.d.camp;
  $('#page').innerHTML = `<div style="max-width:720px"><h2>Ustawienia obozu</h2><p class="lead">Uczestnicy widzą te informacje w aplikacji.</p>
    <div id="sf">${campForm(c)}</div>
    <div class="list"><div class="row"><div class="grow">Archiwum<div class="sub">Ukrywa obóz w menu i blokuje dołączanie nowym kodem</div></div><input type="checkbox" class="sw" id="carch" ${c.archived ? 'checked' : ''}></div></div>
    <div class="toolbar"><button class="btn pri" id="csave">Zapisz zmiany</button><span class="grow"></span><button class="btn red" id="cdel">Usuń obóz</button></div>
    <h2 style="margin-top:36px">To urządzenie</h2>
    <div class="list"><div class="row"><div class="grow">Alerty na tym komputerze<div class="sub">SOS, brak pozycji, zjazd z trasy — także gdy panel jest zamknięty</div></div><button class="btn sm" id="apush">Włącz</button></div></div>
    ${S.me.panel ? '' : `<h2>Konto</h2>
    <div class="list"><div class="row"><div class="grow">${esc(S.me.email)}<div class="sub">Zmień hasło do panelu</div></div><input type="password" class="input" id="npw" placeholder="Nowe hasło (min. 8 znaków)" style="max-width:240px"><button class="btn sm" id="spw">Zmień</button></div></div>`}
    <h2>Strava</h2>
    <div class="list"><div class="row"><div class="grow">Połączenie ze Stravą<div class="sub">${S.me.strava ? 'Uczestnicy mogą podłączyć konta i pokazać swoje jazdy w rankingu' : 'Uczestnicy będą mogli podłączyć konta Strava — włączymy to wkrótce'}</div></div>${S.me.strava ? '<span class="pill green">aktywne</span>' : '<span class="pill">wkrótce</span>'}</div></div></div></div>`;
  const getCover = coverPicker(c.cover, $('#ccp'), () => albumsOf({ coverAlbums: formCoverAlbums($('#sf')), photoAlbum: $('#cal').value.trim() }));
  wireAlbums($('#sf'));
  wireDates($('#sf'));
  $('#csave').onclick = async () => {
    try { S.d.camp = await api(`/api/admin/camps/${S.campId}`, { method: 'PATCH', body: { ...readCampForm($('#sf'), getCover()), archived: $('#carch').checked } }); await loadCamps(); openCamp(S.campId, 'settings'); toast('Zapisano'); }
    catch (e) { toast(e.message, 'err'); }
  };
  $('#cdel').onclick = async () => {
    if (prompt(`To usunie obóz, trasy, uczestników i historię. Wpisz nazwę obozu, aby potwierdzić:\n${c.name}`) !== c.name) return;
    await api(`/api/admin/camps/${S.campId}`, { method: 'DELETE' }); S.d = null; await loadCamps(); location.hash = ''; toast('Usunięto obóz');
  };
  $('#apush').onclick = async () => {
    try { const sub = await CC.subscribePush(S.me.vapidKey); await api('/api/admin/push', { body: sub }); toast('Alerty włączone na tym urządzeniu'); }
    catch (e) { toast(e.message, 'err'); }
  };
  if ($('#spw')) $('#spw').onclick = async () => { try { await api('/api/admin/password', { body: { password: $('#npw').value } }); $('#npw').value = ''; toast('Hasło zmienione'); } catch (e) { toast(e.message, 'err'); } };
}

// ---------- feedback desk ----------
const FB_STATUS = CCFeedback.STATUS;
async function feedbackDesk() {
  S.campId = null; stream(null);
  $('#main').innerHTML = `<section class="page"><h2>Uwagi o aplikacji</h2><p class="lead">Zgłoszenia od organizatorów i uczestników — z miejscem na ekranie, rysunkiem i nagraniem głosu.${S.me.role === 'developer' ? '' : ' Status zmienia twórca aplikacji.'}</p>
    <div class="toolbar"><div class="seg" id="fbf" style="max-width:680px">${[['open', 'Otwarte'], ...Object.entries(FB_STATUS), ['all', 'Wszystkie']].map(([k, l]) => `<button data-f="${k}" class="${(S.fbFilter || 'open') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="fbgrid"><div class="list fblist" id="fbl"><div class="row sub">Ładowanie…</div></div><div class="fbdetail" id="fbd"><p class="sub" style="color:var(--muted)">Wybierz zgłoszenie z listy.</p></div></div></section>`;
  renderNav();
  $$('#fbf button').forEach((b) => (b.onclick = () => { S.fbFilter = b.dataset.f; feedbackDesk(); }));
  try { S.fb = await api('/api/admin/feedback'); } catch (e) { $('#fbl').innerHTML = `<div class="row">${esc(e.message)}</div>`; return; }
  S.fbNew = S.fb.filter((f) => f.status === 'new').length; renderNav();
  drawFbList();
  if (S.fbSel) fbDetail(S.fbSel);
}
function drawFbList() {
  const f = S.fbFilter || 'open';
  const list = S.fb.filter((x) => f === 'all' || (f === 'open' ? !['done', 'rejected'].includes(x.status) : x.status === f));
  $('#fbl').innerHTML = list.map((x) => `<div class="row ${x.id === S.fbSel ? 'on' : ''}" data-fb="${x.id}"><div class="grow"><b>${esc((x.note || x.target || 'Uwaga').slice(0, 90))}</b><div class="sub">${esc(x.name || x.email || 'uczestnik')} · ${x.app === 'admin' ? 'panel' : 'aplikacja'} · ${ago(x.createdAt)}${x.hasDrawing ? ' · rysunek' : ''}${x.hasVoice ? ' · głos' : ''}</div></div><span class="fbstat ${x.status}">${FB_STATUS[x.status] || x.status}</span></div>`).join('') || '<div class="row sub">Brak zgłoszeń w tym widoku.</div>';
  $$('#fbl [data-fb]').forEach((r) => (r.onclick = () => { S.fbSel = r.dataset.fb; drawFbList(); fbDetail(r.dataset.fb); }));
}
async function fbDetail(id) {
  const x = S.fb.find((f) => f.id === id); if (!x) return;
  const dev = S.me.role === 'developer';
  const roleName = x.role === 'rider' ? 'uczestnik' : x.role === 'developer' ? 'twórca' : 'organizator';
  $('#fbd').innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px"><b style="font-size:17px">${esc(x.title || 'Uwaga')}</b><span class="fbstat ${x.status}">${FB_STATUS[x.status]}</span></div>
    <p style="white-space:pre-wrap;margin:10px 0">${esc(x.note || '(bez tekstu)')}</p>
    <div class="fbmeta"><span>Element</span><span>${esc(x.target || 'Cały ekran')}</span><span>Ekran</span><span>${esc(x.page || '')}</span><span>Od</span><span>${esc(x.name || '')} ${x.email ? '· ' + esc(x.email) : ''} (${roleName})</span><span>Kiedy</span><span>${new Date(x.createdAt).toLocaleString('pl-PL')}</span><span>Urządzenie</span><span>${esc(x.viewport || '')} · ${esc((x.ua || '').replace(/^Mozilla\/5.0 /, '').slice(0, 90))}</span><span>Wersja</span><span>${esc(x.version || '')}</span></div>
    <div id="fbfiles">${x.hasDrawing || x.hasVoice ? '<p class="sub" style="color:var(--muted)">Ładowanie rysunku i nagrania…</p>' : ''}</div>
    ${dev ? `<div class="sec-h" style="margin:14px 4px 7px">Obsługa</div>
      <div class="grid2"><label class="field"><span>Status</span><select id="fbs">${Object.entries(FB_STATUS).map(([k, l]) => `<option value="${k}" ${k === x.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Kto się zajmuje</span><input id="fba" value="${esc(x.assignee || '')}" placeholder="np. Kuba"></label></div>
      <label class="field" id="fbrw" ${x.status === 'rejected' ? '' : 'hidden'}><span>Powód odrzucenia (zobaczy go autor)</span><input id="fbr" value="${esc(x.reason || '')}"></label>
      <label class="field"><span>Odpowiedź dla autora (widzi ją w „Moje zgłoszenia”)</span><textarea id="fbrep">${esc(x.reply || '')}</textarea></label>
      <label class="field"><span>Notatka wewnętrzna</span><textarea id="fbn">${esc(x.internalNote || '')}</textarea></label>
      <button class="btn pri" id="fbsave">Zapisz</button>${S.me.panel ? '' : ' <button class="btn red" id="fbdel">Usuń zgłoszenie</button>'}` : x.reply ? `<div class="fbk-reply">${esc(x.reply)}</div>` : ''}
    ${(x.history || []).length ? `<div class="fbhist">${x.history.map((h) => `${new Date(h.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })} · ${esc(h.by)}: ${h.what === 'status' ? 'status → ' + (FB_STATUS[h.to] || h.to) : h.what === 'assignee' ? 'osoba → ' + esc(h.to || '—') : h.what === 'reply' ? 'odpowiedź' : 'notatka'}`).join('<br>')}</div>` : ''}`;
  if (dev) {
    $('#fbs').onchange = () => ($('#fbrw').hidden = $('#fbs').value !== 'rejected');
    if ($('#fbdel')) $('#fbdel').onclick = async () => { if (!confirm('Usunąć to zgłoszenie razem z rysunkiem i nagraniem?')) return; try { await api(`/api/admin/feedback/${x.id}`, { method: 'DELETE' }); S.fbSel = null; feedbackDesk(); toast('Usunięto'); } catch (e) { toast(e.message, 'err'); } };
    $('#fbsave').onclick = async () => {
      try {
        const upd = await api(`/api/admin/feedback/${id}`, { method: 'PATCH', body: { status: $('#fbs').value, assignee: $('#fba').value, reason: $('#fbr').value, internalNote: $('#fbn').value, reply: $('#fbrep').value } });
        Object.assign(x, upd); S.fbNew = S.fb.filter((f) => f.status === 'new').length; renderNav(); drawFbList(); fbDetail(id); toast('Zapisano');
      } catch (e) { toast(e.message, 'err'); }
    };
  }
  if (x.hasDrawing || x.hasVoice) {
    const files = await api(`/api/admin/feedback/${id}/files`).catch(() => ({}));
    if (S.fbSel !== id || !$('#fbfiles')) return;
    $('#fbfiles').innerHTML = (files.drawing ? `<img class="draw" src="${files.drawing}" alt="Rysunek do uwagi">` : '') + (files.voice ? `<audio controls src="${files.voice}"></audio>` : '');
  }
}

async function teamPage() {
  S.campId = null; stream(null); renderNav();
  $('#main').innerHTML = `<section class="page" style="max-width:760px"><h2>Zespół panelu</h2><p class="lead">Kto może logować się do panelu organizatora. Osoba zakłada konto przyciskiem „Załóż konto” na ekranie logowania i potwierdza e-mail — dostęp dostaje tylko adres z tej listy.</p>
    <div class="list" id="team"><div class="row sub">Ładowanie…</div></div>
    <div class="grid2"><label class="field"><span>E-mail</span><input id="tm" type="email" placeholder="bartek@…"></label><label class="field"><span>Imię</span><input id="tn" placeholder="Bartek"></label></div>
    <div class="toolbar"><select class="input" id="tr" style="max-width:220px"><option value="organizer">Organizator</option><option value="developer">Twórca aplikacji</option></select><button class="btn pri" id="tadd">Dodaj</button></div></section>`;
  const load = async () => {
    try {
      const t = await api('/api/admin/team');
      $('#team').innerHTML = t.map((m) => `<div class="row"><div class="grow"><b>${esc(m.name || m.id)}</b><div class="sub">${esc(m.id)}</div></div><span class="pill ${m.role === 'developer' ? 'acc' : ''}">${m.role === 'developer' ? 'twórca' : 'organizator'}</span>${m.id !== (S.me.email || '').toLowerCase() ? `<button class="btn red sm" data-rm="${esc(m.id)}">Usuń</button>` : ''}</div>`).join('');
      $$('[data-rm]').forEach((b) => (b.onclick = async () => { if (!confirm(`Odebrać dostęp ${b.dataset.rm}?`)) return; await api(`/api/admin/team/${encodeURIComponent(b.dataset.rm)}`, { method: 'DELETE' }); load(); }));
    } catch (e) { $('#team').innerHTML = `<div class="row">${esc(e.message)}</div>`; }
  };
  $('#tadd').onclick = async () => { try { await api(`/api/admin/team/${encodeURIComponent($('#tm').value)}`, { method: 'PUT', body: { name: $('#tn').value, role: $('#tr').value } }); $('#tm').value = ''; $('#tn').value = ''; toast('Dodano — ta osoba może teraz założyć konto'); load(); } catch (e) { toast(e.message, 'err'); } };
  load();
}

boot();
