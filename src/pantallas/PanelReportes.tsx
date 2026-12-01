/** Panel de playtest → Reportes de problemas: lo más nuevo arriba, con su registro para descargar. */
import { useEffect, useState } from "react";
import { juegoPorId } from "../datos/catalogo";
import { cambiarEstado, leerReportes, type EstadoReporte, type Reporte } from "../firebase/reportes";
import { getDoc } from "firebase/firestore";
import { codigoValido, motivoCierre, normalizarCodigo, reabrirSala, refSala } from "../firebase/salas";
import type { Sala } from "../firebase/tipos";
import { useIdioma } from "../i18n";
import { textosPanel } from "../textosPanel";

const ESTADOS: EstadoReporte[] = ["nuevo", "visto", "resuelto"];

function bajar(nombre: string, contenido: string, tipo = "text/plain") {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

function Pares({ datos }: { datos: Record<string, unknown> }) {
  const pares = Object.entries(datos ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!pares.length) return null;
  return (
    <p className="suave chico-texto">
      {pares.map(([k, v], i) => (
        <span key={k}>
          {i > 0 && " · "}
          {k}: <span className="mono">{String(v)}</span>
        </span>
      ))}
    </p>
  );
}

export function PanelReportes() {
  const [reportes, setReportes] = useState<Reporte[] | null>(null);
  const [error, setError] = useState(false);
  const [filtro, setFiltro] = useState<"abiertos" | "todos">("abiertos");
  const { idioma } = useIdioma();
  const x = textosPanel(idioma);

  useEffect(() => {
    leerReportes()
      .then(setReportes)
      .catch((e) => {
        console.warn(e);
        setError(true);
      });
  }, []);

  // El correo enlaza a /panel#reporte-ID: se abre y se muestra ese reporte.
  useEffect(() => {
    const id = window.location.hash.replace("#reporte-", "");
    if (!reportes || !id) return;
    const el = document.getElementById(`reporte-${id}`) as HTMLDetailsElement | null;
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: "start" });
    }
  }, [reportes]);

  const cambiar = (id: string, estado: EstadoReporte) => {
    setReportes((l) => l?.map((r) => (r.id === id ? { ...r, estado } : r)) ?? null);
    cambiarEstado(id, estado).catch((e) => console.warn("No se pudo cambiar el estado", e));
  };

  const lista = (reportes ?? []).filter((r) => filtro === "todos" || r.estado !== "resuelto");
  const nuevos = (reportes ?? []).filter((r) => r.estado === "nuevo").length;

  return (
    <section className="panel ancho reportes-panel" aria-labelledby="t-reportes">
      <div className="invitar-cabeza">
        <h2 id="t-reportes">
          {x.reportes} {nuevos > 0 && <span className="insignia prueba">{x.nuevos(nuevos)}</span>}
        </h2>
        <div className="segmentado" role="radiogroup" aria-label={x.mostrar}>
          {(["abiertos", "todos"] as const).map((f) => (
            <button key={f} role="radio" aria-checked={filtro === f} onClick={() => setFiltro(f)}>
              {f === "abiertos" ? x.sinResolver : x.todos}
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p className="error">{x.errorReportes}</p>
      ) : !reportes ? (
        <p className="suave">{x.cargandoCorto}</p>
      ) : lista.length === 0 ? (
        <p className="suave">{x.noHayReportes(filtro === "abiertos")}</p>
      ) : (
        <ul className="lista-reportes">
          {lista.map((r) => (
            <li key={r.id}>
              <details id={`reporte-${r.id}`} className={`reporte reporte-${r.estado}`}>
                <summary>
                  <span className={`chip ${r.estado === "nuevo" ? "no-conectado" : ""}`}>{x.estados[r.estado] ?? r.estado}</span>{" "}
                  <strong>{r.juego ? (juegoPorId(r.juego)?.nombre ?? r.juego) : "Lobby"}</strong> · {x.tipos[r.tipo] ?? r.tipo} ·{" "}
                  <span className="suave">{r.creado?.toDate().toLocaleString(x.locale) ?? ""}</span>
                  <br />
                  <span>{r.que.length > 140 ? `${r.que.slice(0, 140)}…` : r.que}</span>
                </summary>
                <div className="reporte-detalle">
                  <p>
                    <strong>{x.quePaso}</strong> {r.que}
                  </p>
                  {r.esperaba && (
                    <p>
                      <strong>{x.queEsperaba}</strong> {r.esperaba}
                    </p>
                  )}
                  <p className="suave chico-texto">
                    {x.de} <strong>{r.nombre || x.sinNombre}</strong> · <span className="mono">{r.uid}</span> · {x.version}{" "}
                    <span className="mono">{r.version ?? "—"}</span>
                  </p>
                  <Pares datos={r.donde} />
                  <Pares datos={r.dispositivo} />
                  {r.captura && (
                    <a href={r.captura} target="_blank" rel="noreferrer">
                      <img src={r.captura} alt={x.capturaAlt} className="reporte-captura" />
                    </a>
                  )}
                  {r.errores?.length > 0 && <pre className="reporte-errores">{r.errores.join("\n")}</pre>}
                  <div className="botones">
                    {r.registro && (
                      <button className="primario chico" onClick={() => bajar(r.nombreRegistro || `registro-${r.id}.txt`, r.registro!)}>
                        {x.descargarRegistro}
                      </button>
                    )}
                    <button className="secundario chico" onClick={() => bajar(`reporte-${r.id}.json`, JSON.stringify(r, null, 1), "application/json")}>
                      {x.reporteJson}
                    </button>
                    <BotonCorreo id={r.id} />
                    <label className="chico-texto">
                      {x.estado}{" "}
                      <select value={r.estado} onChange={(e) => cambiar(r.id, e.target.value as EstadoReporte)}>
                        {ESTADOS.map((e) => (
                          <option key={e} value={e}>
                            {x.estados[e] ?? e}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Reabrir una sala cerrada (por quien la creó o por inactividad), por si se cerró por error. */
export function ReabrirSala() {
  const [codigo, setCodigo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const { idioma } = useIdioma();
  const x = textosPanel(idioma);
  const reabrir = async () => {
    const c = normalizarCodigo(codigo);
    if (!codigoValido(c)) return setMensaje(x.codigoInvalido);
    try {
      const snap = await getDoc(refSala(c));
      if (!snap.exists()) return setMensaje(x.noExiste(c));
      const sala = snap.data() as Sala;
      const motivo = motivoCierre(sala);
      if (!motivo) return setMensaje(x.yaAbierta(sala.nombre, c));
      await reabrirSala(c);
      setMensaje(x.reabierta(sala.nombre, c, motivo === "anfitrion"));
    } catch (e) {
      console.warn(e);
      setMensaje(x.noReabrir);
    }
  };
  return (
    <section className="panel ancho reabrir-sala" aria-labelledby="t-reabrir">
      <h2 id="t-reabrir">{x.reabrirTitulo}</h2>
      <p className="suave chico-texto">{x.reabrirAyuda}</p>
      <div className="fila-reabrir">
        <input aria-label={x.codigoSala} className="codigo" maxLength={7} value={codigo} placeholder="K7Q2M" onChange={(e) => (setCodigo(e.target.value.toUpperCase()), setMensaje(""))} />
        <button className="secundario" onClick={reabrir}>
          {x.reabrir}
        </button>
      </div>
      {mensaje && <p className="chico-texto" role="status">{mensaje}</p>}
    </section>
  );
}

/** Manda (otra vez) el reporte por correo, con sus adjuntos. */
function BotonCorreo({ id }: { id: string }) {
  const [estado, setEstado] = useState<"" | "enviando" | "ok" | "error" | "sin-configurar">("");
  const { idioma } = useIdioma();
  const x = textosPanel(idioma);
  const enviar = async () => {
    setEstado("enviando");
    try {
      const r = await fetch("/api/reporte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reenviar: true }) });
      const d = (await r.json().catch(() => ({}))) as { enviado?: boolean; motivo?: string };
      setEstado(d.enviado ? "ok" : d.motivo === "sin-configurar" ? "sin-configurar" : "error");
    } catch {
      setEstado("error");
    }
  };
  return (
    <button className="secundario chico" disabled={estado === "enviando"} onClick={enviar} title={x.correoTitulo}>
      {estado === "ok" ? x.correoOk : estado === "error" ? x.correoError : estado === "sin-configurar" ? x.correoSinConfigurar : estado === "enviando" ? x.correoEnviando : x.correoEnviar}
    </button>
  );
}
