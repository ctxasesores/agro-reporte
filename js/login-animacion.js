/* ============================================================
   Context — animación del login (punteros constructores)
   ------------------------------------------------------------
   Ocho puntos de luz ("punteros") arman la pantalla de login: cada
   uno toma un elemento de una cola compartida, traza su contorno y lo
   pinta con un barrido diagonal. Al cambiar entre Ingresar y
   Registrarme reescriben lo que cambia. Al ingresar con éxito desarman
   todo, se juntan en el centro y se desvanecen antes de entrar al panel.

   Antes, el isotipo se arma en el centro y hace de pantalla de carga
   mientras la app resuelve si ya hay sesión. Si la hay, el login no se
   dibuja: el isotipo se queda hasta que el panel está listo.

   Panel lateral: en la carga inicial del panel (después de ingresar, o
   al entrar con la sesión ya iniciada) los mismos punteros dibujan la
   barra lateral (#sidebar y sus [data-b]). app.js avisa con
   ctxLoginAnim.panel() cuando muestra el panel. Si no llega ese aviso,
   o el login vuelve a verse (sesión vencida, error), se muestra todo
   sin animación. En celular la barra está escondida: no se dibuja.

   Cerrar sesión: app.js llama a ctxLoginAnim.desarmarPanel() antes de
   recargar. Los punteros vuelven a entrar, desarman la barra lateral y
   el tablero abierto (al revés de como los armaron), se juntan en el
   centro y se van.

   Referencia: docs/animacion-login-punteros.md (especificación completa:
   valores, tiempos y comportamiento). Si se cambia algo acá, actualizarla.

   QUÉ NO HACE:
   - No toca la autenticación. doLogin y doRegister siguen siendo los
     de app.js; acá solo se envuelven para bloquear la tarjeta y mostrar
     la pastilla mientras corren. En el camino de éxito, app.js llama a
     ctxLoginAnim.salir() y espera el desarmado antes de ocultar el login.
   - Si el login falla, no desarma nada: la tarjeta se desbloquea y el
     error se muestra como siempre.
   - Con prefers-reduced-motion no se crea nada (el <head> ni siquiera
     pone la clase ctx-anim) y el login se ve como antes.

   Elementos iguales: si en una tanda hay recuadros gemelos (misma
   etiqueta, mismas clases salvo las de estado y mismo tamaño ±3 px), solo
   el primero se dibuja. Los demás salen de una copia: un puntero lo agarra
   por el centro y arrastra un fantasma hasta el lugar del gemelo. Al
   desarmar, cada copia vuelve arrastrada hasta fundirse con su original,
   y recién después se borra el original.

   Elementos dibujables: los que tienen data-b="box" (recuadros) o
   data-b="text" (textos) en index.html. Los IDs no cambian.
   ============================================================ */
(function () {
  'use strict';

  const raiz = document.documentElement;
  // Sin la clase (movimiento reducido, o el <head> no la puso) no hay animación.
  if (!raiz.classList.contains('ctx-anim')) return;

  raiz.classList.add('ctx-panel');   // oculta la barra lateral hasta que se dibuja
  // Tapa el tablero activo hasta elegir qué piezas dibujar (ver «tableros»).
  raiz.classList.add('ctx-vista-oculta');
  const $ = id => document.getElementById(id);
  const HIDDEN = 'inset(0 100% 0 0)';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* Ritmo de toda la animación: duraciones de la especificación × RITMO.
     0.4939 = 0,343 × 1,2 × 1,2: tres veces un 30 % más rápida y después dos
     veces un 20 % más lenta. Lo usan todos los tweens (dibujar y borrar), las pausas de la
     coreografía, el escalonado de los punteros y los desvanecidos por frame,
     en el login, la barra lateral y los tableros (las transiciones CSS
     equivalentes están en css/login-animacion.css). */
  const RITMO = 0.4939;
  const pausa = ms => sleep(ms * RITMO);
  // Dibujar va de a una pieza por vez: sus tiempos van un 30 % más rápido
  // que el resto (borrar, pausas, desvanecidos siguen con RITMO).
  const ARMADO = 0.7;
  // Generación de punteros: al cortar un armado (cerrar sesión a mitad de camino)
  // los punteros viejos dejan de trabajar aunque la animación siga viva.
  let gen = 0;
  const ease = p => p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const easeOutBack = p => 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Posición en la pantalla. Para piezas dentro de un tablero embebido
  // (Ganadería, Tambo: iframes del mismo sitio) se suma la posición del iframe.
  const rect = e => {
    const r = e.getBoundingClientRect();
    const fr = e.ownerDocument !== document && e.ownerDocument.defaultView && e.ownerDocument.defaultView.frameElement;
    if (!fr) return r;
    const f = fr.getBoundingClientRect();
    return { left: r.left + f.left, top: r.top + f.top, right: r.right + f.left, bottom: r.bottom + f.top, width: r.width, height: r.height };
  };
  const estilo = e => ((e.ownerDocument && e.ownerDocument.defaultView) || window).getComputedStyle(e);
  const visible = e => !!(e && e.offsetParent !== null);

  // Paths del isotipo (isotipo_sin_fondo.svg, viewBox 240.3).
  const ISO = {
    rosa:  'M240.3,60.08c0-33.18-26.9-60.08-60.08-60.08s-60.08,26.9-60.08,60.08h60.08v60.08c33.18,0,60.08-26.9,60.08-60.08Z',
    azul:  'M60.08,120.15C26.9,120.15,0,147.05,0,180.23s26.9,60.08,60.08,60.08,60.08-26.9,60.08-60.08h-60.08v-60.08Z',
    blanca:'M180.23,120.15v-60.08h-60.08c0,33.18-26.9,60.08-60.08,60.08v60.08h60.08c0-33.18,26.9-60.08,60.08-60.08Z',
    qRosa: 'M60.08,120.15c33.18,0,60.08-26.9,60.08-60.08h0s-60.08,0-60.08,0v60.08Z',
    qAzul: 'M120.15,180.23h60.08v-60.08c-33.18,0-60.08,26.9-60.08,60.08Z'
  };

  /* ---------- estado ----------
     intro → armando → listo ⇄ cambiando / enviando → saliendo → fin
     'fin' también es el estado después de abortar (hay sesión, error). */
  let estado = 'intro';
  let vivo = true;            // apaga loops de punteros y canvas
  let pendiente = null;       // cambio de modo pedido mientras se trabajaba
  let originales = {};        // switchAuthMode / doLogin / doRegister de app.js
  let resolverSesion;
  const sesion = new Promise(r => { resolverSesion = r; });

  /* ---------- capas ---------- */
  const cv = document.createElement('canvas'); cv.id = 'ctxFx'; cv.setAttribute('aria-hidden', 'true');
  const capaCur = document.createElement('div'); capaCur.id = 'ctxCursors'; capaCur.setAttribute('aria-hidden', 'true');
  const pill = document.createElement('div'); pill.id = 'ctxPill'; pill.setAttribute('aria-live', 'polite');
  pill.innerHTML = '<span id="ctxPillText">Verificando credenciales…</span><span class="ctx-bar"></span>';
  const loader = document.createElement('div'); loader.id = 'ctxLoader'; loader.setAttribute('role', 'status'); loader.setAttribute('aria-label', 'Cargando');
  loader.innerHTML =
    '<svg id="ctxLsvg" viewBox="0 0 240.3 240.3">' +
      '<path id="ctxLw" fill="#fcfcfc" opacity="0" d="' + ISO.blanca + '"/>' +
      '<g id="ctxGp"><path fill="#d56a9d" d="' + ISO.rosa + '"/><path id="ctxWp" fill="#d56a9d" d="' + ISO.qRosa + '"/></g>' +
      '<g id="ctxGb"><path fill="#7dbaf8" d="' + ISO.azul + '"/><path id="ctxWb" fill="#7dbaf8" d="' + ISO.qAzul + '"/></g>' +
    '</svg>';
  document.body.append(cv, capaCur, loader, pill);

  const ctx = cv.getContext('2d');
  let W = 0, H = 0;
  function resize() {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  addEventListener('resize', resize); resize();

  // Todo lo que se traza en el canvas va a la mitad de su opacidad: los
  // contornos, guías y cruces a opacidad plena tapaban lo que estaban
  // dibujando. Multiplica a los valores de cada trazo, que siguen marcando
  // sus diferencias entre sí.
  const ALFA_LINEA = 0.5;

  /* ---------- canvas: contornos, guías y ripples ---------- */
  const outlines = [], ripples = [];
  // Contorno que crece como una selección, de arriba-izquierda a abajo-derecha,
  // con las guías de sus 4 vértices hasta el borde de la página.
  function drawOutline(o) {
    if (o.t <= 0) return;
    const r = rect(o.el), x0 = r.left, y0 = r.top, x1 = x0 + r.width * o.t, y1 = y0 + r.height * o.t;
    ctx.globalAlpha = Math.max(0, o.a) * ALFA_LINEA; ctx.strokeStyle = o.color; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = Math.max(0, o.ga) * 0.85 * ALFA_LINEA; ctx.lineWidth = 2;
    ctx.beginPath();
    [[0, y0, x0, y0], [x0, 0, x0, y0],
     [x1, y0, W, y0], [x1, 0, x1, y0],
     [x1, y1, W, y1], [x1, y1, x1, H],
     [0, y1, x0, y1], [x0, y1, x0, H]].forEach(([a, b, c, d]) => { ctx.moveTo(a, b); ctx.lineTo(c, d); });
    ctx.stroke();
  }
  // Fantasma de una copia: caja del gemelo (su fondo y su contorno) que viaja
  // con el puntero. Al copiar lleva las guías de sus 4 vértices; al devolver
  // la copia, no (borrar no muestra guías).
  const ghosts = [];
  function drawGhost(g) {
    const x0 = g.x, y0 = g.y, x1 = g.x + g.w, y1 = g.y + g.h;
    ctx.beginPath(); ctx.roundRect(x0, y0, g.w, g.h, g.radius);
    if (g.fill) { ctx.globalAlpha = Math.max(0, g.a); ctx.fillStyle = g.fill; ctx.fill(); }
    ctx.globalAlpha = Math.max(0, g.a) * ALFA_LINEA; ctx.strokeStyle = g.color; ctx.lineWidth = 1.5; ctx.stroke();
    if (g.ga <= 0) return;
    ctx.globalAlpha = g.ga * 0.85 * ALFA_LINEA; ctx.lineWidth = 2;
    ctx.beginPath();
    [[0, y0, x0, y0], [x0, 0, x0, y0], [x1, y0, W, y0], [x1, 0, x1, y0],
     [x1, y1, W, y1], [x1, y1, x1, H], [0, y1, x0, y1], [x0, y1, x0, H]].forEach(([a, b, c, d]) => { ctx.moveTo(a, b); ctx.lineTo(c, d); });
    ctx.stroke();
  }
  function frame() {
    if (!vivo) { ctx.clearRect(0, 0, W, H); return; }
    ctx.clearRect(0, 0, W, H);
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const g = ghosts[i]; if (g.fading) { g.a -= 0.06 / RITMO; g.ga -= 0.07 / RITMO; }
      if (g.a <= 0 && g.ga <= 0) { ghosts.splice(i, 1); continue; }
      drawGhost(g);
    }
    for (let i = outlines.length - 1; i >= 0; i--) {
      const o = outlines[i]; if (o.fading) { o.a -= 0.03 / RITMO; o.ga -= 0.045 / RITMO; }
      if (o.a <= 0 && o.ga <= 0) { outlines.splice(i, 1); continue; }
      drawOutline(o);
    }
    ctx.lineWidth = 0.5;   // guías de los punteros: medio pixel
    for (const c of cursors) {
      // La cruz del puntero se ve solo mientras dibuja; al borrar no lleva guías.
      c.ga = clamp((c.ga || 0) + (c.busy && !c.borrando ? 0.12 : -0.06) / RITMO, 0, 1);
      if (c.ga <= 0) continue;
      ctx.globalAlpha = c.ga * 0.7 * ALFA_LINEA; ctx.strokeStyle = c.color;
      ctx.beginPath(); ctx.moveTo(0, c.y); ctx.lineTo(W, c.y); ctx.moveTo(c.x, 0); ctx.lineTo(c.x, H); ctx.stroke();
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i]; r.r += 1.4 / RITMO; r.a -= 0.04 / RITMO;
      if (r.a <= 0) { ripples.splice(i, 1); continue; }
      ctx.globalAlpha = r.a * ALFA_LINEA; ctx.strokeStyle = r.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  function tween(dur, fn, stop) {
    return new Promise(res => {
      const t0 = performance.now(), d = dur * RITMO;
      const f = now => {
        if (!vivo || (stop && stop())) return res(false);
        const p = Math.min(1, (now - t0) / d); fn(p);
        p < 1 ? requestAnimationFrame(f) : res(true);
      };
      requestAnimationFrame(f);
    });
  }

  /* ---------- cola de tareas compartida ---------- */
  let jobs = [];
  function job(fn, deps = []) { const j = { fn, deps, state: 'pending' }; jobs.push(j); return j; }
  const ready = () => jobs.find(j => j.state === 'pending' && j.deps.every(d => d.state === 'done'));
  const allDone = list => new Promise(res => {
    const f = () => (!vivo || list.every(j => j.state === 'done')) ? (jobs = jobs.filter(j => j.state !== 'done'), res()) : setTimeout(f, 50);
    f();
  });

  // Dibujar va en orden de lectura: de arriba a abajo y, en la misma fila, de
  // izquierda a derecha, con hasta EN_PARALELO punteros a la vez. Cada pieza
  // arranca cuando terminó la que está EN_PARALELO lugares antes (así arrancan
  // siempre en orden), y una pieza que está dentro de otra de la lista (los
  // campos dentro de la tarjeta) espera a que su contenedor termine: hasta
  // entonces el contenedor la tapa. (Borrar sigue siendo todo en paralelo.)
  const EN_PARALELO = 3;
  function ordenLectura(lista) {
    const pos = new Map(lista.map(n => [n, rect(n)]));
    return [...lista].sort((a, b) => {
      const ra = pos.get(a), rb = pos.get(b);
      return Math.abs(ra.top - rb.top) > 4 ? ra.top - rb.top : ra.left - rb.left;
    });
  }
  // `fn(c, n, origen)`: si la pieza tiene un gemelo anterior en la lista,
  // `origen` es ese gemelo y la pieza sale de una copia (además espera a que
  // el original esté terminado).
  function enOrden(lista, fn, previos = []) {
    const orden = ordenLectura(lista);
    const org = origenes(orden);
    // `previos`: otra cadena ya en marcha (la barra lateral); esta sigue su
    // ventana, así nunca hay más de EN_PARALELO punteros dibujando.
    const trabajos = [];
    orden.forEach((n, i) => {
      const deps = [];
      const k0 = previos.length + i - EN_PARALELO;
      if (k0 >= 0) deps.push(k0 < previos.length ? previos[k0] : trabajos[k0 - previos.length]);
      for (let k = i - 1; k >= 0; k--) {
        if (orden[k].contains(n)) { if (!deps.includes(trabajos[k])) deps.push(trabajos[k]); break; }
      }
      const src = org.get(n);
      if (src) { const js = trabajos[orden.indexOf(src)]; if (js && !deps.includes(js)) deps.push(js); }
      trabajos.push(job(c => fn(c, n, src), deps));
    });
    return trabajos;
  }

  /* ---------- punteros ---------- */
  const COLORS = ['#d56a9d', '#7dbaf8', '#fcfcfc', '#e3bb4d', '#d56a9d', '#7dbaf8', '#fcfcfc', '#e3bb4d'];
  let gather = 'park';
  class Cursor {
    constructor(color, i) {
      this.color = color; this.i = i; this.wakeAt = Infinity; this.gen = gen;
      this.node = document.createElement('div'); this.node.className = 'ctx-cur';
      this.node.style.background = color; this.node.style.boxShadow = `0 0 8px 1px ${color}aa`;
      capaCur.appendChild(this.node);
      const o = this.offscreen(); this.set(o.x, o.y);
    }
    offscreen() { return { x: -22 - this.i * 5, y: -26 - this.i * 4 }; }
    set(x, y) { this.x = x; this.y = y; this.node.style.transform = `translate(${x}px,${y}px)`; }
    go(target, stop, factor = 1) {
      const sx = this.x, sy = this.y, t = target();
      const dur = clamp(Math.hypot(t.x - sx, t.y - sy) * 0.8, 220, 850) * factor;
      return tween(dur, p => { const tt = target(), e = ease(p); this.set(sx + (tt.x - sx) * e, sy + (tt.y - sy) * e); }, stop);
    }
    home() {
      const t = performance.now() * 0.0007 + this.i, col = this.i % 4, row = this.i >> 2;
      if (gather === 'center') return { x: W / 2 - 30 + col * 16 + Math.sin(t) * 4, y: H / 2 - 14 + row * 18 + Math.cos(t) * 4 };
      return { x: 26 + col * 20 + Math.sin(t) * 4, y: H - 70 + row * 22 + Math.cos(t * 1.2) * 4 };
    }
    async run() {
      while (vivo && this.gen === gen) {
        const now = performance.now();
        if (now < this.wakeAt) { await sleep(Math.min(this.wakeAt - now, 100)); continue; }
        const j = ready();
        if (j) {
          j.state = 'running'; this.busy = true; this.node.classList.add('busy');
          try { await j.fn(this); } catch (e) { console.warn('[login-animacion]', e); }
          j.state = 'done'; this.busy = false; this.node.classList.remove('busy');
          continue;
        }
        const h = this.home();
        await this.go(() => h, () => !!ready() || performance.now() < this.wakeAt);
        if (!ready()) await pausa(120 + Math.random() * 260);
      }
    }
  }
  let cursors = [];
  // Arranque escalonado e irregular: algunos salen casi juntos, otros se demoran.
  function stagger() {
    const order = cursors.map((_, i) => i).sort(() => Math.random() - 0.5);
    let d = 0; const now = performance.now();
    order.forEach(i => { cursors[i].wakeAt = now + d; d += (Math.random() < 0.3 ? 40 + Math.random() * 90 : 200 + Math.random() * 750) * RITMO; });
  }

  /* ---------- color final de cada elemento ----------
     Borde visible → color del borde (salvo el botón primario: su fondo dorado).
     Sin borde → fondo. Sin fondo → color del texto. La transparencia del
     estilo de la app se ignora: el trazo usa el tono pleno para que se vea. */
  const partes = c => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; return m[1].split(',').map(s => parseFloat(s)); };
  const alphaOf = c => { const v = partes(c); return !v ? 1 : (v.length > 3 ? v[3] : 1); };
  const pleno = c => { const v = partes(c); return v ? `rgb(${v[0]},${v[1]},${v[2]})` : c; };
  function finalColor(e) {
    if (e.dataset.c) return e.dataset.c;   // color de trazo fijado en el HTML
    const cs = estilo(e);
    if (e.classList.contains('btn-primary') && alphaOf(cs.backgroundColor) > 0.5) return pleno(cs.backgroundColor);
    if (parseFloat(cs.borderTopWidth) > 0 && alphaOf(cs.borderTopColor) > 0.05) return pleno(cs.borderTopColor);
    if (alphaOf(cs.backgroundColor) > 0.05) return pleno(cs.backgroundColor);
    return pleno(cs.color);
  }

  /* ---------- dibujar y borrar ---------- */
  // Barrido diagonal: se revela la región x/w + y/h <= s (s de 0 a 2).
  function diag(s) {
    const pct = v => (v * 100).toFixed(2) + '%';
    if (s <= 0) return 'polygon(0 0, 0 0, 0 0)';
    if (s <= 1) return `polygon(-4px -4px, ${pct(s)} -4px, -4px ${pct(s)})`;
    const k = s - 1;
    return `polygon(-4px -4px, calc(100% + 4px) -4px, calc(100% + 4px) ${pct(k)}, ${pct(k)} calc(100% + 4px), -4px calc(100% + 4px))`;
  }
  function front(rr, s, q) {
    const w = rr.width, h = rr.height; let A, B;
    if (s <= 1) { A = [s * w, 0]; B = [0, s * h]; } else { const k = s - 1; A = [w, k * h]; B = [k * w, h]; }
    return [rr.left + A[0] + (B[0] - A[0]) * q, rr.top + A[1] + (B[1] - A[1]) * q];
  }
  const kindOf = e => e.getAttribute('data-b') === 'box' ? 'box' : 'text';

  async function build(c, e, origen) {
    if (origen) return copiar(c, origen, e);
    const kind = kindOf(e), r = () => rect(e);
    await c.go(() => ({ x: r().left, y: r().top }), null, ARMADO);
    let o = null;
    if (kind === 'box') {
      o = { el: e, t: 0, a: 1, ga: 1, color: finalColor(e) }; outlines.push(o);
      const rr = r();
      await tween(clamp(Math.hypot(rr.width, rr.height) * 1.5, 380, 1000) * ARMADO, p => {
        o.t = ease(p); const q = r(); c.set(q.left + q.width * o.t, q.top + q.height * o.t);
      });
      await c.go(() => ({ x: r().left, y: r().top }), null, ARMADO);
    }
    const w = r().width;
    await tween((kind === 'box' ? clamp(w * 1.6, 420, 800) : clamp(w * 2.2, 260, 850)) * ARMADO, p => {
      const sv = p * 2;
      e.style.clipPath = diag(sv);
      c.set(...front(r(), sv, kind === 'box' ? 0.5 + 0.45 * Math.sin(p * Math.PI * 9) : 0.5));
    });
    e.style.clipPath = 'none';
    if (o) o.fading = true;
  }
  // Borrar no muestra guías (ni la cruz del puntero ni las de construcción
  // del recuadro): solo el barrido inverso y el contorno que se encoge.
  async function erase(c, e) {
    c.borrando = true;
    try { await eraseSinGuias(c, e); } finally { c.borrando = false; }
  }
  async function eraseSinGuias(c, e) {
    const kind = kindOf(e), r = () => rect(e);
    await c.go(() => ({ x: r().right, y: r().bottom }));
    await tween(clamp(r().width * 1.2, 240, 650), p => {
      const sv = 2 - p * 2;
      e.style.clipPath = diag(sv);
      c.set(...front(r(), sv, kind === 'box' ? 0.5 + 0.45 * Math.sin(p * Math.PI * 7) : 0.5));
    });
    e.style.clipPath = HIDDEN;
    if (kind === 'box') {
      const o = { el: e, t: 1, a: 1, ga: 0, color: finalColor(e) }; outlines.push(o);
      await c.go(() => ({ x: r().right, y: r().bottom }));
      const rr = r();
      await tween(clamp(Math.hypot(rr.width, rr.height) * 1.1, 300, 800), p => {
        o.t = 1 - ease(p); const q = r(); c.set(q.left + q.width * o.t, q.top + q.height * o.t);
      });
      o.fading = true;
    }
  }

  /* ---------- copiar elementos iguales ---------- */
  // Las clases de estado no cuentan: una pestaña o un ítem activo sigue
  // siendo gemelo de los demás.
  const ESTADO = /^(active|on|open|collapsed|busy|ctx-.*)$/;
  const firma = e => e.tagName + '|' + [...e.classList].filter(k => !ESTADO.test(k)).sort().join('.');
  function gemelos(a, b) {
    if (a === b || kindOf(a) !== 'box' || kindOf(b) !== 'box' || firma(a) !== firma(b)) return false;
    if (a.contains(b) || b.contains(a)) return false;
    const ra = rect(a), rb = rect(b);
    return ra.width > 8 && ra.height > 8 && Math.abs(ra.width - rb.width) <= 3 && Math.abs(ra.height - rb.height) <= 3;
  }
  // Para una lista en orden de lectura: cada pieza → el primer gemelo anterior
  // que no es copia (el original de su grupo). Las demás no figuran.
  function origenes(orden) {
    const m = new Map();
    orden.forEach((n, i) => {
      for (let k = 0; k < i; k++) if (!m.has(orden[k]) && gemelos(orden[k], n)) { m.set(n, orden[k]); break; }
    });
    return m;
  }
  const centroDe = e => { const r = rect(e); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const radioDe = e => parseFloat(estilo(e).borderTopLeftRadius) || 0;
  // El fantasma toma los colores del gemelo destino: al soltarlo, la caja
  // coincide con el elemento que aparece (una pestaña inactiva, por ejemplo).
  function fantasma(desde, colores, conGuias) {
    const r = rect(desde), bg = estilo(colores).backgroundColor;
    const g = { x: r.left, y: r.top, w: r.width, h: r.height, radius: radioDe(colores),
      color: finalColor(colores), fill: alphaOf(bg) > 0.02 ? bg : null, a: 1, ga: conGuias ? 1 : 0 };
    ghosts.push(g); return g;
  }
  function arrastrar(c, g, desde, hasta, dur) {
    return tween(dur, p => {
      const a = rect(desde), b = rect(hasta), e = ease(p);
      g.x = a.left + (b.left - a.left) * e; g.y = a.top + (b.top - a.top) * e;
      g.w = a.width + (b.width - a.width) * e; g.h = a.height + (b.height - a.height) * e;
      c.set(g.x + g.w / 2, g.y + g.h / 2);
    });
  }
  const tramo = (a, b) => { const ra = rect(a), rb = rect(b); return Math.hypot(rb.left - ra.left, rb.top - ra.top); };
  const clic = (c, e) => ripples.push({ ...centroDe(e), r: 2, a: 0.8, color: c.color });
  // Copiar: agarra el original por el centro, arrastra un fantasma hasta el
  // lugar del gemelo y lo suelta; ahí aparece el gemelo con un barrido rápido.
  async function copiar(c, src, dst) {
    await c.go(() => centroDe(src), null, ARMADO);
    clic(c, src);
    const g = fantasma(src, dst, true);
    await pausa(140);
    await arrastrar(c, g, src, dst, clamp(tramo(src, dst) * 1.3, 480, 1000) * ARMADO);
    clic(c, dst);
    await tween(260 * ARMADO, p => {
      dst.style.clipPath = diag(p * 2);
      c.set(...front(rect(dst), p * 2, 0.5));
    });
    dst.style.clipPath = 'none';
    g.fading = true;
  }
  // Devolver una copia: la agarra, la esconde y la arrastra de vuelta hasta
  // fundirse con su original. Sin guías, como todo lo que se borra.
  async function devolver(c, dst, src) {
    c.borrando = true;
    try {
      await c.go(() => centroDe(dst));
      clic(c, dst);
      const g = fantasma(dst, dst, false);
      await tween(220, p => { dst.style.clipPath = diag(2 - p * 2); });
      dst.style.clipPath = HIDDEN;
      await arrastrar(c, g, dst, src, clamp(tramo(src, dst) * 1.2, 420, 900));
      clic(c, src);
      g.fading = true;
    } finally { c.borrando = false; }
  }
  // Desarmar una tanda: las copias vuelven a su original (en paralelo) y cada
  // original se borra recién cuando volvieron todas sus copias. `deps` se suma
  // a todos los trabajos.
  function desarmarTanda(lista, deps = []) {
    const orden = ordenLectura(lista), org = origenes(orden), vuelven = new Map(), trabajos = [];
    orden.forEach(n => {
      const src = org.get(n); if (!src) return;
      const j = job(c => devolver(c, n, src), deps);
      trabajos.push(j); vuelven.set(src, [...(vuelven.get(src) || []), j]);
    });
    orden.filter(n => !org.has(n)).reverse().forEach(n => trabajos.push(job(c => erase(c, n), [...deps, ...(vuelven.get(n) || [])])));
    return trabajos;
  }

  /* ---------- elementos de la pantalla ---------- */
  const el = {
    screen: $('loginScreen'), logo: $('ctxLoginLogo'), word: $('ctxLoginWord'), badge: $('ctxLoginBadge'),
    card: document.querySelector('#loginScreen .login-card')
  };
  // Lo dibujable dentro de la tarjeta que hoy se ve (pestañas, subtítulo y el pane activo), en orden.
  const hijosVisibles = () => [...el.card.querySelectorAll('[data-b]')].filter(visible);
  const dePane = pane => [...pane.querySelectorAll('[data-b]')];
  const paneActivo = () => el.card.querySelector('.auth-pane.active');
  const centro = e => { const r = rect(e); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const lock = v => el.card && el.card.classList.toggle('ctx-locked', v);
  const ripple = e => { if (e) ripples.push({ ...centro(e), r: 4, a: 1, color: '#e3bb4d' }); };

  // Deja el login completo y quieto (por si vuelve a mostrarse), sin apagar
  // los punteros: todavía pueden dibujar el panel.
  function revelarLogin() {
    document.querySelectorAll('#loginScreen [data-b]').forEach(n => { n.style.clipPath = 'none'; });
    if (el.logo) { el.logo.style.transition = 'none'; el.logo.classList.add('in'); }
    raiz.classList.remove('ctx-anim');
    lock(false);
    pill.classList.remove('on');
  }
  function revelarPanel() {
    raiz.classList.remove('ctx-panel');
    document.querySelectorAll('#sidebar, #sidebar [data-b]').forEach(n => { n.style.clipPath = ''; });
  }
  let tLimpieza = null;
  // Muestra todo de inmediato y apaga la animación (error, fin).
  function mostrarTodo() {
    vivo = false; estado = 'fin';
    revelarLogin();
    revelarPanel();
    revelarVistas();
    loader.classList.add('fuera');
    capaCur.classList.add('gone');
    tLimpieza = setTimeout(() => { cv.remove(); capaCur.remove(); loader.remove(); pill.remove(); }, 450);
  }

  /* ---------- intro del isotipo (hace de pantalla de carga) ---------- */
  async function intro() {
    const sv = $('ctxLsvg'), gp = $('ctxGp'), gb = $('ctxGb'), wp = $('ctxWp'), wb = $('ctxWb'), lw = $('ctxLw');
    /* Los dos cuartos de círculo forman un cuadrado: va del centro del círculo
       azul (60, 180) al del rosa (180, 60), con centro en (120.15, 120.15), que
       es el centro del logo. Con el cuadrado girado +90°, cada cuarto queda
       dentro de su círculo (los círculos se ven completos). El cuadrado entero
       gira de 90° a 0° hacia la izquierda, y así los dos cuartos viajan juntos
       a su lugar: el rosa arriba a la izquierda y el azul abajo a la derecha. */
    /* Orden: 1) los dos círculos arrancan totalmente encimados (mismo centro,
       el del logo) y de apenas unos píxeles; 2) crecen hasta su tamaño;
       3) se separan en diagonal a su lugar; 4) giran los cuartos; 5) aparece
       la pieza blanca. Con k = 1 los centros coinciden: el rosa (180, 60) y el
       azul (60, 180) se corren 60 unidades cada uno hacia (120, 120). */
    const C = 120.15;
    const place = (k, a) => {
      gp.setAttribute('transform', `translate(${-60 * k} ${60 * k})`);
      gb.setAttribute('transform', `translate(${60 * k} ${-60 * k})`);
      wp.setAttribute('transform', `rotate(${a} ${C} ${C})`);
      wb.setAttribute('transform', `rotate(${a} ${C} ${C})`);
    };
    const CHICO = 0.06;   // 120 px × 0,06 ≈ 7 px: un puntito
    place(1, 90);
    sv.style.transformOrigin = '50% 50%';
    sv.style.transform = `scale(${CHICO})`;
    await tween(560, p => { sv.style.opacity = Math.min(1, p * 3); sv.style.transform = `scale(${CHICO + (1 - CHICO) * easeOutBack(p)})`; });
    await pausa(200);
    await tween(560, p => place(1 - ease(p), 90));
    await pausa(260);
    await tween(760, p => place(0, 90 * (1 - ease(p))));
    await tween(380, p => lw.setAttribute('opacity', p));
    // Hace de pantalla de carga: espera las fuentes (para medir anchos finales)
    // y a que la app resuelva si ya hay sesión.
    const fuentes = document.fonts ? Promise.race([document.fonts.ready, sleep(1200)]) : null;
    const quien = await Promise.race([Promise.all([sleep(300), fuentes, sesion]).then(r => r[2]), sleep(15000).then(() => 'login')]);
    return quien;
  }
  async function viajarAlEncabezado() {
    const sv = $('ctxLsvg');
    sv.style.transformOrigin = '0 0'; sv.style.transform = '';
    const a = rect(sv), b = rect(el.logo), dx = b.left - a.left, dy = b.top - a.top, sc = b.width / a.width;
    await tween(720, p => { const e = ease(p); sv.style.transform = `translate(${dx * e}px,${dy * e}px) scale(${1 + (sc - 1) * e})`; });
    el.logo.style.transition = 'none'; el.logo.classList.add('in'); void el.logo.offsetWidth; el.logo.style.transition = '';
    loader.remove();
  }

  /* ---------- armado inicial ---------- */
  async function armar() {
    estado = 'armando'; lock(true);
    await allDone(enOrden([el.word, el.badge, el.card, ...hijosVisibles()], build));
    if (!vivo) return;
    estado = 'listo'; lock(false);
    procesarPendiente();
  }

  /* ---------- Ingresar ⇄ Registrarme ---------- */
  function marcarPestanas(modo) {
    const reg = modo === 'register';
    $('tab-login')?.classList.toggle('active', !reg);
    $('tab-register')?.classList.toggle('active', reg);
  }
  async function cambiarModo(modo) {
    const actual = (typeof currentAuthMode !== 'undefined') ? currentAuthMode : 'login';
    if (modo === actual) return originales.switchAuthMode(modo);
    estado = 'cambiando'; lock(true);
    if (typeof hideAuthMessages === 'function') hideAuthMessages();
    marcarPestanas(modo);
    ripple(modo === 'register' ? $('tab-register') : $('tab-login'));
    // Se borra el subtítulo y lo que se ve del pane actual; recién después se
    // cambia de pane (lo hace el switchAuthMode original) y se dibuja el nuevo.
    const sub = $('authSubtitle');
    const salen = desarmarTanda([sub, ...dePane(paneActivo()).filter(visible)]);
    await allDone(salen);
    if (!vivo) return;
    originales.switchAuthMode(modo);
    const nuevos = [sub, ...dePane(paneActivo())];
    nuevos.forEach(n => { n.style.clipPath = HIDDEN; });
    await allDone(enOrden(nuevos.filter(visible), build));
    if (!vivo) return;
    estado = 'listo'; lock(false);
    procesarPendiente();
  }
  function procesarPendiente() {
    if (pendiente == null || estado !== 'listo') return;
    const m = pendiente; pendiente = null; cambiarModo(m);
  }
  // Cambio sin animación (por ejemplo, el alta creó la cuenta pero el ingreso
  // automático falló y app.js vuelve a «Ingresar» con los datos cargados).
  function cambiarAlInstante(modo) {
    originales.switchAuthMode(modo);
    el.card.querySelectorAll('[data-b]').forEach(n => { n.style.clipPath = 'none'; });
  }

  /* ---------- enviar (Ingresar / Crear cuenta) ---------- */
  function envolverEnvio(nombre, textoPill) {
    const original = originales[nombre];
    return async function () {
      // Durante el armado o un cambio de modo la tarjeta está bloqueada
      // (también para Enter): no se envía nada a medio dibujar.
      if (estado === 'intro' || estado === 'armando' || estado === 'cambiando' || estado === 'enviando' || estado === 'saliendo') return;
      if (estado !== 'listo') return original.apply(this, arguments);
      estado = 'enviando'; lock(true);
      ripple(nombre === 'doLogin' ? $('btnLogin') : $('btnRegister'));
      $('ctxPillText').textContent = textoPill;
      // La pastilla espera un instante: un error de validación (campo vacío)
      // vuelve enseguida y no tiene sentido mostrarla.
      const tPill = setTimeout(() => pill.classList.add('on'), 150);
      try {
        return await original.apply(this, arguments);
      } finally {
        clearTimeout(tPill);
        // Si salir() no se llamó, el ingreso no prosperó: se desbloquea y el
        // error queda a la vista como siempre. Nada se desarma.
        if (estado === 'enviando') {
          pill.classList.remove('on');
          estado = 'listo'; lock(false);
          procesarPendiente();
        }
      }
    };
  }

  /* ---------- salida: desarmar y recién después entrar al panel ---------- */
  async function salir() {
    if (!vivo || estado === 'fin') return;
    estado = 'saliendo'; lock(true);
    const kids = desarmarTanda(hijosVisibles());
    const jc = job(c => erase(c, el.card), kids);
    const top = [el.badge, el.word].map(n => job(c => erase(c, n), [jc]));
    await allDone([...kids, jc, ...top]);
    pill.classList.remove('on');
    gather = 'center';
    await pausa(1300);
    el.logo.classList.remove('in');
    capaCur.classList.add('gone');
    await pausa(1200);
    // app.js oculta el login apenas esto termina. Se deja todo visible por
    // debajo: si el login vuelve a mostrarse (sesión vencida), se ve completo.
    setTimeout(() => { revelarLogin(); esperarPanel(true); }, 0);
  }

  /* ---------- panel lateral (carga inicial) ---------- */
  let panelAvisado = false;
  // Espera el aviso de app.js. Si el login vuelve a verse o el aviso no llega,
  // se muestra todo sin animación.
  async function esperarPanel(desdeLogin) {
    estado = 'panel';
    const t0 = performance.now();
    const ok = await new Promise(res => {
      const f = () => {
        if (!vivo) return res(false);
        if (panelAvisado) return res(true);
        if (visible(el.screen) || performance.now() - t0 > 30000) return res(false);
        setTimeout(f, 120);
      };
      f();
    });
    if (!ok) { mostrarTodo(); return; }
    await armarPanel(desdeLogin);
  }
  async function armarPanel(desdeLogin) {
    const sb = $('sidebar');
    const r = sb && rect(sb);
    // En celular la barra está fuera de pantalla (o el panel no se ve): nada que dibujar.
    // (La barra es position:fixed: offsetParent no sirve, se mira el tamaño en pantalla.)
    if (!sb || getComputedStyle(sb).display === 'none' || r.right < 40 || r.width < 40 || r.height < 40) { mostrarTodo(); return; }
    loader.classList.add('fuera');
    setTimeout(() => loader.remove(), 450);
    gather = 'park';
    capaCur.classList.remove('gone');
    if (!desdeLogin) stagger();   // con sesión ya iniciada entran desde afuera de la pantalla
    const logo = sb.querySelector('.brand-row > svg');
    const piezas = [...sb.querySelectorAll('[data-b]')].filter(n => visible(n) && rect(n).width > 2);
    // El recuadro de la barra va primero (arriba a la izquierda); el logo aparece
    // cuando termina, y después cada pieza de a una.
    const g = gen;
    const trabajos = enOrden([sb, ...piezas], build);
    cadenaPanel = trabajos;
    await allDone([trabajos[0]]);
    if (g !== gen) return;   // se cerró la sesión a mitad del armado
    if (logo) logo.classList.add('ctx-in');
    await allDone(trabajos);
    if (!vivo || g !== gen) return;
    // El tablero que se abrió mientras tanto (KPIs al entrar) se dibuja a
    // continuación de la barra, con los mismos punteros.
    while (vistaUnida) { await vistaUnida; if (!vivo || g !== gen) return; }
    panelCerrando = true;
    await pausa(500);
    if (g !== gen) return;
    capaCur.classList.add('gone');
    await pausa(1100);
    if (g !== gen) return;
    mostrarTodo();
  }

  /* ---------- cerrar sesión: desarmar la barra lateral ---------- */
  // Vuelve a poner las capas y los punteros (al terminar el armado se quitan).
  function reactivar() {
    clearTimeout(tLimpieza);
    gen++;   // los punteros anteriores (si quedaba alguno trabajando) se retiran
    vivo = true; estado = 'desarmando';
    outlines.length = 0; ripples.length = 0; jobs = [];
    capaCur.innerHTML = ''; capaCur.classList.remove('gone');
    // Por encima de la barra lateral (z-index 200).
    cv.style.zIndex = '201'; capaCur.style.zIndex = '202';
    document.body.append(cv, capaCur);
    resize();
    gather = 'park';
    cursors = COLORS.map((col, i) => new Cursor(col, i));
    requestAnimationFrame(frame);
    cursors.forEach(c => c.run());
    stagger();
  }
  let desarmando = false;
  async function desarmarPanel() {
    if (desarmando) return;
    const sb = $('sidebar');
    const r = sb && rect(sb);
    if (!sb || getComputedStyle(sb).display === 'none' || r.right < 40 || r.width < 40 || r.height < 40) return;
    desarmando = true;
    try {
      // Si la barra todavía se está armando, se corta el armado: se detienen
      // los punteros y se desarma solo lo que ya estaba dibujado.
      if (vivo) {
        vivo = false;
        await sleep(120);   // que terminen los tweens y el loop del canvas
        outlines.length = 0;
      }
      // El tablero abierto: sus bloques visibles (los mismos que se dibujan al
      // abrirlo). Se eligen antes de reactivar, mientras se ve todo como está.
      const tablero = $(vistaActiva());
      const vPiezas = (tablero && innerWidth > 900 && !raiz.classList.contains('ctx-vista-oculta'))
        ? piezasDeVista(tablero) : [];
      reactivar();
      // Dibujada = sin recorte (la que falta dibujar sigue recortada por la
      // clase ctx-panel o por su propio recorte, si se cortó el armado).
      const dibujada = n => estilo(n).clipPath === 'none';
      const logo = sb.querySelector('.brand-row > svg');
      const piezas = [...sb.querySelectorAll('[data-b]')].filter(n => visible(n) && rect(n).width > 2 && dibujada(n)).reverse();
      const kids = desarmarTanda(piezas);
      const jc = dibujada(sb) ? job(c => erase(c, sb), kids) : null;
      // Tablero: se desarman sus bloques (de abajo hacia arriba) y al final la
      // franja del encabezado, a la vez que la barra lateral.
      const vDib = vPiezas.filter(dibujada);
      vDib.forEach(n => { n.setAttribute('data-b', tieneCaja(n) ? 'box' : 'text'); if (esContenedor(n)) n.setAttribute('data-c', '#7dbaf8'); });
      const vHijos = desarmarTanda(vDib.filter(n => !esContenedor(n)));
      const vCont = vDib.filter(esContenedor).map(n => job(c => erase(c, n), vHijos));
      await allDone([...kids, ...vHijos]);
      if (logo) { logo.style.transition = 'opacity .31s ease'; logo.style.opacity = '0'; }
      await allDone([...(jc ? [jc] : []), ...vCont]);
      gather = 'center';
      await pausa(600);
      capaCur.classList.add('gone');
      await pausa(600);
    } catch (e) {
      console.warn('[login-animacion] cierre sin animación:', e);
    }
  }

  /* ---------- tableros: Agricultura y KPIs ----------
     La primera vez que se abre cada uno en la sesión, los punteros dibujan
     sus bloques grandes (encabezado, tarjetas, títulos de sección) que se ven
     en pantalla; lo de adentro aparece con su bloque y lo de más abajo, normal.
     Mientras se eligen las piezas, el tablero queda tapado (clase
     ctx-vista-oculta) para que no se vea un instante antes de dibujarse. */
  const VISTAS = ['agricultura', 'kpis', 'ganaderia', 'tambo', 'mercado', 'escenarios'];
  const vistasHechas = new Set();
  const SEL_PIEZAS = '.hero, .hero > :not(.kpis), .hero .kpi-card, .hero .kpi-chart-col, .kpi-tab-bar, ' +
    '[class*="card"], [class*="banner"], .section-title, ' +
    // Mercado: encabezado, pestañas y las cuatro tarjetas de valores (sin clase propia).
    '#view-mercado .page-body > div:first-child, #mercado-tab-bar, #mercado-kpis-row > div';
  // Ganadería, Tambo y Escenarios (iframes): franja del encabezado, sus textos y botones,
  // las barras de período y de tambos, y cada tarjeta.
  const SEL_PIEZAS_EMB = '.report-hero, .report-headline > *, .report-actions, .report-hero > .save-row, ' +
    '.hero-notas, .esc-bar, .mt-barra, [class*="card"]';
  const esContenedor = n => n.classList.contains('hero') || n.classList.contains('report-hero');
  let cadenaPanel = [], panelCerrando = false, vistaEnCola = null, vistaUnida = null, vistaActual = null;
  const vistaActiva = () => (document.querySelector('.dashboard-view.active') || {}).id || '';
  const tieneCaja = e => {
    const cs = estilo(e);
    return (parseFloat(cs.borderTopWidth) > 0 && alphaOf(cs.borderTopColor) > 0.05) ||
      alphaOf(cs.backgroundColor) > 0.02 || cs.backgroundImage !== 'none';
  };
  function piezasDeVista(v) {
    const H = innerHeight;
    const enPantalla = n => { const r = rect(n); return r.width > 2 && r.height > 2 && r.top < H - 8 && r.bottom > 0; };
    const doc = docDeVista(v);
    const raizV = doc === document ? v : doc.body;
    const c = [...raizV.querySelectorAll(doc === document ? SEL_PIEZAS : SEL_PIEZAS_EMB)]
      // (Tambo usa data-b en sus campos para otra cosa: esos nunca son piezas.)
      .filter(n => !n.closest('.resbar') && !(doc !== document && n.hasAttribute('data-b')) && enPantalla(n));
    // Solo las de más afuera: lo de adentro aparece con su bloque. El
    // encabezado es la excepción: se dibuja su franja y después cada pieza suya.
    return c.filter(n => !c.some(o => o !== n && o.contains(n) && !esContenedor(o)));
  }
  // Documento del tablero: el de la página, o el de su iframe (Ganadería, Tambo).
  function docDeVista(v) {
    const fr = v.querySelector('iframe');
    try { return fr && fr.contentDocument ? fr.contentDocument : document; } catch (e) { return document; }
  }
  // Un tablero embebido puede estar cargando (switchDashboard le cambia el src):
  // se espera a que su página termine de cargar y tenga el encabezado (8 s máx.).
  async function iframeListo(v) {
    const fr = v.querySelector('iframe');
    if (!fr) return true;
    for (let i = 0; i < 80; i++) {
      try {
        const d = fr.contentDocument;
        if (d && d.readyState === 'complete' && d.URL === fr.src && d.querySelector('.report-hero')) return true;
      } catch (e) { return false; }
      await sleep(100);
    }
    return false;
  }
  // Espera a que el tablero deje de cambiar (datos que llegan, gráficos que se
  // arman) antes de elegir las piezas: 250 ms sin cambios, 2,5 s como máximo.
  function quieto(v) {
    return new Promise(res => {
      let t = null; const t0 = performance.now();
      const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(fin, 250); if (performance.now() - t0 > 2500) fin(); });
      const fin = () => { mo.disconnect(); clearTimeout(t); res(); };
      const d = docDeVista(v);
      mo.observe(d === document ? v : d.body, { childList: true, subtree: true });
      t = setTimeout(fin, 250);
    });
  }
  function graficos(n, que) {
    const Ch = ((n.ownerDocument && n.ownerDocument.defaultView) || window).Chart;
    if (!Ch || !Ch.getChart) return;
    n.querySelectorAll('canvas').forEach(c => { const ch = Ch.getChart(c); if (ch) { try { que === 'reset' ? ch.reset() : ch.update(); } catch (e) {} } });
  }
  let preparadas = [];   // piezas tapadas (también las de los iframes)
  function revelarVistas() {
    raiz.classList.remove('ctx-vista-oculta');
    preparadas.forEach(n => { n.style.clipPath = ''; n.removeAttribute('data-vpz'); n.removeAttribute('data-b'); n.removeAttribute('data-c'); });
    preparadas = [];
  }
  const dibujarPieza = async (c, n, origen) => { await build(c, n, origen); graficos(n, 'update'); };
  // Tapa las piezas (cada una con su recorte) y destapa el tablero.
  function prepararPiezas(piezas) {
    piezas.forEach(n => {
      preparadas.push(n);
      n.setAttribute('data-vpz', '');
      n.setAttribute('data-b', tieneCaja(n) ? 'box' : 'text');
      if (esContenedor(n)) n.setAttribute('data-c', '#7dbaf8');
      n.style.clipPath = HIDDEN;
      graficos(n, 'reset');
    });
    raiz.classList.remove('ctx-vista-oculta');
  }
  async function armarVista(id) {
    const v = $(id);
    vistaActual = id;
    if (!(await iframeListo(v))) { raiz.classList.remove('ctx-vista-oculta'); return; }
    await quieto(v);
    if (vistaActiva() !== id) return;
    const piezas = piezasDeVista(v);
    if (!piezas.length) { raiz.classList.remove('ctx-vista-oculta'); return; }
    // Si la barra lateral todavía se está dibujando, se suma a esa tanda. Si la
    // barra está por arrancar (isotipo de carga, o esperando al panel), se espera.
    const porArrancar = () => vivo && (estado === 'intro' || (estado === 'panel' && !cadenaPanel.length));
    for (let i = 0; i < 80 && porArrancar(); i++) await sleep(100);
    if (vivo && estado === 'panel' && cadenaPanel.length && !panelCerrando) {
      prepararPiezas(piezas);
      const tanda = allDone(enOrden(piezas, dibujarPieza, cadenaPanel));
      vistaUnida = tanda;
      try { await tanda; } finally { if (vistaUnida === tanda) vistaUnida = null; }
      return;
    }
    // La barra ya está terminando: se espera y se dibuja aparte.
    while (vivo && estado === 'panel') await sleep(100);
    if (vistaActiva() !== id) return revelarVistas();
    if (vivo) return revelarVistas();   // otra animación en curso (cerrar sesión): sin animar
    reactivar(); estado = 'vista';
    const g = gen;
    prepararPiezas(piezas);
    await allDone(enOrden(piezas, dibujarPieza));
    if (g !== gen) return;
    await pausa(400);
    capaCur.classList.add('gone');
    await pausa(800);
    if (g !== gen) return;
    mostrarTodo();
  }
  // Se llama después de cada cambio de tablero (switchDashboard).
  function vistaMostrada() {
    const id = vistaActiva(), nombre = id.replace('view-', '');
    // Se cambió de tablero a mitad de un dibujo: se muestra todo y se corta.
    if (vistaActual && vistaActual !== id && vivo && estado === 'vista') { gen++; mostrarTodo(); }
    if (!VISTAS.includes(nombre) || vistasHechas.has(nombre) || innerWidth <= 900) {
      if (!vistaEnCola) raiz.classList.remove('ctx-vista-oculta');
      return;
    }
    vistasHechas.add(nombre);
    const tarea = armarVista(id).catch(e => { console.warn('[login-animacion] tablero sin animación:', e); revelarVistas(); });
    const actual = tarea.finally(() => { if (vistaEnCola === actual) vistaEnCola = null; });
    vistaEnCola = actual;
  }

  /* ---------- API para app.js e index.html ---------- */
  window.ctxLoginAnim = {
    // index.html avisa cómo se resolvió la sesión: 'app' (ya había sesión,
    // no se dibuja nada) o 'login' (hay que mostrar el login).
    sesion(quien) { resolverSesion(quien === 'app' ? 'app' : 'login'); },
    salir,
    // app.js avisa que mostró el panel: se dibuja la barra lateral.
    panel() { panelAvisado = true; },
    // app.js la espera antes de recargar al cerrar sesión.
    desarmarPanel,
    activa: () => vivo
  };

  /* ---------- arranque ---------- */
  async function arrancar() {
    try {
      cursors = COLORS.map((col, i) => new Cursor(col, i));
      requestAnimationFrame(frame);
      cursors.forEach(c => c.run());
      const quien = await intro();
      if (quien === 'app') { revelarLogin(); await esperarPanel(false); return; }
      if (!visible(el.screen)) { mostrarTodo(); return; }
      await viajarAlEncabezado();
      if (!vivo) return;
      stagger();
      await armar();
    } catch (e) {
      console.warn('[login-animacion] se muestra el login sin animación:', e);
      mostrarTodo();
    }
  }

  // Las funciones de app.js existen recién cuando terminaron de cargar los scripts.
  document.addEventListener('DOMContentLoaded', () => {
    originales = { switchAuthMode: window.switchAuthMode, doLogin: window.doLogin, doRegister: window.doRegister };
    if (typeof originales.switchAuthMode !== 'function' || typeof originales.doLogin !== 'function') { mostrarTodo(); return; }
    window.switchAuthMode = function (modo) {
      const m = modo === 'register' ? 'register' : 'login';
      if (!vivo || estado === 'intro' || estado === 'fin' || estado === 'saliendo' || estado === 'panel') return originales.switchAuthMode(m);
      if (estado === 'enviando') return cambiarAlInstante(m);
      if (estado === 'armando' || estado === 'cambiando') { pendiente = m; marcarPestanas(m); return; }
      cambiarModo(m);
    };
    if (typeof window.switchDashboard === 'function') {
      const origSwitch = window.switchDashboard;
      window.switchDashboard = function (view) {
        // Antes de mostrarlo, se tapa el tablero que se va a dibujar.
        if (VISTAS.includes(view) && !vistasHechas.has(view) && innerWidth > 900) raiz.classList.add('ctx-vista-oculta');
        try { return origSwitch.apply(this, arguments); }
        finally { vistaMostrada(); }
      };
    }
    window.doLogin = envolverEnvio('doLogin', 'Verificando credenciales…');
    if (typeof originales.doRegister === 'function') window.doRegister = envolverEnvio('doRegister', 'Creando tu cuenta…');
  });

  arrancar();
})();
