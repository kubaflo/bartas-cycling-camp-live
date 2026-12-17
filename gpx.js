// generated from lib/gpx.js by tools/sync-shared.js
window.__gpx = { exports: {} };
(function (module) {
// GPX parsing without external dependencies.
// Returns a simplified track, statistics, waypoints and an elevation profile.

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&')
    .trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
}

function attr(s, name) {
  const m = s.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`));
  return m ? m[1] : null;
}

function points(xml, el) {
  const out = [];
  const re = new RegExp(`<${el}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${el}>)`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const lat = parseFloat(attr(m[1], 'lat'));
    const lon = parseFloat(attr(m[1], 'lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const inner = m[2] || '';
    const eleM = inner.match(/<ele>([^<]+)<\/ele>/);
    const ele = eleM ? parseFloat(eleM[1]) : null;
    out.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, inner });
  }
  return out;
}

// Douglas-Peucker on a flat projection, keeps shape while dropping points.
function simplify(pts, tolMeters) {
  if (pts.length < 3) return pts.map((_, i) => i);
  const lat0 = rad(pts[0][0]);
  const xy = pts.map((p) => [rad(p[1]) * Math.cos(lat0) * R, rad(p[0]) * R]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2));
      const px = ax + t * dx - xy[i][0], py = ay + t * dy - xy[i][1];
      const d = px * px + py * py;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx > 0 && maxD > tolMeters * tolMeters) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

// Parses "GC 12.2026 D.2 v.4- Artenara - Tejeda" → { day: 2, variant: 4, title: 'Artenara - Tejeda' }
function parseName(name) {
  const s = String(name || '').replace(/\.gpx$/i, '');
  const m = s.match(/D\.?\s*(\d+)\s*v\.?\s*(\d+)\s*[-–—:]*\s*(.*)$/i);
  if (m) return { day: +m[1], variant: +m[2], title: m[3].trim() || s };
  const d = s.match(/(?:dzie[nń]|day|D)\s*\.?\s*(\d+)/i);
  return { day: d ? +d[1] : null, variant: null, title: s.trim() };
}

function parseGpx(xml) {
  if (typeof xml !== 'string' || !/<gpx[\s>]/i.test(xml)) throw new Error('To nie jest plik GPX');
  let raw = points(xml, 'trkpt');
  if (raw.length < 2) raw = points(xml, 'rtept');
  if (raw.length < 2) throw new Error('Plik GPX nie zawiera trasy');

  const meta = xml.match(/<metadata>([\s\S]*?)<\/metadata>/);
  const trk = xml.match(/<trk>([\s\S]*?)<\/trk>/);
  const name = (meta && tag(meta[1], 'name')) || (trk && tag(trk[1], 'name')) || '';
  const linkM = xml.match(/<link\s+href=["'](https?:\/\/[^"']*strava\.com\/routes\/[^"']+)["']/);

  // distance, cumulative km, smoothed climbing
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + haversine([raw[i - 1].lat, raw[i - 1].lon], [raw[i].lat, raw[i].lon]));
  const total = cum[cum.length - 1];

  const hasEle = raw.some((p) => p.ele !== null);
  let gain = 0, loss = 0, maxEle = null, minEle = null;
  if (hasEle) {
    const ele = raw.map((p) => p.ele ?? 0);
    const sm = ele.map((_, i) => {
      let s = 0, n = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(ele.length - 1, i + 2); j++) { s += ele[j]; n++; }
      return s / n;
    });
    let ref = sm[0];
    for (const e of sm) {
      if (e - ref > 3) { gain += e - ref; ref = e; } else if (ref - e > 3) { loss += ref - e; ref = e; }
    }
    maxEle = Math.max(...ele);
    minEle = Math.min(...ele);
  }

  const latlon = raw.map((p) => [p.lat, p.lon]);
  const idx = simplify(latlon, 6);
  const track = idx.map((i) => [+raw[i].lat.toFixed(5), +raw[i].lon.toFixed(5), raw[i].ele == null ? null : Math.round(raw[i].ele), +(cum[i] / 1000).toFixed(3)]);

  // 120-step elevation profile
  const profile = [];
  if (hasEle) {
    let j = 0;
    for (let s = 0; s <= 120; s++) {
      const d = (total * s) / 120;
      while (j < cum.length - 2 && cum[j + 1] < d) j++;
      profile.push(Math.round(raw[j].ele ?? 0));
    }
  }

  // waypoints snapped to the nearest km of the track
  const wpts = points(xml, 'wpt').map((w) => {
    let best = Infinity, km = 0;
    for (let i = 0; i < raw.length; i += 2) {
      const d = haversine([w.lat, w.lon], [raw[i].lat, raw[i].lon]);
      if (d < best) { best = d; km = cum[i] / 1000; }
    }
    return {
      lat: w.lat, lon: w.lon,
      name: tag(w.inner, 'name') || 'Punkt',
      type: tag(w.inner, 'type') || tag(w.inner, 'sym') || '',
      desc: tag(w.inner, 'desc'),
      km: +km.toFixed(1),
    };
  }).sort((a, b) => a.km - b.km);

  const lats = latlon.map((p) => p[0]), lons = latlon.map((p) => p[1]);
  return {
    name,
    km: +(total / 1000).toFixed(1),
    gain: Math.round(gain),
    loss: Math.round(loss),
    maxEle: maxEle == null ? null : Math.round(maxEle),
    minEle: minEle == null ? null : Math.round(minEle),
    bounds: [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]],
    start: latlon[0],
    loop: haversine(latlon[0], latlon[latlon.length - 1]) < 500,
    track,
    profile,
    wpts,
    stravaRoute: linkM ? linkM[1] : null,
  };
}

// How far apart two tracks are: share of points of B further than 60 m from A.
function trackDiff(a, b) {
  if (!a?.length || !b?.length) return { changedShare: 1, firstChangeKm: 0 };
  const step = Math.max(1, Math.floor(b.length / 400));
  const aS = a.filter((_, i) => i % Math.max(1, Math.floor(a.length / 1500)) === 0);
  let changed = 0, n = 0, first = null;
  for (let i = 0; i < b.length; i += step) {
    let best = Infinity;
    for (const p of aS) { const d = haversine(p, b[i]); if (d < best) best = d; if (best < 60) break; }
    n++;
    if (best >= 60) { changed++; if (first == null) first = b[i][3]; }
  }
  return { changedShare: n ? changed / n : 0, firstChangeKm: first };
}

module.exports = { parseGpx, parseName, haversine, trackDiff };

})(window.__gpx);
