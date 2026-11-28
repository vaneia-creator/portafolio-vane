// M3: ofertas y guiones por red, a partir de dolores validados y patrones de reels analizados.

import { h, btn, note, fmt, table, link, empty, fnChip, download } from './dom.js';
import { db } from '../services/store.js';
import * as PL from '../pipeline.js';
import { NETWORKS, HORMOZI } from '../core/config.js';
import { guardarGuion } from '../pipeline.js';
import { verNota } from './nota.js';

const TIPOS = { servicio: 'Servicio', infoproducto: 'Infoproducto', guion: 'Guion' };

function renderEspejo(o, borrar) {
  const c = o.contenido_json;
  const v = c.validacion;
  const red = NETWORKS[o.red];
  const texto = () => [
    `MI VERSIÓN para ${red.nombre} — basada en ${c.reel_url}`, c.que_ensena ? `Qué enseña: ${c.que_ensena}` : '', '',
    ...c.filas.map((f) => [`${f.toma} (${f.t_inicio_s}–${f.t_fin_s} s)`, `  Grabas: ${f.que_grabas}`, `  Edición: ${f.edicion}`, `  Dices: ${f.texto_hablado}`, `  Texto en pantalla: ${f.texto_pantalla}`].join('\n')),
    '', `Caption: ${c.caption}`,
    c.lista_de_grabacion.length ? `\nQué grabar o preparar:\n${c.lista_de_grabacion.map((x) => `- ${x}`).join('\n')}` : '',
  ].filter((x) => x !== null).join('\n');
  return h('section', { class: 'card' },
    h('h2', {}, `Tu versión para ${red.nombre}`),
    h('p', { class: 'hint' }, 'Basada en ', link(c.reel_url, 'este reel'), `${c.reel_views != null ? ` (${fmt.n(c.reel_views)} vistas)` : ''} · escrita por ${o.generado_por} el ${fmt.fechaHora(o.creado)}${c.con_visual ? ` · visual observado por ${c.visual_modelo}` : ''}`),
    !c.con_visual ? note('warn', 'Este reel se analizó sin video: los planos y la edición son una propuesta, no una copia del original.') : null,
    verNota(c.nota), c.propuestas ? h('div', { class: 'note' }, h('b', {}, 'Tus propuestas: '), c.propuestas) : null,
    note(v.ok ? 'ok' : 'bad', v.ok ? `Misma estructura que el original: ${c.filas.length} tomas, ${v.duracion_s} s, sin frases copiadas, caption de ${v.caption_chars} caracteres y ${v.hashtags} hashtag(s).` : 'Revisa estos puntos (o pulsa "Crear otra versión"):',
      v.problemas.length ? h('ul', {}, v.problemas.map((x) => h('li', {}, `${x.nivel === 'error' ? 'Error' : 'Aviso'}: ${x.msg}`))) : null),
    c.que_ensena ? h('p', { style: 'margin-top:.6rem' }, h('b', {}, 'Qué enseña tu versión: '), c.que_ensena) : null,
    c.personajes?.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Personajes (se mantienen del original)'), table([{ h: 'En el original', wrap: true, v: (x) => h('span', { class: 'muted' }, x.original) }, { h: 'En tu versión', wrap: true, v: (x) => x.tu_version }], c.personajes)) : null,
    c.formato || c.subtitulos ? h('p', { class: 'hint' }, `Formato a copiar: ${c.formato || '—'} · Subtítulos: ${c.subtitulos || 'no hay'} · Música: ${c.musica || 'no hay'}${c.cortes_por_10s != null ? ` · Ritmo: ${fmt.d(c.cortes_por_10s, 1)} cortes cada 10 s` : ''}`) : null,
    table([
      { h: 'Toma', v: (f) => h('span', {}, h('b', {}, f.toma), h('br'), h('span', { class: 'mono' }, `${f.t_inicio_s}–${f.t_fin_s} s`), h('br'), f.funcion ? fnChip(f.funcion) : '') },
      { h: 'En el original', wrap: true, v: (f) => h('span', { class: 'muted' }, [f.original.plano, f.original.que_se_ve].filter(Boolean).join(': ') || '—', f.original.texto_en_pantalla ? [h('br'), `Texto: «${f.original.texto_en_pantalla}»`] : null, f.original.edicion ? [h('br'), `Edición: ${f.original.edicion}`] : null) },
      { h: 'Qué grabas tú', wrap: true, v: (f) => h('span', {}, f.que_grabas || '—', f.edicion ? [h('br'), h('b', {}, 'Edición: '), f.edicion] : null) },
      { h: 'Qué dices', wrap: true, v: (f) => f.texto_hablado || '—' },
      { h: 'Texto en pantalla', wrap: true, v: (f) => (f.texto_pantalla ? `«${f.texto_pantalla}»` : '—') },
      { h: 'Qué cambió', wrap: true, v: (f) => h('span', { class: 'muted' }, f.que_cambia || '—') },
    ], c.filas),
    h('h3', { class: 'sub3' }, 'Caption'), h('p', { style: 'white-space:pre-wrap' }, c.caption || '—'),
    c.actualizaciones.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Herramientas o datos actualizados'),
      note('warn', 'Cambios propuestos por la IA según lo que conoce. Comprueba que sigan vigentes antes de grabar.',
        h('ul', {}, c.actualizaciones.map((a) => h('li', {}, `${a.original} → ${a.actual}${a.motivo ? ` (${a.motivo})` : ''}`))))) : null,
    c.lista_de_grabacion.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Qué grabar o preparar'), h('ul', {}, c.lista_de_grabacion.map((x) => h('li', {}, x)))) : null,
    h('div', { class: 'row noprint' },
      botonGuardarGuion(() => ({ red: o.red, origen: { tipo: 'espejo', output_id: o.id, reel_id: o.reel_id, url: c.reel_url }, filas: c.filas, caption: c.caption, notas: c.que_ensena }), `Mi versión · ${c.que_ensena || ''}`.slice(0, 60)),
      btn('Copiar guion', async () => { try { await navigator.clipboard.writeText(texto()); alert('Guion copiado.'); } catch { download('mi-version.txt', texto(), 'text/plain'); } }, 'small alt'),
      btn('Descargar (.txt)', () => download('mi-version.txt', texto(), 'text/plain'), 'small alt'),
      onDeleteBtn(borrar)));
}
const onDeleteBtn = (fn) => (fn ? btn('Eliminar', fn, 'small danger') : null);

function textoOpcion(op, i) {
  return [`OPCIÓN ${i + 1} · ${op.tipo === 'replica' ? 'Réplica' : 'Variación'} · ${op.titulo}`, op.situacion ? `Situación: ${op.situacion}` : '', op.que_cambia ? `Qué cambia: ${op.que_cambia}` : '',
    ...op.filas.map((f) => `${f.toma ? `${f.toma} ` : ''}(${f.t_inicio_s}–${f.t_fin_s} s) | Grabas: ${f.que_grabas} | Pasa: ${f.que_pasa} | Dices: ${f.texto_hablado} | Pantalla: ${f.texto_pantalla} | Edición: ${f.edicion}`),
    op.cta ? `CIERRE${op.cta.duracion_s ? ` (${op.cta.duracion_s} s)` : ''} | Grabas: ${op.cta.que_grabas} | Dices: ${op.cta.texto_hablado} | Pantalla: ${op.cta.texto_pantalla}` : '',
    `Caption: ${op.caption}`].filter(Boolean).join('\n');
}

export function textoReplicas(o) {
  const c = o.contenido_json;
  return [`RÉPLICAS de ${c.reel_url || c.reel_nombre} · ${NETWORKS[o.red]?.nombre}${c.gancho ? ` · conectado con: ${c.objetivo}` : ''}`, `Formato: ${c.formato}`, `Estructura: ${c.estructura}`, '',
    ...c.opciones.map((op, i) => textoOpcion(op, i) + '\n')].join('\n');
}

function renderReplicas(o, borrar) {
  const c = o.contenido_json;
  const red = NETWORKS[o.red];
  const card = h('section', { class: 'card' },
    h('h2', {}, `3 réplicas + 2 variaciones · ${red.nombre}`),
    h('p', { class: 'hint' }, 'Basadas en ', c.reel_url ? link(c.reel_url, 'este video') : `tu archivo ${c.reel_nombre || ''}`, `${c.reel_views != null ? ` (${fmt.n(c.reel_views)} vistas)` : ''} · escritas por ${o.generado_por} el ${fmt.fechaHora(o.creado)}`),
    c.gancho ? note('ok', `Modo gancho: cada opción termina conectando con «${c.objetivo}».`) : null,
    h('p', { class: 'hint' }, `Formato: ${c.formato || '—'} · Estructura: ${c.estructura || '—'}`));
  c.opciones.forEach((op, i) => {
    const filas = op.filas.map((f) => ({ ...f }));
    if (op.cta) { const fin = filas.length ? filas[filas.length - 1].t_fin_s : 0; filas.push({ toma: 'Cierre', t_inicio_s: fin, t_fin_s: op.cta.duracion_s ? Math.round((fin + op.cta.duracion_s) * 10) / 10 : fin, ...op.cta, que_pasa: op.cta.que_pasa || 'Conecta con tu objetivo', esCta: true }); }
    card.append(h('details', { open: i === 0 },
      h('summary', {}, `${i + 1}. ${op.tipo === 'replica' ? 'Réplica' : 'Variación'}: ${op.titulo} `, h('span', { class: `pill ${op.ok ? 'ok' : 'bad'}` }, op.ok ? 'lista' : 'revisar')),
      op.situacion ? h('p', { style: 'margin-top:.4rem' }, h('b', {}, 'Situación: '), op.situacion) : null,
      op.que_cambia ? h('p', { class: 'hint' }, h('b', {}, 'Qué cambia respecto al original: '), op.que_cambia) : null,
      op.problemas.length ? note(op.ok ? 'warn' : 'bad', h('ul', {}, op.problemas.map((x) => h('li', {}, x.msg)))) : null,
      filas.length ? table([
        { h: 'Toma', v: (f) => h('span', {}, h('b', {}, f.toma || '—'), h('br'), h('span', { class: 'mono' }, `${f.t_inicio_s}–${f.t_fin_s} s`), f.esCta ? [h('br'), h('span', { class: 'pill viral' }, 'CTA')] : null) },
        { h: 'En el original', wrap: true, v: (f) => (f.original ? h('span', { class: 'muted' }, [f.original.funcion_narrativa, f.original.que_se_ve].filter(Boolean).join(': ') || '—') : '—') },
        { h: 'Qué grabas', wrap: true, v: (f) => h('span', {}, f.que_grabas || '—', f.edicion ? [h('br'), h('b', {}, 'Edición: '), f.edicion] : null) },
        { h: 'Qué pasa', wrap: true, v: (f) => f.que_pasa || '—' },
        { h: 'Qué se dice', wrap: true, v: (f) => f.texto_hablado || '—' },
        { h: 'Texto en pantalla', wrap: true, v: (f) => (f.texto_pantalla ? `«${f.texto_pantalla}»` : '—') },
      ], filas) : null,
      op.caption ? h('p', { class: 'hint', style: 'white-space:pre-wrap' }, h('b', {}, 'Caption: '), op.caption) : null,
      h('div', { class: 'row noprint' }, btn('Copiar esta opción', async () => { try { await navigator.clipboard.writeText(textoOpcion(op, i)); alert('Copiada.'); } catch { download(`opcion-${i + 1}.txt`, textoOpcion(op, i), 'text/plain'); } }, 'small alt'))));
  });
  card.append(h('div', { class: 'row noprint' }, btn('Descargar las 5 (.txt)', () => download('replicas.txt', textoReplicas(o), 'text/plain'), 'small alt'), borrar ? btn('Eliminar', borrar, 'small danger') : null));
  return card;
}

export function textoReplicaExacta(o) {
  const c = o.contenido_json;
  const r = c.replica;
  return [`RÉPLICA EXACTA de ${c.reel_url || c.reel_nombre}`, r.resumen, r.necesitas.length ? `Necesitas: ${r.necesitas.join(', ')}` : '', '',
    ...r.filas.map((f) => `${f.toma} (${f.t_inicio_s}–${f.t_fin_s} s) | Original: ${[f.original.plano, f.original.que_se_ve].filter(Boolean).join(': ')} | Texto en pantalla: ${f.original.texto_en_pantalla || '—'} | Se dice: ${f.original.dice || f.original.voz || '—'} | Grabas: ${f.que_grabas} | Edición: ${f.como_editar} | Clave: ${f.consejo}`),
    r.cta ? `CIERRE | Grabas: ${r.cta.que_grabas} | Dices: ${r.cta.texto_hablado} | Pantalla: ${r.cta.texto_pantalla}` : '', `Caption: ${r.caption}`, '',
    ...c.variaciones.map((v, i) => textoOpcion({ ...v, tipo: 'variacion', situacion: v.idea, que_cambia: `${v.que_cambia}${v.por_que ? ` · Por qué puede funcionar: ${v.por_que}` : ''}` }, i) + '\n')].filter((x) => x !== '').join('\n');
}

function renderReplicaExacta(o, borrar) {
  const c = o.contenido_json;
  const r = c.replica;
  const red = NETWORKS[o.red];
  const filas = r.filas.map((f) => ({ ...f }));
  if (r.cta) { const fin = filas.length ? filas[filas.length - 1].t_fin_s : 0; filas.push({ toma: 'Cierre', t_inicio_s: fin, t_fin_s: r.cta.duracion_s ? Math.round((fin + r.cta.duracion_s) * 10) / 10 : fin, original: null, que_grabas: r.cta.que_grabas, como_editar: '', consejo: '', cta: r.cta }); }
  const card = h('section', { class: 'card' },
    h('h2', {}, 'Cómo replicarlo exactamente'),
    h('p', { class: 'hint' }, 'Basado en ', c.reel_url ? link(c.reel_url, 'este video') : `tu archivo ${c.reel_nombre || ''}`, `${c.reel_views != null ? ` (${fmt.n(c.reel_views)} vistas)` : ''} · ${o.generado_por} · ${fmt.fechaHora(o.creado)} · ${red.nombre}`),
    verNota(c.nota),
    r.resumen ? h('p', { style: 'margin-top:.4rem' }, h('b', {}, 'El video: '), r.resumen) : null,
    r.necesitas.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Lo que necesitas'), h('ul', {}, r.necesitas.map((x) => h('li', {}, x)))) : null,
    r.problemas.length ? note(r.ok ? 'warn' : 'bad', h('ul', {}, r.problemas.map((x) => h('li', {}, x.msg)))) : null,
    table([
      { h: 'Toma', v: (f) => h('span', {}, h('b', {}, f.toma), h('br'), h('span', { class: 'mono' }, `${f.t_inicio_s}–${f.t_fin_s} s`), f.cta ? [h('br'), h('span', { class: 'pill viral' }, 'cierre')] : f.original?.funcion_narrativa ? [h('br'), h('span', { class: 'pill' }, f.original.funcion_narrativa)] : null) },
      { h: 'En el original', wrap: true, v: (f) => (f.original ? h('span', { class: 'muted' }, [f.original.plano, f.original.que_se_ve].filter(Boolean).join(': ') || '—') : '—') },
      { h: 'Texto en pantalla', wrap: true, v: (f) => (f.cta ? f.cta.texto_pantalla || '—' : f.original?.texto_en_pantalla ? h('span', {}, f.original.pantalla_es && f.original.pantalla_es !== f.original.texto_en_pantalla ? [h('b', {}, `«${f.original.pantalla_es}»`), h('br'), h('span', { class: 'muted' }, `original: «${f.original.texto_en_pantalla}»`)] : `«${f.original.texto_en_pantalla}»`) : '—') },
      { h: 'Se dice / se oye', wrap: true, v: (f) => (f.cta ? f.cta.texto_hablado || '—' : h('span', {}, f.original?.dice_es ? [h('b', {}, `«${f.original.dice_es}»`), h('br'), h('span', { class: 'muted' }, `original: «${f.original.dice || f.original.voz || ''}»`)] : (f.original?.dice || f.original?.voz) ? `«${f.original.dice || f.original.voz}»` : null, f.original?.audio ? [h('br'), f.original.audio] : null)) },
      { h: 'Qué grabas', wrap: true, v: (f) => f.que_grabas || '—' },
      { h: 'Cómo editar', wrap: true, v: (f) => f.como_editar || f.original?.edicion || '—' },
      { h: 'Clave', wrap: true, v: (f) => f.consejo || '—' },
    ], filas),
    r.caption ? h('p', { class: 'hint', style: 'white-space:pre-wrap' }, h('b', {}, 'Caption: '), r.caption) : null,
    h('div', { class: 'row noprint' }, botonGuardarGuion(() => ({ red: o.red, origen: { tipo: 'replica_exacta', output_id: o.id, reel_id: o.reel_id, url: c.reel_url }, caption: r.caption, notas: r.resumen,
      filas: r.filas.map((f) => ({ toma: f.toma, t_inicio_s: f.t_inicio_s, t_fin_s: f.t_fin_s, que_grabas: f.que_grabas, edicion: f.como_editar || f.original?.edicion, texto_hablado: f.original?.dice_es || f.original?.dice || f.original?.voz || '', texto_pantalla: f.original?.pantalla_es || f.original?.texto_en_pantalla || '' })) }), `Réplica · ${r.resumen || ''}`.slice(0, 60))),
    h('h3', { class: 'sub3' }, `Variaciones que pueden funcionar (${c.variaciones.length})`),
    c.faltan_variaciones ? note('warn', `Llegaron ${c.variaciones.length} de las variaciones pedidas.`) : null);
  c.variaciones.forEach((v, i) => {
    const fv = v.filas.map((f) => ({ ...f }));
    if (v.cta) { const fin = fv.length ? fv[fv.length - 1].t_fin_s : 0; fv.push({ t_inicio_s: fin, t_fin_s: v.cta.duracion_s ? Math.round((fin + v.cta.duracion_s) * 10) / 10 : fin, ...v.cta, que_pasa: 'Cierre', esCta: true }); }
    card.append(h('details', {},
      h('summary', {}, `${i + 1}. ${v.titulo} `, h('span', { class: `pill ${v.ok ? 'ok' : 'bad'}` }, v.ok ? 'lista' : 'revisar')),
      v.idea ? h('p', { style: 'margin-top:.4rem' }, h('b', {}, 'Idea: '), v.idea) : null,
      v.que_cambia ? h('p', { class: 'hint' }, h('b', {}, 'Qué cambia: '), v.que_cambia) : null,
      v.por_que ? h('p', { class: 'hint' }, h('b', {}, 'Por qué puede funcionar: '), v.por_que) : null,
      v.problemas.length ? note(v.ok ? 'warn' : 'bad', h('ul', {}, v.problemas.map((x) => h('li', {}, x.msg)))) : null,
      fv.length ? table([
        { h: 'Tiempo', v: (f) => h('span', {}, h('span', { class: 'mono' }, `${f.t_inicio_s}–${f.t_fin_s} s`), f.esCta ? [h('br'), h('span', { class: 'pill viral' }, 'cierre')] : null) },
        { h: 'Qué grabas', wrap: true, v: (f) => h('span', {}, f.que_grabas || '—', f.edicion ? [h('br'), h('b', {}, 'Edición: '), f.edicion] : null) },
        { h: 'Qué pasa', wrap: true, v: (f) => f.que_pasa || '—' },
        { h: 'Qué se dice', wrap: true, v: (f) => f.texto_hablado || '—' },
        { h: 'Texto en pantalla', wrap: true, v: (f) => (f.texto_pantalla ? `«${f.texto_pantalla}»` : '—') },
      ], fv) : null,
      v.caption ? h('p', { class: 'hint' }, h('b', {}, 'Caption: '), v.caption) : null,
      h('div', { class: 'row noprint' }, botonGuardarGuion(() => ({ red: o.red, origen: { tipo: 'variacion', output_id: o.id, reel_id: o.reel_id, url: c.reel_url }, caption: v.caption, notas: v.idea,
        filas: [...v.filas, ...(v.cta ? [{ t_inicio_s: v.filas.at(-1)?.t_fin_s || 0, t_fin_s: (v.filas.at(-1)?.t_fin_s || 0) + (v.cta.duracion_s || 3), ...v.cta, toma: 'Cierre' }] : [])].map((f, k) => ({ toma: f.toma || `V${k + 1}`, ...f })) }), v.titulo))));
  });
  card.append(h('div', { class: 'row noprint' },
    btn('Copiar todo', async () => { try { await navigator.clipboard.writeText(textoReplicaExacta(o)); alert('Copiado.'); } catch { download('replica.txt', textoReplicaExacta(o), 'text/plain'); } }, 'small alt'),
    btn('Descargar (.txt)', () => download('replica.txt', textoReplicaExacta(o), 'text/plain'), 'small alt'),
    borrar ? btn('Eliminar', borrar, 'small danger') : null));
  return card;
}

export function textoPromptsIA(o) {
  const c = o.contenido_json;
  return [`PROMPTS · ${c.modelo_nombre} · ${c.titulo}`, ...c.personajes.map((p) => `Personaje ${p.nombre}: ${p.descripcion}`), '',
    ...c.clips.map((k) => `CLIP ${k.n} (${k.t_inicio_s}–${k.t_fin_s} s, ${k.duracion_s} s)\n${k.prompt}\n`), c.notas.length ? `Notas:\n${c.notas.map((n) => `- ${n}`).join('\n')}` : ''].join('\n');
}

/** Botón "Guardar en Mis guiones": pide un nombre y lo guarda para reutilizarlo en la Biblioteca. */
export function botonGuardarGuion(datos, sugerido) {
  return btn('Guardar en Mis guiones', async (e) => {
    const nombre = prompt('Nombre para este guion:', sugerido || '');
    if (nombre === null) return;
    try { await guardarGuion({ ...datos(), nombre }); e.target.textContent = '✓ Guardado en Mis guiones (Biblioteca)'; e.target.disabled = true; }
    catch (err) { alert(err.message); }
  }, 'small');
}

function copiar(texto, nombre) {
  return async () => { try { await navigator.clipboard.writeText(texto); alert('Copiado.'); } catch { download(nombre, texto, 'text/plain'); } };
}

function renderPromptsIA(o, borrar) {
  const c = o.contenido_json;
  return h('section', { class: 'card' },
    h('h2', {}, `Prompts para ${c.modelo_nombre}`),
    h('p', { class: 'hint' }, `${c.titulo} · ${c.clips.length} clip(s) · ${o.generado_por} · ${fmt.fechaHora(o.creado)}${c.refs ? ` · ${c.refs} imagen(es) de referencia` : ''}`),
    c.problemas.length ? note(c.ok ? 'warn' : 'bad', h('ul', {}, c.problemas.map((x) => h('li', {}, x.msg)))) : null,
    c.personajes.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Personajes (descripción fija para todos los clips)'), h('ul', {}, c.personajes.map((p) => h('li', {}, h('b', {}, `${p.nombre}: `), p.descripcion)))) : null,
    ...c.clips.map((k) => h('div', { class: 'seg' },
      h('div', { class: 'meta' }, h('b', {}, `Clip ${k.n}`), h('span', { class: 'mono' }, `${k.t_inicio_s}–${k.t_fin_s} s · ${k.duracion_s} s`), k.tomas.length ? h('span', {}, `tomas ${k.tomas.join(', ')}`) : null, h('span', {}, `${k.palabras} palabras`)),
      h('pre', { style: 'white-space:pre-wrap;font-family:var(--mono);font-size:.85rem;margin:.4rem 0' }, k.prompt || '—'),
      k.prompt ? btn('Copiar prompt', copiar(k.prompt, `clip-${k.n}.txt`), 'small alt noprint') : null)),
    c.notas.length ? h('div', {}, h('h3', { class: 'sub3' }, 'Notas'), h('ul', {}, c.notas.map((n) => h('li', {}, n)))) : null,
    h('p', { class: 'hint' }, 'Reglas del modelo según: ', ...c.fuentes.flatMap((u, i) => [i ? ', ' : '', link(u, new URL(u).hostname)])),
    h('div', { class: 'row noprint' }, btn('Copiar todos', copiar(textoPromptsIA(o), 'prompts.txt'), 'small alt'), btn('Descargar (.txt)', () => download('prompts.txt', textoPromptsIA(o), 'text/plain'), 'small alt'), borrar ? btn('Eliminar', borrar, 'small danger') : null));
}

export function textoSerie(o) {
  const c = o.contenido_json;
  return [`SERIE: ${c.titulo}`, `Objetivo: ${c.objetivo}`, `Promesa: ${c.promesa_final || c.promesa}`, `Arco: ${c.arco}`, '',
    ...c.episodios.map((e) => [`EPISODIO ${e.n} · ${e.dia} ${e.fecha} · ${e.titulo}`, `Video base: ${e.reel_url || e.nombre}`, `Rol: ${e.rol}`,
      e.componente ? `Ecuación de valor: ${HORMOZI[e.componente]} — ${e.como}` : '', `No tocar: ${e.no_tocar}`,
      ...e.dialogos.map((d) => `  ${d.toma}: «${d.original}» → «${d.nuevo}»`), e.personajes ? `Personajes: ${e.personajes}` : '', e.otros ? `Otros cambios: ${e.otros}` : '',
      `Gancho: ${e.gancho}`, `Hacia el siguiente: ${e.cta}`, `Caption: ${e.caption}`, ''].filter(Boolean).join('\n'))].join('\n');
}

function renderSerie(o, borrar) {
  const c = o.contenido_json;
  return h('section', { class: 'card' },
    h('h2', {}, `Serie: ${c.titulo}`),
    h('p', { class: 'hint' }, `${c.episodios.length} episodios · ${NETWORKS[o.red]?.nombre} · ${o.generado_por} · ${fmt.fechaHora(o.creado)}`),
    h('p', {}, h('b', {}, 'Objetivo: '), c.objetivo), h('p', {}, h('b', {}, 'Promesa: '), c.promesa_final || c.promesa), verNota(c.nota),
    c.arco ? h('p', { class: 'hint' }, h('b', {}, 'Arco: '), c.arco) : null,
    c.problemas.length ? note(c.ok ? 'warn' : 'bad', h('ul', {}, c.problemas.map((x) => h('li', {}, x.msg)))) : null,
    h('h3', { class: 'sub3' }, 'Calendario'),
    table([
      { h: 'Día', v: (e) => h('span', {}, h('b', {}, `${e.n}`), h('br'), `${e.dia}`, h('br'), h('span', { class: 'mono' }, e.fecha)) },
      { h: 'Episodio', wrap: true, v: (e) => h('span', {}, h('b', {}, e.titulo || '—'), h('br'), h('span', { class: 'muted' }, e.rol || '')) },
      { h: 'Ecuación de valor', wrap: true, v: (e) => (e.componente ? h('span', {}, h('span', { class: 'pill ok' }, HORMOZI[e.componente]), h('br'), e.como) : '—') },
      { h: 'Video base', wrap: true, v: (e) => (e.reel_url ? link(e.reel_url, e.nombre) : e.nombre) },
    ], c.episodios),
    ...c.episodios.map((e) => h('details', {},
      h('summary', {}, `Episodio ${e.n} · ${e.dia} ${e.fecha}: ${e.titulo || ''}`),
      e.falta ? note('bad', 'La IA no devolvió este episodio. Vuelve a crear la serie.') : h('div', {},
        verNota(e.nota),
        h('p', { style: 'margin-top:.4rem' }, h('b', {}, 'Qué no tocar (lo que funciona): '), e.no_tocar || '—'),
        e.dialogos.length ? table([{ h: 'Toma', v: (d) => d.toma }, { h: 'Original', wrap: true, v: (d) => h('span', { class: 'muted' }, d.original || '—') }, { h: 'Nuevo diálogo', wrap: true, v: (d) => d.nuevo }], e.dialogos) : h('p', { class: 'hint' }, 'Sin cambios de diálogo.'),
        e.personajes ? h('p', { class: 'hint' }, h('b', {}, 'Personajes: '), e.personajes) : null,
        e.otros ? h('p', { class: 'hint' }, h('b', {}, 'Otros cambios: '), e.otros) : null,
        h('p', { class: 'hint' }, h('b', {}, 'Gancho: '), e.gancho || '—'),
        h('p', { class: 'hint' }, h('b', {}, 'Engancha con el siguiente: '), e.cta || '—'),
        e.caption ? h('p', { class: 'hint' }, h('b', {}, 'Caption: '), e.caption) : null))),
    h('div', { class: 'row noprint' }, btn('Copiar la serie', copiar(textoSerie(o), 'serie.txt'), 'small alt'), btn('Descargar (.txt)', () => download('serie.txt', textoSerie(o), 'text/plain'), 'small alt'), borrar ? btn('Eliminar', borrar, 'small danger') : null));
}

export function renderOutput(o, onDelete) {
  if (o.tipo === 'prompts_ia') return renderPromptsIA(o, onDelete);
  if (o.tipo === 'serie') return renderSerie(o, onDelete);
  if (o.tipo === 'replica_exacta') return renderReplicaExacta(o, onDelete);
  if (o.tipo === 'espejo') return renderEspejo(o, onDelete);
  if (o.tipo === 'replicas') return renderReplicas(o, onDelete);
  const c = o.contenido_json;
  const cab = h('p', { class: 'hint' }, `Dolor: "${c.cluster}" · generado por ${o.generado_por} el ${fmt.fechaHora(o.creado)} · fórmula ${o.formula_version}`);
  const citas = h('div', {}, h('h3', { class: 'sub3' }, 'Evidencia (citas reales)'), ...c.citas.map((x) => h('div', { class: 'cita' }, `«${x.cita}»`, h('small', {}, /^https?:/.test(x.url) ? link(x.url, 'ver origen') : x.url))));
  const borrar = onDelete ? h('div', { class: 'row noprint' }, btn('Eliminar', onDelete, 'small danger')) : null;
  if (o.tipo === 'guion') {
    const v = c.validacion;
    const red = NETWORKS[o.red];
    return h('section', { class: 'card' },
      h('h2', {}, `Guion para ${red.nombre}`), cab,
      note(v.ok ? 'ok' : 'bad', v.ok ? `Cumple los límites de ${red.nombre}: ${v.duracion_s} s, caption de ${v.caption_chars} caracteres, ${v.hashtags} hashtag(s), un solo CTA y patrón de origen en cada fila.` : 'El guion no pasa la validación. Revisa los puntos y vuelve a generarlo:',
        v.problemas.length ? h('ul', {}, v.problemas.map((x) => h('li', {}, `${x.nivel === 'error' ? 'Error' : 'Aviso'}: ${x.msg}`))) : null),
      table([
        { h: 'Tiempo', v: (f) => `${f.t_inicio_s}–${f.t_fin_s} s` },
        { h: 'Texto hablado', wrap: true, v: (f) => f.texto_hablado },
        { h: 'Texto en pantalla', wrap: true, v: (f) => f.texto_pantalla || '—' },
        { h: 'Indicación visual', wrap: true, v: (f) => f.indicacion_visual || '—' },
        { h: 'Función', v: (f) => fnChip(String(f.funcion).toUpperCase()) },
        { h: 'Patrón de origen', wrap: true, v: (f) => (f.patron ? h('span', {}, f.patron.patron, ' ', f.patron.reel_url ? link(f.patron.reel_url, `(@${f.patron.creador})`) : '') : h('span', { class: 'pill bad' }, 'sin patrón de origen')) },
        { h: 'Dolor que ataca', v: () => c.cluster },
      ], c.filas),
      h('h3', { class: 'sub3' }, 'Caption'), h('p', { style: 'white-space:pre-wrap' }, c.caption || '—'),
      citas, borrar);
  }
  return h('section', { class: 'card' },
    h('h2', {}, `Oferta · ${TIPOS[o.tipo]}`), cab,
    h('p', { style: 'font-family:var(--serif);font-size:1.15rem;margin:.6rem 0' }, c.frase_oferta || '—'),
    c.avisos?.length ? note('warn', c.avisos.join(' ')) : null,
    table([{ h: 'Elemento', v: (r) => r[0] }, { h: 'Contenido', wrap: true, v: (r) => r[1] }, { h: 'Origen', v: (r) => r[2] }], [
      ['Audiencia', c.audiencia || '—', 'redacción de la IA'],
      ['Dolor literal', `«${c.dolor_literal}»`, 'cita real verificada'],
      ['Resultado medible', c.resultado_medible || '—', 'hipótesis de la IA'],
      ['Tiempo', c.tiempo || '—', 'hipótesis de la IA'],
      ['Mecanismo', c.mecanismo || '—', 'hipótesis de la IA'],
      ['Objeción principal', c.objecion_principal || '—', 'hipótesis de la IA'],
      ['Entregables', (c.entregables || []).join(' · ') || '—', 'hipótesis de la IA'],
      ['Precio de prueba', c.precio_prueba_hipotesis || '—', 'hipótesis a validar'],
      ['Métricas del dolor', `${c.metricas.autores} autores · intensidad ${fmt.d(c.metricas.intensidad)} · señal de pago ${fmt.pct(c.metricas.pago)} · Pain Score ${fmt.d(c.metricas.pain_score)}`, 'calculado por la app'],
    ]),
    citas, borrar);
}

export async function viewGenerator(app) {
  const p = app.project;
  const out = [];
  const B = await PL.painBoard(p);
  const patrones = await PL.patronesDisponibles(p);
  const validos = B.clusters.filter((c) => c.valida);
  const paraGuion = B.clusters.filter((c) => c.valida || c.formato === 'guion');
  const st = (app.state.gen ||= { red: p.red_objetivo || 'instagram', cluster: null });

  // --- Ofertas ---
  const of = h('section', { class: 'card' }, h('h2', {}, 'Ofertas'),
    h('p', { class: 'hint' }, 'El formato lo decide una regla, no la IA: servicio si la mayoría quiere delegar; infoproducto si la mayoría quiere aprender. Resultado, tiempo y precio son hipótesis que debes validar.'));
  if (!validos.length) of.append(note('warn', 'Dato insuficiente: ningún dolor pasa todos los umbrales todavía, así que no se genera ninguna oferta. Completa la pestaña Dolores.'));
  else of.append(table([
    { h: 'Dolor validado', wrap: true, v: (c) => c.nombre },
    { h: 'Pain Score', n: true, v: (c) => fmt.d(c.pain_score) },
    { h: 'Formato', v: (c) => TIPOS[c.formato] },
    { h: '', v: (c) => btn('Generar oferta', () => app.run('Generar oferta', (log) => PL.generateOffer(p, c, B.menciones, log)), 'small') },
  ], validos));
  out.push(of);

  // --- Guiones ---
  const gu = h('section', { class: 'card' }, h('h2', {}, 'Guiones por red'),
    h('p', { class: 'hint' }, 'Cada fila del guion usa la estructura de un patrón extraído de un reel viral analizado, rellenada con el dolor de tu audiencia. No se copian frases de otros creadores: la app lo comprueba.'));
  const faltas = [];
  if (!paraGuion.length) faltas.push('no hay ningún dolor con intensidad, frecuencia y recencia suficientes (pestaña Dolores)');
  if (!patrones.length) faltas.push('no hay patrones: transcribe y analiza reels (pestaña Reels)');
  if (faltas.length) gu.append(note('warn', `Dato insuficiente: ${faltas.join('; ')}.`));
  else {
    const red = h('select', {}, Object.entries(NETWORKS).map(([k, v]) => h('option', { value: k, selected: st.red === k }, v.nombre)));
    red.addEventListener('change', () => { st.red = red.value; app.render(); });
    const cl = h('select', {}, paraGuion.map((c) => h('option', { value: c.id, selected: st.cluster === c.id }, `${c.nombre} (${c.valida ? 'válido' : 'guion de audiencia'})`)));
    cl.addEventListener('change', () => { st.cluster = cl.value; });
    const spec = NETWORKS[st.red];
    gu.append(
      h('div', { class: 'row' }, h('label', { class: 'field', style: 'flex:0 1 240px' }, h('span', {}, 'Red'), red), h('label', { class: 'field' }, h('span', {}, 'Dolor'), cl),
        btn('Generar guion', () => { const c = paraGuion.find((x) => x.id === (st.cluster || cl.value)); app.run('Generar guion', (log) => PL.generateScript(p, st.red, c, B.menciones, log)); })),
      h('details', {}, h('summary', {}, `Especificaciones aplicadas a ${spec.nombre}`),
        h('ul', { class: 'hint' }, spec.guia.map((g) => h('li', {}, g)), h('li', {}, spec.notaDuracion)),
        h('p', { class: 'hint' }, 'Los topes de caracteres, hashtags y duración se comprueban en código. Ritmo y tono son guías de partida, no especificaciones oficiales.')),
      h('details', {}, h('summary', {}, `${patrones.length} patrones disponibles`),
        table([{ h: 'Id', v: (x) => x.id }, { h: 'Función', v: (x) => fnChip(x.funcion) }, { h: 'Patrón', wrap: true, v: (x) => x.patron }, { h: 'Reel de origen', v: (x) => (x.reel_url ? link(x.reel_url, `@${x.creador}`) : '—') }], patrones)));
  }
  out.push(gu);

  // --- Generados ---
  const outputs = (await db.byProject('outputs', p.id)).sort((a, b) => (a.creado < b.creado ? 1 : -1));
  out.unshift(h('section', { class: 'card' }, h('h2', {}, '¿Quieres copiar un reel concreto?'),
    h('p', { class: 'hint' }, 'Usa "Crear mi versión" en la pestaña Reels: replica la estructura, el visual y la edición de un reel que funcionó, adaptado a tu servicio. Aquí abajo están las ofertas y los guiones que salen de los dolores de tu audiencia.'),
    h('div', { class: 'row' }, btn('Ir a Reels', () => app.go('reels'), 'alt'))));
  if (!outputs.length) out.push(h('section', { class: 'card' }, h('h2', {}, 'Generados'), empty('Aquí aparecerán tus ofertas, guiones y versiones.')));
  for (const o of outputs) out.push(renderOutput(o, async () => { if (confirm('¿Eliminar este resultado?')) { await db.del('outputs', o.id); await app.render(); } }));
  return out;
}
