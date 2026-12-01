import { IconoJuego, colorDe } from "../datos/iconos";
import { abrirJuego, esApp } from "../pwa";
import { conLlave } from "../firebase/llaveJuego";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { abrirPartidaSolo } from "./CrearPartida";
import { JUEGOS, juegoPorId } from "../datos/catalogo";
import { textosJuego, useIdioma, type Textos } from "../i18n";
import {
  cancelar,
  crearPartida,
  definirEquipos,
  enlaceJuego,
  habilitarEnlace,
  HORAS_ENLACE,
  jugadoresAceptados,
  lanzar,
  marcarListo,
  preparacion,
  quitarInvitado,
  responder,
  unirmePorEnlace,
  terminar,
  tomarControl,
  usaEquipos,
  type Motivo,
} from "../firebase/partidas";
import type { Avatar, Invitado, Partida, Sala } from "../firebase/tipos";
import { avatarPorDefecto } from "../firebase/perfil";
import { AvatarCirculo } from "./PaginaPerfil";
import type { PartidaAInvitar } from "./HojaInvitar";
import { DESCONECTADO_MS, useAhora } from "../hooks/useSala";
import { abrirAlEmpezar } from "../preferencias";
import { sonar, sonarAviso } from "../sonido";

/**
 * En curso = invitando o jugando, salvo que lleve demasiado tiempo así (nadie la terminó):
 * esas se consideran abandonadas y dejan de mostrarse.
 */
const HORAS_INVITANDO = 2;
const HORAS_JUGANDO = 6;
function activa(p: Partida) {
  const ahora = Date.now();
  if (p.estado === "invitando") return ahora - (p.creada?.toMillis() ?? ahora) < (p.porEnlace ? HORAS_ENLACE : HORAS_INVITANDO) * 3600_000;
  if (p.estado === "jugando") return ahora - (p.iniciada?.toMillis() ?? ahora) < HORAS_JUGANDO * 3600_000;
  return false;
}

function nombreVariante(p: Partida, idioma: "es" | "en") {
  const juego = juegoPorId(p.juego);
  return juego ? textosJuego(juego, idioma).variante(p.variante) : null;
}

function textoMotivo(m: Motivo, t: Textos): string {
  switch (m.tipo) {
    case "faltan":
      return t.motivoFaltan(m.n, m.min);
    case "sobran":
      return t.motivoSobran(m.n, m.max);
    case "desconectados":
      return t.motivoDesconectados(m.nombres);
    case "esperando":
      return t.motivoEsperando(m.nombres);
    case "equipos":
      return t.motivoEquipos(m.mitad);
    case "listos":
      return t.motivoListos;
    default:
      return t.motivoDesconocido;
  }
}

/** Avisos de invitación para mí, arriba de todo. */
export function Invitaciones({ sala, uid, partidas }: { sala: string; uid: string; partidas: Partida[] }) {
  const { t, idioma } = useIdioma();
  const pendientes = partidas.filter((p) => p.estado === "invitando" && p.invitados[uid]?.respuesta === "pendiente");

  const antes = useRef(0);
  useEffect(() => {
    document.title = pendientes.length ? t.tituloInvitacion(pendientes.length) : t.nombreApp;
    if (pendientes.length > antes.current) sonarAviso();
    antes.current = pendientes.length;
  }, [pendientes.length, t]);

  if (!pendientes.length) return null;
  return (
    <section className="invitaciones" aria-label={t.invitacionesAria}>
      {pendientes.map((p) => {
        const juego = juegoPorId(p.juego);
        const yo = p.invitados[uid];
        const quien = p.invitados[p.anfitrion]?.nombre ?? t.alguien;
        const variante = nombreVariante(p, idioma);
        return (
          <div key={p.id} className="invitacion" role="alert" style={{ "--juego": colorDe(p.juego) } as CSSProperties}>
            <IconoJuego id={p.juego} tam={44} />
            <p>
              <strong>{quien}</strong> {t.teInvitaA} {yo.rol === "jugador" ? t.verboJugar : t.verboMirar}{" "}
              <strong>{juego?.nombre ?? p.juego}</strong>
              {variante && <span className="suave"> · {variante}</span>}
            </p>
            <div className="botones">
              <button className="primario" onClick={() => responder(sala, p.id, uid, "acepta", yo.rol)}>
                {yo.rol === "jugador" ? t.jugar : t.mirar}
              </button>
              {yo.rol === "jugador" && juego?.espectadores && (
                <button className="secundario" onClick={() => responder(sala, p.id, uid, "acepta", "espectador")}>
                  {t.soloMirar}
                </button>
              )}
              <button className="secundario" onClick={() => responder(sala, p.id, uid, "rechaza", yo.rol)}>
                {t.ahoraNo}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/**
 * Cuando quien organiza lanza una partida en la que estás, el juego se abre solo (tras una cuenta
 * atrás corta que se puede detener). Solo al verla pasar de «preparando» a «en juego» mientras la
 * sala está abierta: volver a la sala más tarde no te saca de ella.
 */
export function AbrirAlEmpezar({ sala, uid, partidas }: { sala: string; uid: string; partidas: Partida[] }) {
  const { t, idioma } = useIdioma();
  const vistos = useRef<Map<string, string> | null>(null);
  const [lista, setLista] = useState<{ p: Partida; enlace: string; juego: string; idJuego: string } | null>(null);
  const [quedan, setQuedan] = useState(3);

  useEffect(() => {
    const ahora = new Map(partidas.map((p) => [p.id, p.estado]));
    const antes = vistos.current;
    vistos.current = ahora;
    if (antes === null || !abrirAlEmpezar()) return;
    for (const p of partidas) {
      if (p.estado !== "jugando" || antes.get(p.id) !== "invitando" || p.nivel) continue;
      const juego = juegoPorId(p.juego);
      const enlace = juego ? enlaceJuego(juego, sala, p, uid, idioma) : null;
      if (!juego || !enlace || p.invitados[uid]?.respuesta !== "acepta") continue;
      setQuedan(3);
      setLista({ p, enlace, juego: juego.nombre, idJuego: juego.id });
      sonar("cuenta3");
      break;
    }
  }, [partidas, sala, uid, idioma]);

  useEffect(() => {
    if (!lista) return;
    // 3-2-1: una nota por segundo, cada una más aguda (la del 3 suena al aparecer). Al abrir no suena
    // nada más: el juego se abre en esta misma ventana y cortaría el sonido.
    if (quedan === 2) sonar("cuenta2");
    if (quedan === 1) sonar("cuenta1");
    if (quedan <= 0) {
      abrirJuego(conLlave(lista.idJuego, lista.enlace), `juego-${lista.p.id}`, lista.juego, true);
      return;
    }
    const id = window.setTimeout(() => setQuedan((n) => n - 1), 1000);
    return () => window.clearTimeout(id);
  }, [lista, quedan]);

  if (!lista) return null;
  const abriendo = quedan <= 0;
  return (
    <div className="abrir-al-empezar" role="alertdialog" aria-live="assertive" aria-label={t.empiezaJuego(lista.juego)}>
      <IconoJuego id={lista.idJuego} tam={52} className={abriendo ? "" : "latido"} />
      <p>
        <strong>{t.empiezaJuego(lista.juego)}</strong>
        <br />
        <span className="suave">{abriendo ? t.abriendoJuego : t.abriendoEn(quedan)}</span>
      </p>
      {!abriendo && (
        <div className="botones">
          <button className="primario" onClick={() => setQuedan(0)}>
            {t.abrirYa}
          </button>
          <button className="secundario" onClick={() => setLista(null)}>
            {t.quedarmeEnSala}
          </button>
        </div>
      )}
    </div>
  );
}

/** Partidas en curso de la sala y las últimas terminadas. */
export function ListaPartidas({
  sala,
  uid,
  partidas,
  alInvitar,
}: {
  sala: Sala;
  uid: string;
  partidas: Partida[];
  alInvitar: (x: PartidaAInvitar) => void;
}) {
  const { t } = useIdioma();
  const ahora = useAhora();
  const enCurso = partidas.filter(activa);
  const recientes = partidas.filter((p) => p.estado === "terminada").slice(0, 3);
  // Sala sin partidas: una invitación a empezar, con los juegos a la vista.
  if (!enCurso.length && !recientes.length)
    return (
      <section className="panel partidas vacia" aria-labelledby="t-partidas">
        <h2 id="t-partidas">{t.partidas}</h2>
        <div className="sin-partidas">
          <span className="iconos-apilados" aria-hidden="true">
            {JUEGOS.filter((j) => j.url && j.categoria === "listo").slice(0, 3).map((j) => (
              <IconoJuego key={j.id} id={j.id} tam={38} />
            ))}
          </span>
          <p>
            <strong>{t.nadieJuegaTodavia}</strong>
            <br />
            <span className="suave chico-texto">{t.eligeUnJuego}</span>
          </p>
          <button className="secundario chico" onClick={() => document.getElementById("catalogo")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
            {t.verJuegos} ↓
          </button>
        </div>
      </section>
    );

  const conectado = (id: string) => {
    const m = sala.miembros?.[id];
    return Boolean(m) && ahora - (m!.ultimaVez?.toMillis() ?? ahora) < DESCONECTADO_MS;
  };

  return (
    <section className="panel partidas" aria-labelledby="t-partidas">
      <h2 id="t-partidas">{t.partidas}</h2>
      {enCurso.map((p) => (
        <TarjetaPartida
          key={p.id}
          sala={sala.codigo}
          uid={uid}
          p={p}
          conectado={conectado}
          nombreMio={sala.miembros?.[uid]?.nombre ?? ""}
          avatarDe={(id) => sala.miembros?.[id]?.avatar ?? avatarPorDefecto(id)}
          alInvitar={alInvitar}
        />
      ))}
      {recientes.length > 0 && (
        <div className="recientes">
          <p className="rotulo">{t.recientes}</p>
          <ul>
            {recientes.map((p) => (
              <li key={p.id}>
                <IconoJuego id={p.juego} tam={20} /> {juegoPorId(p.juego)?.nombre ?? p.juego}
                {p.ronda && p.ronda > 1 && <span className="suave"> ({t.partidaNumero(p.ronda)})</span>} ·{" "}
                {jugadoresAceptados(p)
                  .map(([, i]) => i.nombre)
                  .join(", ")}
                {resumenResultado(p, t) && <strong> · {resumenResultado(p, t)}</strong>}
                {p.invitados[uid]?.respuesta === "acepta" && <BotonRevancha sala={sala.codigo} uid={uid} p={p} />}
                {p.terminada && (
                  <span className="suave"> · {p.terminada.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** "Ganó Ana" / "Ganaron Ana y Bea" / "Empate", a partir de los asientos ganadores. */
function resumenResultado(p: Partida, t: Textos): string | null {
  if (!p.resultado) return null;
  const porAsiento = new Map(
    Object.values(p.invitados)
      .filter((i) => i.asiento !== null)
      .map((i) => [i.asiento!, i.nombre]),
  );
  // En solitario: el puntaje (si el juego tiene) o quién ganó, tú o la máquina.
  if (p.nivel) {
    const yo = porAsiento.get(0) ?? "";
    const puntos = p.resultado.puntajes?.["0"];
    const base = typeof puntos === "number" ? t.puntosDe(yo, puntos) : p.resultado.ganadores.includes(0) ? t.gano(yo) : t.ganoMaquina;
    return `${base} · ${t.enSolitario}`;
  }
  const nombres = p.resultado.ganadores.map((a) => porAsiento.get(a)).filter(Boolean) as string[];
  if (!nombres.length) return t.sinGanador;
  const jugadores = jugadoresAceptados(p).length;
  if (nombres.length === jugadores && jugadores > 1) return t.empate;
  return nombres.length === 1 ? t.gano(nombres[0]) : t.ganaron(nombres);
}

function estadoInvitado(i: Invitado, jugando: boolean, enLinea: boolean, t: Textos): { texto: string; clase: string } {
  // En una partida en juego, quien no tiene el lobby abierto está jugando (no «desconectado»).
  if (i.respuesta === "acepta" && !enLinea && !jugando) return { texto: t.chipDesconectado, clase: "no-conectado" };
  if (jugando) {
    if (i.rol === "espectador") return { texto: t.chipMira, clase: "neutro" };
    const equipo = i.equipo !== undefined ? ` · ${t.equipos[i.equipo]}` : "";
    return { texto: `${t.chipAsiento((i.asiento ?? 0) + 1)}${equipo}`, clase: "ok" };
  }
  if (i.respuesta === "rechaza") return { texto: t.chipNoVa, clase: "no" };
  if (i.respuesta === "pendiente") return { texto: t.chipSinResponder, clase: "neutro" };
  return i.listo ? { texto: t.chipListo, clase: "ok" } : { texto: t.chipPreparandose, clase: "espera" };
}

interface PropsTarjeta {
  sala: string;
  uid: string;
  p: Partida;
  conectado: (uid: string) => boolean;
  nombreMio: string;
  avatarDe: (uid: string) => Avatar;
  alInvitar: (x: PartidaAInvitar) => void;
}

function TarjetaPartida({ sala, uid, p, conectado, nombreMio, avatarDe, alInvitar }: PropsTarjeta) {
  const { t, idioma } = useIdioma();
  const juego = juegoPorId(p.juego);
  const yo = p.invitados[uid];
  const soyCreador = p.anfitrion === uid;
  const jugando = p.estado === "jugando";
  const variante = nombreVariante(p, idioma);
  const prep = juego ? preparacion(p, juego, conectado) : { puede: false, motivo: { tipo: "desconocido" } as Motivo };
  const conEquipos = Boolean(juego && usaEquipos(p, juego));
  const creador = p.invitados[p.anfitrion]?.nombre ?? t.quienCreo;
  // Con la partida en juego, el organizador suele estar jugando (sin el lobby abierto): no se ofrece.
  const puedoTomarControl = !jugando && !soyCreador && yo?.respuesta === "acepta" && !conectado(p.anfitrion);
  const enlace = juego ? enlaceJuego(juego, sala, p, uid, idioma) : null;
  const puedeInvitar = soyCreador || Boolean(p.porEnlace && yo?.respuesta === "acepta");
  const invitar = useInvitarPartida(sala, p, juego?.nombre ?? p.juego, creador, alInvitar);

  const lista = Object.entries(p.invitados)
    .filter(([, i]) => !jugando || i.respuesta === "acepta")
    .sort(([, a], [, b]) => (a.asiento ?? 99) - (b.asiento ?? 99) || a.nombre.localeCompare(b.nombre));

  return (
    <article
      id={`partida-${p.id}`}
      className={`partida ${jugando ? "en-juego" : ""}`}
      style={{ "--juego": colorDe(p.juego) } as CSSProperties}
    >
      <header>
        <div className="partida-titulo">
          <IconoJuego id={p.juego} tam={34} />
          <span>
            <strong>{juego?.nombre ?? p.juego}</strong>
            {variante && <span className="suave"> · {variante}</span>}
            {p.ronda && p.ronda > 1 && <span className="suave"> · {t.partidaNumero(p.ronda)}</span>}
            {conEquipos && <span className="suave"> · {t.porEquipos}</span>}
          </span>
        </div>
        <span className={`estado-partida ${p.estado}`}>{jugando ? t.enJuego : t.preparando}</span>
      </header>

      <Mesa
        p={p}
        uid={uid}
        jugadores={lista.filter(([, i]) => i.rol === "jugador" && i.respuesta !== "rechaza")}
        maximo={juego?.jugadores.max ?? 0}
        minimo={juego?.jugadores.min ?? 0}
        conectado={conectado}
        avatarDe={avatarDe}
        puedoQuitar={soyCreador && !jugando}
        alQuitar={(id) => quitarInvitado(sala, p.id, id)}
        alInvitar={!jugando && juego && puedeInvitar ? invitar.abrir : null}
      />
      {invitar.error && <p className="error chico-texto">{t.errCuenta}</p>}

      {/* Espectadores y quienes dijeron que no: aparte, en una lista corta. */}
      {lista.some(([, i]) => i.rol === "espectador" || i.respuesta === "rechaza") && (
        <ul className="invitados">
          {lista
            .filter(([, i]) => i.rol === "espectador" || i.respuesta === "rechaza")
            .map(([id, i]) => {
              const e = estadoInvitado(i, jugando, conectado(id), t);
              return (
                <li key={id}>
                  <span>
                    {i.nombre}
                    {id === uid && <span className="suave">{t.tuParen}</span>}
                    {i.rol === "espectador" && i.respuesta !== "rechaza" && <span className="suave"> · {t.espectador.toLowerCase()}</span>}
                  </span>
                  <span className={`chip ${e.clase}`}>{e.texto}</span>
                  {soyCreador && !jugando && id !== uid && (
                    <button className="enlace chico" onClick={() => quitarInvitado(sala, p.id, id)}>
                      {t.quitar}
                    </button>
                  )}
                </li>
              );
            })}
        </ul>
      )}

      {puedoTomarControl && (
        <div className="aviso-control">
          <p>{t.seDesconectoOrganizador(creador)}</p>
          <button className="secundario chico" onClick={() => tomarControl(sala, p.id, uid)}>
            {t.tomarControl}
          </button>
        </div>
      )}

      {!jugando && p.porEnlace && (!yo || yo.respuesta === "rechaza") && (
        <div className="botones">
          <button className="primario" onClick={() => unirmePorEnlace(sala, p.id, uid, nombreMio).catch(() => {})}>
            {t.unirmeAPartida}
          </button>
        </div>
      )}

      {!jugando && conEquipos && <Equipos sala={sala} p={p} editable={soyCreador} />}

      {/*
        Una sola acción principal, según el momento:
        - quien organiza: «Lanzar» si ya se puede; si no, «Invitar» (y por qué falta gente);
        - quien está dentro: «Estoy listo»; ya listo, solo espera a que se lance.
        Lo secundario (ya no estoy listo, salirme, cancelar) va como enlaces pequeños debajo.
      */}
      {!jugando && juego && (soyCreador || yo?.respuesta === "acepta") && (
        <div className="lanzar">
          {soyCreador && <p className={prep.puede ? "listo-texto" : "suave"}>{textoMotivo(prep.motivo, t)}</p>}
          {!soyCreador && yo?.listo && <p className="listo-texto">{t.listoEsperando(creador)}</p>}
          <div className="botones">
            {soyCreador && (prep.puede || prep.forzable) ? (
              <button className="primario" onClick={() => lanzar(sala, p, juego)}>
                {prep.forzable && !prep.puede ? t.empezarIgual : t.lanzar}
              </button>
            ) : soyCreador && puedeInvitar ? (
              <button className="primario" onClick={invitar.abrir}>
                ➕ {t.invitarAPartidaCorto}
              </button>
            ) : null}
            {!soyCreador && yo && !yo.listo && (
              <button className="primario" onClick={() => marcarListo(sala, p.id, uid, true)}>
                {t.estoyListo}
              </button>
            )}
            {!soyCreador && puedeInvitar && (
              <button className="secundario" onClick={invitar.abrir}>
                ➕ {t.invitarAPartidaCorto}
              </button>
            )}
          </div>
          <div className="enlaces-partida">
            {!soyCreador && yo?.respuesta === "acepta" && yo.listo && (
              <button className="enlace chico" onClick={() => marcarListo(sala, p.id, uid, false)}>
                {t.yaNoListo}
              </button>
            )}
            {!soyCreador && yo?.respuesta === "acepta" && (
              <button className="enlace chico" onClick={() => responder(sala, p.id, uid, "rechaza", yo.rol)}>
                {t.salirme}
              </button>
            )}
            {soyCreador && (
              <button className="enlace chico" onClick={() => window.confirm(t.cancelarPartidaConfirmar) && cancelar(sala, p.id)}>
                {t.cancelarPartida}
              </button>
            )}
          </div>
        </div>
      )}

      {jugando && (
        <div className="lanzar">
          {yo?.respuesta === "acepta" && (
            <>
              {yo.rol === "jugador" && yo.asiento !== null && p.turno?.asientos.includes(yo.asiento) && (
                <p className="te-toca-texto">{t.teToca}</p>
              )}
              <p>
                {yo.rol === "jugador"
                  ? t.juegasAsiento((yo.asiento ?? 0) + 1, yo.equipo !== undefined ? t.equipos[yo.equipo] : null)
                  : t.entrasEspectador}{" "}
                {!enlace && <span className="suave">{t.noConectado}</span>}
              </p>
              {enlace && juego && (
                <div className="botones">
                  <button
                    className="primario"
                    onClick={() => {
                      // Pestaña nueva: el lobby sigue abierto y recibe el resultado al terminar.
                      abrirJuego(conLlave(juego.id, enlace), `juego-${p.id}`, juego.nombre);
                    }}
                  >
                    {t.abrir(juego.nombre)}
                  </button>
                  <span className="suave chico-texto">
                    {juego.informaResultado === false ? t.otraPestanaSinResultado : esApp() ? t.mismaVentanaApp : t.otraPestana}
                  </span>
                </div>
              )}
            </>
          )}
          {soyCreador && (
            <button className="secundario" onClick={() => terminar(sala, p.id)}>
              {t.terminarPartida}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** Compartir un enlace (hoja de compartir del celular o copiar). Devuelve si se copió. */
export async function compartirEnlace(url: string, titulo: string, texto: string): Promise<"compartido" | "copiado" | "nada"> {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title: titulo, text: texto, url });
      return "compartido";
    }
    await navigator.clipboard.writeText(url);
    return "copiado";
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return "nada";
    window.prompt(texto, url);
    return "nada";
  }
}

/**
 * Invitar a esta partida: abre la hoja «Invitar» (enlace, WhatsApp, QR, amigos). Quien organiza
 * habilita el enlace al abrirla por primera vez; después cualquiera que ya está dentro puede usarla.
 */
function useInvitarPartida(sala: string, p: Partida, juego: string, quien: string, alInvitar: (x: PartidaAInvitar) => void) {
  const [error, setError] = useState(false);
  const abrir = async () => {
    setError(false);
    try {
      if (!p.porEnlace) await habilitarEnlace(sala, p.id);
    } catch (e) {
      console.warn(e);
      setError(true);
      return;
    }
    alInvitar({ id: p.id, juego, quien });
  };
  return { abrir, error };
}

/** La marca sobre el avatar de un asiento ocupado y la clase del asiento. */
function marcaAsiento(i: Invitado, jugando: boolean, enLinea: boolean, leToca: boolean): { marca: string; clase: string } {
  if (jugando) return { marca: String((i.asiento ?? 0) + 1), clase: leToca ? "turno" : "jugando" };
  if (i.respuesta === "acepta" && !enLinea) return { marca: "!", clase: "fuera" };
  if (i.respuesta === "pendiente") return { marca: "?", clase: "pendiente" };
  return i.listo ? { marca: "✓", clase: "listo" } : { marca: "…", clase: "preparando" };
}

/**
 * La mesa de la partida: un asiento por jugador, con su avatar y cómo va (✓ listo, … preparándose,
 * ? sin responder; en juego, su número de asiento). Los asientos libres hasta el máximo del juego
 * salen punteados (más marcados los que faltan para el mínimo). Tocar uno libre abre «Invitar».
 */
function Mesa(props: {
  p: Partida;
  uid: string;
  jugadores: [string, Invitado][];
  maximo: number;
  minimo: number;
  conectado: (uid: string) => boolean;
  avatarDe: (uid: string) => Avatar;
  puedoQuitar: boolean;
  alQuitar: (uid: string) => void;
  alInvitar: (() => void) | null;
}) {
  const { p, uid, jugadores, maximo, minimo, conectado, avatarDe, puedoQuitar, alQuitar, alInvitar } = props;
  const { t } = useIdioma();
  const jugando = p.estado === "jugando";
  const libres = jugando ? 0 : Math.max(0, maximo - jugadores.length);
  const faltan = jugando ? 0 : Math.max(0, minimo - jugadores.length);
  return (
    <ul className={`mesa ${jugando ? "en-juego" : ""}`} aria-label={t.mesaAsientos(jugadores.length, jugando ? jugadores.length : Math.max(maximo, jugadores.length))}>
      {jugadores.map(([id, i]) => {
        const leToca = jugando && i.asiento !== null && !!p.turno?.asientos.includes(i.asiento);
        const e = leToca ? { texto: t.chipLeToca, clase: "turno" } : estadoInvitado(i, jugando, conectado(id), t);
        const m = marcaAsiento(i, jugando, conectado(id), leToca);
        return (
          <li key={id} className={`asiento ${m.clase} ${id === uid ? "mio" : ""}`}>
            <span className="asiento-avatar">
              <AvatarCirculo avatar={avatarDe(id)} tam="md" />
              <span className="asiento-marca" aria-hidden="true">
                {m.marca}
              </span>
              {id === p.anfitrion && (
                <span className="asiento-organiza" title={t.organizaTitulo} aria-hidden="true">
                  ★
                </span>
              )}
            </span>
            <span className="asiento-nombre">
              {i.nombre}
              {id === uid && <span className="suave">{t.tuParen}</span>}
            </span>
            <span className="asiento-estado">
              {e.texto}
              {id === p.anfitrion && <span className="sr-only"> · {t.organizaTitulo}</span>}
            </span>
            {puedoQuitar && id !== uid && (
              <button className="asiento-quitar" onClick={() => alQuitar(id)} aria-label={t.quitarA(i.nombre)} title={t.quitarA(i.nombre)}>
                ✕
              </button>
            )}
          </li>
        );
      })}
      {Array.from({ length: libres }, (_, k) => {
        const falta = k < faltan;
        const contenido = (
          <>
            <span className="asiento-avatar">
              <span className="avatar avatar-md asiento-vacio" aria-hidden="true">
                {alInvitar ? "+" : ""}
              </span>
            </span>
            {/* Solo los que faltan para poder empezar llevan texto; los opcionales, solo el «+». */}
            {falta && <span className="asiento-nombre">{alInvitar ? t.asientoInvitar : t.asientoLibre}</span>}
            {falta && <span className="asiento-estado">{t.asientoFalta}</span>}
          </>
        );
        return (
          <li key={`libre-${k}`} className={`asiento libre ${falta ? "falta" : "opcional"}`}>
            {alInvitar ? (
              <button className="asiento-boton" onClick={alInvitar} aria-label={t.asientoInvitarAria}>
                {contenido}
              </button>
            ) : (
              contenido
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Elegir equipos al azar o a mano (quien organiza); los demás solo ven cómo quedan. */
function Equipos({ sala, p, editable }: { sala: string; p: Partida; editable: boolean }) {
  const { t } = useIdioma();
  const jugadores = jugadoresAceptados(p);
  const modo = p.equipos?.modo ?? "azar";
  const de = p.equipos?.de ?? {};

  const elegirModo = (nuevo: "azar" | "manual") => {
    if (nuevo === "azar") {
      definirEquipos(sala, p.id, "azar");
      return;
    }
    // Propuesta inicial: alternar en el orden actual; luego se ajusta tocando a cada jugador.
    const inicial: Record<string, 0 | 1> = {};
    jugadores.forEach(([uid], k) => (inicial[uid] = (k % 2) as 0 | 1));
    definirEquipos(sala, p.id, "manual", { ...inicial, ...de });
  };

  const mover = (uid: string) => definirEquipos(sala, p.id, "manual", { ...de, [uid]: de[uid] === 0 ? 1 : 0 });

  return (
    <div className="equipos">
      <div className="equipos-cabeza">
        <p className="rotulo">{t.rotuloEquipos}</p>
        {editable ? (
          <div className="segmentado" role="radiogroup" aria-label={t.comoEquipos}>
            <button role="radio" aria-checked={modo === "azar"} onClick={() => elegirModo("azar")}>
              {t.alAzar}
            </button>
            <button role="radio" aria-checked={modo === "manual"} onClick={() => elegirModo("manual")}>
              {t.elegirlos}
            </button>
          </div>
        ) : (
          <span className="suave">{modo === "azar" ? t.seSortean : t.elegidosPorOrganizador}</span>
        )}
      </div>
      {modo === "azar" ? (
        <p className="suave">{t.seSorteanLargo}</p>
      ) : (
        <>
          <div className="columnas-equipos">
            {([0, 1] as const).map((eq) => (
              <div key={eq} className="columna-equipo">
                <p className="rotulo">{t.equipos[eq]}</p>
                <ul>
                  {jugadores
                    .filter(([uid]) => de[uid] === eq)
                    .map(([uid, i]) => (
                      <li key={uid}>
                        {editable ? (
                          <button className="ficha" onClick={() => mover(uid)} title={t.cambiarEquipo}>
                            {i.nombre} <span aria-hidden="true">⇄</span>
                          </button>
                        ) : (
                          i.nombre
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
          {editable && <p className="suave chico-texto">{t.tocaNombre}</p>}
        </>
      )}
    </div>
  );
}

/** Misma partida otra vez: mismo juego, modo y personas (cada una con su rol). */
function BotonRevancha({ sala, uid, p }: { sala: string; uid: string; p: Partida }) {
  const { t, idioma } = useIdioma();
  const [estado, setEstado] = useState<"" | "creando" | "error">("");
  const juego = juegoPorId(p.juego);
  if (!juego) return null;
  const revancha = async () => {
    setEstado("creando");
    // En solitario: se juega otra vez al instante, con el mismo modo y nivel.
    if (p.nivel) {
      try {
        await abrirPartidaSolo(sala, { uid, nombre: p.invitados[uid]?.nombre ?? "" }, juego, p.variante, p.nivel, idioma);
        setEstado("");
      } catch (e) {
        console.error(e);
        setEstado("error");
      }
      return;
    }
    const invitaciones = Object.entries(p.invitados)
      .filter(([, i]) => i.respuesta === "acepta")
      .map(([id, i]) => ({ uid: id, nombre: i.nombre, rol: i.rol }));
    try {
      await crearPartida(sala, uid, juego, p.variante, invitaciones);
      setEstado("");
    } catch (e) {
      console.error(e);
      setEstado("error");
    }
  };
  return (
    <>
      {" "}
      <button className="enlace chico" onClick={revancha} disabled={estado === "creando"}>
        {estado === "creando" ? t.creandoMin : p.nivel ? t.jugarOtraVez : t.revancha}
      </button>
      {estado === "error" && <span className="error"> {t.noSePudoCrear}</span>}
    </>
  );
}
