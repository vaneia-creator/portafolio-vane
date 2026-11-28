// Desglosar y replicar: trae un video (enlace de Instagram/TikTok o archivo), lo desglosa paso a paso
// y crea 3 réplicas + 2 variaciones, opcionalmente con cierre hacia un servicio, producto u objetivo.

import { h, btn, note, fmt, table, link, empty } from './dom.js';
import { db, getSettings } from '../services/store.js';
import { addReelsByUrl, addUploadedVideo, desglosar, replicarExacto, ESTUDIO, proyectoNeutro, asegurarTraduccion, generarPromptsIA } from '../pipeline.js';
import { MODELOS_VIDEO } from '../core/config.js';
import { NETWORKS } from '../core/config.js';
import { renderOutput } from './view-generator.js';
import { notaCampos } from './nota.js';

const nombreReel = (r, cre) => (r.plataforma === 'archivo' ? `Tu archivo: ${r.nombre_archivo}` : `@${cre?.handle || '—'} · ${fmt.fecha(r.posted_at)}`);

export function renderDesglose(v, trad) {
  const tt = (t) => trad?.tomas?.[t.id] || {};
  return h('div', {},
    h('div', { class: 'kpis' },
      [['Tipo', v.tipo_contenido || '—'], ['Emoción', v.emocion || '—'], ['Ritmo', v.cortes_por_10s == null ? '—' : `${fmt.d(v.cortes_por_10s, 1)} cortes / 10 s`], ['Audio', v.audio_tendencia || v.musica || '—']]
        .map(([k, x]) => h('div', { class: 'kpi' }, h('b', { style: 'font-size:.95rem' }, x), h('span', {}, k)))),
    h('h3', { class: 'sub3' }, 'Formato'),
    h('p', {}, v.formato || '—'),
    v.premisa ? h('p', { class: 'hint' }, h('b', {}, 'Premisa: '), v.premisa) : null,
    v.estructura ? h('p', { class: 'hint' }, h('b', {}, 'Estructura: '), v.estructura) : null,
    v.giro ? h('p', { class: 'hint' }, h('b', {}, 'Giro o remate: '), v.giro) : null,
    v.gancho_visual ? h('p', { class: 'hint' }, h('b', {}, 'Primer segundo: '), v.gancho_visual) : null,
    v.loop ? h('p', { class: 'hint' }, h('b', {}, 'Loop: '), v.loop) : null,
    v.subtitulos ? h('p', { class: 'hint' }, h('b', {}, 'Subtítulos: '), v.subtitulos) : null,
    v.personajes?.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Personajes'), h('ul', {}, v.personajes.map((p) => h('li', {}, h('b', {}, `${p.rol || 'Personaje'}: `), p.descripcion, p.como_habla ? h('span', { class: 'muted' }, ` · habla: ${p.como_habla}`) : null)))) : null,
    v.por_que_funciona?.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Por qué funciona'), h('ul', {}, v.por_que_funciona.map((x) => h('li', {}, x)))) : null,
    h('h3', { class: 'sub3' }, 'Paso a paso'),
    table([
      { h: 'Paso', v: (t) => h('span', {}, h('b', {}, t.id), h('br'), h('span', { class: 'mono' }, `${t.t_inicio_s}–${t.t_fin_s} s`), t.funcion_narrativa ? [h('br'), h('span', { class: 'pill' }, t.funcion_narrativa)] : null) },
      { h: 'Qué pasa', wrap: true, v: (t) => h('span', {}, t.plano ? h('b', {}, `${t.plano}. `) : null, t.que_se_ve || '—') },
      { h: 'Texto en pantalla', wrap: true, v: (t) => (t.texto_en_pantalla ? h('span', {}, tt(t).pantalla_es && tt(t).pantalla_es !== t.texto_en_pantalla ? [h('b', {}, `«${tt(t).pantalla_es}»`), h('br'), h('span', { class: 'muted' }, `original: «${t.texto_en_pantalla}»`)] : `«${t.texto_en_pantalla}»`) : '—') },
      { h: 'Se dice / se oye', wrap: true, v: (t) => h('span', {}, tt(t).dice_es ? [h('b', {}, `«${tt(t).dice_es}»`), h('br'), h('span', { class: 'muted' }, `original: «${t.voz || ''}»`)] : t.voz ? `«${t.voz}»` : null, t.audio ? [h('br'), t.audio] : null) },
      { h: 'Edición', wrap: true, v: (t) => t.edicion || '—' },
      { h: 'Por qué funciona', wrap: true, v: (t) => t.por_que_funciona || '—' },
    ], v.tomas),
    h('p', { class: 'hint' }, `Observado por ${v.modelo} mirando el video.`));
}

export async function viewReplicar(app) {
  const p = ESTUDIO; // sección aparte: no usa ningún proyecto
  const s = getSettings();
  const out = [];
  const st = (app.rep ||= { enlace: '', reelId: null, gancho: false, objetivo: '', red: 'instagram', variaciones: 3 });
  const [reels, creators, trans, outputs, projects] = await Promise.all([db.all('reels'), db.all('creators'), db.all('transcripts'), db.byProject('outputs', p.id), db.all('projects')]);
  const cre = new Map(creators.map((c) => [c.id, c]));
  const proj = new Map(projects.map((x) => [x.id, x.tema]));
  // Cualquier video ya analizado (de esta sección o de tus proyectos) se reutiliza sin volver a transcribir.
  const conAnalisis = new Set(trans.filter((t) => t.visual || t.words?.length).map((t) => t.reel_id));
  const elegibles = reels.filter((r) => conAnalisis.has(r.id) || (r.project_id === p.id && r.elegido)).sort((a, b) => String(b.captured_at).localeCompare(String(a.captured_at)));
  const faltan = [!s.keys.apify && 'Apify', !s.keys.groq && 'Groq', !s.keys.gemini && 'Gemini'].filter(Boolean);

  // --- 1. Traer el video ---
  const inp = h('input', { type: 'url', value: st.enlace, placeholder: 'https://www.instagram.com/reel/…', 'aria-label': 'Enlace del video' });
  inp.addEventListener('input', () => { st.enlace = inp.value; });
  const file = h('input', { type: 'file', accept: 'video/*', hidden: true });
  file.addEventListener('change', () => {
    const f = file.files[0]; if (!f) return;
    app.run('Subir video', async (log) => { const r = await addUploadedVideo(p, f, log); st.reelId = r.id; await desglosar(p, r, log); });
  });
  out.push(h('section', { class: 'card' },
    h('h2', {}, 'Desglosar y replicar un video'),
    h('p', { class: 'hint' }, 'Sección aparte: no usa tus proyectos, tu tema ni tu servicio. Trae cualquier video que funcionó (humor, videojuegos, tendencias…). La app lo mira toma por toma, te explica qué formato usa y por qué funciona, te dice cómo replicarlo exactamente igual y te da variaciones que pueden funcionar.'),
    faltan.length ? note('warn', `Faltan las claves de ${faltan.join(', ')} (Configuración).`) : null,
    h('div', { class: 'row' },
      h('div', { class: 'field' }, inp),
      btn('Traer y desglosar', () => {
        if (faltan.length) { alert(`Faltan las claves de ${faltan.join(', ')} (Configuración).`); return; }
        if (!st.enlace.trim()) { alert('Pega el enlace del video.'); return; }
        app.run('Desglosar video', async (log) => {
          const antes = new Set((await db.byProject('reels', p.id)).map((r) => r.id));
          await addReelsByUrl(p, st.enlace, log);
          const ahora = await db.byProject('reels', p.id);
          const reel = ahora.find((r) => !antes.has(r.id)) || ahora.find((r) => r.url && st.enlace.includes(r.shortcode || '¬'));
          if (!reel) throw new Error('No se encontró el video traído.');
          st.reelId = reel.id; st.enlace = '';
          await desglosar(p, reel, log);
        });
      }),
      btn('Subir un video de tu equipo', () => file.click(), 'alt'), file),
    elegibles.length ? h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'O elige uno que ya transcribiste o desglosaste (no se vuelve a transcribir)'),
      (() => {
        const sel = h('select', {}, h('option', { value: '' }, '— elige un video —'), elegibles.map((r) => h('option', { value: r.id, selected: st.reelId === r.id }, `${conAnalisis.has(r.id) ? '✓ ' : ''}${nombreReel(r, cre.get(r.creator_id))}${r.views != null ? ` · ${fmt.n(r.views)} vistas` : ''}${(r.caption || '').trim() ? ` · ${r.caption.trim().slice(0, 40)}` : ''}${r.project_id !== p.id ? ` · de «${proj.get(r.project_id) || 'proyecto'}»` : ''}`)));
        sel.addEventListener('change', () => { st.reelId = sel.value || null; app.render(); });
        return sel;
      })())) : null));

  const reel = reels.find((r) => r.id === st.reelId);
  if (!reel) return out;
  const tr = trans.find((t) => t.reel_id === reel.id);
  const v = tr?.visual;

  // --- 2. Desglose ---
  const des = h('section', { class: 'card', id: 'desglose' },
    h('h2', {}, 'Desglose paso a paso'),
    h('p', { class: 'hint' }, reel.url ? link(reel.url, nombreReel(reel, cre.get(reel.creator_id))) : nombreReel(reel, cre.get(reel.creator_id)), reel.views != null ? ` · ${fmt.n(reel.views)} vistas` : ''));
  if (!v) {
    des.append(tr?.visual_error ? note('warn', `No se pudo desglosar: ${tr.visual_error}`) : empty(tr ? 'Este video ya está transcrito, pero aún no tiene el desglose visual toma a toma.' : 'Este video aún no está desglosado.'),
      h('div', { class: 'row' }, btn('Desglosar', () => app.run('Desglosar video', (log) => desglosar(proyectoNeutro(reel), reel, log, { forzar: true })))));
    out.push(des);
    return out;
  }
  if (!(v.desglose_v >= 3)) des.append(note('warn', 'Este análisis es anterior a la versión actual (le faltan los personajes o el "por qué funciona" de cada paso). Se actualiza solo al replicar, o ahora: ', btn('Desglosar de nuevo', () => app.run('Desglosar video', (log) => desglosar(proyectoNeutro(reel), reel, log, { forzar: true })), 'small')));
  const enOtroIdioma = tr.idioma && !/^(es|spa|spanish|español)/i.test(tr.idioma);
  if (tr.traduccion) des.append(note('ok', `Traducido al español desde ${tr.traduccion.idioma_origen || tr.idioma || 'otro idioma'} (${tr.traduccion.por}).`));
  else if (enOtroIdioma || !tr.idioma) des.append(h('div', { class: 'row' }, btn('Traducir al español', () => app.run('Traducir', (log) => asegurarTraduccion(reel, log, { forzar: true })), 'small alt'), enOtroIdioma ? h('span', { class: 'hint' }, `El audio está en ${tr.idioma}.`) : null));
  des.append(renderDesglose(v, tr.traduccion));
  out.push(des);

  // --- 3. Réplica exacta + variaciones ---
  const red = h('select', {}, Object.entries(NETWORKS).map(([k, x]) => h('option', { value: k, selected: st.red === k }, x.nombre)));
  red.addEventListener('change', () => { st.red = red.value; });
  const nVar = h('select', {}, [2, 3, 4, 5].map((n) => h('option', { value: n, selected: st.variaciones === n }, `${n} variaciones`)));
  nVar.addEventListener('change', () => { st.variaciones = Number(nVar.value); });
  const chk = h('input', { type: 'checkbox', checked: st.gancho });
  const obj = h('textarea', { placeholder: 'Ej.: que me sigan para la parte 2; o: mi servicio de bots de WhatsApp; o: mi curso', style: 'min-height:4rem' }, st.objetivo);
  obj.addEventListener('input', () => { st.objetivo = obj.value; });
  const cajaObj = h('label', { class: 'field', style: st.gancho ? '' : 'display:none' }, h('span', {}, '¿Con qué conectas el cierre?'), obj);
  chk.addEventListener('change', () => { st.gancho = chk.checked; cajaObj.style.display = chk.checked ? '' : 'none'; });
  out.push(h('section', { class: 'card' },
    h('h2', {}, 'Replicarlo'),
    h('p', { class: 'hint' }, 'Te da la réplica exacta del video (qué grabar o capturar en cada toma y cómo editarla para que quede igual, con el mismo texto y lo mismo que se dice) y variaciones del mismo formato que pueden funcionar, explicando por qué.'),
    h('div', { class: 'row' }, h('label', { class: 'field', style: 'flex:0 1 220px' }, h('span', {}, 'Red'), red), h('label', { class: 'field', style: 'flex:0 1 200px' }, h('span', {}, 'Variaciones'), nVar)),
    h('label', { class: 'row', style: 'align-items:center;gap:.5rem' }, chk, h('span', {}, 'Opcional: añadir un cierre que conecte con un servicio, producto u objetivo')),
    h('div', { class: 'row' }, cajaObj),
    notaCampos(st, { mantener: 'Ej.: el diálogo exacto, el personaje del policía, la música', agregar: 'Ej.: una toma final en mi local', como: 'Ej.: que yo haga de protagonista, en mi casa, más corto' }),
    h('div', { class: 'row' }, btn('Replicar', () => {
      if (!s.keys.groq && !s.keys.gemini) { alert('Falta la clave de Groq (Configuración).'); return; }
      if (st.gancho && !st.objetivo.trim()) { alert('Escribe con qué conectar el cierre, o desmarca la opción.'); return; }
      app.run('Replicar video', (log) => replicarExacto(reel, { red: st.red, gancho: st.gancho, objetivo: st.objetivo, variaciones: st.variaciones, nota: st.nota }, log))
        .then(() => document.getElementById('replicas')?.scrollIntoView({ behavior: 'smooth' }));
    }))));

  const mias = outputs.filter((o) => (o.tipo === 'replica_exacta' || o.tipo === 'replicas') && o.reel_id === reel.id).sort((a, b) => (a.creado < b.creado ? 1 : -1));
  if (mias.length) {
    const cont = h('div', { id: 'replicas', style: 'display:grid;gap:1.2rem' });
    for (const o of mias) cont.append(renderOutput(o, async () => { if (confirm('¿Eliminar esta réplica?')) { await db.del('outputs', o.id); await app.render(); } }));
    out.push(cont);
  }
  const exactas = mias.filter((o) => o.tipo === 'replica_exacta');
  if (exactas.length) {
    const sel = (app.rep.ia ||= { salida: exactas[0].id, opcion: -1, modelo: 'seedance25', refs: 0 });
    if (!exactas.some((o) => o.id === sel.salida)) Object.assign(sel, { salida: exactas[0].id, opcion: -1 });
    const base = exactas.find((o) => o.id === sel.salida);
    const opc = h('select', {}, h('option', { value: -1, selected: sel.opcion === -1 }, 'Réplica exacta'), base.contenido_json.variaciones.map((x, i) => h('option', { value: i, selected: sel.opcion === i }, `Variación ${i + 1}: ${x.titulo}`)));
    opc.addEventListener('change', () => { sel.opcion = Number(opc.value); });
    const mod = h('select', {}, Object.entries(MODELOS_VIDEO).map(([k, m]) => h('option', { value: k, selected: sel.modelo === k }, m.nombre)));
    mod.addEventListener('change', () => { sel.modelo = mod.value; });
    const refs = h('select', {}, [0, 1, 2, 3].map((n) => h('option', { value: n, selected: sel.refs === n }, n ? `${n} imagen(es) de referencia` : 'Sin imágenes de referencia')));
    refs.addEventListener('change', () => { sel.refs = Number(refs.value); });
    const versiones = exactas.length > 1 ? (() => { const x = h('select', {}, exactas.map((o) => h('option', { value: o.id, selected: o.id === sel.salida }, `Réplica del ${fmt.fechaHora(o.creado)}`))); x.addEventListener('change', () => { sel.salida = x.value; sel.opcion = -1; app.render(); }); return h('label', { class: 'field', style: 'flex:0 1 230px' }, h('span', {}, 'Réplica'), x); })() : null;
    out.push(h('section', { class: 'card' },
      h('h2', {}, 'Prompts para generar el video con IA'),
      h('p', { class: 'hint' }, 'Confirma qué video quieres (la réplica exacta o una variación) y el modelo. La app agrupa las tomas en clips que el modelo puede generar y escribe un prompt corto en español por clip, siguiendo las reglas de ese modelo. Las reglas salen de guías publicadas por terceros, no de documentación oficial.'),
      h('div', { class: 'row' }, versiones, h('label', { class: 'field', style: 'flex:1 1 220px' }, h('span', {}, 'Video confirmado'), opc), h('label', { class: 'field', style: 'flex:1 1 220px' }, h('span', {}, 'Modelo'), mod), h('label', { class: 'field', style: 'flex:1 1 200px' }, h('span', {}, 'Referencias'), refs)),
      h('div', { class: 'row' }, btn('Generar prompts', () => {
        if (!s.keys.groq && !s.keys.gemini) { alert('Falta la clave de Groq (Configuración).'); return; }
        app.run('Prompts para IA', (log) => generarPromptsIA(sel.salida, sel.opcion, sel.modelo, sel.refs, log)).then(() => document.getElementById('promptsIA')?.scrollIntoView({ behavior: 'smooth' }));
      }))));
    const ps = outputs.filter((o) => o.tipo === 'prompts_ia' && o.reel_id === reel.id).sort((a, b) => (a.creado < b.creado ? 1 : -1));
    if (ps.length) {
      const cont = h('div', { id: 'promptsIA', style: 'display:grid;gap:1.2rem' });
      for (const o of ps) cont.append(renderOutput(o, async () => { if (confirm('¿Eliminar estos prompts?')) { await db.del('outputs', o.id); await app.render(); } }));
      out.push(cont);
    }
  }

  return out;
}
