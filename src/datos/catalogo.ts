/**
 * Catálogo de juegos del lobby. Para mover un juego de categoría basta con
 * cambiar `categoria`.
 */
/** «pronto»: aparece en «Próximamente» y todavía no se puede abrir desde el lobby. */
export type Categoria = "listo" | "prueba" | "pronto";

export interface Juego {
  id: string;
  nombre: string;
  descripcion: string;
  categoria: Categoria;
  jugadores: { min: number; max: number };
  duracion: string;
  espectadores: boolean;
  /** Opciones de partida; la primera es la predeterminada. */
  variantes: { id: string; nombre: string }[];
  /** Con cuántos jugadores se juega en dos equipos (asientos pares contra impares). */
  equiposCon?: number[];
  /** Textos en inglés (el resto del catálogo está en español). */
  en?: {
    descripcion: string;
    duracion?: string;
    variantes?: Record<string, string>;
    preguntas?: Record<string, string>;
  };
  /** Hasta dos preguntas propias del juego en la encuesta de playtest. */
  preguntas?: Pregunta[];
  /**
   * Página del juego que entiende los parámetros del lobby (?lobby=1&codigo=…).
   * Vacío = el juego aún no está conectado: cada uno lo abre por su cuenta.
   */
  url: string;
  /** false si el juego no avisa el resultado solo (quien organiza marca "Terminar partida"). */
  informaResultado?: boolean;
  /** Si se puede jugar solo contra la máquina, y con qué niveles (el primero es el predeterminado). */
  solo?: {
    niveles: { id: "hard" | "easy"; es: string; en: string }[];
    /**
     * Si se puede jugar contra varios ordenadores, cuántos se pueden elegir (p. ej. [1, 2, 3]).
     * Se manda al juego como variante «rivales-N» (ver varianteSolo).
     */
    rivales?: number[];
  };
  /** Si el juego tiene retos en solitario con semilla (reto del día y retos entre amigos). */
  retos?: { variante: string; dificultad: "hard" | "easy"; puntaje: { es: string; en: string } };
  /** Condecoraciones que el juego puede otorgar (id → icono y nombre). */
  logros?: Record<string, Logro>;
}

export interface Logro {
  icono: string;
  es: string;
  en: string;
}

export interface Pregunta {
  id: string;
  texto: string;
  tipo: "si-no" | "texto";
}

export const CATEGORIAS: Record<Categoria, { titulo: string; nota: string }> = {
  listo: { titulo: "Listos para jugar", nota: "Reglas estables" },
  prueba: { titulo: "En prueba", nota: "Las reglas pueden cambiar entre partidas" },
  pronto: { titulo: "Próximamente", nota: "Todavía los estamos terminando" },
};

/** Dirección de cada juego; se puede cambiar con variables de entorno (en Vercel o en .env.local). */
const env = import.meta.env;

export const JUEGOS: Juego[] = [
  {
    id: "split-loyalty",
    nombre: "Split Loyalty",
    descripcion: "Recluta agentes y decide si cada uno sirve a su nación o a su rango.",
    categoria: "listo",
    jugadores: { min: 2, max: 4 },
    duracion: "20–35 min",
    espectadores: true,
    variantes: [{ id: "simple", nombre: "Mapas simples" }, { id: "special", nombre: "Mapas especiales" }],
    preguntas: [
      { id: "habilidad-fuerte", texto: "¿Alguna habilidad o misión se sintió demasiado fuerte o débil? ¿Cuál?", tipo: "texto" },
    ],
    en: {
      descripcion: "Recruit agents and decide whether each one serves their nation or their rank.",
      variantes: { simple: "Simple maps", special: "Special maps" },
      preguntas: { "habilidad-fuerte": "Did any ability or mission feel too strong or too weak? Which one?" },
    },
    url: env.VITE_URL_SPLIT_LOYALTY ?? "https://split-loyalty.vercel.app/app/online.html",
    solo: {
      niveles: [
        // Desde la v2026.10.29 Split Loyalty en solitario es solo contra Contrainteligencia automática.
        { id: "hard", es: "Contrainteligencia", en: "Counter-Intel" },
      ],
    },
    retos: {
      variante: "special",
      dificultad: "hard",
      puntaje: {
        es: "En solitario contra Contrainteligencia (difícil), con mapas especiales. Cuenta el puntaje final.",
        en: "Solo against Counter-Intel (hard), with special maps. Your final score counts.",
      },
    },
    logros: {
      "dossier-completo": { icono: "🗂️", es: "Dossier completo", en: "Full dossier" },
      "primero-en-llegar": { icono: "🥇", es: "Primero en llegar", en: "First on the scene" },
      "mano-limpia": { icono: "🧤", es: "Mano limpia", en: "Clean hands" },
      "gran-red": { icono: "🌐", es: "Gran red", en: "Grand network" },
      "cadena-larga": { icono: "⛓️", es: "Cadena larga", en: "Long chain" },
      "doble-agente": { icono: "🎭", es: "Doble agente", en: "Double agent" },
      "sin-ayuda": { icono: "🧠", es: "Sin ayuda", en: "No help needed" },
      "cuatro-agencias": { icono: "🏛️", es: "Cuatro agencias", en: "Four agencies" },
      leyenda: { icono: "👑", es: "Leyenda", en: "Legend" },
    },
  },
  {
    id: "astrolabe",
    // Antes «Astrolabe» (el id se queda igual: lo usan las partidas, el historial y los récords).
    nombre: "Home Sweet Orbit",
    descripcion: "Se escaparon los perros de todos y cada niño busca al suyo: pregunta a los vecinos, elige la casa y llama a tu perro antes de que se asuste. Para toda la familia (5+).",
    categoria: "listo",
    jugadores: { min: 2, max: 4 },
    duracion: "", // sin medir todavía: no se muestra (poner la mediana del panel cuando haya partidas)
    espectadores: true,
    // 13 dic: por defecto «¿Dónde está el perro?» (la versión nueva). «filas» abre la versión anterior
    // (la órbita en filas), guardada para poder volver a probarla.
    variantes: [
      { id: "perro", nombre: "¿Dónde está el perro?" },
      { id: "filas", nombre: "Versión anterior · la órbita en filas" },
    ],
    preguntas: [
      // 13 dic: preguntas de «¿Dónde está el perro?».
      { id: "timbre-claro", texto: "¿Se entendió el timbre (la respuesta es solo un número)?", tipo: "si-no" },
      // 16 dic: la historia nueva (cada uno busca a su perro; llamarlo pista a pista)
      { id: "historia-clara", texto: "¿Se entendió la historia (cada uno busca a su perro y lo llama pista a pista)?", tipo: "si-no" },
      { id: "momento-deduccion", texto: "¿Hubo un momento de «¡ya lo vi!»? ¿Cuál?", tipo: "texto" },
    ],
    en: {
      descripcion: "Everyone's dogs ran off and each kid looks for theirs: ask the neighbours, pick the house and call your dog before it gets scared. For the whole family (5+).",
      duracion: "",
      variantes: { perro: "Where's the dog?", filas: "Previous version · the orbit in rows" },
      preguntas: {
        "timbre-claro": "Was the doorbell clear (the answer is just a number)?",
        "historia-clara": "Was the story clear (each kid looks for their dog and calls it clue by clue)?",
        "momento-deduccion": "Was there an \"I see it!\" moment? Which one?",
      },
    },
    url: env.VITE_URL_ASTROLABE ?? "https://astrolabebg.vercel.app/",
    // Un solo ordenador: sin elegir nivel.
    // 16 dic: contra 1, 2 o 3 ordenadores (el juego admite de 2 a 4 en la mesa).
    solo: { niveles: [{ id: "hard", es: "Ordenador", en: "Computer" }], rivales: [1, 2, 3] },
    retos: {
      variante: "",
      dificultad: "hard",
      puntaje: {
        es: "«¿Dónde está el perro?» contra el ordenador, con el mismo mapa y las mismas pistas para todos. Tus puntos son los huesitos que juntas en las 3 rondas.",
        en: "«Where's the dog?» against the computer, with the same map and the same clues for everyone. Your points are the bones you collect over the 3 rounds.",
      },
    },
    logros: {
      reencuentro: { icono: "⚓", es: "¡Anclada!", en: "Anchored!" },
      tocToc: { icono: "🚪", es: "A la primera", en: "First try" },
      pocasPalabras: { icono: "🎯", es: "Pocas palabras", en: "Few words" },
      cazador: { icono: "👁", es: "Ojo de halcón", en: "Hawk eye" },
      superviviente: { icono: "🌑", es: "Contra el eclipse", en: "Through the eclipse" },
      astronomo: { icono: "🔭", es: "Buen olfato", en: "Good nose" },
      colaDeCometa: { icono: "☄️", es: "Cola de cometa", en: "Comet tail" },
      maquina: { icono: "🤖", es: "Más listo que la máquina", en: "Smarter than the machine" },
      tripulacion: { icono: "🏘️", es: "Barrio completo", en: "Whole street" },
    },
  },
  {
    id: "double-cross",
    nombre: "Split Loyalty: Double Cross",
    descripcion: "Recluta agentes con dados, archívalos en tu dossier y cobra objetivos antes que las demás agencias.",
    categoria: "listo",
    jugadores: { min: 2, max: 4 },
    duracion: "25–45 min",
    espectadores: false,
    variantes: [
      { id: "1", nombre: "Dossier 1 · Corredor (primera partida)" },
      { id: "2", nombre: "Dossier 2 · Espejo (para enseñar)" },
      { id: "3", nombre: "Dossier 3 · Triángulo (perdona más)" },
      { id: "4", nombre: "Dossier 4 · Puerto (variedad)" },
      { id: "5", nombre: "Dossier 5 · Cruce (con experiencia)" },
    ],
    preguntas: [
      { id: "quemar-red", texto: "¿Quemar la red se sintió tentador o demasiado arriesgado? ¿Por qué?", tipo: "texto" },
      { id: "puentes", texto: "¿Los puentes cambiaron cómo armabas tu dossier?", tipo: "si-no" },
    ],
    en: {
      descripcion: "Recruit agents with dice, file them in your dossier and claim objectives before the other agencies.",
      duracion: "25–45 min",
      variantes: {
        "1": "Dossier 1 · Corridor (first game)",
        "2": "Dossier 2 · Mirror (for teaching)",
        "3": "Dossier 3 · Triangle (more forgiving)",
        "4": "Dossier 4 · Harbor (variety)",
        "5": "Dossier 5 · Crossing (experienced)",
      },
      preguntas: {
        "quemar-red": "Did burning the network feel tempting or too risky? Why?",
        puentes: "Did the bridges change how you built your dossier?",
      },
    },
    url: env.VITE_URL_DOUBLE_CROSS ?? "https://split-loyalty-double-cross.vercel.app/",
    // En solitario: tú contra un bot. El juego tiene fácil, normal y difícil; el lobby ofrece fácil y
    // difícil porque las reglas de Firestore aceptan dos niveles («easy» y «hard»).
    solo: {
      niveles: [
        { id: "hard", es: "Bot difícil", en: "Hard bot" },
        { id: "easy", es: "Bot fácil", en: "Easy bot" },
      ],
    },
    // Los calcula el juego (logrosPartida en js/engine.js del repositorio split-loyalty-double-cross).
    logros: {
      "red-quemada": { icono: "🔥", es: "Red quemada", en: "Burned network" },
      "doble-agente": { icono: "🎭", es: "Doble agente", en: "Double agent" },
      "operacion-especial": { icono: "🎖️", es: "Operación especial", en: "Special operation" },
      "sin-red": { icono: "🧊", es: "Sin red", en: "No net" },
      "seis-de-seis": { icono: "🎲", es: "Seis de seis", en: "Six of six" },
    },
  },
  {
    id: "blindspot",
    nombre: "Blindspot",
    descripcion: "Todos ven tu personalidad menos tú. Descúbrela antes del Soulmate.",
    categoria: "pronto",
    jugadores: { min: 3, max: 6 },
    duracion: "45–75 min",
    espectadores: false,
    variantes: [],
    preguntas: [
      { id: "adivino-rivals", texto: "¿Adivinaste quiénes eran los Rivals?", tipo: "si-no" },
      { id: "rol-equilibrado", texto: "¿Algún rol se sintió injusto o demasiado fácil?", tipo: "texto" },
    ],
    en: {
      descripcion: "Everyone sees your personality except you. Figure it out before the Soulmate.",
      preguntas: {
        "adivino-rivals": "Did you guess who the Rivals were?",
        "rol-equilibrado": "Did any role feel unfair or too easy?",
      },
    },
    url: env.VITE_URL_BLINDSPOT ?? "https://matchmaking-one-gamma.vercel.app/",
  },
  {
    id: "bst-animals",
    nombre: "BST Animals",
    descripcion: "Construyan árboles en silencio, sin poder decir qué cartas tienen.",
    categoria: "pronto",
    jugadores: { min: 2, max: 5 },
    duracion: "45–75 min",
    espectadores: false,
    variantes: [{ id: "A", nombre: "Escenario A: Información mixta" }, { id: "B", nombre: "Escenario B: Revelación tardía" }],
    preguntas: [
      { id: "zona-comun-senales", texto: "En el Escenario B, ¿la zona común reemplazó a las señales?", tipo: "si-no" },
      { id: "silencio", texto: "¿El silencio se sintió como un reto divertido o como una frustración?", tipo: "texto" },
    ],
    en: {
      descripcion: "Build trees in silence, without saying which cards you hold.",
      variantes: { A: "Scenario A: Mixed information", B: "Scenario B: Late reveal" },
      preguntas: {
        "zona-comun-senales": "In Scenario B, did the common zone replace the signals?",
        silencio: "Did the silence feel like a fun challenge or a frustration?",
      },
    },
    url: env.VITE_URL_BST_ANIMALS ?? "https://bst-firebase.vercel.app/",
    informaResultado: false,
  },
];

export function juegoPorId(id: string): Juego | undefined {
  return JUEGOS.find((j) => j.id === id);
}

/** Busca una condecoración en todos los juegos (los ids se guardan como "juego:id"). */
export function logroPorClave(clave: string): Logro | null {
  const [juego, id] = clave.split(":");
  return juegoPorId(juego)?.logros?.[id] ?? null;
}

/** Orígenes de los juegos conectados: solo de ellos se aceptan resultados. */
export const ORIGENES_JUEGOS = new Set(
  JUEGOS.filter((j) => j.url).map((j) => new URL(j.url).origin),
);

/** La variante con la que se abre una partida en solitario: con varios ordenadores, «rivales-N». */
export function varianteSolo(juego: Juego, variante: string | null, rivales?: number): string | null {
  if (!juego.solo?.rivales?.length) return variante;
  const n = rivales && juego.solo.rivales.includes(rivales) ? rivales : juego.solo.rivales[0];
  return `rivales-${n}`;
}

/** Cuántos ordenadores dice una variante «rivales-N» (para repetir la misma partida). */
export function rivalesDeVariante(variante: string | null | undefined): number | undefined {
  const m = /^rivales-(\d)$/.exec(variante ?? "");
  return m ? Number(m[1]) : undefined;
}
