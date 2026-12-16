/**
 * Inicio: «Jugar otra vez». Tus últimas partidas terminadas (una por juego y sala), con un botón
 * para empezar otra igual: en la misma sala, el mismo juego y las mismas personas invitadas (les
 * llega el aviso). Si fue contra el ordenador, la nueva se abre ya.
 */
import { IconoJuego, colorDe } from "../datos/iconos";
import { useEffect, useState, type CSSProperties } from "react";
import { juegoPorId } from "../datos/catalogo";
import { crearPartida } from "../firebase/partidas";
import { leerHistorial } from "../firebase/perfil";
import type { EntradaHistorial } from "../firebase/tipos";
import { abrirPartidaSolo } from "./CrearPartida";
import { irA } from "../navegacion";
import { useIdioma } from "../i18n";

const CUANTAS = 3;

/** Una por juego y sala (la más nueva), solo partidas de juegos que se pueden abrir. */
export function elegirParaRepetir(historial: EntradaHistorial[], enCurso: Set<string>): EntradaHistorial[] {
  const vistas = new Set<string>();
  const lista: EntradaHistorial[] = [];
  for (const e of historial) {
    // Las entradas viejas (antes de octubre) no traen la lista de jugadores: no se pueden repetir.
    if (e.tipo !== "partida" || !e.sala || !Array.isArray(e.jugadores)) continue;
    const juego = juegoPorId(e.juego);
    if (!juego?.url || juego.categoria === "pronto") continue;
    const clave = `${e.sala}/${e.juego}`;
    if (vistas.has(clave) || enCurso.has(clave)) continue;
    vistas.add(clave);
    lista.push(e);
    if (lista.length === CUANTAS) break;
  }
  return lista;
}

export function JugarOtraVez({ uid, nombre, enCurso }: { uid: string; nombre: string; enCurso: Set<string> }) {
  const { t, idioma } = useIdioma();
  const [historial, setHistorial] = useState<EntradaHistorial[] | null>(null);
  const [creando, setCreando] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    leerHistorial(uid, 25).then(
      (h) => vivo && setHistorial(h),
      () => vivo && setHistorial([]),
    );
    return () => {
      vivo = false;
    };
  }, [uid]);

  const lista = historial ? elegirParaRepetir(historial, enCurso) : [];
  if (!lista.length) return null;

  const otraPartida = async (e: EntradaHistorial) => {
    const juego = juegoPorId(e.juego);
    if (!juego) return;
    setError("");
    setCreando(e.id);
    const otros = e.jugadores.filter((j) => j && j.uid !== uid);
    try {
      if (!otros.length && juego.solo) {
        await abrirPartidaSolo(e.sala, { uid, nombre }, juego, e.variante, juego.solo.niveles[0]?.id ?? "hard", idioma);
        irA({ pantalla: "sala", codigo: e.sala });
        return;
      }
      await crearPartida(e.sala, uid, juego, e.variante ?? juego.variantes[0]?.id ?? null, [
        { uid, nombre, rol: "jugador" },
        ...otros.map((j) => ({ uid: j.uid, nombre: j.nombre, rol: "jugador" as const })),
      ]);
      irA({ pantalla: "sala", codigo: e.sala });
    } catch (err) {
      console.error(err);
      setError(t.otraVezError);
      setCreando(null);
    }
  };

  return (
    <section className="tarjeta otra-vez" aria-labelledby="t-otra-vez">
      <h2 id="t-otra-vez">{t.otraVezTitulo}</h2>
      <ul className="lista-en-curso lista-otra-vez">
        {lista.map((e) => {
          const juego = juegoPorId(e.juego)!;
          const otros = e.jugadores.filter((j) => j && j.uid !== uid).map((j) => j.nombre);
          const resultado = e.empate ? t.otraVezEmpate : e.gano ? t.otraVezGanaste : t.otraVezPerdiste;
          return (
            <li key={e.id} style={{ "--juego": colorDe(e.juego) } as CSSProperties}>
              <IconoJuego id={e.juego} tam={36} />
              <div className="en-curso-info">
                <strong>{juego.nombre}</strong>{" "}
                <span className="suave chico-texto">· {otros.length ? t.otraVezCon(otros) : t.otraVezSolo}</span>
                <br />
                <span className="suave chico-texto">
                  {resultado}
                  {" · "}
                  <button className="enlace suave" onClick={() => irA({ pantalla: "sala", codigo: e.sala })}>
                    {t.otraVezVerSala}
                  </button>
                </span>
              </div>
              <button className="secundario" disabled={creando !== null} onClick={() => otraPartida(e)}>
                {creando === e.id ? t.creandoPartida : `↻ ${t.otraVezBoton}`}
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
