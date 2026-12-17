/* Feedback about the app, from any screen: point at a part, write a note, draw over it, record your voice.
   Saved to Firestore (feedback/…); the developer handles it in Panel › Uwagi. */
window.CCFeedback = (() => {
  const { esc, $, $$, api, toast, ago } = CC;
  const ic = (n) => CC.icon(n);
  const CONTROLS = '[data-fb-label],button,select,input,textarea,a,.vcard,.daytile,.hero,.ride,.qbtn,.ncard,.mrow,.row,.daycard,.vrow,.ccard,.codecard,.tabs,.tabbar,.map-sheet,.map-top,.leaflet-container,.list,.drop,.tbl,.lrow,.alert,.strava,.bigstat,section,header,nav,aside,main';
  const MAX_VOICE_S = 60;
  const STATUS = { new: 'Nowe', planned: 'Zaplanowane', progress: 'W trakcie', done: 'Zrobione', rejected: 'Odrzucone' };
  let target = null, picture = null, drawing = null, voice = null, voiceS = 0, app = 'app';

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  function controlAt(el) {
    if (!el || !(el instanceof Element) || el.closest('.fbk-bar, .fbk-sheet')) return null;
    const c = el.closest(CONTROLS);
    return c && c !== document.body && c.id !== 'app' ? c : null;
  }
  function describe(el) {
    if (!el) return 'Cały ekran';
    const own = el.getAttribute('data-fb-label') || el.getAttribute('aria-label') || el.getAttribute('title');
    const h = el.querySelector('h1,h2,h3,b,strong,.t,.n');
    let name = clean(own || (h && h.textContent) || el.textContent);
    if (name.length > 60) name = name.slice(0, 57) + '…';
    const kind = el.matches('button,a.btn,.qbtn') ? 'Przycisk' : el.matches('input,select,textarea') ? 'Pole' : el.matches('.leaflet-container,.map-sheet,.map-top') ? 'Mapa' : el.matches('.tbl,table') ? 'Tabela' : el.matches('nav,.tabbar,.tabs') ? 'Menu' : 'Element';
    return kind + (name ? ' · ' + name : '');
  }
  const screenName = () => { const h = document.querySelector('.scr.on .lt, .scr.on .navbar .ttl, .page h2, .hero h1'); return ((h && (h.firstChild?.nodeType === 3 ? h.firstChild.textContent : h.textContent)) || document.title).trim().slice(0, 80); };

  function pick() {
    return new Promise((resolve) => {
      const box = Object.assign(document.createElement('div'), { className: 'fbk-box' });
      const tag = Object.assign(document.createElement('div'), { className: 'fbk-tag' });
      const bar = Object.assign(document.createElement('div'), { className: 'fbk-bar' });
      bar.innerHTML = '<span><b>Wskaż część ekranu</b>, której dotyczy uwaga.</span><button type="button" class="btn sm" data-a="page">Cały ekran</button><button type="button" class="btn sm" data-a="cancel">Anuluj</button>';
      document.body.append(box, tag, bar);
      document.documentElement.classList.add('fbk-picking');
      let over = null;
      const show = (el) => {
        over = el;
        if (!el) { box.style.display = tag.style.display = 'none'; return; }
        const r = el.getBoundingClientRect();
        Object.assign(box.style, { display: 'block', left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
        tag.textContent = describe(el); tag.style.display = 'block';
        tag.style.left = Math.max(8, Math.min(r.left, innerWidth - tag.offsetWidth - 8)) + 'px';
        tag.style.top = (r.top > 40 ? r.top - 32 : Math.min(innerHeight - 40, r.bottom + 6)) + 'px';
      };
      const done = (res) => {
        document.removeEventListener('pointermove', move, true); document.removeEventListener('click', click, true); document.removeEventListener('keydown', key, true);
        document.documentElement.classList.remove('fbk-picking'); box.remove(); tag.remove(); bar.remove(); resolve(res);
      };
      const move = (e) => { if (e.pointerType === 'mouse') show(controlAt(document.elementFromPoint(e.clientX, e.clientY))); };
      const click = (e) => {
        const a = e.target.closest?.('.fbk-bar [data-a]');
        e.preventDefault(); e.stopPropagation();
        if (a) return done(a.dataset.a === 'page' ? { el: null } : undefined);
        if (e.target.closest?.('.fbk-bar')) return;
        const el = controlAt(document.elementFromPoint(e.clientX, e.clientY)) || over;
        if (!el) return;
        // on a phone the first tap shows what would be picked, the second confirms
        if (e.pointerType !== 'mouse' && el !== over && matchMedia('(pointer: coarse)').matches) { show(el); return; }
        done({ el });
      };
      const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(undefined); } };
      document.addEventListener('pointermove', move, true); document.addEventListener('click', click, true); document.addEventListener('keydown', key, true);
    });
  }

  // a picture of the chosen part (SVG foreignObject; where the browser refuses, the pad uses squared paper)
  function inline(src, dst) {
    const cs = getComputedStyle(src);
    let s = '';
    for (const p of cs) s += `${p}:${cs.getPropertyValue(p)};`;
    dst.setAttribute('style', s);
    [...src.children].forEach((c, i) => dst.children[i] && inline(c, dst.children[i]));
  }
  async function snapshot(el) {
    try {
      let node = el || document.querySelector('.scr.on') || document.querySelector('#main') || document.body;
      // a tiny target (a button, a pill) gets blown up and blurry in the drawing: widen to a parent with context
      while (node.parentElement && node.parentElement !== document.body) {
        const q = node.getBoundingClientRect();
        if (q.width >= 360 && q.height >= 110) break;
        node = node.parentElement;
      }
      const r = node.getBoundingClientRect();
      const w = Math.min(Math.round(r.width), 1400), h = Math.min(Math.round(r.height), 1400);
      if (w < 20 || h < 20) return null;
      const clone = node.cloneNode(true);
      inline(node, clone);
      clone.querySelectorAll('img, canvas, video, iframe').forEach((x) => x.remove());
      const xhtml = new XMLSerializer().serializeToString(clone);
      const k = Math.min(2, window.devicePixelRatio || 1); // sharp on retina screens
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="0 0 ${w} ${h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;overflow:hidden;background:#fff">${xhtml}</div></foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const cv = Object.assign(document.createElement('canvas'), { width: w * k, height: h * k });
      cv.getContext('2d').drawImage(img, 0, 0, w * k, h * k);
      return cv.toDataURL('image/png'); // throws where the canvas is tainted
    } catch { return null; }
  }

  // ---------- drawing pad ----------
  function pad(host) {
    const cv = $('canvas', host), ctx = cv.getContext('2d');
    const st = { strokes: [], color: '#FF3B30', width: 4, bg: null };
    const W = cv.width, H = cv.height;
    function redraw() {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      if (st.bg) ctx.drawImage(st.bg, 0, 0, W, H);
      else { ctx.strokeStyle = '#E5E5EA'; ctx.lineWidth = 1; for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } }
      for (const s of st.strokes) { ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); s.p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    }
    const pt = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
    let cur = null;
    cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); cur = { c: st.color, w: st.width * (W / cv.getBoundingClientRect().width), p: [pt(e)] }; st.strokes.push(cur); };
    cv.onpointermove = (e) => { if (cur) { cur.p.push(pt(e)); redraw(); } };
    cv.onpointerup = cv.onpointercancel = () => { cur = null; };
    $$('[data-color]', host).forEach((b) => (b.onclick = () => { st.color = b.dataset.color; $$('[data-color]', host).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('[data-undo]', host).onclick = () => { st.strokes.pop(); redraw(); };
    $('[data-clear]', host).onclick = () => { st.strokes = []; redraw(); };
    return {
      async setBg(url) { if (url) { const i = new Image(); i.src = url; await i.decode().catch(() => {}); st.bg = i; } redraw(); },
      has: () => st.strokes.length > 0,
      data: () => { const c2 = Object.assign(document.createElement('canvas'), { width: Math.min(W, 1100), height: Math.round(H * Math.min(1, 1100 / W)) }); c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height); return c2.toDataURL('image/jpeg', 0.72); },
    };
  }

  // ---------- voice ----------
  let rec = null, recT = null;
  async function startVoice(btn, info) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Ta przeglądarka nie nagrywa dźwięku', 'err');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Zezwól na mikrofon, żeby nagrać wiadomość', 'err'); }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 24000 });
    const chunks = []; const t0 = Date.now();
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); clearInterval(recT);
      voiceS = Math.round((Date.now() - t0) / 1000);
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      voice = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      if (voice.length > 900000) { voice = null; toast('Nagranie jest za długie', 'err'); }
      btn.innerHTML = ic('mic') + 'Nagraj ponownie'; btn.classList.remove('rec');
      info.innerHTML = voice ? `<audio controls src="${voice}"></audio><small>${voiceS} s</small> <button type="button" class="link" data-delvoice>Usuń</button>` : '';
      $('[data-delvoice]', info)?.addEventListener('click', () => { voice = null; info.innerHTML = ''; });
      rec = null;
    };
    rec.start(1000);
    btn.innerHTML = ic('stop') + 'Zakończ nagrywanie'; btn.classList.add('rec');
    recT = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); info.innerHTML = `<span class="fbk-recdot"></span> Nagrywam… ${s} s / ${MAX_VOICE_S} s`; if (s >= MAX_VOICE_S) rec?.stop(); }, 250);
  }

  // ---------- the sheet ----------
  async function open(opts = {}) {
    app = opts.app || app;
    target = null; picture = null; drawing = null; voice = null;
    if (opts.pick !== false) {
      const r = await pick();
      if (!r) return;
      target = r.el;
    }
    const label = describe(target);
    const prevOutline = target && target.style.outline;
    if (target) { target.style.outline = '3px solid #FF5A1F'; target.style.outlineOffset = '2px'; }
    picture = await snapshot(target);
    if (target) target.style.outline = prevOutline || '';
    const b = document.createElement('div');
    b.className = 'backdrop fbk-sheet';
    b.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Zgłoś uwagę"><div class="grab"></div>
      <h2>Zgłoś uwagę o aplikacji</h2>
      <div class="fbk-target"><span>${esc(label)}</span> <button type="button" class="link" data-repick>Zmień</button></div>
      <label class="field"><span>Co nie działa albo co zmienić?</span><textarea data-note maxlength="4000" placeholder="np. Na mapie nie widzę Piotra, chociaż ma włączoną lokalizację"></textarea></label>
      <div class="fbk-tools"><button type="button" class="btn sm" data-draw>${ic('pencil')}Narysuj</button><button type="button" class="btn sm" data-voice>${ic('mic')}Nagraj głos</button></div>
      <div class="fbk-pad" hidden><canvas width="900" height="560"></canvas>
        <div class="fbk-padbar"><button type="button" data-color="#FF3B30" class="on" style="--c:#FF3B30" aria-label="Czerwony"></button><button type="button" data-color="#007AFF" style="--c:#007AFF" aria-label="Niebieski"></button><button type="button" data-color="#000" style="--c:#000" aria-label="Czarny"></button><span style="flex:1"></span><button type="button" class="link" data-undo>Cofnij</button><button type="button" class="link" data-clear>Wyczyść</button></div></div>
      <div class="fbk-voice"></div>
      <div class="acts" style="display:flex;gap:10px;justify-content:space-between;margin-top:14px"><button type="button" class="link" data-mine>Moje zgłoszenia</button><span style="flex:1"></span><button type="button" class="btn" data-x>Anuluj</button><button type="button" class="btn pri" data-send>Wyślij</button></div>
      <div class="fbk-mine" hidden></div></div>`;
    document.body.appendChild(b);
    const close = () => { rec?.stop(); b.remove(); };
    b.addEventListener('click', (e) => { if (e.target === b) close(); });
    $('[data-x]', b).onclick = close;
    $('[data-repick]', b).onclick = () => { close(); open(opts); };
    let p = null;
    $('[data-draw]', b).onclick = async () => {
      const host = $('.fbk-pad', b);
      if (!host.hidden) return;
      host.hidden = false;
      if (picture) { const i = new Image(); i.src = picture; await i.decode().catch(() => {}); const cv = $('canvas', host); const ratio = i.height / i.width || 0.62; cv.height = Math.round(cv.width * Math.min(1.6, Math.max(0.4, ratio))); }
      p = pad(host); await p.setBg(picture);
    };
    $('[data-voice]', b).onclick = (e) => (rec ? rec.stop() : startVoice(e.currentTarget, $('.fbk-voice', b)));
    $('[data-mine]', b).onclick = () => mine($('.fbk-mine', b));
    $('[data-send]', b).onclick = async (e) => {
      const note = $('[data-note]', b).value.trim();
      drawing = p?.has() ? p.data() : null;
      if (!note && !drawing && !voice) return toast('Napisz, narysuj albo nagraj, o co chodzi', 'err');
      if (rec) return toast('Najpierw zakończ nagrywanie', 'err');
      e.target.disabled = true; e.target.textContent = 'Wysyłam…';
      try {
        await api('/api/feedback', { body: { app, page: location.pathname.split('/').slice(-2).join('/') + location.hash, title: screenName(), target: label, note, drawing, voice, voiceSeconds: voice ? voiceS : null, campId: opts.campId || null } });
        close(); toast('Dziękujemy! Uwaga trafiła do twórcy aplikacji.');
      } catch (err) { toast(err.message, 'err'); e.target.disabled = false; e.target.textContent = 'Wyślij'; }
    };
    setTimeout(() => $('[data-note]', b).focus(), 250);
  }

  async function mine(el) {
    el.hidden = !el.hidden;
    if (el.hidden) return;
    el.innerHTML = '<p class="sub">Ładowanie…</p>';
    try {
      const list = await api('/api/feedback/mine');
      el.innerHTML = list.length ? `<div class="list">${list.map((f) => `<div class="row"><div class="grow"><b>${esc(f.note || f.target || 'Uwaga')}</b><div class="sub">${esc(f.target || '')} · ${ago(f.createdAt)}</div>${f.reply ? `<div class="fbk-reply">${esc(f.reply)}</div>` : ''}${f.status === 'rejected' && f.reason ? `<div class="fbk-reply">${esc(f.reason)}</div>` : ''}</div><span class="fbstat ${f.status}">${STATUS[f.status] || f.status}</span></div>`).join('')}</div>` : '<p class="sub">Nie wysłałeś jeszcze żadnych uwag.</p>';
    } catch (e) { el.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
  }

  return { open, STATUS };
})();
