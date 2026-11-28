// Configuración central: umbrales, taxonomía, especificaciones por red y proveedores.
// Los umbrales son la propuesta metodológica del plan (calibrables y versionados).

export const DEFAULT_THRESHOLDS = Object.freeze({
  // Viralidad
  minAgeDays: 0, // 0 = no se excluye ningún reel por ser reciente
  minReels: 12, // mínimo de reels elegibles por creador
  medianWindow: 30, // últimos N reels elegibles para la mediana
  megaOS: 10,
  viralOS: 3,
  viralAR: 1,
  viralZ: 2,
  aboveOS: 1.5,
  wZ: 0.5,
  wOS: 0.3,
  wEV: 0.2,
  // Dolores
  painMinAuthors: 15,
  painMinSources: 2,
  painMinIntensity: 3.5,
  painMinPay: 0.1,
  painMinRecency: 0.5,
  recencyMonths: 12,
  wFreq: 0.3,
  wInt: 0.25,
  wPay: 0.3,
  wRec: 0.15,
  trendsMinRatio: 0.9, // último cuarto ÷ primer cuarto del CSV; por debajo = decreciente
});

export const THRESHOLD_LABELS = {
  minAgeDays: 'Antigüedad mínima del reel en días (0 = incluir todos)',
  minReels: 'Mínimo de reels elegibles por creador',
  medianWindow: 'Reels usados para la mediana',
  megaOS: 'Mega-viral: OS mínimo',
  viralOS: 'Viral: OS mínimo',
  viralAR: 'Viral: AR mínimo (vistas ÷ seguidores)',
  viralZ: 'Viral: z mínimo (vía alternativa)',
  aboveOS: 'Sobre la media: OS mínimo',
  wZ: 'Peso de z en el Score',
  wOS: 'Peso de ln(OS) en el Score',
  wEV: 'Peso del percentil de EV en el Score',
  painMinAuthors: 'Dolor válido: autores distintos mínimos',
  painMinSources: 'Dolor válido: videos o publicaciones de origen distintos',
  painMinIntensity: 'Dolor válido: intensidad media mínima (1–5)',
  painMinPay: 'Dolor válido: fracción mínima con señal de pago',
  painMinRecency: 'Dolor válido: fracción mínima de menciones recientes',
  recencyMonths: 'Ventana de recencia (meses)',
  wFreq: 'Pain Score: peso de frecuencia',
  wInt: 'Pain Score: peso de intensidad',
  wPay: 'Pain Score: peso de disposición a pagar',
  wRec: 'Pain Score: peso de recencia',
  trendsMinRatio: 'Google Trends: razón mínima final ÷ inicio',
};

function djb2(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** Versión de fórmula: "v2" con los umbrales por defecto; "v2-<hash>" si se calibraron. */
export function formulaVersion(th) {
  const keys = Object.keys(DEFAULT_THRESHOLDS);
  const same = keys.every((k) => Number(th[k]) === DEFAULT_THRESHOLDS[k]);
  if (same) return 'v2';
  return 'v2-' + djb2(keys.map((k) => `${k}=${Number(th[k])}`).join(';'));
}

export const TAXONOMY = Object.freeze({
  CUR: { nombre: 'Curiosidad o bucle abierto', color: '#2563eb' },
  IDE: { nombre: 'Identificación', color: '#0d9488' },
  DOL: { nombre: 'Agitación de dolor', color: '#dc2626' },
  PRO: { nombre: 'Promesa o beneficio', color: '#16a34a' },
  URG: { nombre: 'Urgencia o escasez', color: '#ea580c' },
  SOC: { nombre: 'Prueba social', color: '#7c3aed' },
  AUT: { nombre: 'Autoridad propia', color: '#4f46e5' },
  CON: { nombre: 'Contraintuitivo', color: '#c026d3' },
  OBJ: { nombre: 'Manejo de objeción', color: '#0369a1' },
  NEG: { nombre: 'Negatividad o error', color: '#9f1239' },
  ESP: { nombre: 'Especificidad', color: '#a16207' },
  EXC: { nombre: 'Exclusividad o secreto', color: '#6d28d9' },
  CTA: { nombre: 'Llamado a la acción', color: '#be185d' },
  TRN: { nombre: 'Transición o retención', color: '#475569' },
});
export const TAXONOMY_CODES = Object.keys(TAXONOMY);

// Especificaciones por red (sección 6 del plan). `limites` son topes verificables en código;
// `guia` son reglas operativas de partida, no especificaciones oficiales.
export const NETWORKS = Object.freeze({
  instagram: {
    nombre: 'Instagram Reels',
    limites: { captionMax: 2200, hashtagsMax: 5, duracionMaxS: 180 },
    duracionRecomendadaS: [15, 60],
    notaDuracion: '15–60 s para alcance (consenso de terceros, no oficial). Máximo 3 min para ser recomendado a no seguidores.',
    guia: [
      'Formato 9:16, 1080×1920.',
      'Gancho visual y verbal en menos de 1 s; cortes cada 2–3 s; texto en pantalla con la promesa.',
      'Texto en pantalla dentro de zonas seguras: ~14 % superior y ~35 % inferior libres.',
      'Caption: máximo 2.200 caracteres (se ven ~125 antes de "más"); máximo 5 hashtags.',
      'Tono aspiracional y práctico.',
    ],
  },
  tiktok: {
    nombre: 'TikTok',
    limites: { captionMax: 4000, hashtagsMax: null, duracionMaxS: 600 },
    duracionRecomendadaS: [21, 34],
    notaDuracion: '21–34 s es la referencia de TikTok para anuncios In-Feed; no hay recomendación oficial para contenido orgánico.',
    guia: [
      'Formato 9:16 vertical.',
      'Gancho hablado inmediato; tono nativo y conversacional.',
      'Palabra clave al inicio del caption (búsqueda). Caption: máximo 4.000 caracteres en la app.',
      'Texto en pantalla con palabras clave buscables.',
      'Tono auténtico y directo.',
    ],
  },
  linkedin: {
    nombre: 'LinkedIn (video nativo)',
    limites: { captionMax: 3000, hashtagsMax: null, duracionMaxS: 600 },
    duracionRecomendadaS: [15, 30],
    notaDuracion: 'Menos de 30 s es la referencia de LinkedIn para anuncios de awareness (2018); no hay recomendación oficial para contenido orgánico.',
    guia: [
      'Vertical 4:5 o 9:16.',
      'Gancho en las 2 primeras líneas del texto y en los primeros 3 s del video.',
      'Subtítulos obligatorios y titular fijo en pantalla.',
      'Texto de la publicación: máximo 3.000 caracteres.',
      'Tono profesional, con aprendizaje, dato o caso concreto.',
    ],
  },
});

// Actores de Apify (esquemas de entrada/salida verificados contra la API de Apify el 2026-11-14).
// usdPorResultado = tarifa del plan Free publicada por cada actor en esa fecha.
export const ACTORS = Object.freeze({
  igReels: { id: 'apify~instagram-reel-scraper', usdPorResultado: 0.0026, usdInicio: 0.001, usdPorMBVideo: 0.02 },
  igProfiles: { id: 'apify~instagram-profile-scraper', usdPorResultado: 0.0026, usdInicio: 0 },
  igComments: { id: 'apify~instagram-comment-scraper', usdPorResultado: 0.0026, usdInicio: 0 },
  igHashtag: { id: 'apify~instagram-hashtag-scraper', usdPorResultado: 0.0026, usdInicio: 0 },
  ttVideos: { id: 'clockworks~tiktok-scraper', usdPorResultado: 0.0037, usdInicio: 0.001, usdPorVideo: 0.0013 },
  ttComments: { id: 'clockworks~tiktok-comments-scraper', usdPorResultado: 0.00125, usdInicio: 0 },
});

// Límites diarios de las capas gratuitas (los del plan, noviembre de 2026). Se usan como contadores
// de seguridad; el límite real lo fija cada proveedor y la app también respeta sus errores 429.
export const DAILY_LIMITS = Object.freeze({
  groq_stt: { requests: 2000, audioSeconds: 28800 },
  groq_llm: { requests: 1000, tokens: 200000 },
  gemini: { requests: 500 },
  openrouter: { requests: 50 },
  youtube: { units: 10000, searches: 100 },
});

export const DEFAULT_MODELS = Object.freeze({
  groqStt: 'whisper-large-v3-turbo',
  groqLlm: 'openai/gpt-oss-120b',
  gemini: 'gemini-flash-lite-latest',
  geminiVideo: 'gemini-flash-latest',
  openrouter: 'openrouter/free',
});

export const HEDGE_WORDS = ['tal vez', 'quizá', 'quizás', 'probablemente', 'posiblemente', 'a lo mejor', 'puede que'];

// Reglas para escribir prompts de video con IA. Fuente: guías de terceros consultadas el 2026-11-27
// (no hay documentación oficial publicada con estas reglas); la app lo indica junto a cada prompt.
export const MODELOS_VIDEO = Object.freeze({
  seedance25: {
    nombre: 'Seedance 2.5 (ByteDance)',
    maxClipS: 15,
    palabras: [30, 80],
    referencias: '@Image1, @Image2… (por orden de subida), cada una con un solo papel declarado: "@Image1 es la cara de Ana, solo su rostro". Con referencia de imagen, describe movimiento y cámara, no la apariencia que ya se ve.',
    reglas: [
      'Orden: sujeto y acción → escenario → estilo visual → cámara → audio. Quita lo que no haga falta.',
      'Entre 30 y 80 palabras por prompt, en frases simples.',
      'Cámara con un verbo concreto y su ritmo, ligada a un momento de la acción (por ejemplo: "slow dolly-in as she turns").',
      'Varias tomas en un clip: bloques "Shot 1:", "Shot 2:" o tiempos "0-4s:". Añade "no on-screen shot numbers or timecodes".',
      'Diálogo entre comillas dobles, diciendo quién lo dice y cómo. El audio (voz, ambiente, efectos) se genera junto con la imagen, con sincronía labial.',
      'Mantén idéntica la descripción de cada personaje u objeto en todos los clips, o usa una imagen de referencia.',
    ],
    fuentes: ['https://www.kapwing.com/resources/how-to-prompt-seedance-2-5-a-guide-for-ai-video-creators/', 'https://seedance2-5.video/guide', 'https://fuser.studio/articles/seedance-2-5-prompt-guide', 'https://morphed.app/blog/seedance-2-5-prompts', 'https://www.photogptai.com/guides/how-to-prompt-seedance-2-5-video-model'],
  },
  omniflash12: {
    nombre: 'Gemini Omni Flash 1.2 (Google)',
    maxClipS: 15,
    palabras: [30, 90],
    referencias: '<IMAGE_REF_0>, <IMAGE_REF_1>… asignando un papel a cada imagen (personaje, objeto, lugar).',
    reglas: [
      'Orden: escena → sujeto → acción → movimiento de cámara → luz y ambiente → diálogo → sonido ambiente → formato y duración.',
      'Empieza o termina con el formato: "10-second vertical video, 9:16". Clips de 3 a 15 segundos.',
      'Cámara con nombre del movimiento y velocidad ("slow dolly back, eye level"). Di si es "single continuous shot, no cuts" o en qué segundo cae el corte; tiempos como "[0-3s]".',
      'Diálogo: una línea por turno, "Speaker A: \\"…\\"", y di quién no habla.',
      'Describe siempre el audio: si no lo haces, el modelo elige uno por su cuenta.',
    ],
    fuentes: ['https://www.aicut.pro/blog/gemini-omni-flash-1-2-practical-guide-short-form-creators', 'https://morphic.com/resources/how-to/gemini-omni-flash-1-2-guide', 'https://www.atlascloud.ai/blog/tips/gemini-omni-1.2-flash-multi-speaker-dialogue', 'https://runware.ai/docs/models/google-gemini-omni-flash-1-2/guides/prompting', 'https://ai.google.dev/gemini-api/docs/omni'],
  },
});

// Ecuación de valor de Alex Hormozi: Valor = (Resultado soñado × Probabilidad percibida) ÷ (Tiempo de espera × Esfuerzo y sacrificio).
export const HORMOZI = Object.freeze({
  resultado: 'Sube el resultado soñado',
  probabilidad: 'Sube la probabilidad percibida de lograrlo',
  tiempo: 'Baja el tiempo de espera',
  esfuerzo: 'Baja el esfuerzo y el sacrificio',
});
export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Estilo por defecto de los guiones: cotidiano y familiar para público general (editable en Configuración).
export const ESTILO_DEFECTO = 'Cotidiano y familiar para público general: personas reales en lugares comunes (casa, cocina, tienda, oficina pequeña, coche, calle) con objetos del día a día (móvil, WhatsApp, cuaderno, café). Cuando el tema es inteligencia artificial o tecnología, muéstralo como lo vive una persona normal: el móvil en la mano, una conversación de chat, un resultado concreto (un cliente que responde, una venta, tiempo libre). Prohibido, salvo que salga en el video original: robots, androides, cerebros digitales, código o números en pantalla, hologramas, circuitos, interfaces futuristas, luces de neón y estética de ciencia ficción.';
// Imágenes "tecnológicas" que no deben aparecer si no estaban en el original.
export const IMAGENES_TECH = /\b(robots?|rob[oó]tic\w*|androides?|humanoides?|cyborgs?|hologram\w*|hologr[aá]fic\w*|circuitos?|c[oó]digo binario|l[ií]neas de c[oó]digo|c[oó]digo en pantalla|matrix|futurist\w*|ciencia ficci[oó]n|sci-?fi|ne[oó]n|cerebro digital|binari\w*)\b/gi;
