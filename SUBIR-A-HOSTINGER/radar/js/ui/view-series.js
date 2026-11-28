// Series de contenido: eliges los días y los videos (ya analizados) y la app arma una serie coherente
// con un objetivo y una promesa, aplicando la ecuación de valor de Hormozi sin dañar lo que funciona.

import { h, btn, note, fmt, input, field, empty } from './dom.js';
import { db, getSettings } from '../services/store.js';
import { crearSerie, ESTUDIO } from '../pipeline.js';
import { NETWORKS, HORMOZI, DIAS_SEMANA } from '../core/config.js';
import { fechasSerie } from '../core/validate.js';
import { renderOutput } from './view-generator.js';
import { notaCampos } from './nota.js';

const hoy = () => new Date().toISOString().slice(0, 10);

export async function viewSeries(app) {
  const s = getSettings();
  const st = (app.serie ||= { nombre: '', objetivo: '', promesa: '', audiencia: '', inicio: hoy(), dias: [1, 3, 5], red: 'instagram', videos: [] });
  const [reels, trans, creators, projects, outputs] = await Promise.all([db.all('reels'), db.all('transcripts'), db.all('creators'), db.all('projects'), db.byProject('outputs', ESTUDIO.id)]);
  const cre = new Map(creators.map((c) => [c.id, c]));
  const proj = new Map(projects.map((p) => [p.id, p.tema]));
  proj.set(ESTUDIO.id, 'Desglosar y replicar');
  const trDe = new Map(trans.map((t) => [t.reel_id, t]));
  const disponibles = reels.filter((r) => trDe.get(r.id)?.visual || trDe.get(r.id)?.words?.length).sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  st.videos = st.videos.filter((id) => disponibles.some((r) => r.id === id));
  const out = [];

  const campo = (k, ph, area) => {
    const el = area ? h('textarea', { placeholder: ph, style: 'min-height:3.5rem' }, st[k]) : input({ value: st[k], placeholder: ph });
    el.addEventListener('input', () => { st[k] = el.value; });
    return el;
  };
  const ini = input({ type: 'date', value: st.inicio });
  ini.addEventListener('change', () => { st.inicio = ini.value; app.render(); });
  const red = h('select', {}, Object.entries(NETWORKS).map(([k, x]) => h('option', { value: k, selected: st.red === k }, x.nombre)));
  red.addEventListener('change', () => { st.red = red.value; });
  const dias = h('div', { style: 'display:flex;flex-wrap:wrap;gap:.4rem .9rem' }, [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const c = h('input', { type: 'checkbox', checked: st.dias.includes(d) });
    c.addEventListener('change', () => { st.dias = c.checked ? [...new Set([...st.dias, d])] : st.dias.filter((x) => x !== d); app.render(); });
    return h('label', { style: 'display:flex;gap:.3rem;align-items:center' }, c, DIAS_SEMANA[d]);
  }));

  out.push(h('section', { class: 'card' },
    h('h2', {}, 'Series de contenido'),
    h('p', { class: 'hint' }, 'Elige los días y los videos que ya funcionaron. La app arma una serie coherente con tu objetivo y tu promesa: mantiene lo que hace funcionar a cada video (formato, tomas, ritmo y giro) y te dice qué cambiar (diálogos, personajes) para que encajen. Cada episodio mueve una variable de la ecuación de valor de Hormozi: Valor = (Resultado soñado × Probabilidad percibida) ÷ (Tiempo de espera × Esfuerzo).'),
    h('div', { class: 'grid2' },
      field('Objetivo de la serie', campo('objetivo', 'Ej.: conseguir 20 conversaciones por mensaje para mi servicio', true)),
      field('Promesa', campo('promesa', 'Ej.: en 7 días vas a saber vender por WhatsApp sin parecer pesada', true)),
      field('Nombre de la serie (opcional)', campo('nombre', 'Ej.: 7 días vendiendo sin vender')),
      field('Audiencia (opcional)', campo('audiencia', 'Ej.: emprendedoras que venden por Instagram'))),
    h('div', { class: 'row' }, h('label', { class: 'field', style: 'flex:0 1 200px' }, h('span', {}, 'Empieza el'), ini), h('label', { class: 'field', style: 'flex:0 1 220px' }, h('span', {}, 'Red'), red)),
    h('div', { class: 'field', style: 'margin-top:.6rem' }, h('span', {}, 'Días de publicación'), dias),
    notaCampos(st, { mantener: 'Ej.: el personaje de la dueña en todos los episodios, la música', agregar: 'Ej.: un episodio con testimonio de una clienta', como: 'Ej.: episodios de menos de 30 s, tono cercano' })));

  // --- Videos ---
  const fechas = fechasSerie(st.inicio, st.dias, Math.max(1, st.videos.length));
  const lista = h('section', { class: 'card' }, h('h2', {}, `Videos de la serie (${st.videos.length})`),
    h('p', { class: 'hint' }, 'Marca los videos en el orden en que quieres publicarlos. Solo aparecen los que ya están analizados (de tus proyectos o de "Desglosar y replicar"), así no se vuelve a transcribir nada.'));
  if (!disponibles.length) lista.append(empty('Aún no hay videos analizados. Desglosa alguno en "Desglosar y replicar" o analízalo en "Reels virales".'));
  else {
    if (st.videos.length) {
      lista.append(h('ol', { style: 'margin:.6rem 0;padding-left:1.3rem' }, st.videos.map((id, i) => {
        const r = disponibles.find((x) => x.id === id);
        const subir = btn('↑', () => { if (i) { [st.videos[i - 1], st.videos[i]] = [st.videos[i], st.videos[i - 1]]; app.render(); } }, 'small alt');
        const quitar = btn('Quitar', () => { st.videos.splice(i, 1); app.render(); }, 'small danger');
        return h('li', { style: 'margin:.3rem 0' }, h('b', {}, fechas[i] ? `${DIAS_SEMANA[new Date(`${fechas[i]}T00:00:00Z`).getUTCDay()]} ${fmt.fecha(`${fechas[i]}T12:00:00Z`)}` : 'sin fecha'), ' · ', nombre(r, cre), ' ', subir, ' ', quitar);
      })));
    }
    const sel = h('select', {}, h('option', { value: '' }, '— añadir un video a la serie —'), disponibles.filter((r) => !st.videos.includes(r.id)).map((r) => {
      const v = trDe.get(r.id)?.visual;
      return h('option', { value: r.id }, `${nombre(r, cre)}${r.views != null ? ` · ${fmt.n(r.views)} vistas` : ''}${v?.formato ? ` · ${v.formato.slice(0, 50)}` : ''} · ${proj.get(r.project_id) || ''}`);
    }));
    sel.addEventListener('change', () => { if (sel.value) { st.videos.push(sel.value); app.render(); } });
    lista.append(h('div', { class: 'row' }, h('div', { class: 'field' }, sel)),
      h('div', { class: 'row' }, btn(`Crear la serie (${st.videos.length} episodio${st.videos.length === 1 ? '' : 's'})`, () => {
        if (!s.keys.groq && !s.keys.gemini) { alert('Falta la clave de Groq (Configuración).'); return; }
        if (!st.objetivo.trim() || !st.promesa.trim()) { alert('Escribe el objetivo y la promesa.'); return; }
        if (!st.videos.length) { alert('Añade al menos un video.'); return; }
        if (!st.dias.length) { alert('Elige al menos un día de publicación.'); return; }
        app.run('Crear serie', (log) => crearSerie({ ...st }, st.videos, log)).then(() => document.getElementById('series')?.scrollIntoView({ behavior: 'smooth' }));
      })),
      st.videos.length >= 4 ? null : h('p', { class: 'hint' }, 'Con 4 episodios o más, la serie cubre las cuatro variables de la ecuación de valor.'));
  }
  out.push(lista);

  const series = outputs.filter((o) => o.tipo === 'serie').sort((a, b) => (a.creado < b.creado ? 1 : -1));
  if (series.length) {
    const cont = h('div', { id: 'series', style: 'display:grid;gap:1.2rem' });
    for (const o of series) cont.append(renderOutput(o, async () => { if (confirm('¿Eliminar esta serie?')) { await db.del('outputs', o.id); await app.render(); } }));
    out.push(cont);
  }
  out.push(h('p', { class: 'hint' }, `Variables de la ecuación: ${Object.values(HORMOZI).join(' · ')}.`));
  return out;
}

function nombre(r, cre) {
  if (!r) return '—';
  return r.plataforma === 'archivo' ? `Tu archivo ${r.nombre_archivo}` : `@${cre.get(r.creator_id)?.handle || '—'}${r.caption ? ` · ${r.caption.slice(0, 40)}` : ''}`;
}
