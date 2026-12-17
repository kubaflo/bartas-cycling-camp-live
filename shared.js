// Shared helpers for the organizer panel and the participant app.
window.CC = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  async function api(path, { method, body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) { const e = new Error((data && data.error) || 'Błąd połączenia'); e.status = r.status; throw e; }
    return data;
  }

  const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
  const dateRange = (a, b) => {
    const [ya, ma, da] = a.split('-').map(Number), [yb, mb, db] = b.split('-').map(Number);
    if (ma === mb && ya === yb) return `${da}–${db} ${MONTHS[mb - 1]} ${yb}`;
    return `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]} ${yb}`;
  };
  const dayDate = (start, day) => { const d = new Date(start + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + day - 1); return d; };
  const WD = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
  const fmtDay = (start, day) => { const d = dayDate(start, day); return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const ago = (ts) => {
    if (!ts) return '—';
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'teraz';
    if (s < 3600) return `${Math.floor(s / 60)} min temu`;
    if (s < 86400) return `${Math.floor(s / 3600)} godz. temu`;
    return new Date(ts).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  };
  const time = (ts) => new Date(ts).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  function profileSvg(profile, { w = 600, h = 120, color = '#f76707', marks = [], km = 0, labels = h >= 60 } = {}) {
    if (!profile?.length) return '';
    const min = Math.min(...profile), max = Math.max(...profile), rng = Math.max(50, max - min);
    const x = (i) => (i / (profile.length - 1)) * w, y = (e) => h - 6 - ((e - min) / rng) * (h - 22);
    const line = profile.map((e, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(e).toFixed(1)}`).join('');
    const id = 'g' + Math.random().toString(36).slice(2, 8);
    const mk = marks.filter((m) => km).map((m) => { const i = Math.round((m.km / km) * (profile.length - 1)); return `<circle cx="${x(i)}" cy="${y(profile[Math.min(i, profile.length - 1)])}" r="4" fill="#fff" stroke="${color}" stroke-width="2"/>`; }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="prof"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity=".03"/></linearGradient></defs><path d="${line}L${w},${h}L0,${h}Z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke"/>${mk}${labels ? `<text x="4" y="12" class="pl">${max} m</text><text x="4" y="${h - 8}" class="pl">${min} m</text>` : ''}</svg>`;
  }

  const WP = { Coffee: ['☕', '#a0522d', 'Kawa'], Food: ['🍴', '#e67700', 'Jedzenie'], Water: ['💧', '#1c7ed6', 'Woda'], Checkpoint: ['⚑', '#2f9e44', 'Zbiórka'], Summit: ['▲', '#495057', 'Szczyt'], Danger: ['!', '#e03131', 'Uwaga'] };
  const wpInfo = (w) => { const t = Object.keys(WP).find((k) => (w.type || '').toLowerCase().includes(k.toLowerCase())) || (/(kaw|caf|coffee)/i.test(w.name) ? 'Coffee' : /(zbi|start|meet)/i.test(w.name) ? 'Checkpoint' : null); return WP[t] || ['•', '#495057', 'Punkt']; };

  function baseLayers(L) {
    const streets = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles © Esri' });
    const sat = L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Imagery © Esri' }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18 }),
    ]);
    const topo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles © Esri' });
    return { 'Mapa': streets, 'Teren': topo, 'Satelita': sat };
  }

  function riderIcon(L, p, { me = false, stale = false } = {}) {
    return L.divIcon({
      className: 'rider-ic',
      html: `<div class="rider ${stale ? 'stale' : ''} ${me ? 'me' : ''}" style="--c:${p.color}"><span>${esc(initials(p.name))}</span>${p.heading != null && p.speed > 1 ? `<i style="transform:rotate(${p.heading}deg)"></i>` : ''}</div>`,
      iconSize: [34, 34], iconAnchor: [17, 17],
    });
  }

  function toast(msg, kind = '') {
    let t = $('#cc-toast');
    if (!t) { t = document.createElement('div'); t.id = 'cc-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show ' + kind;
    clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), 3200);
  }

  function readFile(file, as = 'text') {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; as === 'url' ? r.readAsDataURL(file) : r.readAsText(file); });
  }

  // shrink a photo before upload
  async function photoDataUrl(file, max = 1600) {
    const url = await readFile(file, 'url');
    const img = new Image(); img.src = url; await img.decode();
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.85);
  }

  function urlB64ToUint8Array(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  async function subscribePush(vapidKey) {
    if (!vapidKey) throw new Error('Powiadomienia push działają w pełnej wersji z serwerem. W demo wiadomości pojawiają się w aplikacji.');
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj aplikację do ekranu początkowego.');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Powiadomienia są zablokowane w ustawieniach przeglądarki');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(vapidKey) });
    return sub.toJSON();
  }

  async function download(url, token) {
    const res = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {}, credentials: 'same-origin' });
    if (!res.ok) throw new Error('Nie udało się pobrać pliku');
    const blob = await res.blob();
    const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'trasa.gpx';
    return { blob, name };
  }
  function saveBlob({ blob, name }) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

  return { download, saveBlob, esc, $, $$, api, dateRange, fmtDay, dayDate, ago, time, initials, profileSvg, wpInfo, baseLayers, riderIcon, toast, readFile, photoDataUrl, subscribePush, MONTHS };
})();
