// Orquestación de los módulos M0–M3. Cada paso guarda de dónde salió el dato y cuándo.

import { ACTORS, NETWORKS, formulaVersion, MODELOS_VIDEO, HORMOZI, DIAS_SEMANA } from './core/config.js';
import * as N from './core/normalize.js';
import { buildAnnotations, verifyPainItems, validateScript, hedges, normText, buildVisual, validateEspejo, wordsInRange, validateReplicas, validateReplicaExacta, esEspanol, textoOriginalTomas, agruparClips, validatePromptsIA, fechasSerie, validateSerie } from './core/validate.js';
import { rankProject } from './core/virality.js';
import { scoreClusters, topCitas, trendVerdict } from './core/pains.js';
import * as P from './core/prompts.js';
import { db, uid, getSettings } from './services/store.js';
import { runActor, fetchApifyRecord } from './services/apify.js';
import { llmJSON } from './services/llm.js';
import { transcribeReel, ytSearch, ytComments, geminiVideo } from './services/media.js';

const ahora = () => new Date().toISOString();
const creatorId = (projectId, plataforma, handle) => `${projectId}:${plataforma}:${handle}`;

export function costoEstimado(actor, resultados) {
  return ACTORS[actor].usdInicio + ACTORS[actor].usdPorResultado * resultados;
}

async function registrar(projectId, tipo, run, detalle) {
  await db.put('runs', { id: uid('run'), project_id: projectId, tipo, fecha: ahora(), ...run, detalle });
}

// ---------- M2: ingesta de métricas ----------
export async function ingestMetrics(project, onLog) {
  const th = getSettings().thresholds;
  const creators = (await db.byProject('creators', project.id)).filter((c) => c.origen !== 'enlace');
  if (!creators.length) throw new Error('Añade al menos un referente (pestaña Proyecto) antes de revisar sus cuentas.');
  // Cuántos reels por cuenta lo decide el usuario (pestaña Reels).
  const porPerfil = getSettings().captura.reelsPorCuenta;
  const capturado = ahora();
  const resumen = [];

  const ig = creators.filter((c) => c.plataforma === 'instagram');
  if (ig.length) {
    onLog(`Instagram: pidiendo seguidores de ${ig.length} perfil(es)…`);
    const perf = await runActor(ACTORS.igProfiles.id, { usernames: ig.map((c) => c.handle) },
      { maxChargeUsd: costoEstimado('igProfiles', ig.length) + 0.05, onStatus: onLog });
    await registrar(project.id, 'perfiles_instagram', perf.run, `${perf.items.length} perfiles`);
    const perfiles = perf.items.map((i) => N.normIgProfile(i, capturado)).filter(Boolean);
    for (const c of ig) {
      const p = perfiles.find((x) => x.handle === c.handle);
      if (p) Object.assign(c, { followers: p.followers, url: p.url, privado: p.privado, captured_at: capturado });
      else Object.assign(c, { followers: null, captured_at: capturado, error: 'Apify no devolvió este perfil (no existe, es privado o está restringido).' });
    }
    await db.put('creators', ig);

    const validos = ig.filter((c) => !c.error && !c.privado);
    if (validos.length) {
      onLog(`Instagram: pidiendo los últimos ${porPerfil} reels de ${validos.length} perfil(es)…`);
      const r = await runActor(ACTORS.igReels.id,
        { username: validos.map((c) => c.handle), resultsLimit: porPerfil, skipPinnedPosts: true, skipTrialReels: true },
        { maxChargeUsd: costoEstimado('igReels', validos.length * porPerfil) + 0.05, onStatus: onLog });
      await registrar(project.id, 'reels_instagram', r.run, `${r.items.length} resultados`);
      const reels = r.items.map((i) => N.normIgReel(i, capturado)).filter(Boolean);
      resumen.push(await guardarReels(project, validos, reels, capturado));
    }
  }

  const tt = creators.filter((c) => c.plataforma === 'tiktok');
  if (tt.length) {
    onLog(`TikTok: pidiendo los últimos ${porPerfil} videos de ${tt.length} perfil(es)…`);
    const r = await runActor(ACTORS.ttVideos.id,
      { profiles: tt.map((c) => c.handle), resultsPerPage: porPerfil, profileScrapeSections: ['videos'], profileSorting: 'latest', excludePinnedPosts: true },
      { maxChargeUsd: costoEstimado('ttVideos', tt.length * porPerfil) + 0.05, onStatus: onLog });
    await registrar(project.id, 'videos_tiktok', r.run, `${r.items.length} resultados`);
    const reels = r.items.map((i) => N.normTtVideo(i, capturado)).filter(Boolean);
    for (const c of tt) {
      const uno = reels.find((x) => x.handle === c.handle);
      Object.assign(c, { followers: uno ? uno.followers : null, captured_at: capturado, url: `https://www.tiktok.com/@${c.handle}`,
        error: uno ? undefined : 'Apify no devolvió videos de este perfil.' });
    }
    await db.put('creators', tt);
    resumen.push(await guardarReels(project, tt, reels, capturado));
  }
  return resumen.flat();
}

async function guardarReels(project, creators, reels, capturado) {
  const filas = [], snaps = [], resumen = [];
  const previos = new Map((await db.byProject('reels', project.id)).map((r) => [r.id, r]));
  for (const c of creators) {
    const propios = reels.filter((r) => r.handle === c.handle);
    for (const r of propios) {
      const { followers, handle, ...resto } = r; // los seguidores van en `creators`
      const id = `${project.id}:${r.id}`;
      const prev = previos.get(id);
      filas.push({ ...resto, id, project_id: project.id, creator_id: c.id, ...(prev?.nota ? { nota: prev.nota } : {}), ...(prev?.elegido ? { elegido: true } : {}) });
      snaps.push({ id: `${project.id}:${r.id}@${capturado}`, project_id: project.id, reel_id: `${project.id}:${r.id}`, captured_at: capturado, views: r.views, likes: r.likes, comments: r.comments });
    }
    resumen.push({ handle: c.handle, plataforma: c.plataforma, reels: propios.length, followers: c.followers });
  }
  if (filas.length) { await db.put('reels', filas); await db.put('metric_snapshots', snaps); }
  return resumen;
}

export async function ranking(project) {
  const th = getSettings().thresholds;
  const [creators, reels, snaps] = await Promise.all([db.byProject('creators', project.id), db.byProject('reels', project.id), db.byProject('metric_snapshots', project.id)]);
  // El instante de referencia es la última captura: el mismo conjunto de datos da siempre el mismo ranking.
  const capturas = reels.map((r) => Date.parse(r.captured_at)).filter(Number.isFinite);
  const ref = capturas.length ? Math.max(...capturas) : Date.now();
  const res = rankProject(creators, reels, snaps, th, ref);
  return { ...res, creators, reels, referencia: new Date(ref).toISOString(), formula_version: formulaVersion(th) };
}

// ---------- M2: reels elegidos por enlace ----------
/** Trae las métricas reales de reels concretos que el usuario ya sabe que funcionaron. */
export async function addReelsByUrl(project, texto, onLog) {
  const partes = [...new Set(String(texto).split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))];
  const ig = [], tt = [], malos = [];
  for (const u of partes) { const r = N.parseReelUrl(u); if (!r) malos.push(u); else (r.plataforma === 'instagram' ? ig : tt).push(r.url); }
  if (malos.length) onLog(`Ignorados porque no son enlaces de reel de Instagram ni de video de TikTok: ${malos.join(', ')}`);
  if (!ig.length && !tt.length) throw new Error('No hay ningún enlace de reel válido.');
  const capturado = ahora();
  const reels = [];
  if (ig.length) {
    onLog(`Instagram: trayendo ${ig.length} reel(s)…`);
    const r = await runActor(ACTORS.igReels.id, { username: [...new Set(ig)], resultsLimit: 1 },
      { maxChargeUsd: costoEstimado('igReels', ig.length) + 0.05, onStatus: onLog });
    await registrar(project.id, 'reels_por_enlace_instagram', r.run, `${r.items.length} resultados`);
    reels.push(...r.items.map((i) => N.normIgReel(i, capturado)).filter(Boolean));
  }
  if (tt.length) {
    onLog(`TikTok: trayendo ${tt.length} video(s)…`);
    const r = await runActor(ACTORS.ttVideos.id, { postURLs: [...new Set(tt)], resultsPerPage: 1 },
      { maxChargeUsd: costoEstimado('ttVideos', tt.length) + 0.05, onStatus: onLog });
    await registrar(project.id, 'reels_por_enlace_tiktok', r.run, `${r.items.length} resultados`);
    reels.push(...r.items.map((i) => N.normTtVideo(i, capturado)).filter(Boolean));
  }
  const igSinSeguidores = [];
  for (const r of reels) {
    if (!r.handle) continue;
    const cid = creatorId(project.id, r.plataforma, r.handle);
    let c = await db.get('creators', cid);
    if (!c) {
      c = { id: cid, project_id: project.id, plataforma: r.plataforma, handle: r.handle, followers: r.followers ?? null, origen: 'enlace', captured_at: r.followers != null ? capturado : null,
        url: r.plataforma === 'instagram' ? `https://www.instagram.com/${r.handle}/` : `https://www.tiktok.com/@${r.handle}` };
      await db.put('creators', c);
    }
    if (r.plataforma === 'instagram' && c.followers == null) igSinSeguidores.push(c);
    const { followers, handle, ...resto } = r;
    const prev = await db.get('reels', `${project.id}:${r.id}`);
    await db.put('reels', { ...resto, id: `${project.id}:${r.id}`, project_id: project.id, creator_id: cid, elegido: true, ...(prev?.nota ? { nota: prev.nota } : {}) });
    await db.put('metric_snapshots', { id: `${project.id}:${r.id}@${capturado}`, project_id: project.id, reel_id: `${project.id}:${r.id}`, captured_at: capturado, views: r.views, likes: r.likes, comments: r.comments });
  }
  const handles = [...new Set(igSinSeguidores.map((c) => c.handle))];
  if (handles.length) {
    onLog(`Instagram: trayendo seguidores de ${handles.length} cuenta(s)…`);
    try {
      const perf = await runActor(ACTORS.igProfiles.id, { usernames: handles }, { maxChargeUsd: costoEstimado('igProfiles', handles.length) + 0.05, onStatus: onLog });
      await registrar(project.id, 'perfiles_instagram', perf.run, `${perf.items.length} perfiles`);
      const perfiles = perf.items.map((i) => N.normIgProfile(i, capturado)).filter(Boolean);
      for (const c of igSinSeguidores) { const p = perfiles.find((x) => x.handle === c.handle); if (p) await db.put('creators', { ...c, followers: p.followers, captured_at: capturado }); }
    } catch (e) { onLog(`No se pudieron traer los seguidores: ${e.message}`); }
  }
  return reels.length;
}

// ---------- M2: análisis a fondo (video, transcripción, visual y gatillos) ----------
/** Apify descarga el video del reel y el navegador lo recibe (se guarda después si la opción está activa). */
async function descargarVideo(project, reel, onLog) {
  const ig = reel.plataforma === 'instagram';
  const actor = ig ? ACTORS.igReels.id : ACTORS.ttVideos.id;
  const input = ig ? { username: [reel.url], resultsLimit: 1, includeDownloadedVideo: true } : { postURLs: [reel.url], resultsPerPage: 1, shouldDownloadVideos: true };
  onLog(`Apify: descargando el video de ${reel.url}…`);
  const r = await runActor(actor, input, { maxChargeUsd: 0.6, onStatus: onLog });
  await registrar(project.id, 'descarga_video', r.run, reel.url);
  const item = r.items.find((x) => x && !x.error);
  if (!item) throw new Error('Apify no devolvió este reel (puede haberse borrado o ser privado).');
  // De paso se actualizan las métricas con la captura recién hecha.
  const fresco = ig ? N.normIgReel(item, ahora()) : N.normTtVideo(item, ahora());
  if (fresco) {
    const { followers, handle, id, ...m } = fresco;
    await db.put('reels', { ...reel, ...m, id: reel.id });
    await db.put('metric_snapshots', { id: `${reel.id}@${fresco.captured_at}`, project_id: project.id, reel_id: reel.id, captured_at: fresco.captured_at, views: fresco.views, likes: fresco.likes, comments: fresco.comments });
    Object.assign(reel, m);
  }
  const url = N.findApifyRecordUrl(item);
  if (!url) throw new Error('Apify no incluyó el video descargado en la respuesta.');
  const blob = await fetchApifyRecord(url);
  onLog(`Video recibido en memoria (${(blob.size / 1048576).toFixed(1)} MB${r.run.costoUsd != null ? `; costo de Apify: $${r.run.costoUsd.toFixed(3)}` : ''}).`);
  return blob;
}

/**
 * Análisis a fondo de un reel: video → transcripción con tiempos (Groq) → desglose visual toma a toma (Gemini)
 * → gatillos por segmento. El video se guarda en este navegador (si la opción está activa) para no pagar dos veces.
 */
export async function analizarReel(project, reel, { archivo, onLog } = {}) {
  let blob = archivo || null;
  let yaGuardado = false;
  if (!blob) {
    const v = await db.get('videos', reel.id);
    if (v?.blob) { blob = v.blob; yaGuardado = true; onLog('Uso el video ya guardado (sin coste de Apify).'); }
  }
  if (!blob) {
    try { blob = await descargarVideo(project, reel, onLog); }
    catch (e) { onLog(`No se pudo descargar el video (${e.message}). Sigo solo con el audio.`); }
  }
  if (blob && !yaGuardado && getSettings().guardarVideos) {
    try {
      await db.put('videos', { id: reel.id, project_id: project.id, reel_id: reel.id, blob, size: blob.size, type: /^video\//.test(blob.type) ? blob.type : 'video/mp4', guardado: ahora() });
      onLog('Video guardado en este navegador.');
    } catch (e) { onLog(`No se pudo guardar el video (${e.message}); el análisis continúa.`); }
  }
  onLog('Transcribiendo el audio…');
  let t = null;
  try { t = await transcribeReel(reel, { archivo: blob ? new File([blob], 'reel.mp4', { type: blob.type || 'video/mp4' }) : undefined, onLog }); }
  catch (e) { if (!blob) throw e; onLog(`Transcripción: ${e.message}`); }
  let visual = null, visualError = null;
  if (blob && getSettings().keys.gemini) {
    onLog('Gemini está mirando el video toma por toma…');
    try {
      const g = await geminiVideo(blob, P.promptVisual(reel, t?.texto || ''), onLog);
      visual = { ...buildVisual(g.json, reel.duration_s ?? t?.duracion_s), modelo: g.modelo, creado: ahora() };
      if (!visual.tomas.length) { visualError = 'Gemini no devolvió tomas válidas.'; visual = null; }
    } catch (e) { visualError = e.message; }
  } else visualError = blob ? 'Falta la clave de Gemini (Configuración).' : 'No se pudo obtener el video.';
  if (visualError) onLog(`Análisis visual no disponible: ${visualError}`);
  blob = null;
  const tr = {
    id: reel.id, project_id: project.id, reel_id: reel.id, creado: ahora(),
    idioma: t?.idioma ?? null, modelo: t?.modelo ?? null, via: t?.via ?? null,
    words: t?.words || [], texto: t?.texto || '', sin_voz: !!t && !t.words.length,
    visual, visual_error: visual ? null : visualError,
  };
  await db.put('transcripts', tr);
  let anotaciones = 0;
  if (tr.words.length) {
    onLog(`Anotando gatillos (${tr.words.length} palabras)…`);
    const r = await llmJSON({ ...P.promptAnotador(project, reel, tr.words), maxTokens: 4000 }, onLog);
    const res = buildAnnotations(reel.id, tr.words, r.json?.segmentos);
    const viejas = (await db.byProject('annotations', project.id)).filter((a) => a.reel_id === reel.id);
    if (viejas.length) await db.del('annotations', viejas.map((a) => a.id));
    await db.put('annotations', res.anotaciones.map((a) => ({ ...a, project_id: project.id, generado_por: `${r.proveedor} · ${r.modelo}`, generado: r.fecha })));
    anotaciones = res.anotaciones.length;
  }
  if (!tr.words.length && !visual) throw new Error('Dato insuficiente: no se obtuvo ni la voz ni el video de este reel. Sube el archivo de video con "Subir archivo".');
  try { await asegurarTraduccion(reel, onLog); } catch (e) { onLog(`No se pudo traducir (${e.message}); puedes intentarlo con "Traducir al español".`); }
  return { anotaciones, tomas: visual?.tomas.length || 0, palabras: tr.words.length };
}
export const transcribeAndAnnotate = analizarReel;

/** Nota del usuario sin campos vacíos (o null). */
export function notaLimpia(nota) {
  const n = { mantener: String(nota?.mantener || '').trim(), agregar: String(nota?.agregar || '').trim(), como: String(nota?.como || '').trim() };
  return n.mantener || n.agregar || n.como ? n : null;
}
/** Si el usuario pidió mantener frases del original en su nota, copiarlas no es un error sino lo pedido. */
function permitirLoPedido(v, nota) {
  const pedido = normText(`${nota?.mantener || ''} ${nota?.como || ''}`);
  if (!pedido) return v;
  const problemas = v.problemas.map((p) => {
    const m = /copia una frase del original \("([^"]+)"\)/.exec(p.msg);
    return m && pedido.includes(normText(m[1]).split(' ').slice(0, 3).join(' ')) ? { nivel: 'aviso', msg: `${p.msg.replace(/\.$/, '')} (lo pediste en tu nota).` } : p;
  });
  return { ...v, problemas, ok: !problemas.some((p) => p.nivel === 'error') };
}

/** Tomas del original con lo que se dice en cada una (de la transcripción) y sus funciones. */
function tomasDe(tr, anot) {
  let tomas = tr.visual?.tomas;
  if (!tomas?.length) {
    tomas = anot.sort((a, b) => a.start_ms - b.start_ms).map((a, i) => ({ id: `B${i + 1}`, t_inicio_s: Math.round(a.start_ms / 100) / 10, t_fin_s: Math.round(a.end_ms / 100) / 10, plano: '', que_se_ve: '', texto_en_pantalla: '', edicion: '', voz: a.texto_exacto }));
  }
  return tomas.map((t) => {
    const dice = tr.words?.length ? wordsInRange(tr.words, t.t_inicio_s, t.t_fin_s) : t.voz;
    const funciones = [...new Set(anot.filter((a) => a.start_ms / 1000 < t.t_fin_s && a.end_ms / 1000 > t.t_inicio_s && a.funcion !== 'sin_gatillo').map((a) => a.funcion))].join(', ');
    const tr_t = tr.traduccion?.tomas?.[t.id];
    return { ...t, dice, funciones, dice_es: tr_t?.dice_es || '', pantalla_es: tr_t?.pantalla_es || '' };
  });
}

/** Si el video está en otro idioma, traduce al español lo que se dice y se lee (una sola vez; queda guardado). */
export async function asegurarTraduccion(reel, onLog, { forzar = false } = {}) {
  const tr = await db.get('transcripts', reel.id);
  if (!tr || (tr.traduccion && !forzar)) return tr;
  const hayTexto = tr.texto || tr.visual?.tomas?.some((t) => t.texto_en_pantalla || t.voz);
  if (!hayTexto || (!forzar && (esEspanol(tr.idioma) || !tr.idioma))) return tr;
  onLog?.(`El video está en ${tr.idioma || 'otro idioma'}: traduciendo al español…`);
  const anot = (await db.byProject('annotations', tr.project_id)).filter((a) => a.reel_id === reel.id);
  const tomas = tomasDe(tr, anot);
  const r = await llmJSON({ ...P.promptTraduccion(tr.texto, tomas), maxTokens: 3500 }, onLog);
  const porId = {};
  for (const x of Array.isArray(r.json?.tomas) ? r.json.tomas : []) {
    const id = String(x?.id || '').trim().toUpperCase();
    if (tomas.some((t) => t.id === id)) porId[id] = { dice_es: String(x?.dice_es || '').trim(), pantalla_es: String(x?.pantalla_es || '').trim() };
  }
  tr.traduccion = { texto_es: String(r.json?.texto_es || '').trim(), idioma_origen: String(r.json?.idioma_origen || tr.idioma || '').trim(), tomas: porId, por: `${r.proveedor} · ${r.modelo}`, creado: r.fecha };
  await db.put('transcripts', tr);
  return tr;
}

/** "Crear mi versión": analiza el reel si hace falta y escribe el guion espejo adaptado al servicio del usuario. */
export async function crearMiVersion(project, reel, redKey, onLog, nota = null) {
  if (!project.nicho_usuario) throw new Error('Escribe tu servicio (lo que vendes) en la pestaña Proyecto: sin eso no se puede adaptar el reel.');
  let tr = await db.get('transcripts', reel.id);
  const sinPersonajes = tr?.visual && (tr.visual.desglose_v || 0) < 3 && getSettings().keys.gemini;
  if (sinPersonajes) onLog('Actualizo el análisis del video para incluir los personajes (uso el video guardado si existe).');
  if (!tr || sinPersonajes || (!tr.visual && getSettings().keys.gemini && !tr.visual_error)) {
    await analizarReel(project, reel, { onLog });
    tr = await db.get('transcripts', reel.id);
  }
  const anot = (await db.byProject('annotations', project.id)).filter((a) => a.reel_id === reel.id);
  tr = (await asegurarTraduccion(reel, onLog)) || tr;
  const tomas = tomasDe(tr, anot);
  if (!tomas.length) throw new Error('Dato insuficiente: este reel no tiene tomas ni segmentos analizados.');
  const red = NETWORKS[redKey];
  const [menciones, clusters] = await Promise.all([db.byProject('pain_mentions', project.id), db.byProject('pain_clusters', project.id)]);
  const citas = menciones.filter((m) => m.cluster_id).sort((a, b) => b.intensidad - a.intensidad || (a.id < b.id ? -1 : 1)).slice(0, 6).map((m) => m.cita_corta);
  onLog(`Escribiendo tu versión para ${red.nombre} (${tomas.length} tomas)…`);
  const r = await llmJSON({ ...P.promptEspejo(project, red, reel, tomas, tr.visual, anot, citas, null, getSettings().estilo, nota), maxTokens: 4500 }, onLog);
  const fuentes = [tr.texto, reel.caption, ...tomas.map((t) => t.texto_en_pantalla), ...tomas.map((t) => t.voz)];
  const v = permitirLoPedido(validateEspejo(r.json, tomas, red, fuentes), nota);
  const act = (Array.isArray(r.json?.actualizaciones) ? r.json.actualizaciones : [])
    .map((a) => ({ original: String(a?.original || '').trim(), actual: String(a?.actual || '').trim(), motivo: String(a?.motivo || '').trim() })).filter((a) => a.original && a.actual);
  const out = {
    id: uid('out'), project_id: project.id, tipo: 'espejo', red: redKey, reel_id: reel.id, creado: r.fecha,
    generado_por: `${r.proveedor} · ${r.modelo}`, formula_version: formulaVersion(getSettings().thresholds),
    contenido_json: {
      nota: notaLimpia(nota),
      reel_url: reel.url, reel_views: reel.views, con_visual: !!tr.visual, visual_modelo: tr.visual?.modelo || null,
      formato: tr.visual?.formato || '', subtitulos: tr.visual?.subtitulos || '', musica: tr.visual?.musica || '', cortes_por_10s: tr.visual?.cortes_por_10s ?? null,
      filas: v.filas, caption: v.caption, actualizaciones: act,
      personajes: (Array.isArray(r.json?.personajes) ? r.json.personajes : []).map((x) => ({ original: String(x?.original || '').trim(), tu_version: String(x?.tu_version || '').trim() })).filter((x) => x.original && x.tu_version).slice(0, 8),
      lista_de_grabacion: (Array.isArray(r.json?.lista_de_grabacion) ? r.json.lista_de_grabacion : []).map(String).filter(Boolean).slice(0, 20),
      que_ensena: String(r.json?.que_ensena || '').trim(), citas_usadas: citas.length, clusters: clusters.length,
      validacion: { ok: v.ok, problemas: v.problemas, duracion_s: v.duracion_s, hashtags: v.hashtags, caption_chars: v.caption.length },
    },
  };
  await db.put('outputs', out);
  return out;
}

// ---------- M1: recolección de comentarios ----------
async function guardarComentarios(project, crudos) {
  const existentes = new Set((await db.byProject('comments', project.id)).map((c) => c.id));
  const nuevos = [];
  for (const c of crudos) {
    const a = await N.anonymize(c, project.id);
    if (!existentes.has(a.id)) { existentes.add(a.id); nuevos.push(a); }
  }
  if (nuevos.length) await db.put('comments', nuevos);
  return nuevos.length;
}

export async function generarConsultas(project, onLog) {
  const r = await llmJSON({ ...P.promptConsultas(project), maxTokens: 1500 }, onLog);
  const lista = (r.json?.consultas || []).map((c) => String(c).trim()).filter(Boolean);
  if (!lista.length) throw new Error('El LLM no devolvió consultas.');
  return [...new Set(lista)].slice(0, 30);
}

export async function collectYoutube(project, consultas, { videosPorConsulta, paginas }, onLog) {
  let total = 0, videos = 0;
  const vistos = new Set();
  for (const q of consultas) {
    onLog(`YouTube: buscando "${q}"…`);
    const vids = await ytSearch(q, { max: videosPorConsulta });
    for (const v of vids) {
      if (vistos.has(v.videoId)) continue;
      vistos.add(v.videoId);
      const { comentarios, omitido } = await ytComments(v.videoId, { paginas });
      if (omitido) { onLog(`  · "${v.titulo.slice(0, 60)}": ${omitido}.`); continue; }
      const n = await guardarComentarios(project, comentarios);
      total += n; videos++;
      onLog(`  · "${v.titulo.slice(0, 60)}": ${comentarios.length} comentarios (${n} nuevos).`);
    }
  }
  await registrar(project.id, 'comentarios_youtube', { actor: 'YouTube Data API v3' }, `${consultas.length} consultas, ${videos} videos, ${total} comentarios nuevos`);
  return { total, videos };
}

export async function collectReelComments(project, reels, porReel, onLog) {
  let total = 0;
  const ig = reels.filter((r) => r.plataforma === 'instagram');
  const tt = reels.filter((r) => r.plataforma === 'tiktok');
  if (ig.length) {
    onLog(`Instagram: pidiendo hasta ${porReel} comentarios de ${ig.length} reel(s)…`);
    const r = await runActor(ACTORS.igComments.id, { directUrls: ig.map((x) => x.url), resultsLimit: porReel },
      { maxChargeUsd: costoEstimado('igComments', ig.length * porReel) + 0.05, onStatus: onLog });
    await registrar(project.id, 'comentarios_instagram', r.run, `${r.items.length} comentarios`);
    total += await guardarComentarios(project, r.items.map(N.normIgComment).filter(Boolean));
  }
  if (tt.length) {
    onLog(`TikTok: pidiendo hasta ${porReel} comentarios de ${tt.length} video(s)…`);
    const r = await runActor(ACTORS.ttComments.id, { postURLs: tt.map((x) => x.url), commentsPerPost: porReel, maxRepliesPerComment: 0 },
      { maxChargeUsd: costoEstimado('ttComments', tt.length * porReel) + 0.05, onStatus: onLog });
    await registrar(project.id, 'comentarios_tiktok', r.run, `${r.items.length} comentarios`);
    total += await guardarComentarios(project, r.items.map(N.normTtComment).filter(Boolean));
  }
  return total;
}

export async function addManual(project, texto, url, fecha) {
  return guardarComentarios(project, N.parseManualPaste(texto, url, fecha));
}

// ---------- M1: extracción y agrupación ----------
const LOTE = 12; // cabe en el límite gratuito de Groq (8.000 tokens por minuto, sumando entrada y salida)

// Señales de que un comentario expresa un problema: se leen primero para no gastar cupo de IA en saludos y elogios.
const SENAL_DOLOR = /\b(no (puedo|s[eé]|consigo|logro|me sale|me funciona|entiendo|tengo)|problema|ayuda|dif[ií]cil|frustr|llevo|intent[eé]|necesito|c[oó]mo (hago|puedo|se)|por qu[eé]|pagu[eé]|pagar[ií]a|caro|precio|cuesta|odio|miedo|no funciona|error|nadie|nunca|cansad|harta|harto|perd[ií])/i;
const prioridad = (c) => (SENAL_DOLOR.test(c.texto) ? 2 : 0) + Math.min(c.texto.length / 200, 1);

export async function extractPains(project, onLog, debeParar = () => false, { max = Infinity } = {}) {
  const pendientes = (await db.byProject('comments', project.id)).filter((c) => !c.procesado && c.texto)
    .sort((a, b) => prioridad(b) - prioridad(a) || (a.id < b.id ? -1 : 1)).slice(0, max);
  let menciones = 0, rechazados = 0, procesados = 0;
  for (let i = 0; i < pendientes.length; i += LOTE) {
    if (debeParar()) break;
    const lote = pendientes.slice(i, i + LOTE);
    onLog(`Extrayendo dolores: comentarios ${i + 1}–${i + lote.length} de ${pendientes.length}…`);
    const r = await llmJSON({ ...P.promptExtractor(lote), maxTokens: 3500 }, onLog);
    const v = verifyPainItems(lote, r.json?.dolores);
    if (v.menciones.length) await db.put('pain_mentions', v.menciones.map((m) => ({ ...m, cluster_id: null, generado_por: `${r.proveedor} · ${r.modelo}`, generado: r.fecha })));
    // Privacidad: una vez procesado, el texto completo del comentario se borra; queda solo la cita corta.
    await db.put('comments', lote.map((c) => ({ ...c, procesado: true, texto: '' })));
    menciones += v.menciones.length; rechazados += v.rechazados.length; procesados += lote.length;
  }
  const quedan = (await db.byProject('comments', project.id)).filter((c) => !c.procesado && c.texto).length;
  return { procesados, menciones, rechazados, restantes: quedan };
}

export async function clusterPains(project, onLog) {
  const menciones = await db.byProject('pain_mentions', project.id);
  if (!menciones.length) throw new Error('No hay dolores extraídos todavía.');
  const unicos = [...new Set(menciones.map((m) => normText(m.dolor_norm)))];
  const grupoDe = new Map();
  const nombres = [];
  const TROZO = 60;
  let por = '';
  for (let i = 0; i < unicos.length; i += TROZO) {
    const trozo = unicos.slice(i, i + TROZO);
    onLog(`Agrupando dolores ${i + 1}–${i + trozo.length} de ${unicos.length}…`);
    const r = await llmJSON({ ...P.promptAgrupador(trozo, nombres), maxTokens: 3500 }, onLog);
    por = `${r.proveedor} · ${r.modelo}`;
    for (const a of r.json?.asignaciones || []) {
      const idx = Number(a?.i);
      const g = String(a?.grupo || '').trim();
      if (!Number.isInteger(idx) || !trozo[idx] || !g) continue;
      const canon = nombres.find((n) => normText(n) === normText(g)) || (nombres.push(g), g);
      grupoDe.set(trozo[idx], canon);
    }
  }
  const previos = await db.byProject('pain_clusters', project.id);
  if (previos.length) await db.del('pain_clusters', previos.map((c) => c.id));
  const clusters = nombres.map((nombre, i) => ({ id: `${project.id}:cl${i}`, project_id: project.id, nombre, generado_por: por, generado: ahora() }));
  if (clusters.length) await db.put('pain_clusters', clusters);
  const idDe = new Map(clusters.map((c) => [c.nombre, c.id]));
  const sinGrupo = [];
  for (const m of menciones) {
    const g = grupoDe.get(normText(m.dolor_norm));
    m.cluster_id = g ? idDe.get(g) : null;
    if (!g) sinGrupo.push(m.id);
  }
  await db.put('pain_mentions', menciones);
  return { clusters: clusters.length, sinGrupo: sinGrupo.length };
}

export async function painBoard(project) {
  const th = getSettings().thresholds;
  const [menciones, clusters, trends] = await Promise.all([db.byProject('pain_mentions', project.id), db.byProject('pain_clusters', project.id), db.get('trends', project.id)]);
  const trend = trendVerdict(trends?.puntos, th.trendsMinRatio);
  const scored = scoreClusters(menciones, clusters, th, Date.now(), trend);
  return { clusters: scored, menciones, trend, trends, formula_version: formulaVersion(th) };
}

/**
 * Búsqueda automática de dolores: genera las búsquedas, recoge comentarios de YouTube y de los reels analizados,
 * lee los más prometedores con IA y los agrupa. Cada paso se salta (y lo dice) si falta su clave.
 */
export async function autoPains(project, onLog, { maxLeer = 240 } = {}) {
  const s = getSettings();
  let fuentes = 0;
  if (s.keys.youtube) {
    let consultas = project.consultas?.length ? project.consultas : null;
    if (!consultas) {
      onLog('Pensando qué buscaría tu audiencia en YouTube…');
      consultas = await generarConsultas(project, onLog);
      project.consultas = consultas;
      await db.put('projects', project);
      onLog(`Búsquedas: ${consultas.join(' · ')}`);
    }
    const r = await collectYoutube(project, consultas.slice(0, 10), { videosPorConsulta: 3, paginas: 1 }, onLog);
    onLog(`YouTube: ${r.total} comentarios nuevos de ${r.videos} videos.`);
    fuentes++;
  } else onLog('Sin clave de YouTube: se omite YouTube (añádela en Configuración).');
  if (s.keys.apify) {
    const R = await ranking(project);
    const elegidos = R.reels.filter((r) => r.elegido);
    const top = R.rows.slice(0, 5).map((x) => R.reels.find((r) => r.id === x.reel_id));
    const reels = [...new Map([...elegidos, ...top].map((r) => [r.id, r])).values()].slice(0, 8);
    const ya = new Set((await db.byProject('comments', project.id)).map((c) => c.origen || N.origenDe(c.url)));
    const faltan = reels.filter((r) => !ya.has(N.origenDe(r.url)));
    if (faltan.length) {
      const n = await collectReelComments(project, faltan, 20, onLog);
      onLog(`Reels analizados: ${n} comentarios nuevos.`);
      fuentes++;
    } else if (reels.length) fuentes++;
    else onLog('Aún no hay reels elegidos ni ranking: se omiten sus comentarios.');
  }
  if (!fuentes) throw new Error('No hay de dónde sacar comentarios: añade la clave de YouTube o elige reels en la pestaña Reels.');
  const e = await extractPains(project, onLog, undefined, { max: maxLeer });
  onLog(`${e.procesados} comentarios leídos → ${e.menciones} dolores con cita literal.${e.restantes ? ` Quedan ${e.restantes} por leer (botón "Leer más comentarios").` : ''}`);
  const total = (await db.byProject('pain_mentions', project.id)).length;
  if (total) { const c = await clusterPains(project, onLog); onLog(`${c.clusters} grupos de dolores.`); }
  return e;
}

// ---------- Desglosar y replicar ----------
/** Espacio aparte para esta sección: no pertenece a ningún proyecto ni usa su tema, servicio o audiencia. */
export const ESTUDIO = Object.freeze({ id: 'estudio', tema: 'Desglosar y replicar', nicho_usuario: '', audiencia: '' });
/** Contexto neutro para analizar un reel de cualquier proyecto sin usar el tema, el servicio ni la audiencia de ese proyecto. */
export const proyectoNeutro = (reel) => ({ ...ESTUDIO, id: reel.project_id });

/** Guía para recrear el video exacto + variaciones. Totalmente independiente de los proyectos. */
export async function replicarExacto(reel, { red: redKey, gancho, objetivo, variaciones = 3, nota = null }, onLog) {
  if (gancho && !String(objetivo || '').trim()) throw new Error('Escribe con qué quieres conectar el cierre, o desmarca la opción.');
  // Reutiliza el análisis que ya exista (de cualquier proyecto): solo analiza si el video no tiene desglose visual.
  let tr = await db.get('transcripts', reel.id);
  if (!tr?.visual) tr = await desglosar(proyectoNeutro(reel), reel, onLog);
  else if ((tr.visual.desglose_v || 0) < 3 && getSettings().keys.gemini) { onLog('Actualizo el análisis para incluir los personajes (uso el video guardado si existe).'); tr = await desglosar(proyectoNeutro(reel), reel, onLog, { forzar: true }); }
  else onLog('Uso el desglose que ya tenías (sin volver a transcribir).');
  tr = (await asegurarTraduccion(reel, onLog)) || tr;
  const anot = (await db.byProject('annotations', reel.project_id)).filter((a) => a.reel_id === reel.id);
  const tomas = tomasDe(tr, anot);
  const red = NETWORKS[redKey];
  onLog(`Escribiendo cómo replicarlo exacto y ${variaciones} variaciones…`);
  const r = await llmJSON({ ...P.promptReplicaExacta(red, reel, tomas, tr.visual, { gancho, objetivo: String(objetivo || '').trim(), variaciones, estilo: getSettings().estilo, nota }), maxTokens: 5000 }, onLog);
  const v = validateReplicaExacta(r.json, tomas, red, gancho, variaciones);
  const out = {
    id: uid('out'), project_id: ESTUDIO.id, tipo: 'replica_exacta', red: redKey, reel_id: reel.id, creado: r.fecha,
    generado_por: `${r.proveedor} · ${r.modelo}`, formula_version: formulaVersion(getSettings().thresholds),
    contenido_json: {
      reel_url: reel.url, reel_nombre: reel.nombre_archivo || null, reel_views: reel.views, gancho: !!gancho, objetivo: gancho ? String(objetivo).trim() : '',
      formato: tr.visual.formato, estructura: tr.visual.estructura, visual_modelo: tr.visual.modelo, ...v, nota: notaLimpia(nota),
    },
  };
  await db.put('outputs', out);
  return out;
}

/** Un video subido desde el equipo del usuario: se guarda como un reel más del proyecto. */
export async function addUploadedVideo(project, file, onLog) {
  if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm)$/i.test(file.name)) throw new Error('El archivo no es un video (mp4, mov o webm).');
  const huella = (await N.sha256Hex(`${file.name}|${file.size}|${file.lastModified}`)).slice(0, 12);
  const cid = `${project.id}:archivo:subidos`;
  if (!(await db.get('creators', cid))) await db.put('creators', { id: cid, project_id: project.id, plataforma: 'archivo', handle: 'video subido', followers: null, origen: 'enlace', captured_at: null, url: null });
  const id = `${project.id}:up:${huella}`;
  const reel = { id, project_id: project.id, creator_id: cid, plataforma: 'archivo', shortcode: huella, url: null, nombre_archivo: file.name, posted_at: null, duration_s: null,
    caption: '', views: null, likes: null, comments: null, shares: null, saves: null, elegido: true, captured_at: ahora(), fuente_dato: `Archivo subido por ti (${file.name})` };
  await db.put('reels', reel);
  await db.put('videos', { id, project_id: project.id, reel_id: id, blob: file, size: file.size, type: /^video\//.test(file.type) ? file.type : 'video/mp4', guardado: ahora() });
  onLog(`Video "${file.name}" guardado (${(file.size / 1048576).toFixed(1)} MB).`);
  return reel;
}

/** Desglose paso a paso: analiza el reel (o lo vuelve a analizar si el análisis es anterior al desglose de entretenimiento). */
export async function desglosar(project, reel, onLog, { forzar = false } = {}) {
  if (!getSettings().keys.gemini) throw new Error('Falta la clave de Gemini (Configuración): es la que mira el video para desglosarlo.');
  const tr = await db.get('transcripts', reel.id);
  if (!forzar && tr?.visual?.desglose_v >= 3) { onLog('Este video ya estaba desglosado.'); return tr; }
  await analizarReel(project, reel, { onLog });
  const nuevo = await db.get('transcripts', reel.id);
  if (!nuevo?.visual) throw new Error(`No se pudo desglosar el video: ${nuevo?.visual_error || 'sin análisis visual'}.`);
  return nuevo;
}

/** 3 réplicas + 2 variaciones del video; con "gancho", cada una termina conectando con el objetivo indicado. */
export async function crearReplicas(project, reel, { red: redKey, gancho, objetivo }, onLog) {
  if (gancho && !String(objetivo || '').trim()) throw new Error('Escribe con qué servicio, producto u objetivo quieres conectar el video.');
  const tr = await desglosar(project, reel, onLog);
  const anot = (await db.byProject('annotations', project.id)).filter((a) => a.reel_id === reel.id);
  const tomas = tomasDe(tr, anot);
  const red = NETWORKS[redKey];
  onLog(`Escribiendo 3 réplicas y 2 variaciones para ${red.nombre}${gancho ? ' con cierre hacia tu objetivo' : ''}…`);
  const r = await llmJSON({ ...P.promptReplicas(project, red, reel, tomas, tr.visual, { gancho, objetivo: String(objetivo || '').trim() }), maxTokens: 5000 }, onLog);
  const fuentes = [tr.texto, reel.caption, ...tomas.map((t) => t.texto_en_pantalla), ...tomas.map((t) => t.voz)];
  const opciones = validateReplicas(r.json, tomas, red, fuentes, gancho);
  const out = {
    id: uid('out'), project_id: project.id, tipo: 'replicas', red: redKey, reel_id: reel.id, creado: r.fecha,
    generado_por: `${r.proveedor} · ${r.modelo}`, formula_version: formulaVersion(getSettings().thresholds),
    contenido_json: {
      reel_url: reel.url, reel_nombre: reel.nombre_archivo || null, reel_views: reel.views, gancho: !!gancho, objetivo: gancho ? String(objetivo).trim() : '',
      formato: tr.visual.formato, estructura: tr.visual.estructura, premisa: tr.visual.premisa, emocion: tr.visual.emocion, visual_modelo: tr.visual.modelo, opciones,
    },
  };
  await db.put('outputs', out);
  return out;
}

/** Prompts para generar con IA de video una opción (réplica exacta = -1, o el índice de una variación). */
export async function generarPromptsIA(outputId, opcion, modeloKey, refs, onLog) {
  const o = await db.get('outputs', outputId);
  if (!o || !['replica_exacta', 'guion_guardado'].includes(o.tipo)) throw new Error('No se encontró el guion.');
  const modelo = MODELOS_VIDEO[modeloKey];
  const c = o.contenido_json;
  const tr = o.reel_id ? await db.get('transcripts', o.reel_id) : null;
  let filas, titulo, resumen;
  if (o.tipo === 'guion_guardado') {
    titulo = o.nombre; resumen = c.notas || '';
    filas = c.filas.map((f, i) => ({ toma: f.toma || `T${i + 1}`, t_inicio_s: f.t_inicio_s, t_fin_s: f.t_fin_s, ve: f.que_grabas, edicion: f.edicion, dice: f.texto_hablado, pantalla: f.texto_pantalla, audio: '' }));
  } else if (opcion < 0) {
    titulo = 'Réplica exacta'; resumen = c.replica.resumen;
    const tomasTr = tr ? tomasDe(tr, []) : [];
    filas = c.replica.filas.map((f) => {
      const t = tomasTr.find((x) => x.id === f.toma) || f.original;
      return { toma: f.toma, t_inicio_s: f.t_inicio_s, t_fin_s: f.t_fin_s, ve: [f.original.plano, f.original.que_se_ve, f.que_grabas].filter(Boolean).join('. '), edicion: f.como_editar || f.original.edicion, dice: t.dice_es || t.dice || t.voz || '', pantalla: t.pantalla_es || f.original.texto_en_pantalla || '', audio: f.original.audio };
    });
    if (c.replica.cta) { const fin = filas.at(-1)?.t_fin_s || 0; filas.push({ toma: 'Cierre', t_inicio_s: fin, t_fin_s: fin + (c.replica.cta.duracion_s || 3), ve: c.replica.cta.que_grabas, edicion: '', dice: c.replica.cta.texto_hablado, pantalla: c.replica.cta.texto_pantalla, audio: 'voz' }); }
  } else {
    const v = c.variaciones[opcion];
    if (!v) throw new Error('No existe esa variación.');
    titulo = v.titulo; resumen = v.idea;
    filas = v.filas.map((f, i) => ({ toma: `V${i + 1}`, t_inicio_s: f.t_inicio_s, t_fin_s: f.t_fin_s, ve: [f.que_grabas, f.que_pasa].filter(Boolean).join('. '), edicion: f.edicion, dice: f.texto_hablado, pantalla: f.texto_pantalla, audio: '' }));
    if (v.cta) { const fin = filas.at(-1)?.t_fin_s || 0; filas.push({ toma: 'Cierre', t_inicio_s: fin, t_fin_s: fin + (v.cta.duracion_s || 3), ve: v.cta.que_grabas, edicion: '', dice: v.cta.texto_hablado, pantalla: v.cta.texto_pantalla, audio: 'voz' }); }
  }
  const clips = agruparClips(filas, modelo.maxClipS);
  if (!clips.length) throw new Error('Esta opción no tiene tomas con tiempos para convertir en prompts.');
  onLog(`Escribiendo ${clips.length} prompt(s) para ${modelo.nombre}…`);
  const r = await llmJSON({ ...P.promptVideoIA(modelo, { titulo, resumen }, tr?.visual, clips, refs, getSettings().estilo), maxTokens: 3500 }, onLog);
  const v = validatePromptsIA(r.json, clips, modelo, [textoOriginalTomas(tr?.visual?.tomas || []), filas.map((f) => f.ve).join(' ')].join(' '));
  const out = { id: uid('out'), project_id: ESTUDIO.id, tipo: 'prompts_ia', red: o.red, reel_id: o.reel_id, origen_id: o.id, opcion, creado: r.fecha, generado_por: `${r.proveedor} · ${r.modelo}`,
    contenido_json: { modelo: modeloKey, modelo_nombre: modelo.nombre, titulo, refs, ...v, fuentes: modelo.fuentes } };
  await db.put('outputs', out);
  return out;
}

/** Guarda tus cambios a mano sobre "mi versión" como una versión nueva (la anterior se conserva). */
export async function guardarEdicionEspejo(o, cambios, caption) {
  const red = NETWORKS[o.red];
  const c = o.contenido_json;
  const filas = c.filas.map((f, i) => ({ ...f, ...(cambios[i] || {}) }));
  const json = { filas: filas.map((f) => ({ toma: f.toma, texto_hablado: f.texto_hablado, texto_pantalla: f.texto_pantalla, que_grabas: f.que_grabas, edicion: f.edicion, funcion: f.funcion, que_cambia: f.que_cambia })), caption };
  const tomas = c.filas.map((f) => f.original);
  const tr = await db.get('transcripts', o.reel_id);
  const v = validateEspejo(json, tomas, red, [tr?.texto, ...tomas.map((t) => t.texto_en_pantalla), ...tomas.map((t) => t.voz)]);
  const nuevo = { ...o, id: uid('out'), creado: new Date().toISOString(), generado_por: `${o.generado_por} + tus cambios`, editado_de: o.id,
    contenido_json: { ...c, filas: v.filas, caption: v.caption, validacion: { ok: v.ok, problemas: v.problemas, duracion_s: v.duracion_s, hashtags: v.hashtags, caption_chars: v.caption.length } } };
  await db.put('outputs', nuevo);
  return nuevo;
}

/** Rehace "mi versión" aplicando tus propuestas, con la misma estructura de tomas del original. */
export async function rehacerEspejo(project, o, propuestas, onLog) {
  if (!String(propuestas || '').trim()) throw new Error('Escribe tus propuestas o cambios.');
  const reel = await db.get('reels', o.reel_id);
  const tr = await db.get('transcripts', o.reel_id);
  const anot = (await db.byProject('annotations', project.id)).filter((a) => a.reel_id === o.reel_id);
  const tomas = o.contenido_json.filas.map((f) => f.original);
  const red = NETWORKS[o.red];
  const actual = o.contenido_json.filas.map((f) => `${f.toma}: grabas "${f.que_grabas}" | edición "${f.edicion}" | dices "${f.texto_hablado}" | pantalla "${f.texto_pantalla}"`).join('\n') + `\nCaption: ${o.contenido_json.caption}`;
  onLog('Rehaciendo tu versión con tus propuestas…');
  const r = await llmJSON({ ...P.promptEspejo(project, red, reel, tomas, tr?.visual, anot, [], { actual, propuestas: String(propuestas).trim() }, getSettings().estilo, o.contenido_json.nota), maxTokens: 4500 }, onLog);
  const v = validateEspejo(r.json, tomas, red, [tr?.texto, reel?.caption, ...tomas.map((t) => t.texto_en_pantalla), ...tomas.map((t) => t.voz)]);
  const nuevo = { ...o, id: uid('out'), creado: r.fecha, generado_por: `${r.proveedor} · ${r.modelo}`, rehecho_de: o.id,
    contenido_json: { ...o.contenido_json, propuestas: String(propuestas).trim(), filas: v.filas, caption: v.caption,
      actualizaciones: (Array.isArray(r.json?.actualizaciones) ? r.json.actualizaciones : []).map((a) => ({ original: String(a?.original || '').trim(), actual: String(a?.actual || '').trim(), motivo: String(a?.motivo || '').trim() })).filter((a) => a.original && a.actual),
      personajes: (Array.isArray(r.json?.personajes) ? r.json.personajes : []).map((x) => ({ original: String(x?.original || '').trim(), tu_version: String(x?.tu_version || '').trim() })).filter((x) => x.original && x.tu_version).slice(0, 8),
      lista_de_grabacion: (Array.isArray(r.json?.lista_de_grabacion) ? r.json.lista_de_grabacion : []).map(String).filter(Boolean).slice(0, 20),
      que_ensena: String(r.json?.que_ensena || o.contenido_json.que_ensena || '').trim(),
      validacion: { ok: v.ok, problemas: v.problemas, duracion_s: v.duracion_s, hashtags: v.hashtags, caption_chars: v.caption.length } } };
  await db.put('outputs', nuevo);
  return nuevo;
}

/** Serie de contenido: los videos elegidos, en orden, en los días elegidos, con objetivo, promesa y ecuación de valor. */
export async function crearSerie(cfg, reelIds, onLog) {
  if (!cfg.objetivo?.trim() || !cfg.promesa?.trim()) throw new Error('Escribe el objetivo y la promesa de la serie.');
  if (!reelIds.length) throw new Error('Elige al menos un video para la serie.');
  const fechas = fechasSerie(cfg.inicio, cfg.dias, reelIds.length);
  if (fechas.length < reelIds.length) throw new Error('Elige la fecha de inicio y al menos un día de la semana.');
  const episodios = [];
  for (let i = 0; i < reelIds.length; i++) {
    const reel = await db.get('reels', reelIds[i]);
    if (!reel) throw new Error('Uno de los videos elegidos ya no existe.');
    const tr = (await asegurarTraduccion(reel, onLog)) || (await db.get('transcripts', reel.id));
    if (!tr) throw new Error(`El video ${i + 1} aún no está analizado.`);
    const anot = (await db.byProject('annotations', reel.project_id)).filter((a) => a.reel_id === reel.id);
    const cre = await db.get('creators', reel.creator_id);
    episodios.push({ nota: notaLimpia(reel.nota), n: i + 1, fecha: fechas[i], dia: DIAS_SEMANA[new Date(`${fechas[i]}T00:00:00Z`).getUTCDay()], reel_id: reel.id, reel_url: reel.url,
      nombre: reel.plataforma === 'archivo' ? `archivo ${reel.nombre_archivo}` : `@${cre?.handle || "—"} (${reel.views != null ? `${reel.views.toLocaleString("es-ES", { useGrouping: "always" })} vistas` : "vistas no disponibles"})`,
      visual: tr.visual, tomas: tomasDe(tr, anot).map((t) => ({ id: t.id, t_inicio_s: t.t_inicio_s, t_fin_s: t.t_fin_s, funcion_narrativa: t.funcion_narrativa, que_se_ve: t.que_se_ve, dice: t.dice, dice_es: t.dice_es, texto_en_pantalla: t.texto_en_pantalla, pantalla_es: t.pantalla_es })) });
  }
  const red = NETWORKS[cfg.red];
  onLog(`Diseñando la serie de ${episodios.length} episodios…`);
  const comps = Object.keys(HORMOZI);
  const r = await llmJSON({ ...P.promptSerie({ ...cfg, red: red.nombre, estilo: getSettings().estilo }, episodios, comps), maxTokens: 5500 }, onLog);
  const v = validateSerie(r.json, episodios.map(({ visual, ...e }) => ({ ...e, formato: visual?.formato || '' })), comps);
  const out = { id: uid('out'), project_id: ESTUDIO.id, tipo: 'serie', red: cfg.red, creado: r.fecha, generado_por: `${r.proveedor} · ${r.modelo}`,
    contenido_json: { nota: notaLimpia(cfg.nota), nombre: cfg.nombre || '', objetivo: cfg.objetivo.trim(), promesa: cfg.promesa.trim(), audiencia: cfg.audiencia || '', inicio: cfg.inicio, dias: cfg.dias, ...v, titulo: v.titulo || cfg.nombre || 'Serie' } };
  await db.put('outputs', out);
  return out;
}

// ---------- Mis guiones ----------
/** Guarda un guion (editado o generado) con nombre en "Mis guiones" para reutilizarlo en cualquier parte. */
export async function guardarGuion({ nombre, red, origen, filas, caption, notas }) {
  const limpio = (filas || []).map((f, i) => ({ toma: f.toma || `T${i + 1}`, t_inicio_s: Number(f.t_inicio_s) || 0, t_fin_s: Number(f.t_fin_s) || 0,
    que_grabas: String(f.que_grabas || '').trim(), edicion: String(f.edicion || '').trim(), texto_hablado: String(f.texto_hablado || '').trim(), texto_pantalla: String(f.texto_pantalla || '').trim() }));
  if (!limpio.length) throw new Error('El guion no tiene tomas.');
  const out = { id: uid('gui'), project_id: ESTUDIO.id, tipo: 'guion_guardado', nombre: String(nombre || '').trim() || `Guion del ${new Date().toLocaleDateString('es-ES')}`,
    red: red || 'instagram', reel_id: origen?.reel_id || null, creado: new Date().toISOString(), actualizado: new Date().toISOString(), generado_por: 'Mis guiones',
    origen: origen || null, contenido_json: { filas: limpio, caption: String(caption || '').trim(), notas: String(notas || '').trim() } };
  await db.put('outputs', out);
  return out;
}
/** Actualiza un guion de "Mis guiones" (es tuyo: se edita en el mismo sitio). */
export async function actualizarGuion(id, cambios) {
  const o = await db.get('outputs', id);
  if (!o || o.tipo !== 'guion_guardado') throw new Error('No se encontró el guion.');
  const c = o.contenido_json;
  const filas = c.filas.map((f, i) => ({ ...f, ...(cambios.filas?.[i] || {}) }));
  const nuevo = { ...o, nombre: cambios.nombre?.trim() || o.nombre, actualizado: new Date().toISOString(), contenido_json: { ...c, filas, caption: cambios.caption ?? c.caption, notas: cambios.notas ?? c.notas } };
  await db.put('outputs', nuevo);
  return nuevo;
}

// ---------- M3: generador ----------
export async function patronesDisponibles(project) {
  const [anot, reels, creators] = await Promise.all([db.byProject('annotations', project.id), db.byProject('reels', project.id), db.byProject('creators', project.id)]);
  const vistos = new Set();
  const out = [];
  anot.filter((a) => a.patron && a.funcion !== 'sin_gatillo')
    .sort((a, b) => (b.confianza ?? 0) - (a.confianza ?? 0) || (a.id < b.id ? -1 : 1))
    .forEach((a) => {
      const k = normText(a.patron);
      if (vistos.has(k)) return;
      vistos.add(k);
      const reel = reels.find((r) => r.id === a.reel_id);
      const cr = creators.find((c) => c.id === reel?.creator_id);
      out.push({ id: `P${out.length + 1}`, funcion: a.funcion, patron: a.patron, reel_url: reel?.url || null, creador: cr?.handle || null, anotacion_id: a.id });
    });
  return out;
}

export async function generateOffer(project, cluster, menciones, onLog) {
  if (!cluster.valida) throw new Error('Solo los dolores que pasan todos los umbrales se convierten en oferta.');
  const citas = topCitas(menciones, cluster.id, 3);
  const r = await llmJSON({ ...P.promptOferta(project, cluster, citas), maxTokens: 2500 }, onLog);
  const o = r.json || {};
  const avisos = [];
  if (!citas.some((c) => normText(c.cita_corta).includes(normText(o.dolor_literal).replace(/^["' ]+|["' ]+$/g, '')) && normText(o.dolor_literal))) {
    avisos.push('El "dolor literal" devuelto no coincidía con ninguna cita real; se sustituyó por la cita más intensa.');
    o.dolor_literal = citas[0].cita_corta;
  }
  const h = hedges(JSON.stringify(o));
  if (h.length) avisos.push(`Lenguaje dubitativo detectado: ${h.join(', ')}.`);
  const out = {
    id: uid('out'), project_id: project.id, tipo: cluster.formato, red: null, cluster_id: cluster.id, creado: r.fecha,
    generado_por: `${r.proveedor} · ${r.modelo}`, formula_version: formulaVersion(getSettings().thresholds),
    contenido_json: { ...o, cluster: cluster.nombre, citas: citas.map((c) => ({ cita: c.cita_corta, url: c.url, fuente: c.fuente })), metricas: { autores: cluster.autores, intensidad: cluster.intensidad, pago: cluster.pago, recencia: cluster.recencia, pain_score: cluster.pain_score }, avisos },
  };
  await db.put('outputs', out);
  return out;
}

export async function generateScript(project, redKey, cluster, menciones, onLog) {
  const red = NETWORKS[redKey];
  const patrones = await patronesDisponibles(project);
  if (!patrones.length) throw new Error('Dato insuficiente: no hay patrones. Transcribe y anota al menos un reel en la pestaña Reels.');
  const citas = topCitas(menciones, cluster.id, 5);
  const usados = patrones.slice(0, 25);
  const r = await llmJSON({ ...P.promptGuion(project, redKey, red, cluster, citas, usados), maxTokens: 4000 }, onLog);
  const transcripts = await db.byProject('transcripts', project.id);
  const validacion = validateScript(r.json, red, usados.map((p) => p.id), transcripts);
  const filas = (r.json?.filas || []).map((f) => ({ ...f, patron: usados.find((p) => p.id === f.patron_id) || null }));
  const out = {
    id: uid('out'), project_id: project.id, tipo: 'guion', red: redKey, cluster_id: cluster.id, creado: r.fecha,
    generado_por: `${r.proveedor} · ${r.modelo}`, formula_version: formulaVersion(getSettings().thresholds),
    contenido_json: { filas, caption: String(r.json?.caption || ''), cluster: cluster.nombre, citas: citas.map((c) => ({ cita: c.cita_corta, url: c.url, fuente: c.fuente })), validacion },
  };
  await db.put('outputs', out);
  return out;
}

// ---------- M0: descubrimiento de referentes ----------
export async function sugerirHashtags(project, plataforma, onLog) {
  const r = await llmJSON({ ...P.promptHashtags(project, plataforma), maxTokens: 800 }, onLog);
  return [...new Set((r.json?.hashtags || []).map((h) => String(h).replace(/^#/, '').replace(/\s+/g, '').toLowerCase()).filter(Boolean))].slice(0, 8);
}

/** Busca reels por hashtag y agrupa por creador. Devuelve candidatos con su métrica de respaldo real. */
export async function discover(project, plataforma, hashtags, porHashtag, onLog) {
  let items;
  if (plataforma === 'instagram') {
    const r = await runActor(ACTORS.igHashtag.id, { hashtags, resultsType: 'reels', resultsLimit: porHashtag },
      { maxChargeUsd: costoEstimado('igHashtag', hashtags.length * porHashtag) + 0.05, onStatus: onLog });
    await registrar(project.id, 'descubrimiento_instagram', r.run, `${r.items.length} resultados`);
    items = r.items.map((i) => N.normIgReel(i, ahora())).filter(Boolean);
  } else {
    const r = await runActor(ACTORS.ttVideos.id, { hashtags, resultsPerPage: porHashtag },
      { maxChargeUsd: costoEstimado('ttVideos', hashtags.length * porHashtag) + 0.05, onStatus: onLog });
    await registrar(project.id, 'descubrimiento_tiktok', r.run, `${r.items.length} resultados`);
    items = r.items.map((i) => N.normTtVideo(i, ahora())).filter(Boolean);
  }
  const porAutor = new Map();
  for (const it of items) {
    if (!it.handle) continue;
    const a = porAutor.get(it.handle) || { handle: it.handle, plataforma, reels: 0, vistas: [], followers: it.followers ?? null, ejemplo: it.url };
    a.reels++; if (it.views != null) a.vistas.push(it.views);
    porAutor.set(it.handle, a);
  }
  return [...porAutor.values()]
    .map((a) => ({ ...a, vistasMax: a.vistas.length ? Math.max(...a.vistas) : null, vistasTotal: a.vistas.reduce((x, y) => x + y, 0) }))
    .sort((a, b) => b.reels - a.reels || b.vistasTotal - a.vistasTotal || (a.handle < b.handle ? -1 : 1))
    .slice(0, 15);
}

export async function addCreator(project, plataforma, handleRaw, origen = 'usuario') {
  const handle = N.cleanHandle(handleRaw);
  if (!/^[a-z0-9._]{1,40}$/.test(handle)) throw new Error(`"${handleRaw}" no parece un usuario válido.`);
  const id = creatorId(project.id, plataforma, handle);
  if (await db.get('creators', id)) throw new Error(`@${handle} ya está en el proyecto.`);
  await db.put('creators', { id, project_id: project.id, plataforma, handle, followers: null, url: null, origen, captured_at: null });
}

export async function removeCreator(project, creator) {
  const reels = (await db.byProject('reels', project.id)).filter((r) => r.creator_id === creator.id);
  const ids = new Set(reels.map((r) => r.id));
  for (const t of ['metric_snapshots', 'annotations']) {
    const rows = (await db.byProject(t, project.id)).filter((x) => ids.has(x.reel_id));
    if (rows.length) await db.del(t, rows.map((x) => x.id));
  }
  if (ids.size) { await db.del('transcripts', [...ids]); await db.del('reels', [...ids]); }
  await db.del('creators', creator.id);
}
