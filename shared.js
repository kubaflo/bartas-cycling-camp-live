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
  // what a camp lasts for people: arrival–departure when set, else the riding days
  const stayRange = (c) => dateRange(c.arriveDate || c.startDate, c.departDate || c.endDate);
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

  // Elevation profile. The SVG stretches to its box, so labels and markers are HTML on top (they would be squashed inside the SVG).
  function profileSvg(profile, { w = 600, h = 120, color = "#f76707", marks = [], km = 0, labels = h >= 60 } = {}) {
    if (!profile?.length || profile.length < 2) return "";
    const min = Math.min(...profile), max = Math.max(...profile), rng = Math.max(50, max - min);
    const top = 0.08, bot = 0.06;
    const fy = (e) => 1 - bot - ((e - min) / rng) * (1 - top - bot);
    const x = (i) => (i / (profile.length - 1)) * w, y = (e) => fy(e) * h;
    const line = profile.map((e, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(e).toFixed(1)}`).join("");
    const id = "g" + Math.random().toString(36).slice(2, 8);
    const mk = km ? marks.map((m) => { const i = Math.min(profile.length - 1, Math.round((m.km / km) * (profile.length - 1))); return `<i class="pm" style="left:${(100 * i / (profile.length - 1)).toFixed(2)}%;top:${(100 * fy(profile[i])).toFixed(2)}%;--c:${color}"></i>`; }).join("") : "";
    return `<div class="profw${labels ? " lab" : ""}">${labels ? `<span class="pl max">${max} m</span><span class="pl min">${min} m</span>` : ""}<div class="profc"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="prof" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".4"/><stop offset="1" stop-color="${color}" stop-opacity=".02"/></linearGradient></defs><path d="${line}L${w},${h}L0,${h}Z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>${mk}</div></div>`;
  }


  const ICONS = {"bell":"M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4","calendar":"M4 6h16v14H4zM4 10h16M8 3v4M16 3v4","image":"M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5a1.5 1.5 0 1 0 0-.01","map":"M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14","megaphone":"M3 10v4h3l6 4V6L6 10H3zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12","phone":"M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z","alert":"M12 3.5 2.5 20h19L12 3.5zM12 10v4.5M12 17.5v.01","trophy":"M8 21h8M12 16v5M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3","chat":"M21 12a8.5 8.5 0 0 1-12.3 7.6L3.5 21l1.4-5A8.5 8.5 0 1 1 21 12z","bike":"M2 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0zM15 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0zM5.5 17.5 8.5 10h7l3 7.5M8.5 10l4 7.5M15.5 10 14 6h-2M7 7h3","pin":"M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4z","compass":"M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5 5-2z","clock":"M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2","inbox":"M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6H3v-6L5.5 5z","sun":"M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4","flag":"M5 21V4M5 4h12l-2.5 4 2.5 4H5","cloud":"M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18z","repeat":"M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4","coffee":"M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8zM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3","food":"M7 2v20M4 2v6a3 3 0 0 0 6 0V2M17 22V2c-2.5 1-4 4-4 8h4","drop":"M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z","mountain":"M2.5 20 9.5 8l4 7 2.5-4 5.5 9h-19z","users":"M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6","mic":"M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3","stop":"M7 7h10v10H7z","pencil":"M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4","target":"M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 11.5v1","bus":"M5 4h14a1 1 0 0 1 1 1v12H4V5a1 1 0 0 1 1-1zM4 11h16M7 17v3M17 17v3M8 14h.01M16 14h.01","download":"M12 4v11M7 10l5 5 5-5M5 20h14","external":"M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5","check":"M5 12.5l4.5 4.5L19 7","x":"M6 6l12 12M18 6 6 18","skip":"M5 5l9 7-9 7V5zM19 5v14","dot":"M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z","loop":"M3 12a9 9 0 0 1 15.5-6.2M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2M3 21v-5h5","arrow":"M4 12h16M14 6l6 6-6 6","battery":"M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM22 11v2M5 11v2"};
  const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n] || ICONS.dot}"/></svg>`;
  const WP = { Coffee: ["coffee", "#a0522d", "Kawa"], Food: ["food", "#e67700", "Jedzenie"], Water: ["drop", "#1c7ed6", "Woda"], Checkpoint: ["flag", "#2f9e44", "Zbiórka"], Summit: ["mountain", "#495057", "Szczyt"], Danger: ["alert", "#e03131", "Uwaga"] };
  const KIND_ICON = { route: "map", morning: "sun", summary: "flag", sos: "alert", info: "megaphone", weather: "cloud", regroup: "repeat", coffee: "coffee", meeting: "clock", feedback: "chat", photos: "image" };
  const kindIcon = (k) => icon(KIND_ICON[k] || "megaphone");
  const wpInfo = (w) => { const t = Object.keys(WP).find((k) => (w.type || "").toLowerCase().includes(k.toLowerCase())) || (/(kaw|caf|coffee)/i.test(w.name) ? "Coffee" : /(wod|płyn|plyn|water|fuente)/i.test(w.name) ? "Water" : /(obiad|lunch|jedz|food)/i.test(w.name) ? "Food" : /(zbi|start|meet)/i.test(w.name) ? "Checkpoint" : /(szczyt|pico|summit|przełęcz)/i.test(w.name) ? "Summit" : null); const [n, c, l] = WP[t] || ["dot", "#495057", "Punkt"]; return [icon(n), c, l]; };

  function baseLayers(L) {
    const streets = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' });
    const sat = L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, detectRetina: true, attribution: 'Imagery © Esri' }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }),
    ]);
    const topo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' });
    return { 'Mapa': streets, 'Teren': topo, 'Satelita': sat };
  }

  function riderIcon(L, p, { me = false, stale = false } = {}) {
    return L.divIcon({
      className: 'rider-ic',
      html: `<div class="rider ${stale ? 'stale' : ''} ${me ? 'me' : ''} ${p.avatar ? 'photo' : ''}" style="--c:${p.color}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<span>${esc(initials(p.name))}</span>`}${p.heading != null && p.speed > 1 ? `<i style="transform:rotate(${p.heading}deg)"></i>` : ''}</div>`,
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
  // Any size of photo in, a small one out: it is saved inside the camp's record, so it must stay under ~600 KB.
  // Safari cannot encode WebP (it silently returns a huge PNG), so JPEG is used there. Quality, then size, go down until it fits.
  async function photoDataUrl(file, max = 1600, limit = 600000) {
    let img;
    try {
      img = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      const url = URL.createObjectURL(file);
      try { img = new Image(); img.src = url; await img.decode(); }
      catch { throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'Ta przeglądarka nie otwiera zdjęć HEIC z iPhone’a. Zapisz je jako JPG albo wybierz w Safari.' : 'Nie udało się otworzyć tego pliku jako zdjęcia.'); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
    const w0 = img.width, h0 = img.height;
    const c = document.createElement('canvas');
    const webp = c.toDataURL('image/webp').startsWith('data:image/webp');
    const type = webp ? 'image/webp' : 'image/jpeg';
    for (const side of [max, 1400, 1200, 1000]) {
      const s = Math.min(1, side / Math.max(w0, h0));
      c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.85, 0.75, 0.65, 0.55]) {
        const out = c.toDataURL(type, q);
        if (out.length <= limit) return out;
      }
    }
    throw new Error('Zdjęcie jest zbyt szczegółowe, żeby je zapisać. Wybierz inne albo zdjęcie z albumu.');
  }

  // profile photo: centre square, 320 px, JPEG — about 20–40 KB, stored on the participant's record
  async function avatarDataUrl(file, side = 320) {
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch {
      const url = URL.createObjectURL(file);
      try { img = new Image(); img.src = url; await img.decode(); }
      catch { throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'Ta przeglądarka nie otwiera zdjęć HEIC. Wybierz zdjęcie JPG.' : 'Nie udało się otworzyć tego pliku jako zdjęcia.'); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
    const m = Math.min(img.width, img.height), c = document.createElement('canvas');
    c.width = c.height = side;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, side, side);
    g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, side, side);
    for (const q of [0.82, 0.7, 0.6]) { const out = c.toDataURL('image/jpeg', q); if (out.length <= 60000) return out; }
    throw new Error('Nie udało się zmniejszyć zdjęcia. Wybierz inne.');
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

  return { download, saveBlob, esc, $, $$, api, stayRange, dateRange, fmtDay, dayDate, ago, time, initials, profileSvg, wpInfo, icon, kindIcon, baseLayers, riderIcon, toast, readFile, photoDataUrl, avatarDataUrl, subscribePush, MONTHS };
})();
