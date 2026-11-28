// Nota previa del usuario: qué mantener del video, qué agregar y cómo quiere el guion.
import { h } from './dom.js';

export function verNota(nota) {
  if (!nota) return null;
  const l = [['Mantener', nota.mantener], ['Agregar', nota.agregar], ['Cómo', nota.como]].filter(([, v]) => v);
  return l.length ? h('div', { class: 'note' }, h('b', {}, 'Tu nota: '), h('ul', {}, l.map(([k, v]) => h('li', {}, `${k}: ${v}`)))) : null;
}

/** Nota de UN video: se guarda en ese video (base de datos local) y solo se aplica a él. */
export function notaVideo(reel, opciones = {}) {
  const { db } = opciones;
  reel.nota ||= { mantener: '', agregar: '', como: '' };
  let t = null;
  const guardar = () => { clearTimeout(t); t = setTimeout(async () => { const r = await db.get('reels', reel.id); if (r) await db.put('reels', { ...r, nota: { ...reel.nota } }); }, 300); };
  const campo = (k, titulo, ph) => {
    const a = h('textarea', { style: 'min-height:3.4rem', placeholder: ph, 'aria-label': `${titulo} (${reel.id})` }, reel.nota[k]);
    a.addEventListener('input', () => { reel.nota[k] = a.value; guardar(); });
    return h('label', { class: 'field' }, h('span', {}, titulo), a);
  };
  const lleno = Object.values(reel.nota).some((v) => String(v).trim());
  return h('details', { class: 'nota', open: opciones.abierta || lleno, style: 'margin-top:.6rem' },
    h('summary', {}, lleno ? `📝 Nota de este video${opciones.titulo ? `: ${opciones.titulo}` : ''}` : `Añadir nota a este video${opciones.titulo ? `: ${opciones.titulo}` : ''}`),
    h('p', { class: 'hint' }, 'Solo se aplica a este video. Se guarda sola mientras escribes y la IA la sigue con prioridad.'),
    h('div', { class: 'grid2' },
      campo('mantener', 'Qué quiero mantener del video', 'Ej.: la frase del gancho, los dos personajes, el giro del final'),
      campo('agregar', 'Qué quiero agregar', 'Ej.: que aparezca mi tienda, un cierre pidiendo que comenten "QUIERO"'),
      campo('como', 'Cómo quiero el guion', 'Ej.: más corto, tono divertido, que hable yo a cámara')));
}
export const tieneNota = (reel) => !!reel?.nota && Object.values(reel.nota).some((v) => String(v || '').trim());
