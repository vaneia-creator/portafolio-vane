// Desglosar y replicar: trae un video (enlace de Instagram/TikTok o archivo), lo desglosa paso a paso
// y crea 3 réplicas + 2 variaciones, opcionalmente con cierre hacia un servicio, producto u objetivo.

import { h, btn, note, fmt, table, link, empty } from './dom.js';
import { db, getSettings } from '../services/store.js';
import { addReelsByUrl, addUploadedVideo, desglosar, replicarExacto, ESTUDIO } from '../pipeline.js';
import { NETWORKS } from '../core/config.js';
import { renderOutput } from './view-generator.js';

const nombreReel = (r, cre) => (r.plataforma === 'archivo' ? `Tu archivo: ${r.nombre_archivo}` : `@${cre?.handle || '—'} · ${fmt.fecha(r.posted_at)}`);

export function renderDesglose(v) {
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
    v.por_que_funciona?.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Por qué funciona'), h('ul', {}, v.por_que_funciona.map((x) => h('li', {}, x)))) : null,
    h('h3', { class: 'sub3' }, 'Paso a paso'),
    table([
      { h: 'Paso', v: (t) => h('span', {}, h('b', {}, t.id), h('br'), h('span', { class: 'mono' }, `${t.t_inicio_s}–${t.t_fin_s} s`), t.funcion_narrativa ? [h('br'), h('span', { class: 'pill' }, t.funcion_narrativa)] : null) },
      { h: 'Qué pasa', wrap: true, v: (t) => h('span', {}, t.plano ? h('b', {}, `${t.plano}. `) : null, t.que_se_ve || '—') },
      { h: 'Texto en pantalla', wrap: true, v: (t) => (t.texto_en_pantalla ? `«${t.texto_en_pantalla}»` : '—') },
      { h: 'Se dice / se oye', wrap: true, v: (t) => [t.voz ? `«${t.voz}»` : null, t.audio].filter(Boolean).join(' · ') || '—' },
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
  const [reels, creators, trans, outputs] = await Promise.all([db.byProject('reels', p.id), db.byProject('creators', p.id), db.byProject('transcripts', p.id), db.byProject('outputs', p.id)]);
  const cre = new Map(creators.map((c) => [c.id, c]));
  const elegibles = reels.filter((r) => r.elegido || trans.some((t) => t.reel_id === r.id)).sort((a, b) => String(b.captured_at).localeCompare(String(a.captured_at)));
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
    elegibles.length ? h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'O elige uno que ya desglosaste'),
      (() => {
        const sel = h('select', {}, h('option', { value: '' }, '— elige un video —'), elegibles.map((r) => h('option', { value: r.id, selected: st.reelId === r.id }, `${nombreReel(r, cre.get(r.creator_id))}${r.views != null ? ` · ${fmt.n(r.views)} vistas` : ''}${(r.caption || '').trim() ? ` · ${r.caption.trim().slice(0, 40)}` : ''}`)));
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
    des.append(tr?.visual_error ? note('warn', `No se pudo desglosar: ${tr.visual_error}`) : empty('Este video aún no está desglosado.'),
      h('div', { class: 'row' }, btn('Desglosar', () => app.run('Desglosar video', (log) => desglosar(p, reel, log, { forzar: true })))));
    out.push(des);
    return out;
  }
  if (!(v.desglose_v >= 2)) des.append(note('warn', 'Este análisis es anterior al desglose de entretenimiento (sin premisa, estructura ni "por qué funciona" de cada paso). ', btn('Desglosar de nuevo', () => app.run('Desglosar video', (log) => desglosar(p, reel, log, { forzar: true })), 'small')));
  des.append(renderDesglose(v));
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
    h('div', { class: 'row' }, btn('Replicar', () => {
      if (!s.keys.groq && !s.keys.gemini) { alert('Falta la clave de Groq (Configuración).'); return; }
      if (st.gancho && !st.objetivo.trim()) { alert('Escribe con qué conectar el cierre, o desmarca la opción.'); return; }
      app.run('Replicar video', (log) => replicarExacto(reel, { red: st.red, gancho: st.gancho, objetivo: st.objetivo, variaciones: st.variaciones }, log))
        .then(() => document.getElementById('replicas')?.scrollIntoView({ behavior: 'smooth' }));
    }))));

  const mias = outputs.filter((o) => (o.tipo === 'replica_exacta' || o.tipo === 'replicas') && o.reel_id === reel.id).sort((a, b) => (a.creado < b.creado ? 1 : -1));
  if (mias.length) {
    const cont = h('div', { id: 'replicas', style: 'display:grid;gap:1.2rem' });
    for (const o of mias) cont.append(renderOutput(o, async () => { if (confirm('¿Eliminar esta réplica?')) { await db.del('outputs', o.id); await app.render(); } }));
    out.push(cont);
  }
  return out;
}
