/* Participant app */
const { esc, $, $$, api, dateRange, stayRange, fmtDay, ago, time, initials, profileSvg, wpInfo, icon, kindIcon, baseLayers, riderIcon, toast } = CC;
const COVERS = ['roque', 'fataga', 'soria', 'temisas', 'nieves', 'guayadeque', 'ayagaures', 'artenara', 'tunte', 'group'].map((n) => `../img/${n}.webp`);
const ls = localStorage;

const S = {
  token: ls.ccToken || null, data: null, notifs: [], live: new Map(), routes: new Map(), es: null,
  riding: ls.ccRiding === '1' && +ls.ccUntil > Date.now(), keepAwake: ls.ccAwake !== '0', watch: null, queue: JSON.parse(ls.ccQueue || '[]'),
  lastQueued: null, lastSent: 0, myPos: null, battery: null, wake: null, map: null, todayKm: 0,
};
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const call = (p, o = {}) => api(p, { ...o, token: S.token }).catch((e) => { if (e.status === 401 && S.token) leave(true); throw e; });

// ---------- boot ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
navigator.getBattery?.().then((b) => (S.battery = b)).catch(() => {});

async function boot() {
  const jm = location.hash.match(/^#join\/([A-Z0-9-]+)/i);
  if (jm && !S.token) $('#codeIn').value = jm[1].toUpperCase();
  if (!S.token) return showJoin();
  try { await refresh(); } catch (e) { if (!S.data) { toast(e.message, 'err'); return; } }
  $('#join').hidden = true; $('#screens').hidden = false; $('#tabbar').hidden = false;
  connect();
  loadNotifs();
  call('/api/live').then((l) => { S.live = new Map(l.positions.map((p) => [p.id, p])); S.liveDay = l.day; if (S.screen === 'today') updateRideInfo(), renderToday(); }).catch(() => {});
  if (S.riding) startRide(true);
  if (location.hash.startsWith('#join')) location.hash = '#today';
  route();
  const q = location.hash.match(/strava=(\w+)/);
  if (q) toast(q[1] === 'ok' ? 'Połączono ze Stravą' : q[1] === 'denied' ? 'Nie udzielono zgody w Stravie' : 'Nie udało się połączyć ze Stravą', q[1] === 'ok' ? '' : 'err');
}
async function refresh() {
  S.data = await call('/api/me');
  setBadge(S.data.unread);
}

// ---------- join ----------
function showJoin() {
  $('#join').hidden = false; $('#screens').hidden = true; $('#tabbar').hidden = true;
  setTimeout(() => $('#codeIn').focus(), 300);
}
let joinCamp = null;
$('#codeIn').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); $('#joinErr').textContent = ''; });
$('#backBtn').onclick = () => { $('#step2').hidden = true; $('#step1').hidden = false; joinCamp = null; $('#joinLead').textContent = 'Wpisz 8-znakowy kod, który dostałeś od organizatora.'; };
$('#joinForm').onsubmit = async (ev) => {
  ev.preventDefault();
  const err = $('#joinErr'); err.textContent = '';
  const code = $('#codeIn').value;
  try {
    if (!joinCamp) {
      if (code.length < 8) { err.textContent = 'Kod ma 8 znaków'; return; }
      joinCamp = (await api('/api/join', { body: { code } })).camp;
      $('#joinCamp').innerHTML = `<img src="${esc(joinCamp.cover)}" alt=""><div><b>${esc(joinCamp.name)}</b>${stayRange(joinCamp)}</div>`;
      $('#step1').hidden = true; $('#step2').hidden = false; $('#joinLead').textContent = 'Jak się nazywasz? Tak zobaczy Cię grupa na mapie.'; $('#nameIn').value = ls.ccName || ''; $('#surIn').value = ls.ccSurname || ''; $('#nameIn').focus();
      return;
    }
    const first = $('#nameIn').value.trim(), last = $('#surIn').value.trim();
    if (first.length < 2) { err.textContent = 'Podaj imię'; return; }
    if (last.length < 2) { err.textContent = 'Podaj nazwisko'; return; }
    const r = await api('/api/join', { body: { code, name: fullName(first, last) } });
    S.token = ls.ccToken = r.token; ls.ccName = first; ls.ccSurname = last;
    location.hash = '#today';
    boot();
  } catch (e) { err.textContent = e.message; }
};

const fullName = (f, l) => `${f} ${l}`.replace(/\s+/g, ' ').trim();
const splitName = (n) => { const t = String(n || '').trim(), i = t.indexOf(' '); return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1).trim()]; };
// "o 15:40", "jutro o 21:00", "czw. 14.01, 21:00"
function untilLabel(ms) {
  const d = new Date(ms), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const hm = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return days <= 0 ? 'o ' + hm : days === 1 ? 'jutro o ' + hm : `${['niedz.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'][d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}, ${hm}`;
}

function leave(expired) {
  stopRide();
  S.es?.close();
  ['ccToken', 'ccRiding', 'ccQueue'].forEach((k) => ls.removeItem(k));
  S.token = null; S.data = null; S.queue = []; S.live.clear(); S.routes.clear();
  if (expired) toast('Twój dostęp wygasł — dołącz ponownie kodem', 'err');
  location.hash = '';
  showJoin();
}

// ---------- router ----------
const SCREENS = { today: renderToday, plan: renderPlan, day: renderDay, route: renderRoute, map: renderMap, notif: renderNotif, group: renderGroup, more: renderMore };
const TAB_OF = { day: 'plan', route: 'plan', more: 'today' };
window.addEventListener('hashchange', route);
function route() {
  if (!S.data) return;
  const [, name = 'today', arg] = location.hash.match(/^#(\w+)(?:\/([^?]+))?/) || [];
  const fn = SCREENS[name] || renderToday;
  const id = SCREENS[name] ? name : 'today';
  $$('.scr').forEach((s) => s.classList.toggle('on', s.id === 's-' + id));
  $$('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === (TAB_OF[id] || id)));
  S.screen = id;
  fn(arg);
}
$$('#tabbar button').forEach((b) => (b.onclick = () => {
  const t = b.dataset.tab;
  if (location.hash === '#' + t) $('#s-' + t)?.scrollTo({ top: 0, behavior: 'smooth' }); else location.hash = '#' + t;
}));
const back = (fallback) => `<button class="back" onclick="history.length > 1 ? history.back() : (location.hash='${fallback}')">${fallback === '#today' ? 'Dziś' : 'Trasy'}</button>`;

// ---------- helpers ----------
const dayInfo = (n) => S.data.days.find((d) => d.day === n) || { day: n };
const routesOf = (n) => S.data.routes.filter((r) => r.day === n).sort((a, b) => a.variant - b.variant);
const coverOf = (n) => dayInfo(n).cover || COVERS[(n - 1) % COVERS.length];
const allDays = () => [...new Set([...S.data.days.map((d) => d.day), ...S.data.routes.map((r) => r.day)])].sort((a, b) => a - b);
const recentChange = (r) => r.version > 1 && Date.now() - r.updatedAt < 48 * 3600e3;
const avatar = (p, size = 34) => `<span class="av" style="background:${p.avatar ? '#E5E5EA;box-shadow:0 0 0 .5px rgba(0,0,0,.12)' : p.color};width:${size}px;height:${size}px;font-size:${Math.round(size * .37)}px">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : esc(initials(p.name))}</span>`;

function vcard(r) {
  return `<div class="vcard ${recentChange(r) ? 'changed' : ''}" onclick="location.hash='#route/${r.id}'">
    <div class="h"><b>${esc(r.title)}</b><span class="vnum">${recentChange(r) ? 'ZMIENIONA · ' : ''}W${r.variant}</span></div>
    <div class="stats"><div class="stat"><b class="num">${r.km}</b><small>km</small></div><div class="stat"><b class="num">${r.gain}</b><small>m w górę</small></div><div class="stat"><b class="num">${r.maxEle ?? '—'}</b><small>m n.p.m. max</small></div></div>
    <div class="pf">${profileSvg(r.profile, { h: 56, w: 400 })}</div></div>`;
}

// ---------- today ----------
function renderToday() {
  const { camp, me } = S.data;
  const t = camp.today;
  const n = t.during ? t.day : t.day < 1 ? (allDays()[0] || 1) : allDays().at(-1) || 1;
  const d = dayInfo(n), rs = routesOf(n);
  const riders = [...S.live.values()].filter((p) => p.ts && Date.now() - p.ts < 10 * 60000).length;
  const status = t.during ? `Dzień ${t.day} z ${t.length} · ${fmtDay(camp.startDate, t.day)}` : t.day < 1 ? `Start za ${1 - t.day} ${1 - t.day === 1 ? 'dzień' : 'dni'} · ${dateRange(camp.startDate, camp.endDate)}` : 'Obóz zakończony';
  $('#s-today').innerHTML = `
    <div class="topline"><img src="../img/logo.png" alt="Bartas Cycling Camp"><button class="avbtn" style="background:${me.color}" onclick="location.hash='#more'" aria-label="Profil i ustawienia">${esc(initials(me.name))}</button></div>
    <h1 class="lt">${t.during ? 'Dziś' : t.day < 1 ? 'Już niedługo' : 'Dzięki za jazdę!'}<small>${esc(camp.name)}</small></h1>
    <div class="hero" style="background-image:url('${esc(coverOf(n))}')"><div class="k">${status}</div><h2>${esc(d.title || (d.rest ? 'Dzień odpoczynku' : 'Dzień ' + n))}</h2>${noteHtml(d.note)}
      <div class="chips">${!d.rest && splitNote(d.note).start ? `<span class="chip">${icon('clock')} Start ${splitNote(d.note).start}</span>` : camp.meetingTime && !d.rest ? `<span class="chip">${icon('clock')} Zbiórka ${esc(camp.meetingTime)}</span>` : ''}${camp.meetingPoint ? `<span class="chip">${icon('pin')} ${esc(camp.meetingPoint)}</span>` : ''}</div></div>
    ${rideCard()}
    ${!S.riding && isIOS && !isStandalone ? `<div class="hint"><b>Dodaj aplikację do ekranu początkowego.</b> W Safari stuknij Udostępnij, a potem „Do ekranu początkowego” — wtedy dostaniesz powiadomienia o zmianach tras.</div>` : ''}
    ${rs.length ? `<div class="sec-h">${t.during ? 'Warianty na dziś' : `Dzień ${n} — warianty`}</div><div class="vcards">${rs.map(vcard).join('')}</div>` : ''}
    <div class="quick">
      <button class="qbtn" onclick="location.hash='#map'"><span class="e">${icon('map')}</span><div><b>Mapa grupy</b><small>${riders ? `${riders} ${riders === 1 ? 'osoba' : 'osób'} na trasie` : 'nikt teraz nie jedzie'}</small></div></button>
      <button class="qbtn" onclick="location.hash='#notif'"><span class="e">${icon('megaphone')}</span><div><b>Wiadomości</b><small>${S.data.unread ? `${S.data.unread} nowe` : 'brak nowych'}</small></div></button>
      ${camp.emergencyPhone ? `<a class="qbtn" href="tel:${esc(camp.emergencyPhone)}" style="color:inherit"><span class="e">${icon('phone')}</span><div><b>Organizator</b><small>${esc(camp.emergencyPhone)}</small></div></a>` : `<button class="qbtn" onclick="location.hash='#group'"><span class="e">${icon('trophy')}</span><div><b>Ranking</b><small>kilometry grupy</small></div></button>`}
      <button class="qbtn sos" onclick="sosSheet()"><span class="e">${icon('alert')}</span><div><b>SOS</b><small>wezwij pomoc</small></div></button>
    </div>
    <p style="text-align:center;margin:-6px 0 10px"><button class="link" onclick="CCFeedback.open({ app: 'app' })">${icon('chat')}Coś nie działa? Zgłoś uwagę</button></p>`;
  $('#rideBtn')?.addEventListener('click', () => (S.riding ? stopRide() : startRide()));
}
function rideCard() {
  if (S.riding) {
    const sent = S.lastSent ? ago(S.lastSent) : 'czekam na GPS…';
    return `<div class="ride on" id="ride"><div class="ic">${icon('bike')}</div><div class="grow"><b>Jedziesz — grupa Cię widzi</b><small id="rideInfo">${+ls.ccUntil ? `Wyłączy się samo ${untilLabel(+ls.ccUntil)} · ` : ''}${S.myPos ? `dokładność ${Math.round(S.myPos.acc)} m · wysłano ${sent}` : 'szukam sygnału GPS…'}${!navigator.onLine && S.queue.length ? ` · brak zasięgu, ${S.queue.length} pkt czeka` : ''}</small></div><button class="btn sm" id="rideBtn">Stop</button></div>`;
  }
  return `<div class="ride" id="ride"><div class="ic">${icon('pin')}</div><div class="grow"><b>Ruszasz?</b><small>${S.endedNote || 'Udostępnij lokalizację na czas jazdy. Ty wybierasz, na jak długo — potem wyłączy się sama.'}</small></div><button class="btn pri sm" id="rideBtn">Start</button></div>`;
}
function updateRideInfo() {
  const r = $('#ride'); if (!r || S.screen !== 'today') return;
  r.outerHTML = rideCard();
  $('#rideBtn')?.addEventListener('click', () => (S.riding ? stopRide() : startRide()));
}

// ---------- plan / day ----------
function renderPlan() {
  const { camp } = S.data;
  const days = allDays();
  $('#s-plan').innerHTML = `<h1 class="lt">Trasy<small>${esc(camp.name)} · ${stayRange(camp)}</small></h1>
    ${days.map((n) => {
      const d = dayInfo(n), rs = routesOf(n);
      const kms = rs.map((r) => r.km);
      const today = camp.today.during && camp.today.day === n;
      return `<div class="daytile ${today ? 'today' : ''} ${camp.today.day > n ? 'past' : ''}" style="background-image:url('${esc(coverOf(n))}')" onclick="location.hash='#day/${n}'">
        ${today ? '<span class="tag">DZIŚ</span>' : rs.some(recentChange) ? '<span class="tag">ZMIANA</span>' : ''}
        <div class="grow"><div class="k">Dzień ${n} · ${fmtDay(camp.startDate, n)}</div><b>${esc(d.title || (d.rest ? 'Odpoczynek' : 'Dzień ' + n))}</b>
        <small>${rs.length ? `${rs.length} ${rs.length === 1 ? 'wariant' : rs.length < 5 ? 'warianty' : 'wariantów'} · ${Math.min(...kms)}${kms.length > 1 ? '–' + Math.max(...kms) : ''} km` : d.rest ? 'dzień wolny' : 'trasa wkrótce'}</small></div></div>`;
    }).join('') || `<div class="empty"><div class="e">${icon('map')}</div>Organizator jeszcze nie dodał tras.</div>`}`;
}
// day description: "Start: 11:00 …" becomes a chip; 2-line preview, "Czytaj więcej" opens the whole text inside the hero
function splitNote(note) {
  let t = String(note || '').replace(/\r/g, '').trim(), start = null;
  const m = t.match(/^start\s*:?\s*(\d{1,2})[:.](\d{2})\s*[.,;:–—-]?\s*/i);
  if (m) { start = `${+m[1]}:${m[2]}`; t = t.slice(m[0].length); }
  t = t.replace(/\n\s*\n\s*/g, '\u2029').replace(/[ \t]*\n[ \t]*/g, ' ').replace(/\u2029/g, '\n\n').trim();
  return { start, text: t };
}
const longNote = (t) => !!t && (t.length > 110 || t.includes('\n'));
function noteHtml(note) {
  const { text } = splitNote(note);
  if (!text) return '';
  if (!longNote(text)) return `<p>${esc(text)}</p>`;
  return `<p class="tap" onclick="toggleNote(this)">${esc(text)}</p><button class="more" onclick="toggleNote(this)">Czytaj więcej</button>`;
}
window.toggleNote = (el) => { const h = el.closest('.hero'), o = h.classList.toggle('open'); h.querySelector('.more').textContent = o ? 'Zwiń' : 'Czytaj więcej'; };
function renderDay(arg) {
  const n = +arg, d = dayInfo(n), rs = routesOf(n), { camp } = S.data;
  $('#s-day').innerHTML = `<div class="navbar">${back('#plan')}<span></span></div>
    <div class="hero" style="background-image:url('${esc(coverOf(n))}');margin-top:8px"><div class="k">Dzień ${n} · ${fmtDay(camp.startDate, n)}</div><h2>${esc(d.title || 'Dzień ' + n)}</h2>${noteHtml(d.note)}${splitNote(d.note).start ? `<div class="chips"><span class="chip">${icon('clock')} Start ${splitNote(d.note).start}</span></div>` : ''}</div>
    <div class="vcards">${rs.map(vcard).join('') || '<div class="empty">Brak trasy na ten dzień.</div>'}</div>
    <div id="dayphotos"></div>`;
  if (camp.photoAlbum) dayPhotos(n);
}

// ---------- photos of the day (links to the camp's Google Photos album; nothing stored by the app) ----------
async function dayPhotos(n) {
  const el = $('#dayphotos'); if (!el) return;
  el.innerHTML = `<div class="sec-h">Zdjęcia z dnia</div><div class="empty">Ładuję zdjęcia…</div>`;
  let a;
  try { a = S.photos ||= await call('/api/photos'); } catch (e) { el.innerHTML = `<div class="sec-h">Zdjęcia z dnia</div><div class="empty">${esc(e.message)}</div>`; return; }
  const ps = a.days[n] || [];
  if (!ps.length) { el.innerHTML = `<div class="sec-h">Zdjęcia z dnia</div><div class="empty">Zdjęcia z tego dnia pojawią się, gdy organizator doda je do albumu.</div>`; return; }
  el.innerHTML = `<div class="sec-h">Zdjęcia z dnia · ${ps.length}</div><div class="pgrid">${ps.map((p, i) => `<button data-i="${i}" aria-label="Zdjęcie ${i + 1}"><img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(p.u)}=w400-h400-c" alt=""></button>`).join('')}</div>
    <p class="sec-f" style="margin-top:6px">Zdjęcia z albumu organizatora: <a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.title)}</a></p>`;
  $$('.pgrid button', el).forEach((b) => (b.onclick = () => photoViewer(ps, +b.dataset.i)));
}
function photoViewer(ps, i) {
  const v = document.createElement('div'); v.className = 'pviewer';
  document.body.appendChild(v);
  const show = () => {
    const p = ps[i];
    v.innerHTML = `<div class="pv-top"><button class="pv-x" aria-label="Zamknij">${icon('x')}</button><span>${i + 1} / ${ps.length}</span>
      <a class="pv-dl" href="${esc(p.u)}=d" download aria-label="Pobierz">${icon('download')}Pobierz</a></div>
      <img referrerpolicy="no-referrer" src="${esc(p.u)}=w2048" alt="">
      ${i > 0 ? `<button class="pv-nav prev" aria-label="Poprzednie">‹</button>` : ''}${i < ps.length - 1 ? `<button class="pv-nav next" aria-label="Następne">›</button>` : ''}`;
    $('.pv-x', v).onclick = close;
    $('.prev', v)?.addEventListener('click', () => { i--; show(); });
    $('.next', v)?.addEventListener('click', () => { i++; show(); });
  };
  const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft' && i > 0) { i--; show(); } if (e.key === 'ArrowRight' && i < ps.length - 1) { i++; show(); } };
  let x0 = null;
  v.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  v.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (dx < -50 && i < ps.length - 1) { i++; show(); } if (dx > 50 && i > 0) { i--; show(); } });
  function close() { removeEventListener('keydown', key); v.remove(); }
  addEventListener('keydown', key);
  show();
}

// ---------- route ----------
async function getRoute(id) {
  const cached = S.routes.get(id);
  const sum = S.data.routes.find((r) => r.id === id);
  if (cached && (!sum || cached.version === sum.version)) return cached;
  const r = await call(`/api/routes/${id}`);
  S.routes.set(id, r);
  return r;
}
// Apple/Google Maps: neither app loads a GPX, so "to the start" is exact and the whole route is ~8 points along the track (cycling mode)
function mapsUrls(r) {
  const t = (r.track || []).filter((p) => p[0] != null && p[1] != null);
  if (!t.length) return null;
  const ll = (p) => `${(+p[0]).toFixed(5)},${(+p[1]).toFixed(5)}`;
  const start = ll(t[0]), end = ll(t[t.length - 1]);
  const n = 8, via = [];
  for (let i = 1; i <= n; i++) via.push(ll(t[Math.round((i * (t.length - 1)) / (n + 1))]));
  return {
    apple: `https://maps.apple.com/directions?destination=${start}&mode=cycling`,
    googleStart: `https://www.google.com/maps/dir/?api=1&destination=${start}&travelmode=bicycling`,
    googleRoute: `https://www.google.com/maps/dir/?api=1&origin=${start}&destination=${end}&waypoints=${encodeURIComponent(via.join('|'))}&travelmode=bicycling`,
  };
}
function mapsLinks(r) {
  const u = mapsUrls(r);
  if (!u) return '';
  const row = (href, title, sub, ic = 'pin') => `<a class="row tap" href="${href}" target="_blank" rel="noopener"><span class="wpi" style="background:#1C7CF2">${icon(ic)}</span><div class="grow">${title}<div class="sub">${sub}</div></div><span class="chev"></span></a>`;
  return `<div class="sec-h">Nawigacja w telefonie</div><div class="list">
    ${row(u.apple, 'Apple Mapy · dojazd na start', 'Prowadzi do początku trasy')}
    ${row(u.googleStart, 'Google Maps · dojazd na start', 'Prowadzi do początku trasy')}
    ${row(u.googleRoute, 'Google Maps · cała trasa', 'Przybliżona: Google wyznacza drogę przez 8 punktów trasy', 'map')}
  </div>`;
}

async function renderRoute(arg) {
  const el = $('#s-route');
  const id = arg;
  const sum = S.data.routes.find((r) => r.id === id);
  if (!sum) { el.innerHTML = `<div class="navbar">${back('#plan')}</div><div class="empty">Tej trasy już nie ma.</div>`; return; }
  el.innerHTML = `<div class="navbar">${back('#plan')}<span class="ttl">Dzień ${sum.day} · W${sum.variant}</span><span style="width:60px"></span></div><div class="empty">Ładowanie…</div>`;
  let r;
  try { r = await getRoute(id); } catch (e) { el.querySelector('.empty').textContent = e.message; return; }
  if (S.screen !== 'route') return;
  const changeNote = S.notifs.find((n) => n.routeId === id && n.kind === 'route');
  el.innerHTML = `<div class="navbar">${back('#plan')}<span class="ttl">Dzień ${r.day} · W${r.variant}</span><span style="width:60px"></span></div>
    <h1 class="lt" style="margin-top:6px;font-size:28px">${esc(r.title)}</h1>
    ${r.version > 1 ? `<div class="changed-box"><b>Trasa zmieniona · wersja ${r.version}</b>${changeNote ? esc(changeNote.body) : 'Organizator wgrał nową wersję.'} <small>${ago(r.updatedAt)}</small></div>` : ''}
    <div class="rmap" id="rmap"></div>
    <div class="rstats"><div class="stat"><b class="num">${r.km}</b><small>km</small></div><div class="stat"><b class="num">${r.gain}</b><small>m ↑</small></div><div class="stat"><b class="num">${r.maxEle ?? '—'}</b><small>max m</small></div><div class="stat"><b class="num">${r.loop ? '↻' : '→'}</b><small>${r.loop ? 'pętla' : 'w jedną'}</small></div></div>
    <div class="rprof">${profileSvg(r.profile, { h: 120, marks: r.wpts, km: r.km })}</div>
    <div class="btnrow"><button class="btn" id="gpxBtn">${icon('download')}GPX do licznika</button>${r.stravaRoute ? `<a class="btn strava-btn alt" href="${esc(r.stravaRoute)}" target="_blank" rel="noopener">${STRAVA_LOGO}Trasa w Strava</a>` : ''}</div>
    ${mapsLinks(r)}
    ${r.wpts.length ? `<div class="sec-h">Na trasie</div><div class="list">${r.wpts.map((w) => { const [ic, c, l] = wpInfo(w); return `<div class="row tap" data-ll="${w.lat},${w.lon}"><span class="wpi" style="background:${c}">${ic}</span><div class="grow">${esc(w.name)}${l !== w.name || w.desc ? `<div class="sub">${[l !== w.name ? l : '', w.desc ? esc(w.desc) : ''].filter(Boolean).join(' · ')}</div>` : ''}</div><span class="sub num">${w.km} km</span></div>`; }).join('')}</div>` : ''}
    <p class="sec-f" style="margin-top:0">Plik GPX zaimportujesz do Garmina, Wahoo, Komoota lub telefonu. Aplikacja nie łączy się z licznikiem — lokalizację wysyła telefon.</p>`;
  const map = L.map('rmap', { zoomControl: false, attributionControl: false, zoomSnap: 0.25 }).setView([27.93, -15.6], 10);
  const bl = baseLayers(L); bl['Teren'].addTo(map);
  const line = L.polyline(r.track.map((p) => [p[0], p[1]]), { color: '#FF5A1F', weight: 5 }).addTo(map);
  L.circleMarker([r.track[0][0], r.track[0][1]], { radius: 7, color: '#fff', weight: 3, fillColor: '#34C759', fillOpacity: 1 }).addTo(map);
  r.wpts.forEach((w) => { const [ic, c] = wpInfo(w); L.marker([w.lat, w.lon], { icon: L.divIcon({ className: 'wp-ic', html: `<div class="wp" style="--c:${c}">${ic}</div>`, iconSize: [26, 26] }) }).addTo(map).bindTooltip(esc(w.name)); });
  map.fitBounds(line.getBounds(), { padding: [16, 16] });
  // fit again once the page has its real size (images and the slide-in change it)
  { const fit = () => { map.invalidateSize(false); map.fitBounds(line.getBounds(), { padding: [16, 16], animate: false }); }; const ro = new ResizeObserver(fit); ro.observe($('#rmap')); requestAnimationFrame(fit); setTimeout(fit, 350); setTimeout(() => ro.disconnect(), 1500); }
  $$('[data-ll]', el).forEach((row) => (row.onclick = () => { map.setView(row.dataset.ll.split(',').map(Number), 15); $('#rmap').scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
  $('#gpxBtn').onclick = async () => {
    try {
      const res = await fetch(`/api/routes/${id}/gpx`, { headers: { Authorization: 'Bearer ' + S.token } });
      if (!res.ok) throw new Error('Nie udało się pobrać pliku');
      const blob = await res.blob();
      const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'trasa.gpx';
      const file = new File([blob], name, { type: 'application/gpx+xml' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: r.title });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'err'); }
  };
}

// ---------- live map ----------
async function renderMap() {
  const sc = $('#s-map');
  if (!S.map) {
    const map = L.map('liveMap', { zoomControl: false, attributionControl: false }).setView([27.93, -15.6], 10);
    const bl = baseLayers(L);
    S.layerIdx = 0; S.layerList = Object.values(bl); S.layerList[0].addTo(map);
    S.map = { map, markers: new Map(), me: null, routeLayer: L.layerGroup().addTo(map), fitted: false };
    $('.map-ctrls', sc).className = 'map-ctrls glass';
    $('.map-ctrls', sc).innerHTML = `<button id="mFit" aria-label="Pokaż całą grupę"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button><button id="mMe" aria-label="Moja pozycja"><svg viewBox="0 0 24 24"><path d="M12 2 4 21l8-4 8 4z"/></svg></button><button id="mLayer" aria-label="Zmień mapę"><svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg></button>`;
    $('#mFit').onclick = () => fitGroup(true);
    $('#mMe').onclick = () => locateMe();
    $('#mLayer').onclick = () => { S.layerList[S.layerIdx].remove(); S.layerIdx = (S.layerIdx + 1) % S.layerList.length; S.layerList[S.layerIdx].addTo(map); };
  }
  setTimeout(() => S.map.map.invalidateSize(), 50);
  try {
    const live = await call('/api/live');
    S.live = new Map(live.positions.map((p) => [p.id, p]));
    S.liveDay = live.day;
    S.map.routeLayer.clearLayers();
    const colors = ['#FF5A1F', '#7048e8', '#1971c2', '#2f9e44'];
    for (const [i, r] of live.routes.entries()) {
      const full = await getRoute(r.id);
      L.polyline(full.track.map((p) => [p[0], p[1]]), { color: colors[i % 4], weight: 5, opacity: .8 }).bindTooltip(`W${full.variant}: ${esc(full.title)}`).addTo(S.map.routeLayer);
    }
  } catch (e) { /* offline: keep last state */ }
  drawLive();
  if (!S.map.fitted) { fitGroup(false); S.map.fitted = true; }
  if (!S.riding && !S.myPos) locateMe(true);
}
function fitGroup(animate) {
  if (!S.map) return;
  const pts = [...S.live.values()].filter((p) => p.lat != null).map((p) => [p.lat, p.lon]);
  if (S.myPos) pts.push([S.myPos.lat, S.myPos.lon]);
  const b = L.latLngBounds(pts);
  S.map.routeLayer.eachLayer((l) => b.extend(l.getBounds()));
  const sh = $('#mapSheet').offsetHeight || 0;
  if (b.isValid()) S.map.map.fitBounds(b, { paddingTopLeft: [30, 70], paddingBottomRight: [60, sh + 110], maxZoom: 15, animate });
  else S.map.map.setView([27.93, -15.6], 10);
}
function locateMe(quiet) {
  if (S.myPos) { S.map?.map.setView([S.myPos.lat, S.myPos.lon], 15); return; }
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((p) => { setMyPos(p); if (!quiet) S.map?.map.setView([S.myPos.lat, S.myPos.lon], 15); }, () => { if (!quiet) toast('Brak dostępu do lokalizacji — sprawdź ustawienia', 'err'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function distKm(a, b) {
  const R = 6371, r = (x) => (x * Math.PI) / 180;
  const s = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function drawLive() {
  if (!S.map || S.screen !== 'map' || !S.data) return;
  const { map, markers } = S.map;
  const meId = S.data.me.id;
  const list = [...S.live.values()].map((p) => ({ ...p, stale: p.ts ? (Date.now() - p.ts) / 60000 > 10 : true }));
  const seen = new Set();
  for (const p of list) {
    if (p.lat == null) continue;
    seen.add(p.id);
    let m = markers.get(p.id);
    const icon = riderIcon(L, p, { me: p.id === meId, stale: p.stale });
    if (!m) { m = L.marker([p.lat, p.lon], { icon, zIndexOffset: p.id === meId ? 1000 : 0 }).addTo(map); markers.set(p.id, m); }
    else { m.setLatLng([p.lat, p.lon]); m.setIcon(icon); }
    m.bindPopup(`<b>${esc(p.name)}</b>${p.role === 'staff' ? ' · obsługa' : ''}<br>${ago(p.ts)}${p.speed != null && !p.stale ? ` · ${Math.round(p.speed * 3.6)} km/h` : ''}${p.battery != null ? ` · bateria ${Math.round(p.battery * 100)}%` : ''}`);
  }
  for (const [id, m] of markers) if (!seen.has(id)) { m.remove(); markers.delete(id); }
  if (S.myPos && !S.live.get(meId)) {
    if (!S.map.me) S.map.me = L.marker([S.myPos.lat, S.myPos.lon], { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18] }) }).addTo(map);
    else S.map.me.setLatLng([S.myPos.lat, S.myPos.lon]);
  } else if (S.map.me && S.live.get(meId)) { S.map.me.remove(); S.map.me = null; }

  const active = list.filter((p) => !p.stale).length;
  $('.map-top').innerHTML = `<div class="map-title glass"><span class="dot ${active ? 'live' : ''}" style="${active ? '' : 'background:#8E8E93'}"></span>${S.liveDay?.during ? `Dzień ${S.liveDay.day}` : 'Grupa'} · ${active} na trasie</div>`;
  const from = S.myPos;
  list.sort((a, b) => (from ? distKm(from, a) - distKm(from, b) : (b.ts || 0) - (a.ts || 0)));
  const sheet = $('#mapSheet'); sheet.classList.add('map-sheet', 'glass');
  sheet.innerHTML = `<div class="sharebar"><span class="grip"></span><div class="grow">${S.riding ? '<i class="dotl on"></i>Udostępniasz lokalizację' : '<i class="dotl"></i>Nie udostępniasz lokalizacji'}</div><button class="btn sm ${S.riding ? '' : 'pri'}" id="mRide">${S.riding ? 'Stop' : 'Start'}</button></div>` +
    (list.length ? list.map((p) => `<div class="mrow ${p.stale ? 'stale' : ''}" data-id="${p.id}">${avatar(p)}<div class="grow"><b>${esc(p.name)}${p.id === meId ? ' (Ty)' : ''}</b><small>${p.stale ? 'brak sygnału · ' + ago(p.ts) : ago(p.ts) + (p.speed != null ? ` · ${Math.round(p.speed * 3.6)} km/h` : '')}${p.battery != null ? ` · bateria ${Math.round(p.battery * 100)}%` : ''}</small></div>${from && p.id !== meId ? `<span class="dist">${distKm(from, p).toFixed(1)} km</span>` : ''}</div>`).join('')
      : '<div class="mrow"><div class="grow"><small>Nikt jeszcze nie udostępnia lokalizacji. Gdy uczestnicy naciśną Start, zobaczysz ich tutaj.</small></div></div>');
  $('#mRide').onclick = (e) => { e.stopPropagation(); S.riding ? stopRide() : startRide(); };
  $('.sharebar', sheet).onclick = () => sheet.classList.toggle('open');
  $$('.mrow[data-id]', sheet).forEach((r) => (r.onclick = () => { const p = S.live.get(r.dataset.id); if (p?.lat != null) { map.setView([p.lat, p.lon], 15); markers.get(p.id)?.openPopup(); } }));
}
setInterval(() => { if (S.screen === 'map') drawLive(); }, 20000);

// ---------- location sharing ----------
function setMyPos(p) {
  S.myPos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, ts: p.timestamp || Date.now() };
}
// Sharing always has an end the rider picks: 2 h, 4 h, end of today, end of camp. Then it stops by itself.
function campEnd() { const e = S.data?.camp?.endDate; return e ? new Date(e + 'T21:00:00').getTime() : Date.now() + 12 * 36e5; }
function shareChoices() {
  const now = Date.now(), end = campEnd(), cap = (t) => Math.min(t, end), tonight = new Date().setHours(21, 0, 0, 0);
  const list = [['Na 2 godziny', 'krótka przejażdżka', 'clock', cap(now + 2 * 36e5)], ['Na 4 godziny', 'typowy etap', 'clock', cap(now + 4 * 36e5)]];
  if (tonight - now > 4.5 * 36e5) list.push(['Do końca dnia', 'cały dzisiejszy etap', 'sun', cap(tonight)]);
  if (end - now > 24 * 36e5) list.push(['Do końca obozu', 'bez codziennego włączania — możesz zatrzymać w każdej chwili', 'calendar', end]);
  return list.filter((c) => c[3] > now);
}
function askRide() {
  const b = document.createElement('div');
  b.className = 'backdrop';
  b.innerHTML = `<div class="sheet sharesheet"><div class="grab"></div><h2>Na jak długo udostępnić lokalizację?</h2>
    <p class="lead">Grupa i organizator zobaczą Cię na mapie. Po wybranym czasie aplikacja <b>sama przestanie</b> wysyłać lokalizację. Możesz też zatrzymać ją wcześniej przyciskiem Stop.</p>
    <div class="list">${shareChoices().map((c, i) => `<div class="row tap" data-i="${i}"><span class="ri">${icon(c[2])}</span><div class="grow"><b>${c[0]}</b><div class="sub">${c[1]}</div></div><span class="until">${untilLabel(c[3])}</span></div>`).join('')}</div>
    <p class="sec-f" style="margin:10px 4px 0">Nigdy nie śledzimy Cię bez naciśnięcia Start ani po zakończeniu obozu.</p></div>`;
  document.body.appendChild(b);
  const list = shareChoices();
  b.onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) { b.remove(); startRide(false, list[+r.dataset.i][3]); } else if (e.target === b) b.remove(); };
}
// how to see organizer messages on a bike computer: it mirrors the phone's own notifications
const APP_ON_PHONE = 'Na telefonie: zezwól na powiadomienia dla Bartas Live (przeglądarki) i nie blokuj ich trybem Skupienia ani Nie przeszkadzać.';
const BIKE_NOTIFY = [
  ['Garmin Edge', 'garmin-connect.png', 'pokazuje powiadomienia z telefonu', '', ['Połącz licznik z telefonem w aplikacji Garmin Connect.', 'W ustawieniach telefonu na liczniku włącz powiadomienia (Smart Notifications).', APP_ON_PHONE]],
  ['Wahoo ELEMNT', 'wahoo-elemnt.png', 'tylko połączenia, SMS, WhatsApp i e-mail', 'Wahoo nie wyświetla powiadomień z innych aplikacji — to ograniczenie Wahoo. Ważne wiadomości organizator może wysłać też na WhatsAppie, te licznik pokaże.', ['W aplikacji Wahoo: Urządzenia → Twój licznik → Ustawienia → Powiadomienia → włącz wiadomości.', 'iPhone: Ustawienia → Bluetooth → (i) przy liczniku → Udostępniaj powiadomienia systemowe.']],
  ['Hammerhead Karoo', 'hammerhead.png', 'przez Hammerhead Companion', 'Hammerhead nie gwarantuje powiadomień ze wszystkich aplikacji — sprawdź przed obozem.', ['Połącz licznik w aplikacji Hammerhead Companion.', 'W profilu jazdy włącz powiadomienia z telefonu.', APP_ON_PHONE]],
];
window.bikeNotifySheet = () => {
  const b = document.createElement('div');
  b.className = 'backdrop';
  const list = () => { b.innerHTML = `<div class="sheet devsheet"><div class="grab"></div><h2>Powiadomienia na liczniku</h2>
    <p class="lead">Licznik pokazuje powiadomienia z telefonu, z którym jest połączony — tak jak SMS.</p>
    <div class="list">${BIKE_NOTIFY.map((d, i) => `<div class="row tap" data-i="${i}"><img class="dev devimg" src="../img/apps/${d[1]}" alt=""><div class="grow"><b>${d[0]}</b><div class="sub">${d[2]}</div></div><span class="chev"></span></div>`).join('')}</div>
    <p class="sec-f" style="margin:10px 4px 0">Apple Watch pokazuje je sam, gdy telefon jest zablokowany.</p></div>`; };
  const one = (d) => { b.innerHTML = `<div class="sheet devsheet"><div class="grab"></div><h2>${d[0]}</h2>${d[3] ? `<p class="lead">${d[3]}</p>` : ''}
    <ol class="steps">${d[4].map((s) => `<li>${s}</li>`).join('')}</ol><button class="btn block" data-back>Wybierz inny licznik</button></div>`; };
  list();
  document.body.appendChild(b);
  b.onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) one(BIKE_NOTIFY[+r.dataset.i]); else if (e.target.closest('[data-back]')) list(); else if (e.target === b) b.remove(); };
};
let endTimer = null;
function armEnd() {
  clearTimeout(endTimer);
  const left = +ls.ccUntil - Date.now();
  if (left > 0) endTimer = setTimeout(autoStop, Math.min(left, 2 ** 31 - 1));
}
function autoStop() {
  if (!S.riding) return;
  stopRide();
  S.endedNote = 'Minął wybrany czas — udostępnianie lokalizacji wyłączyło się samo.';
  toast('Udostępnianie lokalizacji zakończone');
  updateRideInfo();
}
async function startRide(resume, until) {
  if (!navigator.geolocation) return toast('Ten telefon nie udostępnia lokalizacji', 'err');
  if (!resume && !until) return askRide();
  if (until) ls.ccUntil = String(until);
  if (!(+ls.ccUntil > Date.now())) { ls.ccRiding = '0'; S.riding = false; return; }
  S.endedNote = null;
  S.riding = true; ls.ccRiding = '1'; armEnd();
  if (until) call('/api/me', { method: 'PATCH', body: { shareUntil: until } }).catch(() => {});
  if (!S.data.me.sharing) { await call('/api/me', { method: 'PATCH', body: { sharing: true } }).catch(() => {}); S.data.me.sharing = true; }
  S.watch = navigator.geolocation.watchPosition(onPos, (err) => {
    if (err.code === 1) { toast('Zezwól na dostęp do lokalizacji w ustawieniach przeglądarki', 'err'); stopRide(); }
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  if (S.keepAwake) wakeLock();
  if (!resume) toast('Start! Grupa i organizator widzą Twoją pozycję');
  updateRideInfo(); if (S.screen === 'map') drawLive();
}
function stopRide() {
  clearTimeout(endTimer); if (+ls.ccUntil) call('/api/me', { method: 'PATCH', body: { shareUntil: null } }).catch(() => {}); ls.ccUntil = '0';
  if (S.watch != null) navigator.geolocation.clearWatch(S.watch);
  S.watch = null; S.riding = false; ls.ccRiding = '0';
  flush();
  S.wake?.release?.().catch(() => {}); S.wake = null;
  updateRideInfo(); if (S.screen === 'map') drawLive();
}
function onPos(p) {
  if (S.riding && !(+ls.ccUntil > Date.now())) return autoStop();
  setMyPos(p);
  const x = { ...S.myPos, battery: S.battery ? +S.battery.level.toFixed(2) : null };
  const last = S.lastQueued;
  const moved = last ? distKm(last, x) * 1000 : Infinity;
  if (x.acc > 100 && last) return; // ignore poor fixes once we have a good one
  if (!last || moved > 15 || x.ts - last.ts > 20000) {
    S.queue.push(x); S.lastQueued = x;
    if (S.queue.length > 2000) S.queue.splice(0, S.queue.length - 2000);
    ls.ccQueue = JSON.stringify(S.queue);
  }
  if (Date.now() - S.lastSent > 10000) flush();
  const me = S.live.get(S.data.me.id);
  S.live.set(S.data.me.id, { ...(me || { id: S.data.me.id, name: S.data.me.name, color: S.data.me.color }), ...x, ts: Date.now() });
  if (S.screen === 'map') drawLive();
  updateRideInfo();
}
let flushing = false;
async function flush() {
  if (flushing || !S.queue.length || !S.token) return;
  flushing = true;
  const batch = S.queue.slice(0, 500);
  try {
    await call('/api/me/position', { body: { points: batch } });
    S.queue.splice(0, batch.length); ls.ccQueue = JSON.stringify(S.queue);
    S.lastSent = Date.now();
  } catch (e) { S.lastSent = Date.now() - 5000; /* retry soon; points stay queued offline */ }
  flushing = false;
  if (S.queue.length && navigator.onLine) setTimeout(flush, 2000);
}
window.addEventListener('online', flush);
setInterval(() => { if (S.riding) { flush(); updateRideInfo(); } }, 15000);
async function wakeLock() { try { S.wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (S.riding && S.keepAwake) wakeLock(); flush(); if (S.data) { refresh().then(() => route()).catch(() => {}); loadNotifs(); } if (!S.es || S.es.readyState === 2) connect(); }
  else flush();
});

// ---------- live stream ----------
function connect() {
  S.es?.close();
  const es = new EventSource(`/api/stream?token=${encodeURIComponent(S.token)}`);
  S.es = es;
  es.addEventListener('position', (e) => { const p = JSON.parse(e.data); S.live.set(p.id, p); if (S.screen === 'map') drawLive(); });
  es.addEventListener('hidden', (e) => { S.live.delete(JSON.parse(e.data).id); if (S.screen === 'map') drawLive(); });
  es.addEventListener('left', (e) => { S.live.delete(JSON.parse(e.data).id); if (S.screen === 'map') drawLive(); });
  es.addEventListener('notification', async (e) => {
    const n = JSON.parse(e.data);
    const item = { id: n.id, kind: n.kind, title: n.title, body: n.body, routeId: n.route_id, day: n.day, urgent: !!n.urgent, sender: n.sender, createdAt: n.created_at, read: false };
    S.notifs.unshift(item);
    if (n.kind === 'route') { await refresh().catch(() => {}); S.routes.delete(n.route_id); }
    if (S.screen === 'notif') { markRead([n.id]); renderNotif(); } else { S.data.unread++; setBadge(S.data.unread); banner(item); }
    if (['today', 'plan', 'day', 'route'].includes(S.screen)) route();
  });
  es.addEventListener('route', async () => { await refresh().catch(() => {}); if (['today', 'plan', 'day'].includes(S.screen)) route(); });
  es.addEventListener('plan', async () => { await refresh().catch(() => {}); if (['today', 'plan', 'day'].includes(S.screen)) route(); });
  es.addEventListener('camp', async () => { await refresh().catch(() => {}); if (S.screen === 'today') route(); });
  es.onerror = () => { if (es.readyState === 2) setTimeout(connect, 5000); };
}

function banner(n) {
  const b = $('#banner');
  b.className = 'banner' + (n.urgent ? ' urgent' : '');
  b.innerHTML = `<img src="../img/icon-192.png" alt=""><div class="grow"><b>${esc(n.title)}</b>${esc(n.body).slice(0, 140)}</div>`;
  b.hidden = false;
  b.onclick = () => { b.hidden = true; location.hash = n.routeId ? `#route/${n.routeId}` : n.day ? `#day/${n.day}` : '#notif'; };
  clearTimeout(b._t); b._t = setTimeout(() => (b.hidden = true), n.urgent ? 12000 : 6000);
  if (navigator.vibrate) navigator.vibrate(n.urgent ? [300, 100, 300] : 80);
}
function setBadge(n) { const b = $('#badge'); b.hidden = !n; b.textContent = n > 9 ? '9+' : n; navigator.setAppBadge?.(n || 0).catch?.(() => {}); }

// ---------- notifications ----------
async function loadNotifs() { try { S.notifs = await call('/api/notifications'); if (S.screen === 'notif') renderNotif(); } catch { /* offline */ } }
function markRead(ids) { if (ids.length) call('/api/notifications/read', { body: { ids } }).catch(() => {}); }
function renderNotif() {
  const pushOn = 'Notification' in window && Notification.permission === 'granted';
  $('#s-notif').innerHTML = `<h1 class="lt">Wiadomości<small>Od organizatora i automatyczne</small></h1>
    ${!pushOn ? `<div class="hint"><b>Włącz powiadomienia</b>, żeby wiadomości o zmianach tras i zbiórkach przychodziły także przy zamkniętej aplikacji.${isIOS && !isStandalone ? ' Na iPhonie najpierw dodaj aplikację do ekranu początkowego.' : ''}<br><button class="btn pri sm" style="margin-top:8px" id="pushBtn">Włącz powiadomienia</button></div>` : ''}
    ${S.notifs.map((n) => `<div class="ncard ${n.urgent ? 'urgent' : !n.read ? 'unread' : ''}"><div class="ni">${kindIcon(n.kind)}</div><div class="grow"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><small>${n.sender === 'auto' ? 'Automatycznie' : n.sender === 'organizer' ? 'Organizator' : esc(n.sender)} · ${ago(n.createdAt)}</small>
      ${n.routeId ? `<br><button class="btn sm" onclick="location.hash='#route/${n.routeId}'">Zobacz trasę</button>` : n.day ? `<br><button class="btn sm" onclick="location.hash='#day/${n.day}'">Zobacz zdjęcia</button>` : ''}</div></div>`).join('') || `<div class="empty"><div class="e">${icon('inbox')}</div>Na razie cisza. Tu pojawią się komunikaty organizatora.</div>`}`;
  $('#pushBtn')?.addEventListener('click', enablePush);
  const unread = S.notifs.filter((n) => !n.read).map((n) => n.id);
  if (unread.length) setTimeout(() => { markRead(unread); S.notifs.forEach((n) => (n.read = true)); S.data.unread = 0; setBadge(0); }, 1200);
}
async function enablePush() {
  try { const sub = await CC.subscribePush(S.data.vapidKey); await call('/api/push', { body: sub }); toast('Powiadomienia włączone'); route(); }
  catch (e) { toast(e.message, 'err'); }
}

// ---------- group & Strava ----------
async function renderGroup() {
  const el = $('#s-group');
  el.innerHTML = `<h1 class="lt">Grupa<small>Kilometry z aplikacji i ze Stravy</small></h1><div class="empty">Ładowanie…</div>`;
  let g;
  try { g = await call('/api/group'); } catch (e) { el.querySelector('.empty').textContent = e.message; return; }
  if (S.screen !== 'group') return;
  const me = g.people.find((p) => p.me);
  const myPos = g.people.findIndex((p) => p.me) + 1;
  el.innerHTML = `<h1 class="lt">Grupa<small>${g.people.length} ${g.people.length === 1 ? 'osoba' : 'osób'} · kilometry z aplikacji i ze Stravy</small></h1>
    <div class="bigstat"><div><b class="num">${Math.round(g.totalKm)}</b><small>km razem</small></div><div><b class="num">${me?.km ? (+me.km).toFixed(1) : 0}</b><small>Twoje km</small></div><div><b class="num">${me?.km ? myPos + '.' : '—'}</b><small>miejsce</small></div></div>
    <div class="sec-h">Ranking</div>
    <div class="list rank">${g.people.map((p, i) => `<div class="row ${p.me ? 'me' : ''}"><span class="pos">${p.km ? i + 1 : '–'}</span>${avatar(p)}<div class="grow"><b>${esc(p.name)}${p.me ? ' (Ty)' : ''}</b><div class="sub">${p.days ? `${p.days} ${p.days === 1 ? 'dzień' : 'dni'} jazdy` : 'jeszcze bez jazdy'}${p.group ? ' · ' + esc(p.group) : ''}${p.strava ? ` · <a href="${esc(p.strava)}" target="_blank" rel="noopener" style="color:#FC4C02">Strava</a>` : ''}</div></div><div class="km">${p.km ? (+p.km).toFixed(1) : 0} km${p.todayKm ? `<small>+${(+p.todayKm).toFixed(1)} dziś</small>` : ''}</div></div>`).join('')}</div>
    <p class="sec-f" style="margin-top:0">Liczymy kilometry z GPS telefonu podczas jazdy (przycisk Start) i z jazd na Stravie — z każdego dnia ta większa liczba.</p>
    <div class="sec-h">Strava</div>${stravaCard(g)}`;
  $('#stConnect')?.addEventListener('click', async (e) => { e.target.disabled = true; try { const l = await call('/api/strava/link', { body: {} }); if (l.linked) { toast(`Połączono ze Stravą · jazd z obozu: ${l.imported}`); await refresh(); renderGroup(); return; } const r = await call('/api/strava/start', { body: { ret: 'web' } }); location.href = r.url; } catch (err) { toast(err.message, 'err'); e.target.disabled = false; } });
  $('#stSync')?.addEventListener('click', async (e) => { e.target.disabled = true; try { const r = await call('/api/strava/sync', { body: {} }); toast(`Pobrano ${r.imported} ${r.imported === 1 ? 'jazdę' : 'jazd'} z obozu · ${(+r.km).toFixed(1)} km`); renderGroup(); } catch (err) { toast(err.message, 'err'); e.target.disabled = false; } });
  $('#stOff')?.addEventListener('click', async () => { if (!confirm('Odłączyć Stravę? Zaimportowane jazdy znikną z rankingu.')) return; await call('/api/strava', { method: 'DELETE' }); await refresh(); renderGroup(); });
}
const STRAVA_LOGO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M15.4 17.9 13.3 13.7h-3.1l5.2 10.3 5.2-10.3h-3.1zM10.2 0 3.3 13.7h4.1L10.2 8l2.8 5.7h4.1z"/></svg>';
function stravaCard(g) {
  if (!S.data.strava) return `<p class="sec-f" style="margin-top:0">Połączenie ze Stravą włączy organizator.</p>`;
  if (!g.strava) return `<div class="strava"><div class="h"><span class="logo">${STRAVA_LOGO}</span><div class="grow"><b>Połącz ze Stravą</b><div class="sub">Jazdy z dat obozu wliczą się do rankingu, a grupa zobaczy link do Twojego profilu.</div></div></div><button class="btn strava-btn block" id="stConnect">${STRAVA_LOGO}Połącz ze Stravą</button></div>`;
  const s = g.strava;
  const day = (d) => new Date(d + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  const dur = (x) => (x >= 3600 ? `${Math.floor(x / 3600)} h ${String(Math.floor((x % 3600) / 60)).padStart(2, '0')} min` : `${Math.floor(x / 60)} min`);
  const act = (a) => `<a class="sact" href="${esc(a.url)}" target="_blank" rel="noopener"><div class="grow"><b>${esc(a.name)}${a.virtual ? '<span class="virt">wirtualna</span>' : ''}</b><div class="sub">${day(a.date)} · ${(+a.km).toFixed(1)} km · ↑ ${a.gain} m · ${dur(a.movingTime)}</div></div><span class="chev"></span></a>`;
  const list = s.activities.length ? `<div class="sub" style="margin:4px 2px 6px">Jazdy z dat obozu${s.activities.some((a) => a.virtual) ? ' · wirtualne (trenażer) nie liczą się do rankingu' : ''}</div>${s.activities.slice(0, 6).map(act).join('')}`
    : s.recent.length ? `<div class="sub" style="margin:4px 2px 6px">Na obozie jeszcze bez jazd. Ostatnie jazdy:</div>${s.recent.map(act).join('')}` : '';
  return `<div class="strava"><div class="h"><span class="logo">${STRAVA_LOGO}</span><div class="grow"><b>${esc(s.name)}</b><div class="sub">Strava połączona${s.syncedAt ? ' · ' + ago(s.syncedAt) : ''}</div></div><a class="link" href="${esc(s.profile)}" target="_blank" rel="noopener">Profil</a></div>
    <div class="stv"><div><b class="num">${s.km ? (+s.km).toFixed(1) : 0}</b><small>km z obozu</small></div><div><b class="num">${s.activities.filter((a) => !a.virtual).length}</b><small>jazd z obozu</small></div></div>
    ${list}
    <div class="btnrow" style="margin-top:10px"><button class="btn" id="stSync">${icon('loop')}Odśwież</button><button class="btn" id="stOff">Odłącz</button></div>
    <p class="powered">Dane z Strava</p></div>`;
}

// ---------- more / settings ----------
function renderMore() {
  const { me, camp } = S.data;
  const pushOn = 'Notification' in window && Notification.permission === 'granted';
  $('#s-more').innerHTML = `<div class="navbar">${back('#today')}<span class="ttl">Profil</span><span style="width:60px"></span></div>
    <div style="text-align:center;margin:10px 0 22px"><label for="avf" class="avpick" aria-label="Zmień zdjęcie profilowe">${avatar(me, 96)}<span class="avbadge">${icon('image')}</span></label><input type="file" id="avf" accept="image/*" class="avfile">
      <div class="avacts"><label for="avf" class="link" id="avLbl">${me.photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}</label>${me.photo ? '<button class="link red" id="avDel">Usuń</button>' : ''}</div><h2 style="margin:10px 0 2px">${esc(me.name)}</h2><span class="sub" style="color:var(--muted)">${esc(camp.name)}${me.group ? ' · grupa ' + esc(me.group) : ''}</span></div>
    <div class="list">
      <div class="row"><div class="grow">Imię</div><input class="input" id="nmIn" value="${esc(splitName(me.name)[0])}" style="max-width:190px;text-align:right;background:none" maxlength="20" autocomplete="given-name"></div>
      <div class="row"><div class="grow">Nazwisko</div><input class="input" id="snIn" value="${esc(splitName(me.name)[1])}" placeholder="Dodaj nazwisko" style="max-width:190px;text-align:right;background:none" maxlength="25" autocomplete="family-name"></div>
      <div class="row"><div class="grow">Pokazuj mnie na mapie grupy<div class="sub">Wyłącz, jeśli chcesz pojechać sam(a)</div></div><input type="checkbox" class="sw" id="shSw" ${me.sharing ? 'checked' : ''}></div>
      <div class="row"><div class="grow">Nie wygaszaj ekranu podczas jazdy<div class="sub">W przeglądarce lokalizacja wysyła się, gdy aplikacja jest otwarta</div></div><input type="checkbox" class="sw" id="awSw" ${S.keepAwake ? 'checked' : ''}></div>
      <div class="row"><div class="grow">Powiadomienia</div>${pushOn ? '<span class="pill green">włączone</span>' : '<button class="btn sm" id="pushBtn2">Włącz</button>'}</div>
    </div>
    <div class="list">
      ${camp.emergencyPhone ? `<a class="row tap" href="tel:${esc(camp.emergencyPhone)}" style="color:inherit"><span class="ri">${icon('phone')}</span><div class="grow">Zadzwoń do organizatora<div class="sub">${esc(camp.emergencyPhone)}</div></div><span class="chev"></span></a>` : ''}
      <div class="row tap" onclick="sosSheet()"><span class="ri red">${icon('alert')}</span><div class="grow" style="color:var(--red)">SOS — wezwij pomoc</div><span class="chev"></span></div>
      <div class="row tap" onclick="bikeNotifySheet()"><span class="ri">${icon('bell')}</span><div class="grow">Powiadomienia na liczniku<div class="sub">Garmin, Wahoo, Karoo i Apple Watch</div></div><span class="chev"></span></div>
      <div class="row tap" onclick="location.hash='#group'"><span class="ri">${icon('trophy')}</span><div class="grow">Ranking</div><span class="chev"></span></div>
      <div class="row tap" onclick="CCFeedback.open({ app: 'app' })"><span class="ri">${icon('chat')}</span><div class="grow">Zgłoś uwagę o aplikacji<div class="sub">Wskaż miejsce na ekranie, napisz, narysuj albo nagraj</div></div><span class="chev"></span></div>
    </div>
    ${!isStandalone ? `<div class="sec-h">Zainstaluj</div><div class="list"><div class="row"><div class="grow sub" style="color:var(--ink2)">${isIOS ? 'Safari: Udostępnij → „Do ekranu początkowego”.' : 'Menu przeglądarki → „Zainstaluj aplikację” / „Dodaj do ekranu głównego”.'} Aplikacja otworzy się na pełnym ekranie i będzie mogła wysyłać powiadomienia.</div></div></div>` : ''}
    <div class="list"><div class="row tap" id="leaveBtn"><div class="grow" style="color:var(--red);text-align:center">Opuść obóz i usuń moje dane</div></div></div>
    <p class="sec-f" style="text-align:center"><a href="../privacy/" target="_blank" rel="noopener">Polityka prywatności</a></p>
    <p class="sec-f" style="margin-top:-10px;text-align:center">Bartas Cycling Camp Live · <a href="https://cyclingcamp.pl" target="_blank" rel="noopener">cyclingcamp.pl</a></p>`;
  const saveName = async () => {
    const f = $('#nmIn').value.trim(), l = $('#snIn').value.trim();
    if (f.length < 2) return toast('Podaj imię', 'err');
    try { const r = await call('/api/me', { method: 'PATCH', body: { name: fullName(f, l) } }); S.data.me.name = r.name; ls.ccName = f; ls.ccSurname = l; toast('Zapisano'); renderMore(); } catch (err) { toast(err.message, 'err'); }
  };
  $('#nmIn').onchange = saveName; $('#snIn').onchange = saveName;
  $('#avf').onchange = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    $('#avLbl').textContent = 'Zapisuję zdjęcie…';
    try { const url = await CC.avatarDataUrl(f); await call('/api/me', { method: 'PATCH', body: { avatar: url } }); S.data.me.avatar = url; S.data.me.photo = true; toast('Zdjęcie zapisane'); }
    catch (err) { toast(err.message, 'err'); }
    renderMore();
  };
  $('#avDel')?.addEventListener('click', async () => { await call('/api/me', { method: 'PATCH', body: { avatar: null } }).catch(() => {}); await refresh().catch(() => {}); renderMore(); });
  $('#shSw').onchange = async (e) => { await call('/api/me', { method: 'PATCH', body: { sharing: e.target.checked } }); S.data.me.sharing = e.target.checked; toast(e.target.checked ? 'Grupa widzi Cię na mapie' : 'Jesteś ukryty(a) na mapie grupy'); };
  $('#awSw').onchange = (e) => { S.keepAwake = e.target.checked; ls.ccAwake = e.target.checked ? '1' : '0'; if (S.riding && S.keepAwake) wakeLock(); };
  $('#pushBtn2')?.addEventListener('click', enablePush);
  $('#leaveBtn').onclick = async () => { if (!confirm('Opuścić obóz i usunąć dane? Usuniemy Twój profil, trasy GPS, dane ze Stravy i token powiadomień. Tego nie można cofnąć.')) return; try { await Promise.race([call('/api/me', { method: 'DELETE' }), new Promise((_, no) => setTimeout(() => no(new Error('offline')), 12000))]); } catch { alert('Nie udało się usunąć danych. Sprawdź internet i spróbuj ponownie.'); return; } leave(); };
}

// ---------- SOS ----------
window.sosSheet = function () {
  const { camp } = S.data;
  const b = document.createElement('div');
  b.className = 'backdrop';
  b.innerHTML = `<div class="sheet sosbox"><div class="grab"></div><h2>Potrzebujesz pomocy?</h2>
    <p style="color:var(--muted);margin:0 0 6px">Przytrzymaj przycisk przez 2 sekundy. Organizator i obsługa dostaną alert z Twoją pozycją.</p>
    <button class="big" id="sosBig"><i></i><span style="position:relative">SOS</span></button>
    <label class="field" style="text-align:left"><span>Co się stało? (opcjonalnie)</span><input id="sosMsg" placeholder="np. guma, upadek, skurcz"></label>
    ${camp.emergencyPhone ? `<a class="btn block" href="tel:${esc(camp.emergencyPhone)}">${icon('phone')}Zadzwoń do organizatora</a>` : ''}
    <a class="btn block red" href="tel:112" style="margin-top:10px">Numer alarmowy 112</a>
    <button class="btn block" style="margin-top:10px" id="sosX">Anuluj</button></div>`;
  document.body.appendChild(b);
  const close = () => b.remove();
  b.onclick = (e) => { if (e.target === b) close(); };
  $('#sosX', b).onclick = close;
  const big = $('#sosBig', b), fill = $('i', big);
  let t0 = 0, raf = null;
  const reset = () => { cancelAnimationFrame(raf); fill.style.height = '0'; t0 = 0; };
  const tick = () => {
    const p = Math.min(1, (Date.now() - t0) / 2000);
    fill.style.height = p * 100 + '%';
    if (p < 1) raf = requestAnimationFrame(tick); else send();
  };
  const send = async () => {
    reset(); big.disabled = true; big.lastChild.textContent = '…';
    const body = { message: $('#sosMsg', b).value };
    const go = async () => { try { await call('/api/sos', { body }); big.lastChild.textContent = 'Wysłano'; toast('Alert wysłany. Organizator widzi Twoją pozycję.'); setTimeout(close, 2500); } catch (e) { toast('Nie wysłano — zadzwoń: ' + (camp.emergencyPhone || '112'), 'err'); big.disabled = false; big.lastChild.textContent = 'SOS'; } };
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => { Object.assign(body, { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, battery: S.battery?.level }); go(); }, go, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
    else go();
  };
  big.addEventListener('pointerdown', (e) => { e.preventDefault(); t0 = Date.now(); raf = requestAnimationFrame(tick); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => big.addEventListener(ev, () => { if (t0) reset(); }));
};

boot();
