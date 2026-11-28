// Biblioteca: todos los reels de todos los proyectos, con lo que se sabe de cada uno.

import { h, btn, input, fmt, table, link, empty, download, toCSV, note } from './dom.js';
import { db, getSettings } from '../services/store.js';
import { actualizarGuion, generarPromptsIA } from '../pipeline.js';
import { MODELOS_VIDEO } from '../core/config.js';
import { renderOutput, textoReplicas, textoReplicaExacta, textoPromptsIA, textoSerie } from './view-generator.js';
import { NETWORKS } from '../core/config.js';

export async function viewLibrary(app) {
  const [projects, creators, reels, trans, outputs, videoIds] = await Promise.all([
    db.all('projects'), db.all('creators'), db.all('reels'), db.all('transcripts'), db.all('outputs'), db.keys('videos'),
  ]);
  const proj = new Map(projects.map((p) => [p.id, p]));
  proj.set('estudio', { id: 'estudio', tema: 'Desglosar y replicar (aparte)' });
  const cre = new Map(creators.map((c) => [c.id, c]));
  const tr = new Map(trans.map((t) => [t.reel_id, t]));
  const conVideo = new Set(videoIds);
  const versiones = new Map();
  for (const o of outputs) if (o.tipo === 'espejo') versiones.set(o.reel_id, (versiones.get(o.reel_id) || 0) + 1);
  const st = (app.state.lib ||= { q: '', filtro: 'todos', orden: 'vistas' });

  const filas = reels.map((r) => {
    const t = tr.get(r.id);
    const c = cre.get(r.creator_id);
    return { r, t, c, p: proj.get(r.project_id), video: conVideo.has(r.id), versiones: versiones.get(r.id) || 0,
      ratio: c?.followers && r.views != null ? r.views / c.followers : null,
      texto: [r.caption, c?.handle, t?.texto, t?.visual?.que_ensena, t?.visual?.formato, ...(t?.visual?.herramientas || []).map((x) => x.nombre)].filter(Boolean).join(' ').toLowerCase() };
  });
  const FILTROS = {
    todos: ['Todos', () => true],
    analizados: ['Analizados (visual o audio)', (f) => !!f.t],
    visual: ['Con análisis toma a toma', (f) => !!f.t?.visual],
    video: ['Con video guardado', (f) => f.video],
    version: ['Con versión creada', (f) => f.versiones > 0],
    datos: ['Solo cifras (sin analizar)', (f) => !f.t],
  };
  const q = st.q.trim().toLowerCase();
  const vis = filas.filter((f) => FILTROS[st.filtro][1](f) && (!q || q.split(/\s+/).every((w) => f.texto.includes(w))))
    .sort((a, b) => (st.orden === 'ratio' ? (b.ratio ?? -1) - (a.ratio ?? -1) : st.orden === 'fecha' ? String(b.r.posted_at).localeCompare(String(a.r.posted_at)) : (b.r.views ?? -1) - (a.r.views ?? -1)));

  const buscar = input({ value: st.q, placeholder: 'Busca en captions, transcripciones, herramientas, cuentas…', 'aria-label': 'Buscar' });
  buscar.addEventListener('change', () => { st.q = buscar.value; app.render(); });
  buscar.addEventListener('keydown', (e) => { if (e.key === 'Enter') { st.q = buscar.value; app.render(); } });
  const filtro = h('select', { 'aria-label': 'Filtro' }, Object.entries(FILTROS).map(([k, [n]]) => h('option', { value: k, selected: st.filtro === k }, `${n} (${filas.filter(FILTROS[k][1]).length})`)));
  filtro.addEventListener('change', () => { st.filtro = filtro.value; app.render(); });
  const orden = h('select', { 'aria-label': 'Orden' }, [['vistas', 'Más vistas'], ['ratio', 'Más vistas por seguidor'], ['fecha', 'Más recientes']].map(([k, n]) => h('option', { value: k, selected: st.orden === k }, n)));
  orden.addEventListener('change', () => { st.orden = orden.value; app.render(); });

  const abrir = async (f) => {
    if (f.r.project_id === 'estudio') { (app.rep ||= {}).reelId = f.r.id; await app.go('replicar'); return; }
    await app.setProject(f.r.project_id); app.state.reelId = f.r.id; await app.go('reels'); document.getElementById('reelDetail')?.scrollIntoView({ behavior: 'smooth' }); };
  const csvCols = [
    { h: 'proyecto', v: (f) => f.p?.tema }, { h: 'url', v: (f) => f.r.url }, { h: 'cuenta', v: (f) => f.c?.handle }, { h: 'publicado', v: (f) => f.r.posted_at },
    { h: 'vistas', v: (f) => f.r.views }, { h: 'likes', v: (f) => f.r.likes }, { h: 'comentarios', v: (f) => f.r.comments }, { h: 'seguidores', v: (f) => f.c?.followers },
    { h: 'vistas_por_seguidor', v: (f) => f.ratio }, { h: 'duracion_s', v: (f) => f.r.duration_s }, { h: 'caption', v: (f) => f.r.caption },
    { h: 'formato', v: (f) => f.t?.visual?.formato }, { h: 'que_ensena', v: (f) => f.t?.visual?.que_ensena }, { h: 'gancho_visual', v: (f) => f.t?.visual?.gancho_visual },
    { h: 'cortes_por_10s', v: (f) => f.t?.visual?.cortes_por_10s }, { h: 'herramientas', v: (f) => (f.t?.visual?.herramientas || []).map((x) => x.nombre).join(', ') },
    { h: 'transcripcion', v: (f) => f.t?.texto }, { h: 'video_guardado', v: (f) => (f.video ? 'sí' : 'no') }, { h: 'versiones', v: (f) => f.versiones }, { h: 'capturado', v: (f) => f.r.captured_at },
  ];
  return [seccionMisGuiones(app, outputs), h('section', { class: 'card' },
    h('h2', {}, 'Biblioteca'),
    h('p', { class: 'hint' }, `Todo tu material de todos los proyectos: ${fmt.n(reels.length)} reels guardados, ${fmt.n(trans.length)} analizados, ${fmt.n(conVideo.size)} con video. Busca por tema, herramienta o frase para reutilizar ideas.`),
    h('div', { class: 'row' }, h('div', { class: 'field', style: 'flex:2 1 260px' }, buscar), h('div', { class: 'field', style: 'flex:1 1 200px' }, filtro), h('div', { class: 'field', style: 'flex:1 1 170px' }, orden)),
    h('div', { class: 'row' }, btn('Descargar esta lista (CSV)', () => download('biblioteca-reels.csv', toCSV(csvCols, vis), 'text/csv'), 'alt')),
    vis.length ? table([
      { h: 'Reel', wrap: true, v: (f) => h('span', {}, f.r.url ? link(f.r.url, `@${f.c?.handle || '—'}`) : `Tu archivo: ${f.r.nombre_archivo || '—'}`, ' · ', fmt.fecha(f.r.posted_at), h('br'), h('span', { class: 'muted' }, (f.t?.visual?.que_ensena || f.r.caption || 'sin caption').slice(0, 90))) },
      { h: 'Proyecto', wrap: true, v: (f) => f.p?.tema || '—' },
      { h: 'Vistas', n: true, v: (f) => fmt.n(f.r.views) },
      { h: 'Por seguidor', n: true, v: (f) => (f.ratio == null ? '—' : `${fmt.d(f.ratio, 1)}×`) },
      { h: 'Qué hay', v: (f) => h('span', { style: 'display:flex;flex-wrap:wrap;gap:.25rem' },
        f.t?.visual ? h('span', { class: 'pill ok' }, 'toma a toma') : f.t ? h('span', { class: 'pill warn' }, 'audio') : h('span', { class: 'pill' }, 'cifras'),
        f.video ? h('span', { class: 'pill ok' }, 'video') : null, f.versiones ? h('span', { class: 'pill ok' }, `${f.versiones} versión(es)`) : null) },
      { h: '', v: (f) => btn('Abrir', () => abrir(f), 'small alt') },
    ], vis.slice(0, 300)) : empty(reels.length ? 'Ningún reel coincide con la búsqueda.' : 'Aún no hay reels. Empieza en la pestaña Reels.'),
    vis.length > 300 ? h('p', { class: 'hint' }, `Se muestran 300 de ${vis.length}. Afina la búsqueda o descarga el CSV para verlos todos.`) : null),
    seccionGuiones(app, outputs, proj, reels)];
}

const TIPO = { guion_guardado: 'Mi guion guardado', serie: 'Serie de contenido', prompts_ia: 'Prompts para video IA', replica_exacta: 'Réplica exacta + variaciones', replicas: '3 réplicas + 2 variaciones', espejo: 'Mi versión de un reel', guion: 'Guion desde un dolor', servicio: 'Oferta · servicio', infoproducto: 'Oferta · infoproducto' };

/** Todos los guiones, versiones y ofertas generados, de todos los proyectos. */
function seccionGuiones(app, outputs, proj, reels) {
  const st = app.state.lib;
  const lista = outputs.filter((o) => o.tipo !== 'guion_guardado').sort((a, b) => (a.creado < b.creado ? 1 : -1));
  const abierto = lista.find((o) => o.id === st.salida);
  const reelDe = new Map(reels.map((r) => [r.id, r]));
  const textoPlano = (o) => {
    const c = o.contenido_json;
    if (o.tipo === 'serie') return textoSerie(o);
    if (o.tipo === 'prompts_ia') return textoPromptsIA(o);
    if (o.tipo === 'replica_exacta') return textoReplicaExacta(o);
    if (o.tipo === 'replicas') return textoReplicas(o);
    if (o.tipo === 'espejo') return [`${TIPO.espejo} · ${NETWORKS[o.red]?.nombre} · ${c.reel_url}`, c.que_ensena, ...c.filas.map((f) => `${f.toma} (${f.t_inicio_s}–${f.t_fin_s} s) | Grabas: ${f.que_grabas} | Edición: ${f.edicion} | Dices: ${f.texto_hablado} | Pantalla: ${f.texto_pantalla}`), `Caption: ${c.caption}`].filter(Boolean).join('\n');
    if (o.tipo === 'guion') return [`${TIPO.guion} · ${NETWORKS[o.red]?.nombre} · ${c.cluster}`, ...c.filas.map((f) => `${f.t_inicio_s}–${f.t_fin_s} s | ${f.texto_hablado} | Pantalla: ${f.texto_pantalla || ''} | Visual: ${f.indicacion_visual || ''}`), `Caption: ${c.caption}`].join('\n');
    return [`${TIPO[o.tipo]} · ${c.cluster}`, c.frase_oferta, `Entregables: ${(c.entregables || []).join(', ')}`, `Precio de prueba (hipótesis): ${c.precio_prueba_hipotesis || ''}`, ...c.citas.map((x) => `«${x.cita}» ${x.url}`)].join('\n');
  };
  return h('section', { class: 'card' },
    h('h2', {}, 'Guiones, versiones y ofertas'),
    h('p', { class: 'hint' }, `${fmt.n(lista.length)} guardados en total. Se conservan aunque vuelvas a generar: cada uno queda con su fecha y el modelo que lo escribió.`),
    lista.length ? h('div', { class: 'row' }, btn('Descargar todos (.txt)', () => download('mis-guiones-y-ofertas.txt', lista.map((o) => `==== ${proj.get(o.project_id)?.tema || ''} · ${fmt.fechaHora(o.creado)}\n${textoPlano(o)}`).join('\n\n'), 'text/plain'), 'alt')) : null,
    lista.length ? table([
      { h: 'Fecha', v: (o) => fmt.fechaHora(o.creado) },
      { h: 'Tipo', v: (o) => `${TIPO[o.tipo] || o.tipo}${o.red ? ` · ${NETWORKS[o.red]?.nombre}` : ''}` },
      { h: 'Proyecto', wrap: true, v: (o) => proj.get(o.project_id)?.tema || '—' },
      { h: 'Sobre', wrap: true, v: (o) => (o.tipo === 'serie' ? o.contenido_json.titulo : o.tipo === 'prompts_ia' ? `${o.contenido_json.modelo_nombre} · ${o.contenido_json.titulo}` : o.tipo === 'espejo' || o.tipo === 'replicas' || o.tipo === 'replica_exacta' ? (reelDe.get(o.reel_id)?.caption || o.contenido_json.reel_url || '').slice(0, 70) : o.contenido_json.cluster || '—') },
      { h: '', v: (o) => btn(st.salida === o.id ? 'Cerrar' : 'Ver', () => { st.salida = st.salida === o.id ? null : o.id; app.render(); }, 'small alt') },
    ], lista) : empty('Aún no has generado guiones ni ofertas.'),
    abierto ? renderOutput(abierto) : null);
}

export function textoGuionGuardado(o) {
  const c = o.contenido_json;
  return [`${o.nombre}`, c.notas ? `(${c.notas})` : '', '',
    ...c.filas.map((f) => `${f.toma} (${f.t_inicio_s}–${f.t_fin_s} s)\n  Grabas: ${f.que_grabas}\n  Edición: ${f.edicion}\n  Dices: ${f.texto_hablado}\n  Texto en pantalla: ${f.texto_pantalla}`),
    '', `Caption: ${c.caption}`].filter((x) => x !== '').join('\n');
}

/** "Mis guiones": los guiones que guardaste con nombre. Se editan aquí mismo, se copian y sirven para sacar prompts de video IA. */
function seccionMisGuiones(app, outputs) {
  const st = (app.state.mis ||= { abierto: null, modelo: 'seedance25', refs: 0 });
  const guiones = outputs.filter((o) => o.tipo === 'guion_guardado').sort((a, b) => (a.actualizado < b.actualizado ? 1 : -1));
  const card = h('section', { class: 'card', id: 'misGuiones' }, h('h2', {}, `Mis guiones (${guiones.length})`),
    h('p', { class: 'hint' }, 'Los guiones que guardaste con "Guardar en Mis guiones" (desde tu versión, el editor, la réplica o una variación). Ábrelos para editarlos, copiarlos o sacar prompts de video IA.'));
  if (!guiones.length) { card.append(empty('Aún no guardaste ningún guion.')); return card; }
  const copiar = (o) => async () => { try { await navigator.clipboard.writeText(textoGuionGuardado(o)); alert('Guion copiado.'); } catch { download(`${o.nombre}.txt`, textoGuionGuardado(o), 'text/plain'); } };
  card.append(table([
    { h: 'Guion', wrap: true, v: (o) => h('span', {}, h('b', {}, o.nombre), h('br'), h('span', { class: 'muted' }, `${o.contenido_json.filas.length} tomas · actualizado el ${fmt.fechaHora(o.actualizado)}`)) },
    { h: 'Origen', wrap: true, v: (o) => (o.origen?.url ? link(o.origen.url, o.origen.tipo === 'variacion' ? 'variación de un video' : o.origen.tipo === 'replica_exacta' ? 'réplica de un video' : 'tu versión de un reel') : '—') },
    { h: '', v: (o) => h('span', { style: 'display:flex;gap:.3rem;flex-wrap:wrap' },
      btn(st.abierto === o.id ? 'Cerrar' : 'Abrir y editar', () => { st.abierto = st.abierto === o.id ? null : o.id; app.render(); }, 'small alt'),
      btn('Copiar', copiar(o), 'small alt'),
      btn('Descargar', () => download(`${o.nombre}.txt`, textoGuionGuardado(o), 'text/plain'), 'small alt'),
      btn('Eliminar', async () => { if (confirm(`¿Eliminar "${o.nombre}"?`)) { await db.del('outputs', o.id); await app.render(); } }, 'small danger')) },
  ], guiones));
  const o = guiones.find((x) => x.id === st.abierto);
  if (o) {
    const c = o.contenido_json;
    const cambios = { filas: c.filas.map(() => ({})) };
    const nom = input({ value: o.nombre, 'aria-label': 'Nombre del guion' });
    nom.addEventListener('input', () => { cambios.nombre = nom.value; });
    const area = (i, campo) => { const t = h('textarea', { style: 'min-height:3.2rem;font-size:.85rem', 'aria-label': `${campo} de ${c.filas[i].toma}` }, c.filas[i][campo] || ''); t.addEventListener('input', () => { cambios.filas[i][campo] = t.value; }); return t; };
    const cap = h('textarea', { style: 'min-height:3.5rem' }, c.caption || '');
    cap.addEventListener('input', () => { cambios.caption = cap.value; });
    const mod = h('select', {}, Object.entries(MODELOS_VIDEO).map(([k, m]) => h('option', { value: k, selected: st.modelo === k }, m.nombre)));
    mod.addEventListener('change', () => { st.modelo = mod.value; });
    const refs = h('select', {}, [0, 1, 2, 3].map((n) => h('option', { value: n, selected: st.refs === n }, n ? `${n} imagen(es) de referencia` : 'Sin imágenes de referencia')));
    refs.addEventListener('change', () => { st.refs = Number(refs.value); });
    card.append(h('div', { class: 'card', style: 'margin-top:1rem' },
      h('label', { class: 'field' }, h('span', {}, 'Nombre'), nom),
      table([
        { h: 'Toma', v: (f) => h('span', {}, h('b', {}, f.toma), h('br'), h('span', { class: 'mono' }, `${f.t_inicio_s}–${f.t_fin_s} s`)) },
        { h: 'Qué grabas', wrap: true, v: (f) => area(c.filas.indexOf(f), 'que_grabas') },
        { h: 'Edición', wrap: true, v: (f) => area(c.filas.indexOf(f), 'edicion') },
        { h: 'Qué dices', wrap: true, v: (f) => area(c.filas.indexOf(f), 'texto_hablado') },
        { h: 'Texto en pantalla', wrap: true, v: (f) => area(c.filas.indexOf(f), 'texto_pantalla') },
      ], c.filas),
      h('label', { class: 'field', style: 'margin-top:.6rem' }, h('span', {}, 'Caption'), cap),
      h('div', { class: 'row' }, btn('Guardar cambios', () => app.run('Guardar guion', async () => { await actualizarGuion(o.id, cambios); })), btn('Copiar', copiar(o), 'alt')),
      h('h3', { class: 'sub3' }, 'Prompts para generar este guion con IA'),
      h('div', { class: 'row' }, h('label', { class: 'field', style: 'flex:1 1 220px' }, h('span', {}, 'Modelo'), mod), h('label', { class: 'field', style: 'flex:1 1 200px' }, h('span', {}, 'Referencias'), refs),
        btn('Generar prompts', () => {
          const s = getSettings();
          if (!s.keys.groq && !s.keys.gemini) { alert('Falta la clave de Groq (Configuración).'); return; }
          app.run('Prompts para IA', (log) => generarPromptsIA(o.id, 0, st.modelo, st.refs, log));
        }))));
    const ps = outputs.filter((x) => x.tipo === 'prompts_ia' && x.origen_id === o.id).sort((a, b) => (a.creado < b.creado ? 1 : -1));
    for (const x of ps) card.append(renderOutput(x, async () => { if (confirm('¿Eliminar estos prompts?')) { await db.del('outputs', x.id); await app.render(); } }));
    if (!c.filas.some((f) => f.t_fin_s > f.t_inicio_s)) card.append(note('warn', 'Este guion no tiene tiempos por toma: los prompts de video IA necesitan tiempos.'));
  }
  return card;
}
