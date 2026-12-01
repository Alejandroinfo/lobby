/**
 * Panel de playtest (`/panel`): solo lo puede leer la cuenta de Google del dueño del lobby
 * (lo verifican las reglas de Firestore). Resume partidas, resultados, encuestas y audiencia.
 */
import { PanelReportes, ReabrirSala } from "./PanelReportes";
import { useEffect, useMemo, useState } from "react";
import { collection, collectionGroup, getDocs } from "firebase/firestore";
import { db } from "../firebase/config";
import { JUEGOS, juegoPorId } from "../datos/catalogo";
import {
  contar,
  csvEncuestas,
  csvPartidas,
  descargar,
  habilidades,
  porTipoJugador,
  porVersion,
  resumenRetos,
  resumen,
  victoriasPorAsiento,
  SIN_VERSION,
  type DatosPanel,
  type EncuestaPanel,
  type MarcaPanel,
  type PartidaPanel,
  type ResultadoPanel,
} from "../datos/estadisticas";
import type { Perfil } from "../firebase/tipos";
import { guardarConGoogle, type Usuario } from "../hooks/useUsuario";
import { irA } from "../navegacion";
import { textosJuego, useIdioma } from "../i18n";
import { textosPanel } from "../textosPanel";

type Periodo = "7" | "30" | "todo";

async function cargar(): Promise<DatosPanel> {
  const [ps, rs, es, js, ms] = await Promise.all([
    getDocs(collectionGroup(db, "partidas")),
    getDocs(collectionGroup(db, "resultados")),
    getDocs(collectionGroup(db, "encuestas")),
    getDocs(collection(db, "jugadores")),
    // Las marcas de retos se agregaron después: si las reglas aún no lo permiten, el panel sigue funcionando.
    getDocs(collectionGroup(db, "marcas")).catch((e) => {
      console.warn("Marcas de retos no disponibles", e);
      return null;
    }),
  ]);
  return {
    partidas: ps.docs.map((d) => ({ id: d.id, sala: d.ref.parent.parent?.id ?? "", ...(d.data() as Omit<PartidaPanel, "id" | "sala">) })),
    resultados: rs.docs.map((d) => ({ partida: d.ref.parent.parent?.id ?? "", uid: d.id, ...(d.data() as Omit<ResultadoPanel, "partida" | "uid">) })),
    encuestas: es.docs.map((d) => ({ partida: d.ref.parent.parent?.id ?? "", uid: d.id, ...(d.data() as Omit<EncuestaPanel, "partida" | "uid">) })),
    perfiles: Object.fromEntries(js.docs.map((d) => [d.id, d.data() as Perfil])),
    marcas: (ms?.docs ?? []).map((d) => ({
      // salas/{sala}/retos/{reto}/marcas/{uid}
      sala: d.ref.parent.parent?.parent.parent?.id ?? "",
      reto: d.ref.parent.parent?.id ?? "",
      uid: d.id,
      ...(d.data() as Omit<MarcaPanel, "sala" | "reto" | "uid">),
    })),
  };
}

function filtrar(d: DatosPanel, juego: string, periodo: Periodo): DatosPanel {
  const desde = periodo === "todo" ? 0 : Date.now() - Number(periodo) * 86_400_000;
  const partidas = d.partidas.filter(
    (p) => (juego === "todos" || p.juego === juego) && (p.creada?.toMillis() ?? 0) >= desde,
  );
  const ids = new Set(partidas.map((p) => p.id));
  return {
    partidas,
    resultados: d.resultados.filter((r) => ids.has(r.partida)),
    encuestas: d.encuestas.filter((e) => ids.has(e.partida)),
    perfiles: d.perfiles,
    // Hoy solo Split Loyalty tiene retos.
    marcas: d.marcas.filter((m) => (juego === "todos" || juego === "split-loyalty") && (m.hora?.toMillis() ?? Date.now()) >= desde),
  };
}

const n1 = (x: number | null) => (x === null ? "—" : x.toFixed(1));
// Las etiquetas de las respuestas del perfil y de las encuestas están en textosPanel (español e inglés).

export function Panel({ usuario }: { usuario: Usuario }) {
  const [datos, setDatos] = useState<DatosPanel | null>(null);
  const [error, setError] = useState<"" | "permiso" | "otro">("");
  const [juego, setJuego] = useState("todos");
  const [periodo, setPeriodo] = useState<Periodo>("todo");
  const [entrando, setEntrando] = useState(false);
  const { idioma } = useIdioma();
  const x = textosPanel(idioma);
  const et = (k: string) => x.etiquetas[k] ?? k;

  useEffect(() => {
    setError("");
    setDatos(null);
    cargar()
      .then(setDatos)
      .catch((e) => {
        console.warn(e);
        setError((e as { code?: string }).code === "permission-denied" ? "permiso" : "otro");
      });
  }, [usuario.uid, usuario.email]);

  const vista = useMemo(() => (datos ? filtrar(datos, juego, periodo) : null), [datos, juego, periodo]);

  if (error === "permiso") {
    return (
      <main className="centro">
        <div className="tarjeta" style={{ maxWidth: 480 }}>
          <h2>{x.titulo}</h2>
          <p className="suave">
            {usuario.anonimo
              ? x.soloDueno
              : x.sinAcceso(usuario.email ?? "")}
          </p>
          <div className="botones">
            {usuario.anonimo && (
              <button
                className="primario"
                disabled={entrando}
                onClick={() => {
                  setEntrando(true);
                  guardarConGoogle().catch(() => setEntrando(false));
                }}
              >
                {x.entrarGoogle}
              </button>
            )}
            <button className="secundario" onClick={() => irA({ pantalla: "inicio" })}>
              {x.volverInicio}
            </button>
          </div>
        </div>
      </main>
    );
  }
  if (error) return <main className="centro"><p className="error">{x.errorCarga}</p></main>;
  if (!datos || !vista) return <main className="centro"><p className="suave">{x.cargando}</p></main>;

  const r = resumen(vista);
  const habs = habilidades(vista);
  const rr = resumenRetos(vista);
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  const versiones = porVersion(vista);
  const asientos = victoriasPorAsiento(vista);
  const personas = new Set(vista.partidas.flatMap((p) => Object.entries(p.invitados).filter(([, i]) => i.respuesta === "acepta").map(([u]) => u)));
  const perfiles = [...personas].map((u) => vista.perfiles[u]).filter(Boolean);
  const comentarios = vista.encuestas
    .filter((e) => e.comentario || Object.values(e.extra ?? {}).some(Boolean))
    .sort((a, b) => (b.hora?.toMillis() ?? 0) - (a.hora?.toMillis() ?? 0))
    .slice(0, 30);
  const preguntasJuego = juego === "todos" ? [] : (juegoPorId(juego)?.preguntas ?? []);
  const sufijo = `${juego}-${new Date().toISOString().slice(0, 10)}`;

  return (
    <main className="panel-playtest">
      <header className="cabecera">
        <div>
          <p className="etiqueta">{x.etiqueta}</p>
          <h1>{x.titulo}</h1>
        </div>
        <div className="acciones">
          <button className="secundario" onClick={() => descargar(`partidas-${sufijo}.csv`, csvPartidas(vista))}>{x.partidasCsv}</button>
          <button className="secundario" onClick={() => descargar(`encuestas-${sufijo}.csv`, csvEncuestas(vista))}>{x.encuestasCsv}</button>
          <button className="secundario" onClick={() => irA({ pantalla: "inicio" })}>{x.inicio}</button>
        </div>
      </header>

      <PanelReportes />
      <ReabrirSala />

      <div className="filtros" role="group" aria-label={x.filtros}>
        <div className="segmentado" role="radiogroup" aria-label={x.juego}>
          {[{ id: "todos", nombre: x.todos }, ...JUEGOS].map((j) => (
            <button key={j.id} role="radio" aria-checked={juego === j.id} onClick={() => setJuego(j.id)}>{j.nombre}</button>
          ))}
        </div>
        <div className="segmentado" role="radiogroup" aria-label={x.periodo}>
          {([["7", x.dias(7)], ["30", x.dias(30)], ["todo", x.todo]] as [Periodo, string][]).map(([v, texto]) => (
            <button key={v} role="radio" aria-checked={periodo === v} onClick={() => setPeriodo(v)}>{texto}</button>
          ))}
        </div>
      </div>

      <section className="tiles" aria-label={x.resumen}>
        <Tile valor={String(r.partidas)} rotulo={x.tPartidas} />
        <Tile valor={r.minutosMediana === null ? "—" : `${Math.round(r.minutosMediana)} min`} rotulo={x.tDuracion} />
        <Tile valor={n1(r.diversion)} rotulo={x.tDiversion} />
        <Tile valor={n1(r.claridad)} rotulo={x.tClaridad} />
        <Tile valor={String(r.personas)} rotulo={x.tPersonas(r.paises)} />
        <Tile valor={String(r.encuestas)} rotulo={x.tEncuestas} />
      </section>

      {(habs.length > 0 || rr.intentos > 0) && (
        <div className="rejilla-panel">
          {habs.length > 0 && (
            <section className="panel ancho">
              <h2>{x.habilidades}</h2>
              <p className="suave chico-texto">
                {x.habilidadesAyuda}
              </p>
              <div className="tabla"><table>
                <thead><tr><th>{x.colHabilidad}</th><th>{x.colElegida}</th><th>{x.colPartidas}</th><th>{x.colVictorias}</th><th>{x.colEsperado}</th><th>{x.colPuntaje}</th><th>{x.colEnRetos}</th><th>{x.colUsos}</th></tr></thead>
                <tbody>
                  {habs.map((h) => (
                    <tr key={h.clave}>
                      <td>{h.nombre}</td><td>{h.elegida}</td><td>{h.partidas}</td>
                      <td>{h.partidas ? `${h.victorias} (${pct(h.victorias / h.partidas)})` : "—"}</td>
                      <td className="suave">{pct(h.esperado)}</td>
                      <td>{n1(h.puntajePartidas)}</td><td>{n1(h.puntajeRetos)}</td><td>{n1(h.usosMedios)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </section>
          )}
          {rr.intentos > 0 && (
            <section className="panel">
              <h2>{x.retos}</h2>
              <p>{x.retosResumen(rr.intentos, rr.personas, rr.retos)}</p>
              <p className="suave">{x.retosPuntaje(n1(rr.media), String(rr.mejor ?? "—"))}</p>
            </section>
          )}
        </div>
      )}

      {r.partidas === 0 ? (
        <p className="suave vacio-panel">{x.vacio}</p>
      ) : (
        <div className="rejilla-panel">
          <section className="panel">
            <h2>{x.porVersion}</h2>
            <div className="tabla"><table>
              <thead><tr><th>{x.colVersion}</th><th>{x.colPartidas}</th><th>{x.colMinutos}</th><th>{x.colDiversion}</th><th>{x.colClaridad}</th><th>{x.colEncuestas}</th></tr></thead>
              <tbody>
                {versiones.map((v) => (
                  <tr key={v.version}>
                    <td className="mono">{v.version === SIN_VERSION ? x.sinVersion : v.version}</td><td>{v.partidas}</td><td>{v.minutos === null ? "—" : Math.round(v.minutos)}</td>
                    <td>{n1(v.diversion)}</td><td>{n1(v.claridad)}</td><td>{v.encuestas}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>

          <section className="panel">
            <h2>{x.porAsiento}</h2>
            <p className="suave chico-texto">{x.porAsientoAyuda}</p>
            <div className="tabla"><table>
              <thead><tr><th>{x.colJugadores}</th><th>{x.colPartidas}</th>{[1, 2, 3, 4, 5, 6].slice(0, Math.max(0, ...asientos.map((a) => a.jugadores))).map((n) => <th key={n}>{x.asiento(n)}</th>)}</tr></thead>
              <tbody>
                {asientos.map((a) => (
                  <tr key={a.jugadores}>
                    <td>{a.jugadores}</td><td>{a.partidas}</td>
                    {a.victorias.map((v, i) => <td key={i}>{v} <span className="suave">({Math.round((v / a.partidas) * 100)}%)</span></td>)}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>

          <section className="panel">
            <h2>{x.comoSeSintio}</h2>
            <Conteo et={et} vacio={x.sinDatos} titulo={x.duracion} pares={contar(vista.encuestas.map((e) => e.duracion))} />
            {preguntasJuego.map((q) => {
              const respuestas = vista.encuestas.map((e) => e.extra?.[q.id]).filter((x): x is string => Boolean(x));
              return q.tipo === "si-no" ? (
                <Conteo et={et} vacio={x.sinDatos} key={q.id} titulo={textosJuego(juegoPorId(juego)!, idioma).pregunta(q.id)} pares={contar(respuestas)} />
              ) : (
                <div key={q.id} className="conteo">
                  <p className="rotulo">{textosJuego(juegoPorId(juego)!, idioma).pregunta(q.id)}</p>
                  {respuestas.length ? <ul className="citas">{respuestas.slice(0, 8).map((r, i) => <li key={i}>“{r}”</li>)}</ul> : <p className="suave">{x.sinRespuestas}</p>}
                </div>
              );
            })}
          </section>

          <section className="panel">
            <h2>{x.quienJuega}</h2>
            <Conteo et={et} vacio={x.sinDatos} titulo={x.pais} pares={contar(perfiles.map((p) => p.pais ?? null))} />
            <Conteo et={et} vacio={x.sinDatos} titulo={x.edad} pares={contar(perfiles.map((p) => p.rangoEdad))} />
            <Conteo et={et} vacio={x.sinDatos} titulo={x.comoLlego} pares={contar(perfiles.map((p) => p.comoLlego))} />
            <Conteo et={et} vacio={x.sinDatos} titulo={x.experiencia} pares={contar(perfiles.map((p) => p.experiencia))} />
          </section>

          <section className="panel">
            <h2>{x.porTipo}</h2>
            <p className="suave chico-texto">{x.porTipoAyuda}</p>
            <div className="tabla"><table>
              <thead><tr><th>{x.colTipo}</th><th>{x.colEncuestas}</th><th>{x.colDiversion}</th><th>{x.colClaridad}</th><th>{x.colDuracionVotada}</th></tr></thead>
              <tbody>
                {porTipoJugador(vista).map((f) => (
                  <tr key={f.tipo}>
                    <td>{et(f.tipo)}</td><td>{f.encuestas}</td><td>{n1(f.diversion)}</td><td>{n1(f.claridad)}</td><td>{f.duracion ? et(f.duracion) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>

          <section className="panel ancho">
            <h2>{x.comentarios}</h2>
            {comentarios.length === 0 ? (
              <p className="suave">{x.sinComentarios}</p>
            ) : (
              <ul className="comentarios">
                {comentarios.map((e) => (
                  <li key={e.partida + e.uid}>
                    <p className="suave chico-texto">
                      {juegoPorId(e.juego)?.nombre ?? e.juego} · {e.hora?.toDate().toLocaleDateString(x.locale)} · {x.diversionClaridad(String(e.diversion ?? "—"), String(e.claridad ?? "—"))}
                    </p>
                    {e.comentario && <p>“{e.comentario}”</p>}
                    {Object.entries(e.extra ?? {}).filter(([, v]) => v).map(([k, v]) => (
                      <p key={k} className="suave chico-texto">{juegoPorId(e.juego) ? textosJuego(juegoPorId(e.juego)!, idioma).pregunta(k) : k}: <strong>{et(v)}</strong></p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function Tile({ valor, rotulo }: { valor: string; rotulo: string }) {
  return (
    <div className="tile">
      <p className="tile-valor">{valor}</p>
      <p className="tile-rotulo">{rotulo}</p>
    </div>
  );
}

function Conteo({ titulo, pares, et, vacio }: { titulo: string; pares: [string, number][]; et: (k: string) => string; vacio: string }) {
  const total = pares.reduce((a, [, n]) => a + n, 0);
  return (
    <div className="conteo">
      <p className="rotulo">{titulo}</p>
      {total === 0 ? (
        <p className="suave">{vacio}</p>
      ) : (
        <ul>
          {pares.map(([k, n]) => (
            <li key={k}>
              <span>{et(k)}</span>
              <span className="barra" aria-hidden="true"><span style={{ width: `${(n / total) * 100}%` }} /></span>
              <span className="mono">{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
