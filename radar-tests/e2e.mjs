// Prueba de extremo a extremo en Chromium. Ejecutar: node radar-tests/e2e.mjs
// Parte A: llamadas REALES a Groq y Apify con una clave falsa (comprueba conexión, CORS y manejo de errores).
// Parte B: flujo completo con respuestas simuladas que siguen los esquemas publicados por cada API
//          (solo para probar la app; estos datos de prueba no forman parte de la app).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // usa el Playwright global (NODE_PATH)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('../SUBIR-A-HOSTINGER/', import.meta.url).pathname;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(req.url.split('?')[0]));
  if (p.endsWith('/')) p += 'index.html';
  try { const b = await readFile(join(ROOT, p)); res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('no'); }
}).listen(8765);

const SHOTS = process.env.SHOTS || '/tmp';
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const browser = await chromium.launch({ proxy });
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errores = [];
page.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(`console: ${m.text()}`); });
page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('Mi guion de la pastelería') : d.accept()));

const tab = (t) => page.click(`#tabs button:has-text("${t}")`);
const idle = () => page.waitForFunction(() => !document.body.classList.contains('busy'), null, { timeout: 60000 });
const run = async (texto) => { await page.click(`button.btn:has-text("${texto}")`); await page.waitForTimeout(150); await idle(); };
const lastLog = () => page.$$eval('#activityLog li', (l) => l.slice(-6).map((x) => x.textContent).join('\n'));

// Datos de una versión anterior (base de datos v1) que la actualización debe conservar.
await page.goto('http://localhost:8765/radar/no-existe');
await page.evaluate(() => new Promise((res, rej) => {
  const T = ['projects', 'creators', 'reels', 'metric_snapshots', 'transcripts', 'annotations', 'comments', 'pain_mentions', 'pain_clusters', 'outputs', 'trends', 'runs'];
  const r = indexedDB.open('radar-dolores-reels', 1);
  r.onupgradeneeded = () => { for (const t of T) r.result.createObjectStore(t, { keyPath: 'id' }).createIndex('project_id', 'project_id'); };
  r.onsuccess = () => { const tx = r.result.transaction(['projects', 'reels', 'outputs'], 'readwrite');
    tx.objectStore('projects').put({ id: 'p_viejo', tema: 'Proyecto antiguo', created_at: '2026-11-10T00:00:00Z' });
    tx.objectStore('reels').put({ id: 'p_viejo:ig:OLD1', project_id: 'p_viejo', plataforma: 'instagram', url: 'https://www.instagram.com/reel/OLD1/', views: 777, caption: 'reel antiguo' });
    tx.objectStore('outputs').put({ id: 'out_viejo', project_id: 'p_viejo', tipo: 'servicio', creado: '2026-11-11T00:00:00Z', generado_por: 'Groq', formula_version: 'v1', contenido_json: { cluster: 'Dolor antiguo', frase_oferta: 'Oferta guardada antes', citas: [], metricas: { autores: 15, intensidad: 4, pago: 0.2, pain_score: 0.7 }, entregables: [] } });
    tx.oncomplete = () => { r.result.close(); res(); }; };
  r.onerror = () => rej(r.error);
}));
await page.goto('http://localhost:8765/radar/');
await page.waitForSelector('h2:has-text("Claves de acceso")');
assert.ok((await page.locator('#projectSel option').allTextContents()).includes('Proyecto antiguo'), 'el proyecto de la versión anterior sigue ahí');
console.log('OK actualización: los datos guardados con la versión anterior se conservan');
console.log('OK arranca en Configuración cuando faltan claves');

// ---------- Parte A: red real ----------
const keyInput = (n) => page.locator(`input[aria-label="Clave de ${n}"]`);
for (const [nombre, patron] of [['Groq', /401|Invalid API Key/i], ['Apify', /401|token|authentication/i]]) {
  await keyInput(nombre).fill('clave-falsa-de-prueba');
  await keyInput(nombre).blur();
  const card = page.locator('section.card', { hasText: 'Claves de acceso' });
  const idx = nombre === 'Apify' ? 0 : 1;
  await card.locator('button:has-text("Probar")').nth(idx).click();
  const bad = card.locator('.note.bad', { hasText: nombre }).first();
  await bad.waitFor({ timeout: 30000 });
  const txt = await bad.textContent();
  assert.match(txt, patron, `${nombre}: ${txt}`);
  console.log(`OK red real · ${nombre} rechaza la clave falsa → "${txt.slice(0, 90)}"`);
  await keyInput(nombre).fill(''); await keyInput(nombre).blur();
}

// ---------- Parte B: flujo completo con respuestas simuladas ----------
const NOW = Date.now(), DAY = 86400000;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const igReels = (user, base) => Array.from({ length: 36 }, (_, i) => ({
  shortCode: `${user}${i}`, ownerUsername: user, timestamp: new Date(NOW - (i * 3 + 1) * DAY).toISOString(),
  videoPlayCount: i === 9 ? base * 22 : i === 14 ? base * 4 : base + ((i * 7919) % base), likesCount: i === 5 ? -1 : 300 + i, commentsCount: 20 + i,
  videoDuration: 31.5, caption: `Caption ${i} de ${user}`, videoUrl: `https://cdn.example/${user}${i}.mp4`, isPinned: false,
}));
let lastRunInput = null; const runs = {}; let notasPorVideo = 0, versionesConNota = 0, versionesSinNota = 0; let videoDescargas = 0, geminiCalls = 0, idiomaStt = 'spanish', propuestasVistas = 0;
await page.route('https://api.apify.com/**', async (route) => {
  const req = route.request(); const u = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  assert.equal(req.headers().authorization, 'Bearer apify_test');
  let m;
  if ((m = u.pathname.match(/\/acts\/([^/]+)\/runs$/))) {
    lastRunInput = req.postDataJSON(); const id = `run${Object.keys(runs).length}`; runs[id] = { actor: m[1], input: lastRunInput };
    assert.ok(Number(u.searchParams.get('maxTotalChargeUsd')) > 0, 'tope de gasto');
    return json(route, { data: { id, status: 'RUNNING', defaultDatasetId: `ds_${id}` } }, 201);
  }
  if ((m = u.pathname.match(/\/actor-runs\/(\w+)$/))) return json(route, { data: { id: m[1], status: 'SUCCEEDED', defaultDatasetId: `ds_${m[1]}`, finishedAt: new Date().toISOString(), usageTotalUsd: 0.12 } });
  if (u.pathname.startsWith('/v2/key-value-stores/kv1/records/')) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: { 'access-control-allow-origin': '*' }, body: Buffer.alloc(300000, 7) });
  if ((m = u.pathname.match(/\/datasets\/ds_(\w+)\/items$/))) {
    const { actor, input } = runs[m[1]];
    if (actor === 'apify~instagram-profile-scraper' && input.usernames.includes('pegado.uno')) return json(route, [{ username: 'pegado.uno', followersCount: 50000 }, { username: 'pegado.dos', followersCount: 10000 }]);
    if (actor === 'apify~instagram-profile-scraper') return json(route, [{ username: 'ana.coach', followersCount: 8000, private: false }, { username: 'grande', followersCount: 2000000 }, { error: 'not_found', errorDescription: 'Profile does not exist' }]);
    if (actor === 'apify~instagram-reel-scraper') {
      if (input.includeDownloadedVideo) { // "Crear mi versión": descarga el video del reel elegido
        assert.equal(input.username.length, 1); const code = input.username[0].match(/reel\/([^/]+)/)[1]; videoDescargas++;
        return json(route, [{ shortCode: code, ownerUsername: 'pegado.uno', timestamp: new Date(NOW - 40 * DAY).toISOString(), videoPlayCount: 1500000, likesCount: 90000, commentsCount: 800, videoDuration: 31.5, caption: 'Caption del pegado', downloadedVideo: `https://api.apify.com/v2/key-value-stores/kv1/records/video-${code}` }]);
      }
      if (input.username.every((x) => /instagram\.com\/reel\//.test(x))) { // reels pegados por enlace
        if (input.username.length === 1) { const code = input.username[0].match(/reel\/([^/]+)/)[1]; return json(route, [{ shortCode: code, ownerUsername: 'humor.cuenta', timestamp: new Date(NOW - 30 * DAY).toISOString(), videoPlayCount: 4000000, likesCount: 300000, commentsCount: 5000, videoDuration: 17, caption: 'Cuando pides un café 😂' }]); }
        assert.deepEqual(input.username, ['https://www.instagram.com/reel/PEG1/', 'https://www.instagram.com/reel/PEG2/']);
        return json(route, [
          { shortCode: 'PEG1', ownerUsername: 'pegado.uno', timestamp: new Date(NOW - 400 * DAY).toISOString(), videoPlayCount: 1200000, likesCount: 80000, commentsCount: 700, videoDuration: 31.5, caption: 'Caption del pegado', videoUrl: 'https://cdn.example/peg1.mp4' },
          { shortCode: 'PEG2', ownerUsername: 'pegado.dos', timestamp: new Date(NOW - 2 * DAY).toISOString(), videoPlayCount: 300000, likesCount: -1, commentsCount: 90, videoDuration: 20, caption: 'Otro', videoUrl: 'https://cdn.example/peg2.mp4' },
        ]);
      }
      assert.deepEqual(input.username, ['ana.coach', 'grande']); assert.equal(input.resultsLimit, 36); return json(route, [...igReels('ana.coach', 9000), ...igReels('grande', 400000).slice(0, 10), { error: 'not_found' }]);
    }
    if (actor === 'apify~instagram-comment-scraper') return json(route, Array.from({ length: 18 }, (_, i) => ({ id: `ig${i}`, text: `Me pasa igual, llevo meses sin conseguir clientes y ya pagué ${100 + i} euros por un curso que no sirvió`, ownerUsername: `iguser${i}`, timestamp: new Date(NOW - 20 * DAY).toISOString(), postUrl: input.directUrls[0] })));
  }
  return json(route, { error: { message: `ruta no simulada ${u.pathname}` } }, 500);
});
const palabras = 'Si eres coach y publicas cada día pero nadie te escribe, mira esto. El error es hablar de ti y no de su problema. Cambia la primera frase por su dolor exacto. Sígueme para ver el ejemplo.'.split(' ');
await page.route('https://api.groq.com/openai/v1/audio/transcriptions', (route) => {
  const body = route.request().postData() || '';
  assert.ok(/name="url"\s+https:\/\/cdn\.example\//.test(body) || /name="file"; filename="reel\.mp4"/.test(body), 'URL o archivo de video'); assert.match(body, /verbose_json/); assert.match(body, /timestamp_granularities\[\]"\s+word/);
  return json(route, { text: palabras.join(' '), language: idiomaStt, duration: 31.5, words: palabras.map((w, i) => ({ word: w, start: i * 0.45, end: i * 0.45 + 0.4 })) });
});
let llmCalls = 0;
await page.route('https://api.groq.com/openai/v1/chat/completions', (route) => {
  const b = route.request().postDataJSON(); const u = b.messages[1].content; llmCalls++;
  assert.equal(b.temperature, 0); assert.equal(b.response_format.type, 'json_object');
  let out;
  if (u.includes('cada palabra numerada')) out = { segmentos: [
    { w_inicio: 0, w_fin: 2, seccion: 'gancho', funcion: 'IDE', palabras_gatillo: ['Si eres coach'], mecanismo: 'Nombra a la audiencia', por_que_engancha: 'El coach se reconoce en "Si eres coach"', patron_reutilizable: 'Si eres [audiencia]', confianza: 0.9 },
    { w_inicio: 3, w_fin: 12, seccion: 'gancho', funcion: 'DOL', palabras_gatillo: ['nadie te escribe', 'palabra inventada'], mecanismo: 'Agita el dolor', por_que_engancha: 'Describe publicar sin respuesta', patron_reutilizable: 'y [acción diaria] pero [resultado ausente], mira esto', confianza: 0.85 },
    { w_inicio: 13, w_fin: 23, seccion: 'desarrollo', funcion: 'NEG', palabras_gatillo: ['El error'], mecanismo: 'Señala un error', por_que_engancha: 'Nombra el fallo', patron_reutilizable: 'El error es hablar de ti y no de su problema', confianza: 0.8 },
    { w_inicio: 24, w_fin: 31, seccion: 'resolucion', funcion: 'ESP', palabras_gatillo: ['primera frase'], mecanismo: 'Da un paso concreto', por_que_engancha: 'Es accionable', patron_reutilizable: 'Cambia [elemento] por [dolor exacto de la audiencia]', confianza: 0.8 },
    { w_inicio: 32, w_fin: 36, seccion: 'cta', funcion: 'CTA', palabras_gatillo: ['Sígueme'], mecanismo: 'Pide seguir', por_que_engancha: 'Promete el ejemplo', patron_reutilizable: 'Sígueme para ver [recurso prometido]', confianza: 0.9 },
    { w_inicio: 50, w_fin: 60, funcion: 'CUR' },
  ] };
  else if (u.includes('consultas de búsqueda')) out = { consultas: ['no consigo clientes por instagram', 'como vender coaching online'] };
  else if (u.includes('Comentarios reales')) {
    const lines = [...u.matchAll(/^\[(\d+)\] (.*)$/gm)];
    out = { dolores: lines.map(([, i, t]) => /sin conseguir clientes|no consigo clientes/.test(t)
      ? { i: Number(i), cita: (t.match(/llevo meses sin conseguir clientes|no consigo clientes/) || [''])[0], dolor_normalizado: 'no consigue clientes pese a publicar', emocion: 'frustración', intensidad: 4, senal_pago: /pagué/.test(t), evidencia_pago: (t.match(/pagué \d+ euros por un curso/) || [''])[0], solucion_intentada: '', tipo_necesidad: 'aprender' }
      : { i: Number(i), cita: 'esta cita no existe en el comentario', dolor_normalizado: 'inventado', intensidad: 5, senal_pago: false }) };
  } else if (u.includes('Dolores a clasificar')) out = { asignaciones: [...u.matchAll(/^\[(\d+)\] /gm)].map(([, i]) => ({ i: Number(i), grupo: 'No consigue clientes aunque publica' })) };
  else if (u.includes('Redacta la oferta')) out = { audiencia: 'Coaches de salud', dolor_literal: 'frase que nadie dijo', resultado_medible: '3 llamadas de venta', tiempo: '30 días', mecanismo: 'Guion de dolor exacto', objecion_principal: 'publicar más', frase_oferta: 'Coaches que sufren…', entregables: ['Plantilla'], precio_prueba_hipotesis: '47 € como hipótesis' };
  else if (u.includes('Escribe un guion original')) { const ids = [...u.matchAll(/^(P\d+) \|/gm)].map((x) => x[1]); out = { filas: [
    { t_inicio_s: 0, t_fin_s: 3, texto_hablado: 'Si eres coach de salud, esto te interesa', texto_pantalla: 'Coach de salud', indicacion_visual: 'Rostro a cámara', funcion: 'IDE', patron_id: ids[0] },
    { t_inicio_s: 3, t_fin_s: 20, texto_hablado: 'Publicas a diario y llevas meses sin clientes', texto_pantalla: 'Meses sin clientes', indicacion_visual: 'Corte', funcion: 'DOL', patron_id: ids[1] },
    { t_inicio_s: 20, t_fin_s: 28, texto_hablado: 'Sígueme y te enseño la plantilla', texto_pantalla: 'Sígueme', indicacion_visual: 'Señala', funcion: 'CTA', patron_id: 'P99' },
  ], caption: 'Meses publicando sin clientes #coaching #ventas' }; }
  else if (u.includes('Traduce al español')) {
    const ids = [...u.matchAll(/^(B\d+) \| dice/gm)].map((x) => x[1]);
    out = { idioma_origen: 'inglés', texto_es: 'Si eres coach y publicas cada día pero nadie te escribe, mira esto (traducido).', tomas: ids.map((id) => ({ id, dice_es: `Traducción de ${id}`, pantalla_es: id === 'B1' ? 'EL ERROR (es)' : '' })) };
  }
  else if (u.includes('Escribe un prompt por clip')) {
    assert.match(u, /Gemini Omni Flash 1\.2/); assert.match(u, /Speaker A/); assert.match(u, /Escribe TODO el prompt en español/); assert.ok(!/en inglés/.test(u));
    out = { personajes: [{ nombre: 'Policía', descripcion: 'Uniforme azul, gafas de sol' }], clips: [...u.matchAll(/^CLIP (\d+) /gm)].map(([, n]) => ({ clip: Number(n), prompt: `Video vertical 9:16 de ${n}0 segundos. Persecución policial de noche, dolly lento hacia atrás, a la altura de los ojos. Speaker A: "Otra vez él". Sonido de sirenas y motor.` })), notas: ['Genera cada clip por separado y únelos en CapCut.'] };
  }
  else if (u.includes('Crea una SERIE')) {
    const n = [...u.matchAll(/^EPISODIO (\d+) /gm)].length;
    assert.match(u, /EPISODIO 2[\s\S]*NOTA DEL USUARIO PARA ESTE EPISODIO[\s\S]*Agregar: Que salga una clienta feliz/); assert.match(u, /Promesa: Aprender a vender en 7 días/); assert.match(u, /ecuación de valor/); assert.match(b.messages[0].content, /Hormozi/);
    const comps = ['resultado', 'probabilidad', 'tiempo', 'esfuerzo'];
    out = { titulo_serie: '7 días vendiendo sin vender', arco: 'Del problema a la solución', promesa_final: 'Vendes sin parecer pesada', episodios: Array.from({ length: n }, (_, i) => ({ n: i + 1, titulo: `Día ${i + 1}`, rol_en_serie: i ? 'desarrollo' : 'apertura', ecuacion: { componente: comps[i % 4], como: 'Muestra un caso real' }, que_no_tocar: 'El giro del segundo 2', adaptacion: { dialogos: [{ toma: 'B1', original: 'Si eres coach', nuevo: 'Si vendes por WhatsApp' }], personajes: 'La clienta pasa a ser una emprendedora', otros: '' }, gancho: '¿Te ha pasado?', cta_siguiente: 'Mañana, el error 2', caption: `Día ${i + 1} #serie` })) };
  }
  else if (u.includes('MI VERSIÓN de este reel')) {
    if (u.includes('PROPUESTAS DEL USUARIO')) { propuestasVistas++; assert.match(u, /pastelería/); assert.match(u, /VERSIÓN ACTUAL/); }
    const ids = [...u.matchAll(/^(B\d+) \| /gm)].map((x) => x[1]);
    assert.ok(ids.length >= 3, 'el prompt lista las tomas del original'); assert.match(u, /pantalla grabada/); assert.match(u, /Creo bots de WhatsApp/);
    assert.match(u, /PERSONAJES DEL ORIGINAL[\s\S]*dueña de cafetería/);
    if (u.includes('NOTA DEL USUARIO')) { assert.match(u, /NOTA DEL USUARIO[\s\S]*Mantener del video: La dueña detrás de la barra[\s\S]*Cómo quiero el guion: Tono divertido/); versionesConNota++; } else versionesSinNota++; assert.match(u, /ESTILO OBLIGATORIO: Cotidiano y familiar[\s\S]*Prohibido[^.]*robots/);
    const robot = u.includes('PROPUESTAS DEL USUARIO');
    out = { personajes: [{ original: 'dueña de cafetería', tu_version: 'dueña de pastelería con delantal' }], filas: ids.map((id, k) => ({ toma: id, que_grabas: robot && k === 0 ? 'Un robot humanoide atiende el mostrador' : k === 1 ? 'Grabación de pantalla de mi panel de bots' : 'Primer plano a cámara', edicion: 'Corte seco y subtítulos palabra a palabra', texto_hablado: k === ids.length - 1 ? 'Escríbeme BOT y te monto el tuyo' : k === 1 ? 'Así contesta tu bot mientras duermes' : 'Si tu negocio responde tarde, pierdes ventas', texto_pantalla: k === 1 ? 'BOT 24/7' : '', funcion: k === ids.length - 1 ? 'CTA' : k === 1 ? 'ESP' : 'DOL', que_cambia: 'Herramienta y beneficio de mi servicio' })),
      caption: 'Tu negocio vende mientras duermes #ia #whatsapp', actualizaciones: [{ original: 'Herramienta Vieja 1.0', actual: 'Herramienta Nueva 3', motivo: 'la anterior se retiró', verificar: true }], lista_de_grabacion: ['Grabar pantalla del panel'], que_ensena: 'Cómo responde un bot de WhatsApp' };
  }
  else if (u.includes('RÉPLICA EXACTA')) {
    assert.ok(!/Conseguir clientes|Creo bots|Coaches de salud/.test(u), 'la réplica no usa nada del proyecto');
    if (u.includes('La dueña detrás de la barra')) { assert.doesNotMatch(u, /Una toma final en mi local/, 'cada video usa solo su propia nota'); notasPorVideo++; }
    else if (u.includes('NOTA DEL USUARIO')) { assert.match(u, /Agregar: Una toma final en mi local/); notasPorVideo++; }
    const ids = [...u.matchAll(/^(B\d+) \| /gm)].map((x) => x[1]);
    const gancho = u.includes('CIERRE CON GANCHO');
    const cta = gancho ? { que_grabas: 'Primer plano', texto_hablado: 'Sígueme para la parte 2', texto_pantalla: 'Parte 2 →', duracion_s: 2 } : null;
    const vari = (n) => ({ titulo: `Variación ${n}: versión policía`, idea: 'Contarlo desde el policía', que_cambia: 'Punto de vista', por_que_puede_funcionar: 'Mantiene el giro en el segundo 2', filas: [{ t_inicio_s: 0, t_fin_s: 2, que_grabas: 'Cámara del coche', texto_hablado: 'Otra vez él' }, { t_inicio_s: 2, t_fin_s: 8, que_grabas: 'Persecución', texto_hablado: 'No puede ser' }], cta, caption: 'POV #gta' });
    out = { replica: { resumen: 'Persecución en GTA con giro final', necesitas: ['GTA V', 'Editor Rockstar', 'CapCut'], filas: ids.map((id, k) => ({ toma: id, que_grabas: `Modo director, cámara ${k + 1}`, como_editar: 'Corte seco y zoom', consejo: 'El giro justo en el segundo 2' })), cta, caption: 'Esto pasó de verdad #gta' }, variaciones: [vari(1), vari(2), vari(3)] };
  }
  else if (u.includes('3 RÉPLICAS')) {
    const ids = [...u.matchAll(/^(B\d+) \| /gm)].map((x) => x[1]);
    const gancho = u.includes('MODO GANCHO ACTIVADO'); if (gancho) assert.match(u, /bots de WhatsApp para restaurantes/);
    const cta = gancho ? { que_grabas: 'Primer plano', texto_hablado: 'Por eso hice un bot que entiende los pedidos. Escríbeme BOT', texto_pantalla: 'Escribe BOT', duracion_s: 3 } : null;
    const rep = (n) => ({ titulo: `Réplica ${n}: el pedido en la farmacia`, situacion: `Situación ${n}`, filas: ids.map((id, k) => ({ toma: id, que_grabas: k ? 'Plano medio' : 'Primer plano', que_pasa: `Paso ${k + 1}`, texto_hablado: `Frase nueva ${n}-${k}`, texto_pantalla: k === 0 ? 'Yo pidiendo' : '', edicion: 'Zoom' })), cta, caption: 'Nos pasa a todos #humor' });
    const vari = (n) => ({ titulo: `Variación ${n}`, situacion: 'Desde el punto de vista del barista', que_cambia: 'Punto de vista', filas: [{ t_inicio_s: 0, t_fin_s: 2, que_grabas: 'Detrás de la barra', texto_hablado: 'Otra mañana más' }, { t_inicio_s: 2, t_fin_s: 9, que_grabas: 'Cliente', texto_hablado: 'Llega el pedido imposible' }], cta, caption: 'POV #humor' });
    out = { replicas: [rep(1), rep(2), rep(3)], variaciones: [vari(1), vari(2)] };
  }
  else out = { hashtags: ['coaching'] };
  return json(route, { model: b.model, choices: [{ message: { content: JSON.stringify(out) } }], usage: { total_tokens: 900 } });
});
await page.route('https://generativelanguage.googleapis.com/**', (route) => {
  const req = route.request(); const u = new URL(req.url());
  if (req.method() === 'GET') return json(route, { models: ['gemini-flash-latest', 'gemini-flash-lite-latest'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) });
  geminiCalls++;
  assert.equal(u.searchParams.get('key'), 'gem_test'); assert.match(u.pathname, /gemini-flash-latest:generateContent$/);
  const b = req.postDataJSON(); const part = b.contents[0].parts[0].inlineData;
  assert.equal(part.mimeType, 'video/mp4'); assert.equal(Buffer.from(part.data, 'base64').length, 300000, 'el video llega completo a Gemini');
  const out = { global: { personajes: [{ rol: 'dueña de cafetería', descripcion: 'mujer de unos 35 años con delantal, detrás de la barra', como_habla: 'rápido y con humor' }], tipo_contenido: 'entretenimiento', premisa: 'Pedir algo y que salga todo mal', estructura: 'expectativa → malentendido → reacción exagerada', giro: 'El barista entiende otra cosa', emocion: 'risa e identificación', por_que_funciona: ['Situación que todos vivimos', 'El giro llega en el segundo 2', 'La reacción final invita a etiquetar a alguien'], loop: 'La última frase conecta con la primera', audio_tendencia: 'Sonido de tendencia "oh no"', formato: 'Persona a cámara que alterna con grabación de pantalla', subtitulos: 'Palabra a palabra, amarillos, centro', musica: 'Lo-fi suave', gancho_visual: 'Señala a cámara con texto ERROR', que_ensena: 'Cómo escribir la primera frase', herramientas_mencionadas: [{ nombre: 'Herramienta Vieja 1.0', para_que: 'escribir' }], llamado_accion: 'Seguir la cuenta' },
    tomas: [
      { t_inicio_s: 0, t_fin_s: 1.4, plano: 'primer plano a cámara', que_se_ve: 'Señala a cámara', texto_en_pantalla: 'EL ERROR', edicion: 'zoom rápido', audio: 'voz', voz: 'Si eres coach', funcion_narrativa: 'gancho', por_que_funciona: 'Promete un error que el espectador podría estar cometiendo' },
      { t_inicio_s: 1.4, t_fin_s: 10.8, plano: 'pantalla grabada del móvil', que_se_ve: 'Desplaza un perfil', texto_en_pantalla: 'Nadie te escribe', edicion: 'flecha y círculo', audio: 'voz y música', voz: '' },
      { t_inicio_s: 10.8, t_fin_s: 17, plano: 'primer plano a cámara', que_se_ve: 'Habla y señala abajo', texto_en_pantalla: '', edicion: 'corte seco', audio: 'voz', voz: '' },
      { t_inicio_s: 16, t_fin_s: 99, plano: 'solapada' },
    ] };
  return json(route, { modelVersion: 'gemini-flash-latest', candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
});
await page.route('https://www.googleapis.com/youtube/v3/**', (route) => {
  const u = new URL(route.request().url()); assert.equal(u.searchParams.get('key'), 'yt_test');
  if (u.pathname.endsWith('/search')) return json(route, { items: [{ id: { videoId: `v_${u.searchParams.get('q').length}` }, snippet: { title: 'Cómo conseguir clientes', channelTitle: 'Canal' } }] });
  const vid = u.searchParams.get('videoId');
  return json(route, { items: Array.from({ length: 20 }, (_, i) => ({ snippet: { videoId: vid, topLevelComment: { id: `${vid}_c${i}`, snippet: { videoId: vid, textOriginal: i % 4 === 3 ? 'Gran video, gracias' : `Yo publico todos los días y no consigo clientes, caso ${i}`, authorChannelId: { value: `UC${vid}${i}` }, publishedAt: new Date(NOW - 40 * DAY).toISOString() } } } })) });
});

for (const [n, v] of [['Apify', 'apify_test'], ['Groq', 'gsk_test'], ['YouTube Data API', 'yt_test'], ['Gemini', 'gem_test']]) { await keyInput(n).fill(v); await page.waitForTimeout(150); }
// Las claves persisten: se guardan al escribir y siguen ahí tras cerrar y volver a abrir la app.
await page.reload(); await page.waitForSelector('#tabs button[aria-current="page"]:has-text("1 · Proyecto")');
await tab('Configuración'); await page.waitForSelector('h2:has-text("Claves de acceso")');
assert.equal(await keyInput('Apify').inputValue(), 'apify_test'); assert.equal(await keyInput('Groq').inputValue(), 'gsk_test');
assert.match(await page.locator('section.card', { hasText: 'Claves de acceso' }).textContent(), /4 clave\(s\) guardada\(s\) en este navegador/);
const page2 = await ctx.newPage(); await page2.goto('http://localhost:8765/radar/'); await page2.waitForSelector('#tabs button[aria-current="page"]:has-text("1 · Proyecto")');
await page2.close();
console.log('OK las claves persisten tras recargar y al abrir la app en otra pestaña (ya no arranca en Configuración)');

await tab('1 · Proyecto');
await page.fill('input[placeholder^="Ej.: automatizar"]', 'Conseguir clientes para coaches de salud');
await page.fill('input[placeholder^="Ej.: creo bots"]', 'Creo bots de WhatsApp con IA para coaches');
await page.fill('input[placeholder^="Ej.: dueños"]', 'Coaches de salud que venden por Instagram');
await page.click('button:has-text("Crear proyecto")');
await page.waitForSelector('h2:has-text("Referentes")');
for (const hdl of ['@Ana.Coach', 'https://www.instagram.com/grande/', 'noexiste']) { await page.fill('input[aria-label="Usuario del referente"]', hdl); await page.click('button:has-text("Añadir referente")'); await page.waitForTimeout(200); }
assert.equal(await page.locator('section.card:has(h2:has-text("Referentes")) tbody tr').count(), 3);
console.log('OK proyecto y 3 referentes');

await tab('2 · Reels virales');
// Opción 1: reels pegados por enlace (de cualquier fecha)
await page.fill('textarea[placeholder^="https://www.instagram.com/reel/"]', 'https://www.instagram.com/reel/PEG1/?igsh=abc\nhttps://instagram.com/pegado.dos/reel/PEG2/\nhttps://www.instagram.com/pegado.uno/\nhola');
await run('Traer estos reels');
const opc1 = page.locator('section.card:has(h2:has-text("Opción 1"))');
assert.equal(await opc1.locator('tbody tr').count(), 2, await lastLog());
const t1 = await opc1.textContent();
assert.match(t1, /1\.200\.000/); assert.match(t1, /24,0×/); assert.match(t1, /oculto/);
assert.match(await page.$$eval('#activityLog li', (l) => l.map((x) => x.textContent).join('\n')), /no son enlaces de reel[^\n]*pegado\.uno\/, hola/);
console.log('OK reels por enlace: 2 traídos (uno de hace 400 días y otro de 2 días), enlaces inválidos ignorados, seguidores y vistas÷seguidores');

// Crear mi versión: descarga el video, transcribe, Gemini mira las tomas y escribe la versión adaptada
// Nota SOLO de este video (se guarda en el video)
await opc1.locator('tbody tr').first().locator('button:has-text("Ver / añadir nota")').click();
await page.waitForSelector('#reelDetail details.nota');
await page.fill('#reelDetail textarea[aria-label^="Qué quiero mantener del video"]', 'La dueña detrás de la barra');
await page.fill('#reelDetail textarea[aria-label^="Cómo quiero el guion"]', 'Tono divertido y que hable yo a cámara');
await page.waitForTimeout(500);
await page.reload(); await page.waitForSelector('h2:has-text("Opción 1")');
assert.match(await opc1.locator('tbody tr').first().textContent(), /📝 con nota/);
assert.doesNotMatch(await opc1.locator('tbody tr').nth(1).textContent(), /📝 con nota/, 'el otro video no tiene nota');
await opc1.locator('tbody tr').first().locator('button:has-text("Ver / nota")').click();
assert.equal(await page.locator('#reelDetail textarea[aria-label^="Qué quiero mantener del video"]').inputValue(), 'La dueña detrás de la barra', 'la nota sigue tras recargar');
await opc1.locator('tbody tr').first().locator('button:has-text("Crear mi versión")').click();
await page.waitForTimeout(200); await idle();
await page.waitForSelector('#miVersion');
assert.equal(videoDescargas, 1); assert.equal(geminiCalls, 1); assert.equal(versionesConNota, 1, 'la primera versión usó la nota de su video');
const ver = await page.locator('#miVersion').textContent();
assert.match(ver, /Tu versión para Instagram Reels/); assert.match(ver, /Misma estructura que el original: 3 tomas, 17 s/, ver.slice(0, 800));
assert.match(ver, /pantalla grabada del móvil/); assert.match(ver, /Grabación de pantalla de mi panel de bots/); assert.match(ver, /Escríbeme BOT/);
assert.match(ver, /Herramienta Vieja 1\.0 → Herramienta Nueva 3/); assert.match(ver, /Comprueba que sigan vigentes/);
const det = await page.locator('#reelDetail').textContent();
assert.match(ver, /Tu nota: Mantener: La dueña detrás de la barraCómo: Tono divertido/);
assert.match(ver, /Personajes \(se mantienen del original\)[\s\S]*dueña de pastelería con delantal/);
assert.match(det, /Cómo está hecho \(toma a toma\)/); assert.match(det, /Personajes: dueña de cafetería/); assert.match(det, /Palabra a palabra, amarillos/); assert.match(det, /«EL ERROR»/); assert.match(det, /1,8 cortes \/ 10 s/);
assert.match(await page.$$eval('#activityLog li', (l) => l.map((x) => x.textContent).join('\n')), /Video recibido en memoria \(0\.3 MB/);
await page.locator('#reelDetail').screenshot({ path: `${SHOTS}/detalle.png` });
await page.locator('#miVersion').screenshot({ path: `${SHOTS}/mi-version.png` });
console.log('OK crear mi versión: video descargado → transcripción → Gemini toma a toma → guion espejo validado con actualización de herramienta');

// El video queda guardado: se ve en la app y una segunda versión no paga otra descarga.
assert.equal(await page.locator('#reelDetail video').count(), 1);
await page.click('#reelDetail button:has-text("Volver a analizar")'); await page.waitForTimeout(200); await idle();
await page.click('#reelDetail button:has-text("Crear otra versión")'); await page.waitForTimeout(200); await idle();
assert.equal(videoDescargas, 1, 'no se vuelve a descargar el video'); assert.equal(await page.locator('#miVersion > section').count(), 2, 'las dos versiones quedan guardadas');
assert.match(await page.$$eval('#activityLog li', (l) => l.map((x) => x.textContent).join('\n')), /Uso el video ya guardado \(sin coste de Apify\)/);
console.log('OK el video se guarda: se reproduce en la app, se reutiliza sin pagar y las versiones se acumulan');

// Editar a mano y rehacer con propuestas
const ed = page.locator('#miVersion details:has-text("Editar este guion")').first();
await ed.locator('summary').click();
await ed.locator('textarea[aria-label="texto_hablado de B1"]').fill('Mi frase editada a mano');
await ed.locator('button:has-text("Guardar mis cambios")').click(); await page.waitForTimeout(200); await idle();
assert.equal(await page.locator('#miVersion > section').count(), 3, 'la edición se guarda como versión nueva');
assert.match(await page.locator('#miVersion > section').first().textContent(), /Mi frase editada a mano/);
const ed2 = page.locator('#miVersion details:has-text("Editar este guion")').first();
await ed2.locator('summary').click();
await ed2.locator('textarea[placeholder^="Ej.: el gancho más directo"]').fill('Cambia el ejemplo por una pastelería');
await ed2.locator('button:has-text("Rehacer con mis propuestas")').click(); await page.waitForTimeout(200); await idle();
assert.equal(propuestasVistas, 1); assert.equal(await page.locator('#miVersion > section').count(), 4);
assert.match(await page.locator('#miVersion > section').first().textContent(), /B1: usa imágenes que no están en el original \(robot, humanoide\)/, 'se marca un robot que no estaba en el original');
// Guardar lo editado en "Mis guiones"
const ed3 = page.locator('#miVersion details:has-text("Editar este guion")').nth(1);
await ed3.locator('summary').click();
await ed3.locator('textarea[aria-label="texto_hablado de B1"]').fill('Frase para mi guion guardado');
await ed3.locator('button:has-text("Guardar en Mis guiones")').click();
await page.waitForSelector('button:has-text("✓ Guardado en Mis guiones")');
console.log('OK mi versión: conserva personajes, estilo cotidiano (marca robots), se edita, se rehace con propuestas y se guarda en Mis guiones');

// Opción 2: ranking de referentes
await page.fill('section.card:has(h2:has-text("Opción 2")) input[type=number]', '36'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
await run('Revisar 3 cuenta(s)');
const rows = page.locator('section.card:has(h2:has-text("Opción 2")) .tableWrap').nth(1).locator('tbody tr');
assert.equal(await rows.count(), 10, await lastLog());
const primera = await rows.first().textContent();
assert.match(primera, /Mega-viral/); assert.match(primera, /@ana\.coach/);
const orden1 = await rows.allTextContents();
await page.reload(); await page.waitForSelector('h2:has-text("Opción 2")');
assert.deepEqual(await page.locator('section.card:has(h2:has-text("Opción 2")) .tableWrap').nth(1).locator('tbody tr').allTextContents(), orden1);
await page.screenshot({ path: `${SHOTS}/reels.png`, fullPage: true });
console.log('OK ranking de referentes: top 10 con Mega-viral primero, idéntico tras recargar');

// Lote: marcar varios videos y analizarlos o crear sus versiones de una vez
const dAntesLote = videoDescargas;
await page.locator('section.card:has(h2:has-text("Opción 1")) tbody tr').nth(1).locator('input[aria-label="Marcar este video"]').check();
await page.locator('section.card:has(h2:has-text("Opción 2")) .tableWrap').nth(1).locator('tbody tr').nth(1).locator('input[aria-label="Marcar este video"]').check();
assert.match(await page.locator('#lote').textContent(), /2 videos marcados/);
await page.click('#lote button:has-text("Analizar marcados")'); await page.waitForTimeout(200); await idle();
const logLote = await page.$$eval('#activityLog li', (l) => l.map((x) => x.textContent).join('\n'));
assert.match(logLote, /\[1\/2\][\s\S]*\[2\/2\][\s\S]*2 de 2 listos/);
assert.equal(videoDescargas, dAntesLote + 2, 'se analizaron los 2 marcados');
assert.match(await page.locator('#lote').textContent(), /Marca videos con la casilla/, 'al terminar se desmarcan');
await page.locator('section.card:has(h2:has-text("Opción 1")) thead input[aria-label="Marcar todos"]').check(); await page.waitForTimeout(200);
assert.match(await page.locator('#lote').textContent(), /2 videos marcados/);
const versionesAntes = await page.$$eval('section.card:has(h2:has-text("Opción 1")) tbody tr', (rs) => rs.filter((r) => /versión creada/.test(r.textContent)).length);
await page.click('#lote button:has-text("Crear mi versión de los marcados")'); await page.waitForTimeout(200); await idle();
assert.match(await page.$$eval('#activityLog li', (l) => l.map((x) => x.textContent).join('\n')), /Crear versiones \(2\)[\s\S]*2 de 2 listos/);
const versionesDespues = await page.$$eval('section.card:has(h2:has-text("Opción 1")) tbody tr', (rs) => rs.filter((r) => /versión creada/.test(r.textContent)).length);
assert.equal(versionesDespues, 2); assert.ok(versionesDespues > versionesAntes); assert.equal(versionesSinNota, 1, 'el video sin nota se creó sin nota');
console.log('OK lote: marcar varios (o todos) y analizarlos o crear sus versiones de una vez, uno tras otro');

// Desglosar y replicar: enlace de Instagram → desglose paso a paso → 3 réplicas + 2 variaciones con gancho
await tab('Desglosar y replicar');
idiomaStt = 'english';
await page.fill('input[aria-label="Enlace del video"]', 'https://www.instagram.com/reel/HUMOR1/?igsh=x');
await run('Traer y desglosar');
await page.waitForSelector('#desglose table', { timeout: 20000 });
const dg = await page.locator('#desglose').textContent();
for (const re of [/entretenimiento/, /Premisa: Pedir algo y que salga todo mal/, /Estructura: expectativa → malentendido → reacción exagerada/, /Giro o remate: El barista/, /Situación que todos vivimos/, /Promete un error que el espectador/, /Loop: La última frase/]) assert.match(dg, re, (await lastLog()));
idiomaStt = 'spanish';
assert.match(dg, /Traducido al español desde inglés/); assert.match(dg, /«Traducción de B1»/); assert.match(dg, /«EL ERROR \(es\)»/); assert.match(dg, /original: «EL ERROR»/);
const cardRep = page.locator('section.card:has(h2:has-text("Replicarlo"))');
await cardRep.locator('summary:has-text("Añadir nota a este video")').click();
await cardRep.locator('textarea[aria-label^="Qué quiero agregar"]').fill('Una toma final en mi local');
await page.waitForTimeout(500);
await page.check('text=Opcional: añadir un cierre');
await page.fill('textarea[placeholder^="Ej.: que me sigan"]', 'Que me sigan para la parte 2');
await run('Replicar');
await page.waitForSelector('#replicas');
const rp = await page.locator('#replicas').textContent();
assert.match(rp, /Tu nota: Agregar: Una toma final en mi local/);
for (const re of [/Cómo replicarlo exactamente/, /Persecución en GTA con giro final/, /GTA V/, /original: «EL ERROR»/, /original: «Si eres coach y»/, /Modo director, cámara 1/, /El giro justo en el segundo 2/, /Variaciones que pueden funcionar \(3\)/, /Sígueme para la parte 2|Variación 1/]) assert.match(rp, re);
assert.equal(await page.locator('#replicas details').count(), 3);
assert.equal(await page.locator('#replicas .pill.bad').count(), 0, 'réplica y variaciones válidas');
assert.match(rp, /«Traducción de B1»/, 'la réplica muestra lo que se dice en español');
// Prompts para video IA de la variación confirmada
await page.locator('section.card:has(h2:has-text("Prompts para generar")) select').nth(0).selectOption({ index: 1 });
await page.locator('section.card:has(h2:has-text("Prompts para generar")) select').nth(1).selectOption('omniflash12');
await run('Generar prompts');
await page.waitForSelector('#promptsIA');
const pia = await page.locator('#promptsIA').textContent();
for (const re of [/Prompts para Gemini Omni Flash 1\.2/, /Variación 1/, /Clip 1/, /Persecución policial de noche/, /Policía: Uniforme azul/, /aicut\.pro/]) assert.match(pia, re);
await page.screenshot({ path: `${SHOTS}/replicar.png`, fullPage: true });
// Elegir un video ya transcrito de un proyecto: no se vuelve a analizar
const gAntes = geminiCalls;
const selVideos = page.locator('section.card:has(h2:has-text("Desglosar y replicar un video")) select');
const opcionPeg = (await selVideos.locator('option').allTextContents()).find((t) => /pegado\.uno/.test(t) && /✓/.test(t) && /Conseguir clientes/.test(t));
assert.ok(opcionPeg, 'el video analizado en el proyecto aparece para reutilizarlo');
await selVideos.selectOption({ label: opcionPeg }); await page.waitForSelector('#desglose table');
await run('Replicar');
assert.equal(geminiCalls, gAntes, 'no se vuelve a analizar el video'); assert.equal(notasPorVideo, 2, 'cada réplica recibió la nota de su propio video'); assert.match(await lastLog(), /Uso el desglose que ya tenías/);
// Subir un video desde el equipo: se guarda y se desglosa sin Apify
const descAntes = videoDescargas;
await page.setInputFiles('input[type=file][accept="video/*"] >> nth=0', { name: 'mi-video.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(300000, 7) });
await page.waitForTimeout(300); await idle();
await page.waitForSelector('#desglose table');
assert.match(await page.locator('#desglose').textContent(), /Tu archivo: mi-video\.mp4/); assert.equal(videoDescargas, descAntes, 'un archivo subido no pasa por Apify');
// Totalmente aparte de los proyectos
assert.ok(!(await page.locator('#projectSel option').allTextContents()).some((t) => /Desglosar/.test(t)));
await tab('2 · Reels virales'); await page.waitForSelector('h2:has-text("Opción 1")');
assert.ok(!(await page.locator('main').textContent()).includes('humor.cuenta'), 'el video desglosado no aparece en el proyecto');
console.log('OK desglosar y replicar (aparte de los proyectos): desglose paso a paso → réplica exacta toma a toma + 3 variaciones; también con video subido');

// Series de contenido con la ecuación de Hormozi
await tab('Series');
await page.fill('textarea[placeholder^="Ej.: conseguir 20"]', 'Conseguir conversaciones por mensaje');
await page.fill('textarea[placeholder^="Ej.: en 7 días"]', 'Aprender a vender en 7 días');
await page.fill('input[type=date]', '2026-11-27'); await page.locator('input[type=date]').dispatchEvent('change'); await page.waitForTimeout(200);
for (let k = 0; k < 2; k++) { const se = page.locator('select:has(option:has-text("añadir un video"))'); await se.selectOption({ index: 1 }); await page.waitForTimeout(250); }
assert.match(await page.locator('main').textContent(), /Viernes 27 nov 2026[\s\S]*Lunes 30 nov 2026/);
// Nota propia del episodio 2 (solo de ese video)
const ep2 = page.locator('li:has-text("Lunes 30 nov 2026")');
await ep2.locator('details.nota').evaluate((d) => { d.open = true; });
assert.equal(await ep2.locator('textarea[aria-label^="Qué quiero mantener del video"]').inputValue(), 'La dueña detrás de la barra', 'la serie muestra la nota que ese video ya tenía');
await ep2.locator('textarea[aria-label^="Qué quiero agregar"]').fill('Que salga una clienta feliz');
await page.waitForTimeout(500);
await run('Crear la serie (2 episodios)');
await page.waitForSelector('#series');
const se = await page.locator('#series').textContent();
for (const re of [/Serie: 7 días vendiendo sin vender/, /Objetivo: Conseguir conversaciones/, /Sube el resultado soñado/, /Sube la probabilidad percibida/, /2026-11-27/, /2026-11-30/]) assert.match(se, re);
await page.locator('#series details').first().locator('summary').click();
assert.match(await page.locator('#series').textContent(), /Si vendes por WhatsApp/);
await page.screenshot({ path: `${SHOTS}/series.png`, fullPage: true });
console.log('OK traducción al español, prompts para video IA, reutilizar un video ya transcrito y serie de contenido con la ecuación de Hormozi');

await tab('3 · Dolores');
await run('Buscar dolores automáticamente');
const tablero = await page.locator('section.card:has(h2:has-text("Dolores validados"))').textContent();
assert.match(tablero, /1 dolor\(es\) pasan todos los umbrales/, (await lastLog()) + tablero.slice(0, 600));
assert.match(tablero, /válido → infoproducto/); assert.match(tablero, /Google Trends sin verificar/); assert.match(tablero, /señal de pago: «pagué 1\d\d euros por un curso»/);
const stored = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('radar-dolores-reels'); r.onsuccess = () => { const q = r.result.transaction('comments').objectStore('comments').getAll(); q.onsuccess = () => res(q.result); }; }));
assert.ok(stored.length >= 50); assert.ok(stored.filter((c) => c.procesado).every((c) => c.texto === '') && stored.every((c) => /^[0-9a-f]{16}$/.test(c.autor_hash) && !('autor' in c)), 'texto borrado y autor anonimizado');
console.log(`OK dolores: ${stored.length} comentarios leídos, citas literales, texto borrado tras extraer, autores anonimizados`);
await page.screenshot({ path: `${SHOTS}/dolores.png`, fullPage: true });

await tab('4 · Ofertas y guiones');
await run('Generar oferta');
await run('Generar guion');
const gen = await page.locator('main').textContent();
assert.match(gen, /Oferta · Infoproducto/); assert.match(gen, /no coincidía con ninguna cita real/);
assert.match(gen, /Fila 3: no indica un patrón de origen existente/); assert.match(gen, /El guion no pasa la validación/);
console.log('OK generador: oferta con cita real sustituida; guion con patrón inexistente marcado como error');
await page.screenshot({ path: `${SHOTS}/generador.png`, fullPage: true });

await tab('5 · Informe');
await page.waitForSelector('h2:has-text("Procedencia de los datos")');
const inf = await page.locator('main').textContent();
for (const re of [/Reels más virales/, /Procedencia de los datos/, /reels instagram/, /comentarios youtube/, /\$0\.12/]) assert.match(inf, re);
await page.screenshot({ path: `${SHOTS}/informe.png`, fullPage: true });
console.log('OK informe con procedencia');

// Biblioteca: todo el material de todos los proyectos
await tab('Biblioteca');
await page.waitForSelector('h2:has-text("Guiones, versiones y ofertas")');
const lib = await page.locator('main').textContent();
assert.match(lib, /Con video guardado \(5\)/); assert.match(lib, /Réplica exacta \+ variaciones/); assert.match(lib, /Desglosar y replicar \(aparte\)/); assert.match(lib, /Oferta guardada antes|Oferta · servicio/); assert.match(lib, /Mi versión de un reel/);
// Mis guiones: abrir, editar, copiar y sacar prompts de video IA
assert.match(lib, /Mis guiones \(1\)/); assert.match(lib, /Mi guion de la pastelería/);
await page.click('#misGuiones button:has-text("Abrir y editar")');
assert.equal(await page.locator('#misGuiones textarea[aria-label="texto_hablado de B1"]').inputValue(), 'Frase para mi guion guardado');
await page.fill('#misGuiones textarea[aria-label="texto_pantalla de B2"]', 'NUEVO TEXTO');
await page.click('#misGuiones button:has-text("Guardar cambios")'); await page.waitForTimeout(200); await idle();
await page.reload(); await tab('Biblioteca'); await page.waitForSelector('#misGuiones'); await page.click('#misGuiones button:has-text("Abrir y editar")');
assert.equal(await page.locator('#misGuiones textarea[aria-label="texto_pantalla de B2"]').inputValue(), 'NUEVO TEXTO', 'los cambios quedan guardados');
await page.locator('#misGuiones select').nth(0).selectOption('omniflash12');
await page.click('#misGuiones button:has-text("Generar prompts")'); await page.waitForTimeout(200); await idle();
assert.match(await page.locator('#misGuiones').textContent(), /Prompts para Gemini Omni Flash 1\.2[\s\S]*Mi guion de la pastelería/);
console.log('OK Mis guiones: se guarda con nombre, se edita y se guarda, se copia y genera prompts de video IA');
await page.locator('section.card:has(h2:has-text("Guiones, versiones y ofertas")) tr:has-text("Mi versión de un reel") button:has-text("Ver")').first().click();
await page.waitForSelector('section.card:has(h2:has-text("Tu versión para"))');
await page.screenshot({ path: `${SHOTS}/biblioteca.png`, fullPage: true });
console.log('OK biblioteca con reels, análisis, videos, versiones y ofertas de todos los proyectos');

// Copia completa: se descarga, se borra todo un proyecto y se restaura con su video.
await tab('Configuración');
await page.waitForSelector('#tusDatos');
const [descarga] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Descargar copia completa (ZIP con videos)")')]);
const zipPath = `${SHOTS}/copia-test.zip`; await descarga.saveAs(zipPath);
const { readZip } = await import('../SUBIR-A-HOSTINGER/radar/js/services/zip.js');
const zb = (await import('node:fs')).readFileSync(zipPath);
const entradas = await readZip(zb.buffer.slice(zb.byteOffset, zb.byteOffset + zb.length));
assert.ok(entradas.some((e) => e.name === 'datos.json')); assert.equal(entradas.filter((e) => e.name.startsWith('videos/')).length, 5);
const antes = await page.locator('#tusDatos .kpis').textContent();
await tab('1 · Proyecto'); await page.click('button:has-text("Eliminar proyecto")'); await page.waitForTimeout(400);
await tab('Configuración'); await page.waitForSelector('#tusDatos');
assert.notEqual(await page.locator('#tusDatos .kpis').textContent(), antes);
await page.setInputFiles('#tusDatos input[type=file]', zipPath); await page.waitForTimeout(300); await idle();
assert.equal(await page.locator('#tusDatos .kpis').textContent(), antes, 'todo vuelve tal cual');
assert.match(await lastLog(), /5 video\(s\) importados/);
console.log('OK copia completa: ZIP con datos y video; tras borrar el proyecto, importarla lo restaura todo');

await tab('2 · Reels virales');
await page.selectOption('#projectSel', { label: 'Conseguir clientes para coaches de salud' }); await page.waitForTimeout(300);
await page.setViewportSize({ width: 390, height: 800 });
await tab('2 · Reels virales');
await page.waitForSelector('h2:has-text("Opción 2")');
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
assert.ok(overflow <= 1, `desborde horizontal en móvil: ${overflow}px`);
await page.screenshot({ path: `${SHOTS}/movil.png` });
console.log('OK móvil sin desborde horizontal');

assert.deepEqual(errores, [], errores.join('\n'));
console.log(`\nTODO OK · ${llmCalls} llamadas LLM simuladas · sin errores de consola`);
await browser.close(); server.close();
