/* Demo mode for static hosting (GitHub Pages).
   Replaces the Node server with an in-browser copy of the same API, stored in localStorage.
   Demo riders move along today's routes; the organizer panel and the app talk across tabs. */
(() => {
  const BASE = new URL('..', document.currentScript.src).href; // site root
  const IMG = (n) => `../img/${n}.webp`;
  const KEY = 'ccDemoDB.v1';
  const DEMO_CODE = 'BARTAS26';
  const DEMO_COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d', '#d6336c', '#364fc7', '#087f5b', '#862e9c'];
  const RULES = { routeChange: true, morning: true, stale: true, offRoute: true, finish: true, weather: false, battery: true };
  const { parseGpx, parseName, haversine, trackDiff } = window.__gpx.exports;
  const bc = new BroadcastChannel('cc-demo');

  // ---------- database ----------
  let db;
  const iso = (d) => d.toISOString().slice(0, 10);
  const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  function load() {
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
    if (db && db.day === iso(new Date())) return;
    if (db) { // keep the camp "live": day 4 is always today
      const gc = db.camps.find((c) => c.demoLive);
      if (gc) { gc.start_date = shift(-3); gc.end_date = shift(2); }
      db.day = iso(new Date()); save(); return;
    }
    db = null;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn('demo storage full', e); } }
  async function init() {
    load();
    if (db) return;
    const seed = await (await realFetch(BASE + 'demo/data.json')).json();
    const t = Date.now();
    db = { day: iso(new Date()), seq: 100, camps: [], days: [], routes: [], participants: [], notifications: [], reads: [], positions: {}, points: {} };
    for (const c of seed.camps) {
      const live = c.name.startsWith('Gran Canaria · grudzień');
      db.camps.push({ ...c, cover: c.cover.replace('/img/', '../img/'), access_code: live ? DEMO_CODE : c.access_code, demoLive: live, start_date: live ? shift(-3) : c.start_date, end_date: live ? shift(2) : c.end_date, name: live ? 'Gran Canaria · grudzień' : c.name, emergency_phone: live ? '+48 600 000 000' : '' });
    }
    db.days = seed.days.map((d) => ({ ...d, cover: d.cover && d.cover.replace('/img/', '../img/') }));
    db.routes = seed.routes.map((r) => ({ ...r, versions: [{ version: 1, km: r.km, gain: r.gain, note: 'Pierwsza wersja', created_at: t }] }));
    const gc = db.camps.find((c) => c.demoLive);
    const riders = [['Bartek', 'staff', '', 26], ['Ania', 'rider', 'Szybka', 29], ['Tomek', 'rider', 'Szybka', 27], ['Kasia', 'rider', 'Turystyczna', 22], ['Piotr', 'rider', 'Turystyczna', 21], ['Marta', 'rider', 'Szybka', 28], ['Jacek', 'rider', 'Turystyczna', 23], ['Ola', 'rider', 'Turystyczna', 22]];
    riders.forEach(([name, role, group, v], i) => db.participants.push({ id: i + 1, camp_id: gc.id, name, token: 'demo-' + name.toLowerCase(), group_name: group, color: DEMO_COLORS[i], role, phone: '', sharing: 1, joined_at: t, removed: 0, sim: { v, off: 4 + i * 3.2, route: i % 2, silent: name === 'Piotr', battery: 0.92 - i * 0.07 } }));
    db.seq = 1000;
    const r41 = db.routes.find((r) => r.camp_id === gc.id && r.day === 4 && r.variant === 1);
    db.notifications.push(
      { id: ++db.seq, camp_id: gc.id, kind: 'morning', title: `Dzień 4: Wioski Tirajany`, body: `Zbiórka 08:30 · Hotel, Playa del Inglés — przed recepcją. Warianty: ${db.routes.filter((r) => r.camp_id === gc.id && r.day === 4).map((r) => `${r.km} km / ${r.gain} m`).join(', ')}. Włącz udostępnianie lokalizacji przed startem.`, route_id: null, target: 'all', sender: 'auto', urgent: 0, created_at: todayAt('07:30') },
      { id: ++db.seq, camp_id: gc.id, kind: 'info', title: 'Witamy na Gran Canarii!', body: 'Kolacja o 19:30 w hotelu. Jutro rano sprawdźcie ciśnienie w oponach — przed nami Tirajana.', route_id: null, target: 'all', sender: 'organizer', urgent: 0, created_at: t - 26 * 3600e3 },
    );
    void r41;
    save();
  }
  const todayAt = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
  const nid = () => ++db.seq;

  // ---------- helpers (same as the server) ----------
  const localDate = (tz, t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const campDay = (c) => { const d = dayDiff(c.start_date, localDate(c.tz)) + 1; const len = dayDiff(c.start_date, c.end_date) + 1; return { day: d, length: len, during: d >= 1 && d <= len }; };
  const campPublic = (c) => ({ id: c.id, name: c.name, region: c.region, place: c.place, startDate: c.start_date, endDate: c.end_date, cover: c.cover, description: c.description, meetingPoint: c.meeting_point, meetingTime: c.meeting_time, emergencyPhone: c.emergency_phone, tz: c.tz, archived: !!c.archived, today: campDay(c) });
  const campAdmin = (c) => ({ ...campPublic(c), accessCode: c.access_code, rules: { ...RULES, ...(c.rules || {}) } });
  const routeSummary = (r) => ({ id: r.id, day: r.day, variant: r.variant, title: r.title, km: r.km, gain: r.gain, maxEle: r.max_ele, loop: !!r.loop, version: r.version, group: r.group_name || '', updatedAt: r.updated_at, stravaRoute: r.strava_route, profile: r.profile, wpts: r.wpts, bounds: r.bounds });
  const routeFull = (r) => ({ ...routeSummary(r), track: r.track });
  const daysOf = (cid) => db.days.filter((d) => d.camp_id === cid).sort((a, b) => a.day - b.day).map((d) => ({ day: d.day, title: d.title, cover: d.cover, note: d.note, rest: !!d.rest }));
  const pub = (p) => ({ id: p.id, name: p.name, color: p.color, group: p.group_name, role: p.role, strava: null });
  const camp = (id) => { const c = db.camps.find((x) => x.id === +id); if (!c) throw err(404, 'Nie ma takiego obozu'); return c; };
  const route = (id) => { const r = db.routes.find((x) => x.id === +id); if (!r) throw err(404, 'Nie ma takiej trasy'); return r; };
  const people = (cid) => db.participants.filter((p) => p.camp_id === cid && !p.removed);
  const isFor = (n, p) => !n.target || n.target === 'all' || (n.target.startsWith('group:') && p.group_name === n.target.slice(6)) || (n.target.startsWith('p:') && n.target.slice(2).split(',').map(Number).includes(p.id)) || (n.target === 'staff' && p.role === 'staff');
  function err(status, msg) { const e = new Error(msg); e.status = status; return e; }
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

  // ---------- simulated riders ----------
  function along(track, km) {
    for (let i = 1; i < track.length; i++) if (track[i][3] >= km) { const a = track[i - 1], b = track[i], f = (km - a[3]) / (b[3] - a[3] || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI]; }
    const l = track[track.length - 1]; return [l[0], l[1], 0];
  }
  function simState(p, t = Date.now()) {
    const c = camp(p.camp_id), cd = campDay(c);
    if (!cd.during) return null;
    const rs = db.routes.filter((r) => r.camp_id === c.id && r.day === cd.day).sort((a, b) => a.variant - b.variant);
    if (!rs.length) return null;
    const r = rs[p.sim.route % rs.length];
    const tt = p.sim.silent ? t - 14 * 60000 : t;
    // riders circle today's route all day, so the demo is "mid-ride" whenever you open it
    const km = (p.sim.off + (tt / 3600e3) * p.sim.v) % r.km;
    const hours = Math.max(0, (tt - todayAt('08:40')) / 3600e3);
    const ridden = Math.min(km + 5, hours * p.sim.v || km);
    const [lat, lon, heading] = along(r.track, km);
    const battery = Math.max(0.12, +(p.sim.battery - Math.min(hours, 10) * 0.04).toFixed(2));
    return { lat, lon, acc: 8, speed: (p.sim.v / 3.6) * (0.85 + 0.3 * Math.abs(Math.sin(tt / 40000 + p.id))), heading: (heading + 360) % 360, battery, ts: p.sim.silent ? tt : t - (p.id * 1700) % 5000, todayKm: ridden };
  }
  function posOf(p) {
    if (p.sim) { const s = simState(p); return s && { ...s }; }
    return db.positions[p.id] || null;
  }
  function kmOf(p) {
    if (p.sim) {
      const c = camp(p.camp_id), cd = campDay(c);
      let total = 0, days = 0;
      for (let d = 1; d < Math.min(cd.day, cd.length + 1); d++) { const rs = db.routes.filter((r) => r.camp_id === c.id && r.day === d); if (rs.length) { total += rs[p.sim.route % rs.length].km * (0.97 + (p.id % 3) * 0.01); days++; } }
      const today = simState(p)?.todayKm || 0;
      return { km: total + today, days: days + (today > 0 ? 1 : 0), today };
    }
    const pts = db.points[p.id] || [];
    const m = pts.reduce((a, x) => a + (x[3] || 0), 0);
    const dTo = todayAt('00:00');
    const today = pts.filter((x) => x[2] >= dTo).reduce((a, x) => a + (x[3] || 0), 0);
    return { km: m / 1000, today: today / 1000, days: new Set(pts.filter((x) => x[3] > 0).map((x) => new Date(x[2]).toDateString())).size };
  }
  function live(cid, all) {
    return people(cid).map((p) => {
      const s = posOf(p);
      return { id: p.id, name: p.name, color: p.color, group: p.group_name, role: p.role, sharing: !!p.sharing, phone: all ? p.phone : undefined, ...(s || {}), stale: s ? (Date.now() - s.ts) / 60000 > 10 : null };
    }).filter((x) => all || (x.sharing && x.ts));
  }

  // ---------- events across tabs ----------
  const listeners = new Set();
  function emit(campId, event, data, who = 'all') { const m = { campId, event, data, who }; bc.postMessage(m); deliver(m); }
  bc.onmessage = (e) => { if (e.data?.reset) { location.reload(); return; } load(); deliver(e.data); };
  function deliver(m) { for (const l of listeners) l(m); }

  class DemoEventSource {
    constructor(url) {
      this.readyState = 1; this.h = {};
      const u = new URL(url, location.href);
      this.admin = u.pathname.includes('/admin/');
      this.campId = +u.searchParams.get('camp') || null;
      ready.then(() => {
        if (!this.admin) { const p = db.participants.find((x) => x.token === u.searchParams.get('token')); this.pid = p?.id; this.campId = p?.camp_id; }
        this.l = (m) => {
          if (m.campId !== this.campId) return;
          if (m.who === 'admin' && !this.admin) return;
          if (Array.isArray(m.who) && !this.admin && !m.who.includes(this.pid)) return;
          this.fire(m.event, m.data);
        };
        listeners.add(this.l);
        this.timer = setInterval(() => { for (const p of people(this.campId)) if (p.sim && p.sharing) { const s = simState(p); if (s && !p.sim.silent) this.fire('position', { id: p.id, name: p.name, color: p.color, group: p.group_name, role: p.role, ...s, stale: false }); } }, 3000);
        if (this.admin) this.alertT = setTimeout(() => { const pi = people(this.campId).find((p) => p.sim?.silent); const s = pi && simState(pi); if (s) this.fire('alert', { kind: 'stale', title: `Brak pozycji: ${pi.name}`, body: `Ostatnia pozycja 14 min temu, bateria ${Math.round(s.battery * 100)}%.`, pid: pi.id, lat: s.lat, lon: s.lon }); }, 4000);
      });
    }
    fire(ev, data) { (this.h[ev] || []).forEach((f) => f({ data: JSON.stringify(data) })); }
    addEventListener(ev, f) { (this.h[ev] ||= []).push(f); }
    close() { this.readyState = 2; listeners.delete(this.l); clearInterval(this.timer); clearTimeout(this.alertT); }
  }
  window.EventSource = DemoEventSource;

  // ---------- notify ----------
  function notify(cid, { kind = 'info', title, body = '', routeId = null, target = 'all', sender = 'organizer', urgent = 0 }) {
    const n = { id: nid(), camp_id: cid, kind, title, body, route_id: routeId, target, sender, urgent: urgent ? 1 : 0, created_at: Date.now() };
    db.notifications.push(n); save();
    const ids = people(cid).filter((p) => isFor(n, p)).map((p) => p.id);
    emit(cid, 'notification', n, ids);
    return n;
  }

  function gpxOf(r) {
    const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Bartas Cycling Camp Live" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${e(r.title)}</name></metadata>\n` +
      r.wpts.map((w) => `<wpt lat="${w.lat}" lon="${w.lon}"><name>${e(w.name)}</name><type>${e(w.type)}</type></wpt>`).join('\n') +
      `\n<trk><name>${e(r.title)}</name><type>cycling</type><trkseg>\n${r.track.map((p) => `<trkpt lat="${p[0]}" lon="${p[1]}">${p[2] != null ? `<ele>${p[2]}</ele>` : ''}</trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
  }

  // ---------- API ----------
  const R = [];
  const on = (m, pat, fn, auth) => { const keys = []; R.push({ m, re: new RegExp('^' + pat.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$'), keys, fn, auth }); };
  const ADMIN = { id: 1, email: 'bartek@cyclingcamp.pl', name: 'Bartek' };

  on('GET', '/api/admin/me', () => ({ ...ADMIN, vapidKey: '', strava: false, demo: true }));
  on('POST', '/api/admin/login', () => ADMIN);
  on('POST', '/api/admin/logout', () => ({ ok: true }));
  on('POST', '/api/admin/password', () => ({ ok: true }));
  on('POST', '/api/admin/push', () => { throw err(400, 'W wersji demo powiadomienia push są wyłączone'); });
  on('GET', '/api/admin/camps', () => ({ regions: ['Wyspy Kanaryjskie', 'Hiszpania', 'Europa', 'Polska'], camps: [...db.camps].sort((a, b) => a.start_date.localeCompare(b.start_date)).map((c) => ({ ...campAdmin(c), participants: people(c.id).length, routes: db.routes.filter((r) => r.camp_id === c.id).length })) }));
  function campFields(b, c = {}) {
    const f = { name: String(b.name ?? c.name ?? '').trim(), region: b.region ?? c.region ?? 'Wyspy Kanaryjskie', place: b.place ?? c.place ?? '', start_date: b.startDate ?? c.start_date, end_date: b.endDate ?? c.end_date, cover: b.cover ?? c.cover ?? IMG('roque'), description: b.description ?? c.description ?? '', meeting_point: b.meetingPoint ?? c.meeting_point ?? '', meeting_time: b.meetingTime ?? c.meeting_time ?? '08:30', emergency_phone: b.emergencyPhone ?? c.emergency_phone ?? '', tz: b.tz ?? c.tz ?? 'Europe/Warsaw', archived: b.archived == null ? c.archived || 0 : b.archived ? 1 : 0 };
    if (!f.name) throw err(400, 'Podaj nazwę obozu');
    if (!f.start_date || !f.end_date) throw err(400, 'Podaj daty obozu');
    if (f.end_date < f.start_date) throw err(400, 'Koniec obozu jest przed początkiem');
    return f;
  }
  on('POST', '/api/admin/camps', ({ b }) => { const c = { id: nid(), ...campFields(b), access_code: newCode(), rules: {}, created_at: Date.now() }; db.camps.push(c); save(); return campAdmin(c); });
  on('GET', '/api/admin/camps/:id', ({ p }) => { const c = camp(p.id); return { camp: campAdmin(c), days: daysOf(c.id), routes: db.routes.filter((r) => r.camp_id === c.id).sort((a, b) => a.day - b.day || a.variant - b.variant).map(routeSummary) }; });
  on('PATCH', '/api/admin/camps/:id', ({ p, b }) => { const c = camp(p.id); Object.assign(c, campFields(b, c)); save(); emit(c.id, 'camp', campPublic(c)); return campAdmin(c); });
  on('DELETE', '/api/admin/camps/:id', ({ p }) => { const c = camp(p.id); db.camps = db.camps.filter((x) => x !== c); db.routes = db.routes.filter((r) => r.camp_id !== c.id); save(); return { ok: true }; });
  on('POST', '/api/admin/camps/:id/code', ({ p }) => { const c = camp(p.id); c.access_code = newCode(); save(); return campAdmin(c); });
  on('PUT', '/api/admin/camps/:id/rules', ({ p, b }) => { const c = camp(p.id); c.rules = { ...RULES, ...(c.rules || {}), ...b }; save(); return c.rules; });
  on('PUT', '/api/admin/camps/:id/days/:day', ({ p, b }) => {
    const c = camp(p.id), day = +p.day;
    let d = db.days.find((x) => x.camp_id === c.id && x.day === day);
    if (!d) db.days.push((d = { camp_id: c.id, day }));
    Object.assign(d, { title: String(b.title || ''), cover: b.cover || null, note: String(b.note || ''), rest: b.rest ? 1 : 0 });
    save(); emit(c.id, 'plan', { day }); return daysOf(c.id);
  });
  on('POST', '/api/admin/upload', ({ b }) => { if (!/^data:image\//.test(b.dataUrl || '')) throw err(400, 'Wybierz zdjęcie'); return { url: b.dataUrl }; });

  function preview(c, b) {
    const g = parseGpx(String(b.gpx || ''));
    const n = parseName(b.filename || g.name);
    const day = +(b.day || n.day) || null;
    let variant = +(b.variant || n.variant) || null;
    if (day && !variant) variant = Math.max(0, ...db.routes.filter((r) => r.camp_id === c.id && r.day === day).map((r) => r.variant)) + 1;
    const existing = day && variant ? db.routes.find((r) => r.camp_id === c.id && r.day === day && r.variant === variant) : null;
    let diff = null;
    if (existing) { const td = trackDiff(existing.track, g.track); diff = { km: +(g.km - existing.km).toFixed(1), gain: g.gain - existing.gain, changedShare: +td.changedShare.toFixed(2), firstChangeKm: td.firstChangeKm, same: td.changedShare < 0.01 && Math.abs(g.km - existing.km) < 0.2 }; }
    return { g, day, variant, title: b.title || n.title || g.name || 'Trasa', existing, diff };
  }
  on('POST', '/api/admin/camps/:id/gpx/preview', ({ p, b }) => { const r = preview(camp(p.id), b); return { day: r.day, variant: r.variant, title: r.title, km: r.g.km, gain: r.g.gain, maxEle: r.g.maxEle, wpts: r.g.wpts.length, track: r.g.track, profile: r.g.profile, existing: r.existing ? routeFull(r.existing) : null, diff: r.diff }; });
  on('POST', '/api/admin/camps/:id/routes', ({ p, b }) => {
    const c = camp(p.id), r = preview(c, b), g = r.g, t = Date.now();
    if (!r.day) throw err(400, 'Nie rozpoznano dnia — podaj numer dnia');
    const fields = { title: r.title, km: g.km, gain: g.gain, max_ele: g.maxEle, loop: g.loop ? 1 : 0, track: g.track, profile: g.profile, wpts: g.wpts, bounds: g.bounds, updated_at: t };
    if (!r.existing) {
      const nr = { id: nid(), camp_id: c.id, day: r.day, variant: r.variant, ...fields, strava_route: g.stravaRoute, version: 1, group_name: String(b.group || ''), versions: [{ version: 1, km: g.km, gain: g.gain, note: 'Pierwsza wersja', created_at: t }] };
      db.routes.push(nr);
      if (!db.days.find((d) => d.camp_id === c.id && d.day === r.day)) db.days.push({ camp_id: c.id, day: r.day, title: r.title });
      save(); emit(c.id, 'plan', { day: r.day });
      return { created: true, route: routeSummary(nr) };
    }
    const ex = r.existing, note = String(b.message || '').trim();
    Object.assign(ex, fields, { version: ex.version + 1 });
    ex.versions.push({ version: ex.version, km: g.km, gain: g.gain, note, created_at: t });
    save(); emit(c.id, 'route', { id: ex.id, version: ex.version });
    let notification = null;
    if (b.notify !== false) {
      const d = r.diff;
      const delta = [d.km ? `${d.km > 0 ? '+' : ''}${d.km} km` : null, d.gain ? `${d.gain > 0 ? '+' : ''}${d.gain} m przewyższenia` : null].filter(Boolean).join(', ');
      notification = notify(c.id, { kind: 'route', routeId: ex.id, target: b.target || 'all', title: `Zmiana trasy: dzień ${r.day}, wariant ${r.variant}`, body: [note, `Nowa wersja ${ex.version}: ${g.km} km, ${g.gain} m${delta ? ` (${delta})` : ''}.`].filter(Boolean).join(' '), urgent: campDay(c).day === r.day });
    }
    return { created: false, version: ex.version, notification, route: routeSummary(ex) };
  });
  on('GET', '/api/admin/routes/:id', ({ p }) => { const r = route(p.id); return { ...routeFull(r), versions: [...r.versions].reverse() }; });
  on('PATCH', '/api/admin/routes/:id', ({ p, b }) => { const r = route(p.id); Object.assign(r, { title: String(b.title ?? r.title), day: +(b.day ?? r.day), variant: +(b.variant ?? r.variant), group_name: String(b.group ?? r.group_name ?? '') }); save(); emit(r.camp_id, 'plan', {}); return routeSummary(r); });
  on('DELETE', '/api/admin/routes/:id', ({ p }) => { const r = route(p.id); db.routes = db.routes.filter((x) => x !== r); save(); emit(r.camp_id, 'plan', {}); return { ok: true }; });

  on('GET', '/api/admin/camps/:id/participants', ({ p }) => {
    const c = camp(p.id), pos = Object.fromEntries(live(c.id, true).map((x) => [x.id, x]));
    return people(c.id).sort((a, b) => (b.role === 'staff') - (a.role === 'staff') || a.name.localeCompare(b.name)).map((x) => ({ ...pub(x), phone: x.phone, sharing: !!x.sharing, joinedAt: x.joined_at, lastSeen: pos[x.id]?.ts, km: Math.round(kmOf(x).km * 10) / 10, position: pos[x.id]?.ts ? pos[x.id] : null, push: false }));
  });
  on('POST', '/api/admin/camps/:id/participants', ({ p, b }) => { const c = camp(p.id); return pub(addP(c, b.name, b)); });
  on('PATCH', '/api/admin/participants/:id', ({ p, b }) => { const x = db.participants.find((y) => y.id === +p.id); if (!x) throw err(404, 'Brak'); if (b.name != null) x.name = String(b.name).trim() || x.name; if (b.group != null) x.group_name = String(b.group); if (b.role) x.role = b.role === 'staff' ? 'staff' : 'rider'; if (b.phone != null) x.phone = String(b.phone); save(); return pub(x); });
  on('DELETE', '/api/admin/participants/:id', ({ p }) => { const x = db.participants.find((y) => y.id === +p.id); x.removed = 1; x.token = 'removed-' + x.id; save(); emit(x.camp_id, 'left', { id: x.id }); return { ok: true }; });
  on('GET', '/api/admin/camps/:id/live', ({ p }) => { const c = camp(p.id), cd = campDay(c); return { camp: campAdmin(c), day: cd, positions: live(c.id, true), routes: cd.during ? db.routes.filter((r) => r.camp_id === c.id && r.day === cd.day).map((r) => ({ id: r.id, title: r.title, track: r.track })) : [] }; });
  on('GET', '/api/admin/participants/:id/trail', ({ p }) => {
    const x = db.participants.find((y) => y.id === +p.id);
    if (!x?.sim) return (db.points[x?.id] || []).map((q) => [q[0], q[1], q[2]]);
    const out = []; const now = Date.now();
    for (let t = now - 3 * 3600e3; t <= now; t += 120000) { const s = simState(x, t); if (s) out.push([s.lat, s.lon, t]); }
    return out;
  });
  on('GET', '/api/admin/camps/:id/notifications', ({ p }) => { const c = camp(p.id); const ps = people(c.id); return db.notifications.filter((n) => n.camp_id === c.id).sort((a, b) => b.created_at - a.created_at).map((n) => ({ ...n, reads: db.reads.filter((r) => r.n === n.id).length + Math.round(ps.filter((x) => x.sim && isFor(n, x)).length * Math.min(1, (Date.now() - n.created_at) / 600000)), recipients: ps.filter((x) => isFor(n, x)).length })); });
  on('POST', '/api/admin/camps/:id/notifications', ({ p, b }) => { const c = camp(p.id); if (!String(b.title || '').trim()) throw err(400, 'Wpisz tytuł wiadomości'); return notify(c.id, { kind: b.kind || 'info', title: String(b.title).trim(), body: String(b.body || '').trim(), target: b.target || 'all', urgent: b.urgent }); });

  function addP(c, name, o = {}) {
    name = String(name || '').trim().slice(0, 40);
    if (name.length < 2) throw err(400, 'Podaj imię (co najmniej 2 znaki)');
    const p = { id: nid(), camp_id: c.id, name, token: 'tok-' + crypto.randomUUID(), group_name: String(o.group || ''), color: DEMO_COLORS[db.participants.filter((x) => x.camp_id === c.id).length % DEMO_COLORS.length], role: o.role === 'staff' ? 'staff' : 'rider', phone: String(o.phone || ''), sharing: 1, joined_at: Date.now(), removed: 0 };
    db.participants.push(p); save(); emit(c.id, 'joined', pub(p), 'admin');
    return p;
  }
  on('POST', '/api/join', ({ b }) => {
    const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const c = db.camps.find((x) => x.access_code === code && !x.archived);
    if (!c) throw err(404, `Nieprawidłowy kod obozu (w wersji demo: ${DEMO_CODE})`);
    if (!b.name) return { camp: campPublic(c) };
    const p = addP(c, b.name);
    return { token: p.token, me: pub(p), camp: campPublic(c) };
  });
  on('GET', '/api/me', ({ me }) => {
    const c = camp(me.camp_id);
    const unread = db.notifications.filter((n) => n.camp_id === c.id && isFor(n, me) && n.created_at > me.joined_at - 7 * 864e5 && !db.reads.some((r) => r.n === n.id && r.p === me.id)).length;
    return { me: { ...pub(me), sharing: !!me.sharing, phone: me.phone, stravaConnected: false }, camp: campPublic(c), days: daysOf(c.id), routes: db.routes.filter((r) => r.camp_id === c.id).sort((a, b) => a.day - b.day || a.variant - b.variant).map(routeSummary), unread, vapidKey: '', strava: false };
  }, 'p');
  on('PATCH', '/api/me', ({ me, b }) => { if (b.name != null) me.name = String(b.name).trim() || me.name; if (b.sharing != null) me.sharing = b.sharing ? 1 : 0; save(); if (!me.sharing) emit(me.camp_id, 'hidden', { id: me.id }); return { ok: true, sharing: !!me.sharing, name: me.name }; }, 'p');
  on('DELETE', '/api/me', ({ me }) => { me.removed = 1; me.token = 'left-' + me.id; save(); emit(me.camp_id, 'left', { id: me.id }); return { ok: true }; }, 'p');
  on('GET', '/api/routes/:id', ({ p, me }) => { const r = route(p.id); if (r.camp_id !== me.camp_id) throw err(404, 'Nie ma takiej trasy'); return routeFull(r); }, 'p');
  on('GET', '/api/routes/:id/gpx', ({ p }) => { const r = route(p.id); return { __file: gpxOf(r), name: `Dzien-${r.day}-wariant-${r.variant}-${r.title}`.normalize('NFKD').replace(/[^\w.-]+/g, '-') + '.gpx' }; });
  on('POST', '/api/me/position', ({ me, b }) => {
    const pts = (Array.isArray(b.points) ? b.points : [b]).filter((x) => Number.isFinite(+x.lat) && Number.isFinite(+x.lon));
    if (!pts.length) throw err(400, 'Brak poprawnych pozycji');
    const arr = (db.points[me.id] ||= []);
    let last = db.positions[me.id];
    for (const x of pts.sort((a, c) => a.ts - c.ts)) {
      let seg = 0;
      if (last && x.ts > last.ts) { const d = haversine([last.lat, last.lon], [x.lat, x.lon]); if (d > 8 && d / ((x.ts - last.ts) / 1000) < 30) seg = d; }
      arr.push([+x.lat.toFixed(5), +x.lon.toFixed(5), x.ts, Math.round(seg)]);
      last = { lat: +x.lat, lon: +x.lon, acc: x.acc, speed: x.speed, heading: x.heading, battery: x.battery, ts: Math.min(Date.now(), x.ts || Date.now()) };
    }
    if (arr.length > 3000) arr.splice(0, arr.length - 3000);
    db.positions[me.id] = last; save();
    if (me.sharing) emit(me.camp_id, 'position', { id: me.id, name: me.name, color: me.color, group: me.group_name, role: me.role, ...last, stale: false });
    return { ok: true, ts: last.ts };
  }, 'p');
  on('GET', '/api/live', ({ me }) => { const c = camp(me.camp_id), cd = campDay(c); return { day: cd, positions: live(c.id), routes: cd.during ? db.routes.filter((r) => r.camp_id === c.id && r.day === cd.day).map((r) => ({ id: r.id, title: r.title })) : [] }; }, 'p');
  on('GET', '/api/notifications', ({ me }) => db.notifications.filter((n) => n.camp_id === me.camp_id && isFor(n, me)).sort((a, b) => b.created_at - a.created_at).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, routeId: n.route_id, urgent: !!n.urgent, sender: n.sender, createdAt: n.created_at, read: db.reads.some((r) => r.n === n.id && r.p === me.id) })), 'p');
  on('POST', '/api/notifications/read', ({ me, b }) => { for (const id of b.ids || []) if (!db.reads.some((r) => r.n === id && r.p === me.id)) db.reads.push({ n: id, p: me.id }); save(); emit(me.camp_id, 'read', { ids: b.ids }, 'admin'); return { ok: true }; }, 'p');
  on('POST', '/api/sos', ({ me, b }) => {
    const pos = b.lat != null ? b : db.positions[me.id];
    const where = pos?.lat != null ? `https://maps.google.com/?q=${(+pos.lat).toFixed(5)},${(+pos.lon).toFixed(5)}` : 'pozycja nieznana';
    const msg = String(b.message || '').slice(0, 300);
    emit(me.camp_id, 'alert', { kind: 'sos', title: `SOS: ${me.name}`, body: `${msg ? msg + ' · ' : ''}${where}`, pid: me.id, lat: pos?.lat, lon: pos?.lon, urgent: true }, 'admin');
    notify(me.camp_id, { kind: 'sos', title: `SOS: ${me.name}`, body: `${msg ? msg + ' · ' : ''}${where}`, target: 'staff', sender: me.name, urgent: 1 });
    return { ok: true };
  }, 'p');
  on('POST', '/api/push', () => { throw err(400, 'W wersji demo powiadomienia push są wyłączone — wiadomości pojawiają się w aplikacji'); }, 'p');
  on('GET', '/api/group', ({ me }) => {
    const ps = people(me.camp_id).map((x) => { const k = kmOf(x); return { ...pub(x), me: x.id === me.id, km: Math.round(k.km * 10) / 10, days: k.days, todayKm: Math.round(k.today * 10) / 10 }; }).sort((a, b) => b.km - a.km);
    return { people: ps, totalKm: Math.round(ps.reduce((a, x) => a + x.km, 0)), strava: null };
  }, 'p');
  on('POST', '/api/strava/sync', () => { throw err(501, 'Strava działa w pełnej wersji z serwerem'); }, 'p');

  // ---------- fetch shim ----------
  const realFetch = window.fetch.bind(window);
  const ready = init();
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return realFetch(input, init);
    await ready; load();
    const u = new URL(url, location.origin);
    const method = (init.method || 'GET').toUpperCase();
    const r = R.find((x) => x.m === method && x.re.test(u.pathname));
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (!r) return json(404, { error: 'Nie znaleziono' });
    try {
      const m = u.pathname.match(r.re);
      const p = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const auth = (init.headers?.Authorization || '').replace('Bearer ', '') || u.searchParams.get('token');
      const me = db.participants.find((x) => x.token === auth && !x.removed);
      if (r.auth === 'p' && !me) return json(401, { error: 'Dołącz do obozu kodem' });
      const b = init.body ? JSON.parse(init.body) : {};
      await new Promise((res) => setTimeout(res, 60)); // feel like a network
      const out = r.fn({ p, b, me, u });
      if (out?.__file) return new Response(out.__file, { headers: { 'Content-Type': 'application/gpx+xml', 'Content-Disposition': `attachment; filename="${out.name}"` } });
      return json(200, out);
    } catch (e) { if (!e.status) console.error(e); return json(e.status || 500, { error: e.message }); }
  };

  // ---------- demo badge ----------
  addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('a');
    b.href = BASE; b.textContent = 'DEMO';
    b.title = 'Wersja demonstracyjna — dane zapisują się tylko w tej przeglądarce';
    b.style.cssText = 'position:fixed;z-index:99999;top:calc(env(safe-area-inset-top) + 4px);right:8px;background:#FF5A1F;color:#fff;font:700 10px/1 -apple-system,system-ui,sans-serif;letter-spacing:.1em;padding:4px 8px;border-radius:99px;text-decoration:none;opacity:.9';
    document.body.appendChild(b);
    const hint = document.querySelector('#join p');
    if (hint) hint.innerHTML = `Wpisz 8-znakowy kod od organizatora. <b>Kod demo: ${DEMO_CODE}</b>`;
  });
  window.CC_DEMO = { reset() { localStorage.removeItem(KEY); bc.postMessage({ reset: true }); location.reload(); } };
})();
