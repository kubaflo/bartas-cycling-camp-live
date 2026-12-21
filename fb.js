/* Firebase data layer (Firestore database "bartas" + Auth).
   The panel and the app call /api/... paths and listen with EventSource; this file answers them from Firestore,
   so the same UI runs on static hosting (GitHub Pages) with real-time updates between all phones. */
(() => {
  const V = '13.5.0';
  const CDN = (m) => `https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js`;
  const DB_ID = 'bartas';
  const COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d', '#d6336c', '#364fc7', '#087f5b', '#862e9c'];
  const RULES = { routeChange: true, morning: true, stale: true, offRoute: true, finish: true, weather: false, battery: true };
  const REGIONS = ['Wyspy Kanaryjskie', 'Hiszpania', 'Europa', 'Polska'];
  const ls = localStorage;
  const useEmu = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && (new URLSearchParams(location.search).has('emulator') ? (sessionStorage.ccEmu = '1') : sessionStorage.ccEmu === '1');

  let F = {}; // firebase functions
  let auth, db;
  const realFetch = window.fetch.bind(window);

  const ready = (async () => {
    // the MAUI app ships the SDK as one local bundle (works without the CDN); the website loads it from the CDN
    const [app, fa, fs] = window.CC_FIREBASE_LOCAL
      ? await import(window.CC_FIREBASE_LOCAL).then((m) => [m, m, m])
      : await Promise.all([import(CDN('app')), import(CDN('auth')), import(CDN('firestore'))]);
    F = { ...fa, ...fs };
    // the panel and the participant app keep separate sign-ins, so both work on one phone
    const a = app.initializeApp(window.CC_FIREBASE, location.pathname.includes('/admin/') ? 'admin' : '[DEFAULT]');
    // in the MAUI app: no pop-up/redirect helper (its hidden frame from firebaseapp.com would open Safari)
    auth = window.CC_FIREBASE_LOCAL
      ? fa.initializeAuth(a, { persistence: [fa.indexedDBLocalPersistence, fa.browserLocalPersistence] })
      : fa.getAuth(a);
    let cache;
    try { cache = fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }); } catch { cache = undefined; }
    // iOS web views stall on Firestore's streaming channel for ~30 s before falling back: the app goes straight to long polling
    db = fs.initializeFirestore(a, { ...(cache && !useEmu ? { localCache: cache } : {}), ...(window.CC_FIREBASE_LOCAL ? { experimentalForceLongPolling: true } : {}) }, DB_ID);
    if (useEmu) { fa.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); fs.connectFirestoreEmulator(db, '127.0.0.1', 8085); }
    await new Promise((res) => { const off = fa.onAuthStateChanged(auth, () => { off(); res(); }); });
  })();

  // ---------- helpers ----------
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const d = (...p) => F.doc(db, ...p);
  const col = (...p) => F.collection(db, ...p);
  const data = (snap) => (snap.exists() ? { id: snap.id, ...snap.data() } : null);
  const all = async (q) => (await F.getDocs(q)).docs.map((s) => ({ id: s.id, ...s.data() }));
  const uid = () => auth.currentUser?.uid;
  const J = (s, dflt) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? dflt; } catch { return dflt; } };
  const localDate = (tz, t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  // the demo camp is always on day 4
  const shiftDay = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const norm = (c) => (c && c.demo ? { ...c, startDate: shiftDay(-3), endDate: shiftDay(2) } : c);
  const campDay = (c) => { const n = dayDiff(c.startDate, localDate(c.tz)) + 1; const len = dayDiff(c.startDate, c.endDate) + 1; return { day: n, length: len, during: n >= 1 && n <= len }; };
  const campPublic = (c) => ({ id: c.id, photoAlbum: c.photoAlbum || '', coverAlbum: c.coverAlbum || '', coverAlbums: c.coverAlbums || (c.coverAlbum ? [c.coverAlbum] : []), arriveDate: c.arriveDate || '', departDate: c.departDate || '', name: c.name, region: c.region, place: c.place || '', startDate: c.startDate, endDate: c.endDate, cover: c.cover, description: c.description || '', meetingPoint: c.meetingPoint || '', meetingTime: c.meetingTime || '08:30', emergencyPhone: c.emergencyPhone || '', tz: c.tz, archived: !!c.archived, demo: !!c.demo, today: campDay(c) });
  const campAdmin = (c) => ({ ...campPublic(c), accessCode: c.accessCode, rules: { ...RULES, ...(c.rules || {}) } });
  const routeSummary = (r) => ({ id: r.id, day: r.day, variant: r.variant, title: r.title, km: r.km, gain: r.gain, maxEle: r.maxEle, loop: !!r.loop, version: r.version || 1, group: r.group || '', updatedAt: r.updatedAt, stravaRoute: r.stravaRoute || null, profile: r.profile || [], wpts: r.wpts || [], bounds: r.bounds || null });
  const routeFull = (r) => ({ ...routeSummary(r), track: J(r.track, []) });
  const pub = (m) => ({ id: m.id, name: m.name, color: m.color, group: m.group || '', role: m.role || 'rider', strava: m.stravaId ? `https://www.strava.com/athletes/${m.stravaId}` : null, avatar: m.avatar || m.stravaAvatar || null });
  const isFor = (n, m) => !n.target || n.target === 'all' || (n.target.startsWith('group:') && m.group === n.target.slice(6)) || (n.target.startsWith('p:') && n.target.slice(2).split(',').includes(m.id)) || (n.target === 'staff' && m.role === 'staff');
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  const notifOut = (n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body || '', route_id: n.routeId || null, day: n.day ?? null, target: n.target || 'all', sender: n.sender, urgent: n.urgent ? 1 : 0, created_at: n.createdAt });
  const gpxLib = () => window.__gpx.exports;
  const hav = (a, b) => gpxLib().haversine(a, b);
  const trimDay = (o) => o;

  // where the participant belongs
  const myCamp = () => ls.ccCamp || null;
  async function meMember() {
    if (!uid() || !myCamp()) return null;
    const m = data(await F.getDoc(d('camps', myCamp(), 'members', uid())).catch(() => null) || { exists: () => false });
    return m;
  }
  // caches so /api/admin/routes/:id knows the camp
  const routeCamp = new Map(), memberCamp = new Map();

  // ---------- admin identity ----------
  let adminCache = null;
  const PANEL_KEY = 'ccPanelKey';
  (() => { const m = location.hash.match(/[#&]k=([A-Za-z0-9_-]{12,})/); if (m) { ls[PANEL_KEY] = m[1]; history.replaceState(null, '', location.href.replace(/[#&]k=[A-Za-z0-9_-]+/, '').replace(/#$/, '')); } })();
  async function adminMe() {
    const u = auth.currentUser;
    const key = ls[PANEL_KEY] || (/\/admin\//.test(location.pathname) && window.CC_PANEL_KEY) || '';
    if (u && !u.isAnonymous && u.email) {
      try { return await emailAdmin(u); }
      catch (e) { if (!key) throw e; adminCache = null; await F.signOut(auth); } // the panel link wins over an unfinished e-mail login
    }
    if (adminCache?.uid === auth.currentUser?.uid && adminCache) return adminCache;
    if (!key) throw err(401, 'Otwórz panel linkiem, który dostałeś od Kuby.');
    if (!auth.currentUser) await F.signInAnonymously(auth);
    const ref = d('panelSessions', uid());
    const has = await F.getDoc(ref).then((x) => x.exists()).catch(() => false);
    if (!has) {
      try { await F.setDoc(ref, { key, createdAt: Date.now(), ua: navigator.userAgent.slice(0, 200) }); }
      catch { delete ls[PANEL_KEY]; throw err(401, 'Ten link do panelu jest nieaktualny — poproś Kubę o nowy.'); }
    }
    const cfg = data(await F.getDoc(d('config', 'public'))) || {};
    adminCache = { uid: uid(), id: uid(), email: '', name: 'Bartek', role: 'developer', panel: true, vapidKey: cfg.vapidKey || '', strava: !!cfg.strava };
    return adminCache;
  }
  async function emailAdmin(u) {
    await u.reload().catch(() => {});
    if (!auth.currentUser.emailVerified) throw err(403, 'Potwierdź adres e-mail — wysłaliśmy link na ' + u.email);
    if (adminCache?.uid === u.uid) return adminCache;
    const a = data(await F.getDoc(d('adminEmails', u.email.toLowerCase())).catch(() => null) || { exists: () => false });
    if (!a) throw err(403, 'To konto nie ma dostępu do panelu. Poproś o dodanie adresu ' + u.email);
    const cfg = data(await F.getDoc(d('config', 'public'))) || {};
    adminCache = { uid: u.uid, id: u.uid, email: u.email, name: a.name || u.email.split('@')[0], role: a.role || 'organizer', vapidKey: cfg.vapidKey || '', strava: !!cfg.strava };
    return adminCache;
  }

  // ---------- live positions of demo riders (camps marked demo: true) ----------
  function along(track, km) {
    for (let i = 1; i < track.length; i++) if (track[i][3] >= km) { const a = track[i - 1], b = track[i], f = (km - a[3]) / (b[3] - a[3] || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360]; }
    const l = track[track.length - 1]; return [l[0], l[1], 0];
  }
  async function demoRiders(c) {
    if (!c.demo || !campDay(c).during) return [];
    const rs = (await all(F.query(col('camps', c.id, 'routes'), F.where('day', '==', campDay(c).day)))).sort((a, b) => a.variant - b.variant);
    if (!rs.length) return [];
    const list = (c.demoRiders || []).map((r, i) => {
      const route = rs[i % rs.length], track = J(route.track, []), total = route.km;
      const t = r.silent ? Date.now() - 14 * 60000 : Date.now();
      const km = (r.off + (t / 3600e3) * r.v) % total;
      const [lat, lon, heading] = along(track, km);
      return { id: 'demo-' + i, name: r.name, color: COLORS[i % COLORS.length], group: r.group || '', role: r.role || 'rider', sharing: true, lat, lon, acc: 8, speed: r.v / 3.6, heading, battery: Math.max(0.15, +(r.battery - ((Date.now() / 3600e3) % 8) * 0.05).toFixed(2)), ts: r.silent ? t : Date.now() - (i * 1700) % 5000, demo: true, kmToday: km, kmCamp: r.kmBefore + km };
    });
    return list;
  }

  // ---------- notify ----------
  async function addNotification(campId, { kind = 'info', title, body = '', routeId = null, target = 'all', urgent = false, sender = 'organizer' }) {
    const ref = F.doc(col('camps', campId, 'notifications'));
    const n = { kind, title, body, routeId, target, urgent: !!urgent, sender, createdAt: Date.now() };
    await F.setDoc(ref, n);
    return notifOut({ id: ref.id, ...n });
  }

  // ---------- routes table ----------
  const R = [];
  const on = (m, pat, fn) => { const keys = []; R.push({ m, re: new RegExp('^' + pat.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$'), keys, fn }); };

  // auth (organizer)
  on('POST', '/api/admin/login', async ({ b }) => {
    try { await F.signInWithEmailAndPassword(auth, String(b.email || '').trim(), String(b.password || '')); }
    catch (e) { throw err(401, /too-many/.test(e.code) ? 'Za dużo prób — spróbuj za chwilę' : 'Nieprawidłowy e-mail lub hasło'); }
    adminCache = null;
    return adminMe();
  });
  on('POST', '/api/admin/signup', async ({ b }) => {
    const email = String(b.email || '').trim().toLowerCase();
    if (String(b.password || '').length < 8) throw err(400, 'Hasło musi mieć co najmniej 8 znaków');
    try { await F.createUserWithEmailAndPassword(auth, email, b.password); }
    catch (e) { throw err(400, e.code === 'auth/email-already-in-use' ? 'To konto już istnieje — zaloguj się' : 'Nie udało się założyć konta (' + e.code + ')'); }
    await F.sendEmailVerification(auth.currentUser, { url: location.href.split('#')[0] });
    return { ok: true, verify: true };
  });
  on('POST', '/api/admin/reset', async ({ b }) => { await F.sendPasswordResetEmail(auth, String(b.email || '').trim()).catch(() => {}); return { ok: true }; });
  on('POST', '/api/admin/verify', async () => { if (auth.currentUser) await F.sendEmailVerification(auth.currentUser, { url: location.href.split('#')[0] }); return { ok: true }; });
  on('POST', '/api/admin/logout', async () => { adminCache = null; await F.signOut(auth); return { ok: true }; });
  on('GET', '/api/admin/me', () => adminMe());
  on('POST', '/api/admin/password', async ({ b }) => { await adminMe(); if (String(b.password || '').length < 8) throw err(400, 'Hasło musi mieć co najmniej 8 znaków'); await F.updatePassword(auth.currentUser, b.password).catch((e) => { throw err(400, e.code === 'auth/requires-recent-login' ? 'Wyloguj się i zaloguj ponownie, potem zmień hasło' : e.message); }); return { ok: true }; });

  // camps
  on('GET', '/api/admin/camps', async () => {
    await adminMe();
    const camps = (await all(col('camps'))).map(norm);
    const out = await Promise.all(camps.map(async (c) => {
      const [p, r] = await Promise.all([F.getCountFromServer(col('camps', c.id, 'members')), F.getCountFromServer(col('camps', c.id, 'routes'))]);
      return { ...campAdmin(c), participants: p.data().count + (c.demoRiders?.length || 0), routes: r.data().count };
    }));
    return { regions: REGIONS, camps: out.sort((a, b) => a.startDate.localeCompare(b.startDate)) };
  });
  // albums for picking photos: several links allowed, blanks and repeats dropped
  const coverAlbumsOf = (v) => [...new Set((Array.isArray(v) ? v : [v]).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 12);
  function campFields(b, c = {}) {
    const f = { name: String(b.name ?? c.name ?? '').trim(), region: b.region ?? c.region ?? REGIONS[0], place: b.place ?? c.place ?? '', startDate: b.startDate ?? c.startDate, endDate: b.endDate ?? c.endDate, cover: b.cover ?? c.cover ?? '../img/roque.webp', description: b.description ?? c.description ?? '', meetingPoint: b.meetingPoint ?? c.meetingPoint ?? '', meetingTime: b.meetingTime ?? c.meetingTime ?? '08:30', emergencyPhone: b.emergencyPhone ?? c.emergencyPhone ?? '', photoAlbum: String(b.photoAlbum ?? c.photoAlbum ?? '').trim(), coverAlbums: coverAlbumsOf(b.coverAlbums ?? (b.coverAlbum != null ? [b.coverAlbum] : null) ?? c.coverAlbums ?? [c.coverAlbum]), arriveDate: b.arriveDate ?? c.arriveDate ?? '', departDate: b.departDate ?? c.departDate ?? '', tz: b.tz ?? c.tz ?? 'Europe/Warsaw', archived: b.archived == null ? !!c.archived : !!b.archived };
    if (!f.name) throw err(400, 'Podaj nazwę obozu');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(f.endDate || '')) throw err(400, 'Podaj daty obozu');
    if (f.endDate < f.startDate) throw err(400, 'Ostatni dzień jazdy jest przed pierwszym');
    if (f.arriveDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.arriveDate)) f.arriveDate = '';
    if (f.departDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.departDate)) f.departDate = '';
    if (f.arriveDate && f.arriveDate > f.startDate) throw err(400, 'Pierwszy dzień jazdy jest przed przylotem');
    if (f.departDate && f.departDate < f.endDate) throw err(400, 'Ostatni dzień jazdy jest po wylocie');
    f.coverAlbum = f.coverAlbums[0] || '';
    return f;
  }
  const codeDoc = (c) => ({ campId: c.id, name: c.name, cover: c.cover, startDate: c.startDate, endDate: c.endDate, arriveDate: c.arriveDate || '', departDate: c.departDate || '', archived: !!c.archived });
  on('POST', '/api/admin/camps', async ({ b }) => {
    await adminMe();
    const ref = F.doc(col('camps'));
    const c = { ...campFields(b), accessCode: newCode(), rules: {}, createdAt: Date.now() };
    const batch = F.writeBatch(db);
    batch.set(ref, c); batch.set(d('codes', c.accessCode), codeDoc({ id: ref.id, ...c }));
    await batch.commit();
    return campAdmin({ id: ref.id, ...c });
  });
  async function loadCamp(id) { const c = norm(data(await F.getDoc(d('camps', id)))); if (!c) throw err(404, 'Nie ma takiego obozu'); return c; }
  async function daysOf(id) { return (await all(col('camps', id, 'days'))).sort((a, b) => a.day - b.day).map((x) => ({ day: x.day, title: x.title || '', cover: x.cover || null, note: x.note || '', rest: !!x.rest, photos: Array.isArray(x.photos) ? x.photos : null })); }
  async function routesOf(id, full) { const rs = (await all(col('camps', id, 'routes'))).sort((a, b) => a.day - b.day || a.variant - b.variant); rs.forEach((r) => routeCamp.set(r.id, id)); return rs.map(full ? routeFull : routeSummary); }
  on('GET', '/api/admin/camps/:id', async ({ p }) => { await adminMe(); const c = await loadCamp(p.id); return { camp: campAdmin(c), days: await daysOf(c.id), routes: await routesOf(c.id) }; });
  on('PATCH', '/api/admin/camps/:id', async ({ p, b }) => {
    await adminMe(); const c = await loadCamp(p.id); const f = campFields(b, c);
    if (c.demo) { delete f.startDate; delete f.endDate; }
    const batch = F.writeBatch(db); batch.update(d('camps', c.id), f); batch.set(d('codes', c.accessCode), codeDoc({ ...c, ...f })); await batch.commit();
    return campAdmin({ ...c, ...f });
  });
  on('DELETE', '/api/admin/camps/:id', async ({ p }) => {
    await adminMe(); const c = await loadCamp(p.id);
    for (const sub of ['routes', 'days', 'members', 'positions', 'notifications', 'alerts']) for (const x of await all(col('camps', c.id, sub))) await F.deleteDoc(d('camps', c.id, sub, x.id));
    await F.deleteDoc(d('codes', c.accessCode)).catch(() => {}); await F.deleteDoc(d('camps', c.id));
    return { ok: true };
  });
  on('POST', '/api/admin/camps/:id/code', async ({ p }) => {
    await adminMe(); const c = await loadCamp(p.id); const code = newCode();
    const batch = F.writeBatch(db); batch.update(d('camps', c.id), { accessCode: code }); batch.delete(d('codes', c.accessCode)); batch.set(d('codes', code), codeDoc(c)); await batch.commit();
    return campAdmin({ ...c, accessCode: code });
  });
  on('PUT', '/api/admin/camps/:id/rules', async ({ p, b }) => { await adminMe(); const c = await loadCamp(p.id); const rules = { ...RULES, ...(c.rules || {}), ...b }; await F.updateDoc(d('camps', c.id), { rules }); return rules; });
  on('PUT', '/api/admin/camps/:id/days/:day', async ({ p, b }) => {
    await adminMe(); const day = +p.day;
    await F.setDoc(d('camps', p.id, 'days', String(day)), { day, title: String(b.title || ''), cover: b.cover || null, note: String(b.note || ''), rest: !!b.rest }, { merge: true });
    return daysOf(p.id);
  });
  // photos from the organizer's shared Google Photos album: the app keeps only links (see functions/photos.js)
  on('POST', '/api/admin/album', async ({ b }) => {
    await adminMe();
    const r = await realFetch('https://europe-central2-kubaflo-apps.cloudfunctions.net/photos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, body: JSON.stringify({ url: b.url, fresh: !!b.fresh }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw err(r.status, j.error || 'Google Photos nie odpowiada');
    return j;
  });
  // photos of each camp day: links to the camp's Google Photos album, nothing stored but the links.
  // A day shows the photos the organizer picked (days/{n}.photos) or, until then, the album's photos taken that day.
  const slimPhoto = (p) => ({ id: String(p.id || ''), u: String(p.u), w: +p.w || 0, h: +p.h || 0, t: +p.t || 0 });
  async function albumOf(c, fresh) {
    if (!c.photoAlbum) return null;
    const r = await realFetch('https://europe-central2-kubaflo-apps.cloudfunctions.net/photos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, body: JSON.stringify({ url: c.photoAlbum, fresh: !!fresh, campId: c.id }) });
    const a = await r.json().catch(() => ({}));
    if (!r.ok) throw err(r.status, a.error || 'Nie udało się wczytać zdjęć z albumu');
    return a;
  }
  function photosByDay(c, a, days) {
    const len = dayDiff(c.startDate, c.endDate) + 1, out = {}, auto = {};
    if (a) {
      const dateOf = (t) => localDate(c.tz, t);
      const inCamp = a.photos.filter((p) => { const x = dateOf(p.t); return x >= c.startDate && x <= c.endDate; });
      // only photos actually taken during this camp's dates
      inCamp.forEach((p) => { const n = dayDiff(c.startDate, dateOf(p.t)) + 1; (auto[n] ||= []).push(p); });
    }
    for (let n = 1; n <= len; n++) { const dd = days.find((x) => x.day === n); const pick = dd?.photos; out[n] = { photos: Array.isArray(pick) ? pick : (auto[n] || []), picked: Array.isArray(pick) }; }
    return out;
  }
  let photoCache = null;
  on('GET', '/api/photos', async () => {
    await needMe(); const c = await loadCamp(myCamp());
    if (photoCache && photoCache.camp === c.id && Date.now() - photoCache.at < 5 * 60000) return photoCache.data;
    const [a, days] = await Promise.all([albumOf(c).catch(() => null), daysOf(c.id)]);
    const by = photosByDay(c, a, days); const out = {};
    Object.entries(by).forEach(([n, v]) => { if (v.photos.length) out[n] = v.photos; });
    const data = { title: a?.title || 'Album obozu', link: a?.link || c.photoAlbum || '', days: out };
    photoCache = { camp: c.id, at: Date.now(), data };
    return data;
  });
  // panel: what each day shows now, plus the whole album to pick from
  on('POST', '/api/admin/camps/:id/dayphotos', async ({ p, b }) => {
    await adminMe(); const c = await loadCamp(p.id);
    const [a, days] = await Promise.all([albumOf(c, b.fresh), daysOf(c.id)]);
    const watch = c.photoAlbum ? await F.getDoc(d('camps', c.id, 'state', 'album')).then(data).catch(() => null) : null;
    return { album: a ? { title: a.title, link: a.link, count: a.photos.length } : null, days: photosByDay(c, a, days), check: a?.check || null,
      watch: watch ? { checkedAt: watch.checkedAt || null, lastNew: watch.lastNew || null } : null };
  });
  on('PUT', '/api/admin/camps/:id/days/:day/photos', async ({ p, b }) => {
    await adminMe(); const day = +p.day;
    const photos = b.photos == null ? null : (Array.isArray(b.photos) ? b.photos : []).slice(0, 300).map(slimPhoto).filter((x) => /^https:\/\/lh3\.googleusercontent\.com\//.test(x.u));
    await F.setDoc(d('camps', p.id, 'days', String(day)), { day, photos }, { merge: true });
    return { day, photos };
  });
  on('POST', '/api/admin/upload', async ({ b }) => {
    await adminMe();
    if (!/^data:image\//.test(b.dataUrl || '')) throw err(400, 'Wybierz zdjęcie');
    if (b.dataUrl.length > 700000) throw err(400, 'Zdjęcie jest za duże. Odśwież stronę i spróbuj jeszcze raz.');
    return { url: b.dataUrl };
  });

  // GPX
  async function preview(campId, b) {
    const { parseGpx, parseName, trackDiff } = gpxLib();
    const g = parseGpx(String(b.gpx || ''));
    const n = parseName(b.filename || g.name);
    const day = +(b.day || n.day) || null;
    const rs = await all(col('camps', campId, 'routes'));
    let variant = +(b.variant || n.variant) || null;
    if (day && !variant) variant = Math.max(0, ...rs.filter((r) => r.day === day).map((r) => r.variant)) + 1;
    const existing = day && variant ? rs.find((r) => r.day === day && r.variant === variant) || null : null;
    let diff = null;
    if (existing) { const td = trackDiff(J(existing.track, []), g.track); diff = { km: +(g.km - existing.km).toFixed(1), gain: g.gain - existing.gain, changedShare: +td.changedShare.toFixed(2), firstChangeKm: td.firstChangeKm, same: td.changedShare < 0.01 && Math.abs(g.km - existing.km) < 0.2 }; }
    return { g, day, variant, title: b.title || n.title || g.name || 'Trasa', existing, diff };
  }
  on('POST', '/api/admin/camps/:id/gpx/preview', async ({ p, b }) => { await adminMe(); const r = await preview(p.id, b); return { day: r.day, variant: r.variant, title: r.title, km: r.g.km, gain: r.g.gain, maxEle: r.g.maxEle, wpts: r.g.wpts.length, track: r.g.track, profile: r.g.profile, existing: r.existing ? routeFull(r.existing) : null, diff: r.diff }; });
  on('POST', '/api/admin/camps/:id/routes', async ({ p, b }) => {
    const me = await adminMe(); const c = await loadCamp(p.id); const r = await preview(c.id, b); const g = r.g; const t = Date.now();
    if (!r.day) throw err(400, 'Nie rozpoznano dnia — podaj numer dnia');
    const fields = { day: r.day, variant: r.variant, title: r.title, km: g.km, gain: g.gain, maxEle: g.maxEle, loop: !!g.loop, track: JSON.stringify(g.track), profile: g.profile, wpts: g.wpts, bounds: { s: g.bounds[0][0], w: g.bounds[0][1], n: g.bounds[1][0], e: g.bounds[1][1] }, updatedAt: t, updatedBy: me.email };
    const gpxText = String(b.gpx || '');
    const keepFile = gpxText.length < 900000;
    if (!r.existing) {
      const ref = F.doc(col('camps', c.id, 'routes'));
      const batch = F.writeBatch(db);
      batch.set(ref, { ...fields, stravaRoute: g.stravaRoute || null, version: 1, group: String(b.group || '') });
      batch.set(d('camps', c.id, 'routes', ref.id, 'versions', '1'), { version: 1, km: g.km, gain: g.gain, note: 'Pierwsza wersja', createdAt: t, track: fields.track });
      if (keepFile) batch.set(d('camps', c.id, 'routes', ref.id, 'files', 'v1'), { name: b.filename || 'trasa.gpx', data: gpxText });
      const dayRef = d('camps', c.id, 'days', String(r.day));
      if (!(await F.getDoc(dayRef)).exists()) batch.set(dayRef, { day: r.day, title: r.title, note: '', rest: false, cover: null });
      await batch.commit();
      routeCamp.set(ref.id, c.id);
      return { created: true, route: routeSummary({ id: ref.id, ...fields, version: 1 }) };
    }
    const ex = r.existing, version = (ex.version || 1) + 1, note = String(b.message || '').trim();
    const batch = F.writeBatch(db);
    batch.update(d('camps', c.id, 'routes', ex.id), { ...fields, version, stravaRoute: g.stravaRoute || ex.stravaRoute || null });
    batch.set(d('camps', c.id, 'routes', ex.id, 'versions', String(version)), { version, km: g.km, gain: g.gain, note, createdAt: t, track: fields.track });
    if (keepFile) batch.set(d('camps', c.id, 'routes', ex.id, 'files', 'v' + version), { name: b.filename || 'trasa.gpx', data: gpxText });
    await batch.commit();
    let notification = null;
    if (b.notify !== false && ({ ...RULES, ...(c.rules || {}) }).routeChange) {
      const df = r.diff;
      const delta = [df.km ? `${df.km > 0 ? '+' : ''}${df.km} km` : null, df.gain ? `${df.gain > 0 ? '+' : ''}${df.gain} m przewyższenia` : null].filter(Boolean).join(', ');
      notification = await addNotification(c.id, { kind: 'route', routeId: ex.id, target: b.target || 'all', title: `Zmiana trasy: dzień ${r.day}, wariant ${r.variant}`, body: [note, `Nowa wersja ${version}: ${g.km} km, ${g.gain} m${delta ? ` (${delta})` : ''}.`].filter(Boolean).join(' '), urgent: campDay(c).day === r.day });
    }
    return { created: false, version, notification, route: routeSummary({ ...ex, ...fields, version }) };
  });
  async function campOfRoute(id) {
    if (routeCamp.has(id)) return routeCamp.get(id);
    if (myCamp()) return myCamp();
    throw err(404, 'Nie ma takiej trasy');
  }
  on('GET', '/api/admin/routes/:id', async ({ p }) => {
    await adminMe(); const cid = await campOfRoute(p.id);
    const r = data(await F.getDoc(d('camps', cid, 'routes', p.id))); if (!r) throw err(404, 'Nie ma takiej trasy');
    const versions = (await all(col('camps', cid, 'routes', p.id, 'versions'))).sort((a, b) => b.version - a.version).map((v) => ({ id: v.id, version: v.version, km: v.km, gain: v.gain, note: v.note, created_at: v.createdAt }));
    return { ...routeFull(r), versions };
  });
  on('PATCH', '/api/admin/routes/:id', async ({ p, b }) => {
    await adminMe(); const cid = await campOfRoute(p.id);
    const r = data(await F.getDoc(d('camps', cid, 'routes', p.id)));
    const day = b.day == null ? r.day : +b.day, variant = b.variant == null ? r.variant : +b.variant;
    if ((day !== r.day || variant !== r.variant) && (await all(F.query(col('camps', cid, 'routes'), F.where('day', '==', day)))).some((x) => x.variant === variant && x.id !== r.id)) throw err(400, `Dzień ${day} ma już wariant ${variant}`);
    const upd = { title: String(b.title ?? r.title), day, variant, group: String(b.group ?? r.group ?? '') };
    if (b.stravaRoute != null) {
      const v = String(b.stravaRoute).trim();
      if (v && !/^https:\/\/(www\.)?strava\.(com|app\.link)\/(routes\/\d+|[A-Za-z0-9]+)/.test(v)) throw err(400, 'Wklej link do trasy ze Strava, np. https://www.strava.com/routes/123…');
      upd.stravaRoute = v || null;
    }
    await F.updateDoc(d('camps', cid, 'routes', p.id), upd);
    return routeSummary({ ...r, ...upd });
  });
  on('DELETE', '/api/admin/routes/:id', async ({ p }) => { await adminMe(); const cid = await campOfRoute(p.id); await F.deleteDoc(d('camps', cid, 'routes', p.id)); return { ok: true }; });
  on('GET', '/api/routes/:id/gpx', async ({ p }) => {
    const cid = await campOfRoute(p.id);
    const r = data(await F.getDoc(d('camps', cid, 'routes', p.id))); if (!r) throw err(404, 'Nie ma takiej trasy');
    const f = data(await F.getDoc(d('camps', cid, 'routes', p.id, 'files', 'v' + (r.version || 1))).catch(() => null) || { exists: () => false });
    // the course name the bike computer shows: "Bartas · D1 W2 · Title" (Garmin/Wahoo list courses by the GPX <name>)
    const label = `Bartas · D${r.day} W${r.variant} · ${r.title}`.replace(/[<&>]/g, ' ');
    let text = f?.data || gpxOf(routeFull(r));
    text = /<trk>\s*<name>[^<]*<\/name>/.test(text) ? text.replace(/(<trk>\s*<name>)[^<]*(<\/name>)/, `$1${label}$2`) : text.replace(/<trk>/, `<trk><name>${label}</name>`);
    text = text.replace(/(<metadata>\s*<name>)[^<]*(<\/name>)/, `$1${label}$2`);
    return { __file: text, name: `Dzien-${r.day}-wariant-${r.variant}-${r.title}`.normalize('NFKD').replace(/[^\w.-]+/g, '-') + '.gpx' };
  });
  function gpxOf(r) {
    const e = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Bartas Cycling Camp Live" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${e(r.title)}</name></metadata>\n${r.wpts.map((w) => `<wpt lat="${w.lat}" lon="${w.lon}"><name>${e(w.name)}</name><type>${e(w.type)}</type></wpt>`).join('\n')}\n<trk><name>${e(r.title)}</name><trkseg>\n${r.track.map((q) => `<trkpt lat="${q[0]}" lon="${q[1]}">${q[2] != null ? `<ele>${q[2]}</ele>` : ''}</trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
  }

  // participants (organizer)
  // a day counts the longer of: km from the app's GPS, km from Strava rides (so nothing is counted twice)
  const kmDays = (m) => { const a = m.kmByDay || {}, b = m.stravaKmByDay || {}; const o = {}; new Set([...Object.keys(a), ...Object.keys(b)]).forEach((d) => { o[d] = Math.max(a[d] || 0, b[d] || 0); }); return o; };
  const kmTotal = (m) => { const v = Object.values(kmDays(m)); return Math.round((v.length ? Math.max(v.reduce((x, y) => x + y, 0), 0) : (m.km || 0)) * 10) / 10; };
  on('GET', '/api/admin/camps/:id/participants', async ({ p }) => {
    await adminMe(); const c = await loadCamp(p.id);
    const [ms, ps, subs] = await Promise.all([all(col('camps', c.id, 'members')), all(col('camps', c.id, 'positions')), Promise.resolve([])]);
    void subs;
    const pos = Object.fromEntries(ps.map((x) => [x.id, { ...x, stale: (Date.now() - x.ts) / 60000 > 10 }]));
    ms.forEach((m) => memberCamp.set(m.id, c.id));
    const real = ms.map((m) => ({ ...pub(m), phone: m.phone || '', sharing: m.sharing !== false, joinedAt: m.joinedAt, lastSeen: m.lastSeen, km: kmTotal(m), stravaName: m.stravaName || null, position: pos[m.id] || null, push: !!m.push }));
    const demo = (await demoRiders(c)).map((x) => ({ id: x.id, name: x.name, color: x.color, group: x.group, role: x.role, strava: null, phone: '', sharing: true, km: Math.round(x.kmCamp * 10) / 10, position: { ...x, stale: (Date.now() - x.ts) / 60000 > 10 }, push: false, demo: true }));
    return [...real, ...demo].sort((a, b) => (b.role === 'staff') - (a.role === 'staff') || a.name.localeCompare(b.name));
  });
  on('POST', '/api/admin/camps/:id/participants', async () => { throw err(400, 'Uczestnicy dołączają sami kodem obozu na swoim telefonie. Wyślij im zaproszenie (przycisk u góry).'); });
  on('PATCH', '/api/admin/participants/:id', async ({ p, b }) => {
    await adminMe(); const cid = memberCamp.get(p.id); if (!cid) throw err(400, 'To jest uczestnik demo');
    const upd = {}; if (b.name != null) upd.name = String(b.name).trim().slice(0, 40); if (b.group != null) upd.group = String(b.group); if (b.role) upd.role = b.role === 'staff' ? 'staff' : 'rider'; if (b.phone != null) upd.phone = String(b.phone);
    await F.updateDoc(d('camps', cid, 'members', p.id), upd);
    return { id: p.id, ...upd };
  });
  on('DELETE', '/api/admin/participants/:id', async ({ p }) => {
    await adminMe(); const cid = memberCamp.get(p.id); if (!cid) throw err(400, 'To jest uczestnik demo');
    await F.deleteDoc(d('camps', cid, 'positions', p.id)).catch(() => {}); await F.deleteDoc(d('camps', cid, 'members', p.id));
    return { ok: true };
  });
  on('GET', '/api/admin/camps/:id/live', async ({ p }) => {
    await adminMe(); const c = await loadCamp(p.id); const cd = campDay(c);
    const [ms, ps] = await Promise.all([all(col('camps', c.id, 'members')), all(col('camps', c.id, 'positions'))]);
    ms.forEach((m) => memberCamp.set(m.id, c.id));
    const pos = Object.fromEntries(ps.map((x) => [x.id, x]));
    const positions = [...ms.map((m) => ({ ...pub(m), phone: m.phone || '', sharing: m.sharing !== false, ...(pos[m.id] || {}), id: m.id, stale: pos[m.id] ? (Date.now() - pos[m.id].ts) / 60000 > 10 : null })), ...(await demoRiders(c))];
    const routes = cd.during ? (await all(F.query(col('camps', c.id, 'routes'), F.where('day', '==', cd.day)))).map((r) => ({ id: r.id, title: r.title, track: J(r.track, []) })) : [];
    return { camp: campAdmin(c), day: cd, positions, routes };
  });
  on('GET', '/api/admin/participants/:id/trail', async ({ p }) => {
    await adminMe(); const cid = memberCamp.get(p.id); if (!cid) return [];
    const since = Date.now() - 12 * 3600e3;
    const bs = await all(F.query(col('camps', cid, 'tracks', p.id, 'batches'), F.where('to', '>=', since)));
    return bs.sort((a, b) => a.from - b.from).flatMap((x) => J(x.pts, []));
  });

  // notifications (organizer)
  on('GET', '/api/admin/camps/:id/notifications', async ({ p }) => {
    await adminMe(); const c = await loadCamp(p.id);
    const [ns, ms] = await Promise.all([all(F.query(col('camps', c.id, 'notifications'), F.orderBy('createdAt', 'desc'), F.limit(60))), all(col('camps', c.id, 'members'))]);
    return Promise.all(ns.map(async (n, i) => {
      const reads = i < 25 ? (await F.getCountFromServer(col('camps', c.id, 'notifications', n.id, 'reads'))).data().count : null;
      return { ...notifOut(n), reads: reads ?? 0, recipients: ms.filter((m) => isFor(n, m)).length };
    }));
  });
  on('POST', '/api/admin/camps/:id/notifications', async ({ p, b }) => {
    await adminMe();
    if (!String(b.title || '').trim()) throw err(400, 'Wpisz tytuł wiadomości');
    return addNotification(p.id, { kind: b.kind || 'info', title: String(b.title).trim().slice(0, 80), body: String(b.body || '').trim().slice(0, 500), target: b.target || 'all', urgent: !!b.urgent });
  });
  on('POST', '/api/admin/push', async ({ b }) => { const me = await adminMe(); await savePush(b, { admin: true, campId: null, uid: me.uid }); return { ok: true }; });

  // ---------- participant ----------
  on('POST', '/api/join', async ({ b }) => {
    const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!auth.currentUser) await F.signInAnonymously(auth);
    const cd = data(await F.getDoc(d('codes', code)).catch(() => null) || { exists: () => false });
    if (!cd || cd.archived) throw err(404, 'Nieprawidłowy kod obozu');
    if (!b.name) return { camp: norm({ id: cd.campId, name: cd.name, cover: cd.cover, startDate: cd.startDate, endDate: cd.endDate, arriveDate: cd.arriveDate || '', departDate: cd.departDate || '', demo: code === 'BARTAS26' }) };
    const name = String(b.name).trim().slice(0, 40);
    if (name.length < 2) throw err(400, 'Podaj imię (co najmniej 2 znaki)');
    const ref = d('camps', cd.campId, 'members', uid());
    const existing = await F.getDoc(ref).catch(() => null);
    if (!existing?.exists()) {
      await F.setDoc(ref, { name, color: COLORS[Math.floor(Math.random() * COLORS.length)], group: '', role: 'rider', sharing: true, phone: '', joinedAt: Date.now(), code, km: 0, kmByDay: {} });
    }
    ls.ccCamp = cd.campId;
    return { token: uid() + ':' + cd.campId, me: { id: uid(), name }, camp: { id: cd.campId, name: cd.name } };
  });
  async function needMe() { const m = await meMember(); if (!m) throw err(401, 'Dołącz do obozu kodem'); return m; }
  on('GET', '/api/me', async () => {
    const m = await needMe(); const c = await loadCamp(myCamp());
    const [days, routes, ns, reads, cfg] = await Promise.all([daysOf(c.id), routesOf(c.id), all(F.query(col('camps', c.id, 'notifications'), F.orderBy('createdAt', 'desc'), F.limit(100))), readIds(c.id), F.getDoc(d('config', 'public')).then(data).catch(() => null)]);
    const unread = ns.filter((n) => isFor(n, m) && n.createdAt > m.joinedAt - 7 * 864e5 && !reads.has(n.id)).length;
    return { me: { ...pub(m), photo: !!m.avatar, shareUntil: m.shareUntil || null, sharing: m.sharing !== false, phone: m.phone || '', stravaName: m.stravaName || null, stravaConnected: !!m.stravaId }, camp: campPublic(c), days, routes, unread, vapidKey: cfg?.vapidKey || '', strava: !!cfg?.strava };
  });
  let readCache = null;
  async function readIds(cid) {
    // reads are stored per notification; keep a local list so we don't query each one
    if (!readCache) readCache = new Set(J(ls['ccReads:' + cid], []));
    return readCache;
  }
  on('PATCH', '/api/me', async ({ b }) => {
    const m = await needMe(); const upd = {};
    if (b.name != null) upd.name = String(b.name).trim().slice(0, 40) || m.name;
    if (b.sharing != null) upd.sharing = !!b.sharing;
    if (b.phone != null) upd.phone = String(b.phone).slice(0, 30);
    if (b.shareUntil !== undefined) upd.shareUntil = Number.isFinite(+b.shareUntil) && b.shareUntil !== null ? Math.round(+b.shareUntil) : null;
    if (b.avatar !== undefined) {
      if (b.avatar === null || b.avatar === '') upd.avatar = null;
      else if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.avatar) && b.avatar.length <= 60000) upd.avatar = b.avatar;
      else throw err(400, 'Zdjęcie jest za duże albo w złym formacie');
    }
    await F.updateDoc(d('camps', myCamp(), 'members', uid()), upd);
    if (upd.sharing === false) await F.deleteDoc(d('camps', myCamp(), 'positions', uid())).catch(() => {});
    return { ok: true, sharing: upd.sharing ?? m.sharing !== false, name: upd.name ?? m.name, avatar: upd.avatar !== undefined ? upd.avatar : (m.avatar || null) };
  });
  on('DELETE', '/api/me', async () => {
    const cid = myCamp();
    await F.deleteDoc(d('camps', cid, 'positions', uid())).catch(() => {});
    await F.deleteDoc(d('camps', cid, 'members', uid())).catch(() => {});
    delete ls.ccCamp;
    return { ok: true };
  });
  on('GET', '/api/routes/:id', async ({ p }) => { await needMe(); const r = data(await F.getDoc(d('camps', myCamp(), 'routes', p.id))); if (!r) throw err(404, 'Nie ma takiej trasy'); return routeFull(r); });

  let lastPos = null;
  on('POST', '/api/me/position', async ({ b }) => {
    const m = await needMe(); const cid = myCamp();
    const pts = (Array.isArray(b.points) ? b.points : [b]).map((x) => ({ lat: +x.lat, lon: +x.lon, acc: x.acc ?? null, speed: x.speed ?? null, heading: x.heading ?? null, battery: x.battery ?? null, ts: Math.min(Date.now(), +x.ts || Date.now()) }))
      .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon)).sort((a, b2) => a.ts - b2.ts);
    if (!pts.length) throw err(400, 'Brak poprawnych pozycji');
    if (!lastPos) lastPos = data(await F.getDoc(d('camps', cid, 'positions', uid())).catch(() => null) || { exists: () => false });
    let meters = 0; const byDay = {}; let prev = lastPos;
    const c = await loadCamp(cid);
    for (const x of pts) {
      if (prev && x.ts > prev.ts) {
        const dist = hav([prev.lat, prev.lon], [x.lat, x.lon]); const v = dist / ((x.ts - prev.ts) / 1000);
        if (dist > 8 && v < 30 && (x.acc == null || x.acc < 60)) { meters += dist; const day = localDate(c.tz, x.ts); byDay[day] = (byDay[day] || 0) + dist; }
      }
      prev = x;
    }
    const last = pts[pts.length - 1];
    const batch = F.writeBatch(db);
    batch.set(d('camps', cid, 'positions', uid()), { ...last, name: m.name, color: m.color, group: m.group || '', role: m.role || 'rider' });
    batch.set(F.doc(col('camps', cid, 'tracks', uid(), 'batches')), { pts: JSON.stringify(pts.map((x) => [+x.lat.toFixed(5), +x.lon.toFixed(5), x.ts])), meters: Math.round(meters), from: pts[0].ts, to: last.ts });
    const upd = { lastSeen: Date.now() };
    if (meters > 0) { upd.km = F.increment(meters / 1000); for (const [day, mm] of Object.entries(byDay)) upd['kmByDay.' + day] = F.increment(mm / 1000); }
    batch.update(d('camps', cid, 'members', uid()), upd);
    await batch.commit();
    lastPos = last;
    return { ok: true, ts: last.ts };
  });
  on('GET', '/api/live', async () => {
    await needMe(); const c = await loadCamp(myCamp()); const cd = campDay(c);
    const [ms, ps] = await Promise.all([all(col('camps', c.id, 'members')), all(col('camps', c.id, 'positions'))]);
    const vis = new Map(ms.map((m) => [m.id, m]));
    const positions = [...ps.filter((x) => vis.get(x.id) && vis.get(x.id).sharing !== false).map((x) => ({ ...x, ...pub(vis.get(x.id)), stale: (Date.now() - x.ts) / 60000 > 10 })), ...(await demoRiders(c))];
    const routes = cd.during ? (await all(F.query(col('camps', c.id, 'routes'), F.where('day', '==', cd.day)))).map((r) => ({ id: r.id, title: r.title })) : [];
    return { day: cd, positions, routes };
  });
  on('GET', '/api/notifications', async () => {
    const m = await needMe(); const reads = await readIds(myCamp());
    const ns = await all(F.query(col('camps', myCamp(), 'notifications'), F.orderBy('createdAt', 'desc'), F.limit(100)));
    return ns.filter((n) => isFor(n, m)).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body || '', routeId: n.routeId || null, day: n.day ?? null, urgent: !!n.urgent, sender: n.sender, createdAt: n.createdAt, read: reads.has(n.id) }));
  });
  on('POST', '/api/notifications/read', async ({ b }) => {
    await needMe(); const cid = myCamp(); const reads = await readIds(cid);
    const ids = (b.ids || []).filter((id) => !reads.has(id));
    ids.forEach((id) => reads.add(id)); ls['ccReads:' + cid] = JSON.stringify([...reads].slice(-500));
    await Promise.all(ids.map((id) => F.setDoc(d('camps', cid, 'notifications', id, 'reads', uid()), { at: Date.now() }).catch(() => {})));
    return { ok: true };
  });
  on('POST', '/api/sos', async ({ b }) => {
    const m = await needMe();
    const pos = b.lat != null ? b : lastPos;
    const where = pos?.lat != null ? `https://maps.google.com/?q=${(+pos.lat).toFixed(5)},${(+pos.lon).toFixed(5)}` : 'pozycja nieznana';
    const msg = String(b.message || '').slice(0, 300);
    await F.addDoc(col('camps', myCamp(), 'alerts'), { kind: 'sos', uid: uid(), title: `SOS: ${m.name}`, body: `${msg ? msg + ' · ' : ''}${where}`, lat: pos?.lat ?? null, lon: pos?.lon ?? null, battery: b.battery ?? null, urgent: true, createdAt: Date.now() });
    return { ok: true };
  });
  on('POST', '/api/push', async ({ b }) => { await needMe(); await savePush(b, { admin: false, campId: myCamp(), uid: uid() }); return { ok: true }; });
  async function savePush(b, { admin, campId, uid: u }) {
    // iPhone app: an APNs device token (64+ hex characters), sent through Apple by the server
    if (b.apns) {
      const t = String(b.apns).toLowerCase();
      if (!/^[0-9a-f]{64,200}$/.test(t)) throw err(400, 'Niepoprawny token powiadomień');
      await F.setDoc(d('pushSubs', 'ios-' + t.slice(0, 40)), { uid: u, admin, campId, email: null, apns: t, env: b.env === 'sandbox' ? 'sandbox' : 'production', createdAt: Date.now(), ua: 'ios-app' });
      return;
    }
    const s = b.subscription || b;
    if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw err(400, 'Niepoprawna subskrypcja');
    const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.endpoint))), (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40);
    await F.setDoc(d('pushSubs', id), { uid: u, admin, campId, email: admin ? (auth.currentUser.email || 'panel') : null, endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, createdAt: Date.now(), ua: navigator.userAgent.slice(0, 200) });
  }
  on('GET', '/api/group', async () => {
    const m = await needMe(); const c = await loadCamp(myCamp());
    const today = localDate(c.tz);
    const ms = await all(col('camps', c.id, 'members'));
    const people = [...ms.map((x) => ({ ...pub(x), me: x.id === m.id, km: kmTotal(x), days: Object.values(kmDays(x)).filter((v) => v > 0.2).length, todayKm: Math.round((kmDays(x)[today] || 0) * 10) / 10, fromStrava: !!x.stravaId })),
      ...(await demoRiders(c)).map((x) => ({ id: x.id, name: x.name, color: x.color, group: x.group, role: x.role, strava: null, me: false, km: Math.round(x.kmCamp * 10) / 10, days: campDay(c).day, todayKm: Math.round(x.kmToday * 10) / 10 }))].sort((a, b2) => b2.km - a.km);
    let strava = null;
    if (m.stravaId) {
      const acts = await all(col('camps', c.id, 'members', m.id, 'strava')).catch(() => []);
      const link = (a) => ({ ...a, url: `https://www.strava.com/activities/${a.id}` });
      strava = { name: m.stravaName, avatar: m.stravaAvatar || null, profile: `https://www.strava.com/athletes/${m.stravaId}`, km: m.stravaKm || 0, syncedAt: m.stravaSyncedAt || null,
        activities: acts.sort((a, b2) => (b2.start || b2.date || '').localeCompare(a.start || a.date || '')).map(link), recent: (m.stravaRecent || []).map(link) };
    }
    return { people, totalKm: Math.round(people.reduce((a, x) => a + x.km, 0)), strava };
  });
  // Strava goes through the "strava" Cloud Function (the client secret never reaches the phone)
  const STRAVA_FN = 'https://europe-central2-kubaflo-apps.cloudfunctions.net/strava';
  async function stravaFn(path, body) {
    await needMe();
    const r = await realFetch(STRAVA_FN + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, body: JSON.stringify({ camp: myCamp(), ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw err(r.status, j.error || 'Strava nie odpowiada');
    return j;
  }
  on('POST', '/api/strava/start', async ({ b }) => stravaFn('/start', { ret: b.ret === 'app' ? 'app' : 'web' }));
  on('POST', '/api/strava/sync', async () => stravaFn('/sync'));
  on('POST', '/api/strava/link', async () => stravaFn('/link'));
  on('DELETE', '/api/strava', async () => stravaFn('/disconnect'));

  // ---------- feedback ----------
  on('POST', '/api/feedback', async ({ b }) => {
    if (!auth.currentUser) await F.signInAnonymously(auth);
    let who = { role: 'rider', name: b.name || '', email: auth.currentUser.email || null, campId: myCamp() };
    try { const a = await adminMe(); who = { role: a.role, name: a.name, email: a.email, campId: b.campId || null }; } catch { const m = await meMember().catch(() => null); if (m) who.name = m.name; }
    const ref = F.doc(col('feedback'));
    const fb = { uid: uid(), ...who, app: b.app || 'app', page: String(b.page || '').slice(0, 300), title: String(b.title || '').slice(0, 300), target: String(b.target || '').slice(0, 200), note: String(b.note || '').slice(0, 4000), hasDrawing: !!b.drawing, hasVoice: !!b.voice, voiceSeconds: b.voiceSeconds || null, ua: navigator.userAgent.slice(0, 300), viewport: `${innerWidth}×${innerHeight}`, version: window.CC_VERSION || '', status: 'new', assignee: null, internalNote: '', history: [], createdAt: Date.now() };
    const batch = F.writeBatch(db);
    batch.set(ref, fb);
    if (b.drawing) batch.set(d('feedback', ref.id, 'files', 'drawing'), { data: b.drawing });
    if (b.voice) batch.set(d('feedback', ref.id, 'files', 'voice'), { data: b.voice, seconds: b.voiceSeconds || null });
    await batch.commit();
    return { ok: true, id: ref.id };
  });
  on('GET', '/api/admin/feedback', async () => { await adminMe(); return (await all(F.query(col('feedback'), F.orderBy('createdAt', 'desc'), F.limit(300)))); });
  on('GET', '/api/admin/feedback/:id/files', async ({ p }) => { await adminMe(); const fs2 = await all(col('feedback', p.id, 'files')); return Object.fromEntries(fs2.map((f) => [f.id, f.data])); });
  on('DELETE', '/api/admin/feedback/:id', async ({ p }) => {
    const me = await adminMe();
    if (me.role !== 'developer') throw err(403, 'Tylko osoba rozwijająca aplikację usuwa zgłoszenia');
    for (const x of await all(col('feedback', p.id, 'files'))) await F.deleteDoc(d('feedback', p.id, 'files', x.id));
    await F.deleteDoc(d('feedback', p.id));
    return { ok: true };
  });
  on('PATCH', '/api/admin/feedback/:id', async ({ p, b }) => {
    const me = await adminMe();
    if (me.role !== 'developer') throw err(403, 'Tylko osoba rozwijająca aplikację zmienia status');
    const cur = data(await F.getDoc(d('feedback', p.id)));
    const STAT = ['new', 'planned', 'progress', 'done', 'rejected'];
    const upd = {}; const hist = [];
    if (b.status && b.status !== cur.status) { if (!STAT.includes(b.status)) throw err(400, 'Wybierz status'); if (b.status === 'rejected' && !String(b.reason || '').trim()) throw err(400, 'Napisz krótko, dlaczego odrzucasz'); upd.status = b.status; if (b.reason) upd.reason = String(b.reason).slice(0, 500); hist.push({ at: Date.now(), by: me.name, what: 'status', to: b.status }); }
    if (b.assignee !== undefined && b.assignee !== cur.assignee) { upd.assignee = b.assignee || null; hist.push({ at: Date.now(), by: me.name, what: 'assignee', to: b.assignee || '' }); }
    if (b.internalNote !== undefined && b.internalNote !== cur.internalNote) { upd.internalNote = String(b.internalNote).slice(0, 2000); hist.push({ at: Date.now(), by: me.name, what: 'note' }); }
    if (b.reply !== undefined) { upd.reply = String(b.reply).slice(0, 2000); hist.push({ at: Date.now(), by: me.name, what: 'reply' }); }
    if (hist.length) { upd.history = [...(cur.history || []), ...hist]; await F.updateDoc(d('feedback', p.id), upd); }
    return { ...cur, ...upd };
  });
  on('GET', '/api/feedback/mine', async () => { if (!uid()) return []; return (await all(F.query(col('feedback'), F.where('uid', '==', uid()), F.limit(100)))).sort((a, b) => b.createdAt - a.createdAt); });
  on('GET', '/api/admin/team', async () => { const me = await adminMe(); if (me.role !== 'developer') throw err(403, 'Brak dostępu'); return all(col('adminEmails')); });
  on('PUT', '/api/admin/team/:email', async ({ p, b }) => { const me = await adminMe(); if (me.role !== 'developer') throw err(403, 'Brak dostępu'); const email = decodeURIComponent(p.email).toLowerCase().trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err(400, 'Podaj adres e-mail'); await F.setDoc(d('adminEmails', email), { role: b.role === 'developer' ? 'developer' : 'organizer', name: String(b.name || '').slice(0, 60), addedBy: me.email, addedAt: Date.now() }); return { ok: true }; });
  on('DELETE', '/api/admin/team/:email', async ({ p }) => { const me = await adminMe(); if (me.role !== 'developer') throw err(403, 'Brak dostępu'); const email = decodeURIComponent(p.email).toLowerCase(); if (email === me.email.toLowerCase()) throw err(400, 'Nie możesz usunąć siebie'); await F.deleteDoc(d('adminEmails', email)); return { ok: true }; });

  // ---------- fetch shim ----------
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return realFetch(input, init);
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    try {
      await ready;
      const u = new URL(url, location.origin);
      const method = (init.method || 'GET').toUpperCase();
      const r = R.find((x) => x.m === method && x.re.test(u.pathname));
      if (!r) return json(404, { error: 'Nie znaleziono' });
      const m = u.pathname.match(r.re);
      const p = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const b = init.body ? JSON.parse(init.body) : {};
      const out = await r.fn({ p, b, u });
      if (out?.__file) return new Response(out.__file, { headers: { 'Content-Type': 'application/gpx+xml', 'Content-Disposition': `attachment; filename="${out.name}"` } });
      return json(200, out);
    } catch (e) {
      if (!e.status) console.error(e);
      const status = e.status || (e.code === 'permission-denied' ? 403 : e.code === 'unavailable' ? 503 : 500);
      const msg = e.status ? e.message : e.code === 'permission-denied' ? 'Brak dostępu' : e.code === 'unavailable' ? 'Brak połączenia — spróbuj za chwilę' : 'Coś poszło nie tak';
      return json(status, { error: msg });
    }
  };

  // ---------- live updates (EventSource → onSnapshot) ----------
  class LiveSource {
    constructor(url) {
      this.readyState = 1; this.h = {}; this.offs = [];
      const u = new URL(url, location.href);
      this.admin = u.pathname.includes('/admin/');
      this.campId = this.admin ? u.searchParams.get('camp') : myCamp();
      ready.then(() => this.start()).catch(() => {});
    }
    fire(ev, payload) { (this.h[ev] || []).forEach((f) => f({ data: JSON.stringify(payload) })); }
    addEventListener(ev, f) { (this.h[ev] ||= []).push(f); }
    close() { this.readyState = 2; this.offs.forEach((o) => o()); clearInterval(this.demoT); }
    watch(q, fn) {
      let first = true;
      // a query reports its changed documents; a single document (the camp) just reports that it changed
      this.offs.push(F.onSnapshot(q, (snap) => { if (first) { first = false; return; } if (!snap.docChanges) { fn('modified', { id: snap.id, ...(snap.data() || {}) }); return; } snap.docChanges().forEach((ch) => fn(ch.type, { id: ch.doc.id, ...ch.doc.data() })); }, () => {}));
    }
    async start() {
      const cid = this.campId; if (!cid || this.readyState === 2) return;
      const c = await loadCamp(cid).catch(() => null);
      this.watch(col('camps', cid, 'positions'), (type, x) => {
        if (type === 'removed') return this.fire('hidden', { id: x.id });
        this.fire('position', { ...x, stale: false });
      });
      this.watch(F.query(col('camps', cid, 'notifications'), F.orderBy('createdAt', 'desc'), F.limit(5)), (type, n) => { if (type === 'added') { if (n.kind === 'photos') photoCache = null; this.fire('notification', notifOut(n)); } });
      this.watch(col('camps', cid, 'routes'), (type, r) => this.fire(type === 'modified' ? 'route' : 'plan', { id: r.id, version: r.version }));
      this.watch(col('camps', cid, 'days'), () => this.fire('plan', {}));
      this.watch(d('camps', cid), () => this.fire('camp', {}));
      this.watch(col('camps', cid, 'members'), (type, m) => {
        if (type === 'added') this.fire('joined', pub(m));
        if (type === 'removed') this.fire('left', { id: m.id });
        if (type === 'modified' && m.sharing === false) this.fire('hidden', { id: m.id });
      });
      if (this.admin) this.watch(F.query(col('camps', cid, 'alerts'), F.orderBy('createdAt', 'desc'), F.limit(10)), (type, a) => { if (type === 'added') this.fire('alert', { ...a, pid: a.uid }); });
      // demo riders move on their own
      if (c?.demo) this.demoT = setInterval(async () => { for (const x of await demoRiders(c)) if (!x.ts || Date.now() - x.ts < 600000) this.fire('position', x); }, 3000);
    }
  }
  window.EventSource = LiveSource;

  // ---------- small public API ----------
  window.CCFB = { ready, get auth() { return auth; }, get db() { return db; }, get F() { return F; }, isEmulator: useEmu };
  void trimDay;
})();
