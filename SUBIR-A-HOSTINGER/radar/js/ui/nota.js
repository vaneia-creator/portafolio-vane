// Nota previa del usuario: qué mantener del video, qué agregar y cómo quiere el guion.
import { h } from './dom.js';

export function notaCampos(estado, ej = {}) {
  estado.nota ||= { mantener: '', agregar: '', como: '' };
  const campo = (k, titulo, ph) => {
    const t = h('textarea', { style: 'min-height:3.6rem', placeholder: ph, 'aria-label': titulo }, estado.nota[k]);
    t.addEventListener('input', () => { estado.nota[k] = t.value; });
    return h('label', { class: 'field' }, h('span', {}, titulo), t);
  };
  const lleno = Object.values(estado.nota).some((v) => String(v).trim());
  return h('details', { class: 'nota', open: lleno, style: 'margin-top:.8rem' },
    h('summary', {}, lleno ? 'Tu nota (se aplicará al crear)' : 'Añadir una nota antes de crear (opcional)'),
    h('p', { class: 'hint' }, 'La IA la sigue con prioridad y queda guardada junto al resultado.'),
    h('div', { class: 'grid2' },
      campo('mantener', 'Qué quiero mantener del video', ej.mantener || 'Ej.: la frase del gancho, los dos personajes, el giro del final, la música'),
      campo('agregar', 'Qué quiero agregar', ej.agregar || 'Ej.: que aparezca mi tienda, un cierre pidiendo que comenten "QUIERO"'),
      campo('como', 'Cómo quiero el guion', ej.como || 'Ej.: más corto, tono divertido, que hable yo a cámara, sin texto en pantalla')));
}

export function verNota(nota) {
  if (!nota) return null;
  const l = [['Mantener', nota.mantener], ['Agregar', nota.agregar], ['Cómo', nota.como]].filter(([, v]) => v);
  return l.length ? h('div', { class: 'note' }, h('b', {}, 'Tu nota: '), h('ul', {}, l.map(([k, v]) => h('li', {}, `${k}: ${v}`)))) : null;
}
