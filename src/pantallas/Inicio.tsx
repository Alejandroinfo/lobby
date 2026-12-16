import { IconoJuego, colorDe } from "../datos/iconos";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { codigoValido, crearSala, guardarPerfil, LARGO_CODIGO, normalizarCodigo } from "../firebase/salas";
import { crearPartida } from "../firebase/partidas";
import { JUEGOS, type Juego, varianteSolo } from "../datos/catalogo";
import { EnlaceReportar } from "./Reportar";
import { abrirPartidaSolo } from "./CrearPartida";
import { AvisoProximamente } from "./Proximamente";
import { abrirEnEsteCelular, JUEGOS_LOCALES } from "./SinConexion";
import { irA } from "../navegacion";
import { leerRecientes } from "../datos/recientes";
import { FormNombre } from "./FormNombre";
import { InstalarApp } from "./InstalarApp";
import { PartidasEnCurso, TarjetaAvisos } from "./EnCurso";
import { JugarOtraVez } from "./OtraVez";
import { SeccionSegura } from "./RedDeSeguridad";
import { MesasPorEmpezar, useMesasPorEmpezar } from "./PorEmpezar";
import { Perfil } from "./Perfil";
import { PanelAmigos } from "./Amigos";
import { AvatarCirculo } from "./PaginaPerfil";
import { avatarPorDefecto } from "../firebase/perfil";
import type { Perfil as TPerfil } from "../firebase/tipos";
import { SelectorIdioma, textosJuego, useIdioma } from "../i18n";
import type { Usuario } from "../hooks/useUsuario";

interface Props {
  uid: string;
  usuario: Usuario;
  nombre: string;
  setNombre: (n: string) => void;
  perfil: TPerfil | null | undefined;
}

export function Inicio({ uid, usuario, nombre, setNombre, perfil }: Props) {
  const { t, idioma } = useIdioma();
  const [editando, setEditando] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [errorCodigo, setErrorCodigo] = useState("");
  const [errorCrear, setErrorCrear] = useState("");
  const [creando, setCreando] = useState<string | null>(null);
  // Juego elegido en «¿A qué jugamos?»: antes de crear nada, ¿con otras personas, solo o en este celular?
  const [eligiendo, setEligiendo] = useState<Juego | null>(null);
  const [pronto, setPronto] = useState<Juego | null>(null);
  const [recientes] = useState(leerRecientes);

  // Atajo de la app instalada (mantener pulsado el icono → «Jugar Split Loyalty»): /?jugar=<juego>
  // hace la partida rápida en cuanto hay nombre.
  const atajo = useRef(new URLSearchParams(window.location.search).get("jugar"));
  useEffect(() => {
    const id = atajo.current;
    if (!id || !nombre || editando) return;
    atajo.current = null;
    window.history.replaceState(null, "", "/");
    const juego = JUEGOS.find((j) => j.id === id && j.url && j.categoria !== "pronto");
    if (juego) rapida(juego);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, editando]);

  // Va antes del «return» de cambiar el nombre: los hooks de React tienen que ser siempre los mismos
  // (si no, al tocar ✏️ la pantalla se caía con «Rendered fewer hooks than expected»).
  // Salas donde buscar mesas por empezar: las de este aparato y las de tus partidas en curso.
  const salasParaMesas = (() => {
    const m = new Map<string, string>();
    for (const r of recientes) m.set(r.codigo, r.nombre);
    for (const e of Object.values(perfil?.enCurso ?? {})) if (e && !m.has(e.sala)) m.set(e.sala, e.nombreSala);
    return [...m].map(([codigo, nombre]) => ({ codigo, nombre }));
  })();
  const mesas = useMesasPorEmpezar(uid, salasParaMesas);

  if (!nombre || editando) {
    return (
      <main className="inicio">
        <Portada />
        <FormNombre
          inicial={nombre}
          boton={t.continuar}
          alGuardar={(n) => {
            setNombre(n);
            setEditando(false);
            guardarPerfil(uid, n).catch(() => {});
          }}
        />
      </main>
    );
  }

  const crearVacia = async () => {
    setErrorCrear("");
    setCreando("vacia");
    try {
      const nuevo = await crearSala(uid, nombre, t.salaDe(nombre));
      irA({ pantalla: "sala", codigo: nuevo });
    } catch (err) {
      setErrorCrear(t.errorCrearSala);
      console.error(err);
      setCreando(null);
    }
  };

  // Partida rápida en solitario: sala nueva + partida contra la máquina; el juego se abre ya.
  const rapidaSolo = async (juego: Juego, rivales?: number) => {
    setErrorCrear("");
    setCreando(juego.id);
    setEligiendo(null);
    const sala = crearSala(uid, nombre, t.salaDe(nombre));
    try {
      await abrirPartidaSolo(sala, { uid, nombre }, juego, varianteSolo(juego, juego.variantes[0]?.id ?? null, rivales), juego.solo?.niveles[0]?.id ?? "hard", idioma);
      irA({ pantalla: "sala", codigo: await sala });
    } catch (err) {
      setErrorCrear(t.errorCrearSala);
      console.error(err);
      setCreando(null);
    }
  };

  // Partida rápida: sala + partida con enlace en un toque; la sala abre la hoja «Invitar».
  const rapida = async (juego: Juego) => {
    setEligiendo(null);
    setErrorCrear("");
    setCreando(juego.id);
    try {
      const sala = await crearSala(uid, nombre, t.salaDe(nombre));
      const id = await crearPartida(sala, uid, juego, juego.variantes[0]?.id ?? null, [{ uid, nombre, rol: "jugador" }], undefined, true);
      window.history.pushState(null, "", `/s/${sala}?invitar=${encodeURIComponent(id)}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    } catch (err) {
      setErrorCrear(t.errorCrearSala);
      console.error(err);
      setCreando(null);
    }
  };

  const unirse = (e: FormEvent) => {
    e.preventDefault();
    const limpio = normalizarCodigo(codigo);
    if (!codigoValido(limpio)) {
      setErrorCodigo(t.errorCodigo(LARGO_CODIGO));
      return;
    }
    irA({ pantalla: "sala", codigo: limpio });
  };

  const avatar = perfil?.avatar ?? avatarPorDefecto(uid);
  // Para no ofrecer «otra partida» de algo que ya estás jugando en esa sala.
  const enCursoClaves = new Set([
    ...Object.values(perfil?.enCurso ?? {}).filter(Boolean).map((e) => `${e.sala}/${e.juego}`),
    ...mesas.map((m) => `${m.sala}/${m.partida.juego}`),
  ]);

  return (
    <main className="inicio">
      <header className="barra-inicio">
        <h1>{t.nombreApp}</h1>
        <SelectorIdioma />
        <button className="boton-avatar" onClick={() => irA({ pantalla: "perfil" })} aria-label={t.verMiPerfil} title={t.verMiPerfil}>
          <AvatarCirculo avatar={avatar} tam="sm" />
        </button>
      </header>
      {/* El rango está en tu perfil; aquí solo el saludo, y tu nombre se cambia tocándolo. */}
      <p className="saludo">
        {t.hola}{" "}
        <button type="button" className="enlace saludo-nombre" onClick={() => setEditando(true)} title={t.cambiarNombre} aria-label={`${nombre} · ${t.cambiarNombre}`}>
          <strong>{nombre}</strong> <span aria-hidden="true">✏️</span>
        </button>
      </p>
      <TarjetaAvisos uid={uid} />
      <InstalarApp invitado={usuario.anonimo} />

      <div className="inicio-cuerpo">
        <div className="inicio-principal">
          {/* 12 dic · Primero lo que ya estás jugando y lo que puedes repetir con la misma gente;
              después, empezar algo nuevo; las salas, al final y en poco espacio. */}
          <SeccionSegura nombre="Seguir jugando">
            <PartidasEnCurso perfil={perfil} uid={uid} />
          </SeccionSegura>
          <SeccionSegura nombre="Mesas por empezar">
            <MesasPorEmpezar mesas={mesas} uid={uid} />
          </SeccionSegura>
          <SeccionSegura nombre="Jugar otra vez">
            <JugarOtraVez uid={uid} nombre={nombre} enCurso={enCursoClaves} />
          </SeccionSegura>
          <section className="tarjeta jugar-ya" aria-labelledby="t-jugar-ya">
            <h2 id="t-jugar-ya">{t.aQueJugamos}</h2>
            <p className="suave chico-texto">{t.aQueJugamosNota}</p>
            <ul className="juegos-rapidos">
              {JUEGOS.filter((j) => j.url && j.categoria !== "pronto").map((j) => (
                <li key={j.id}>
                  <button
                    className={`juego-rapido ${j.categoria} ${creando === j.id ? "creando" : ""}`}
                    style={{ "--juego": colorDe(j.id) } as CSSProperties}
                    disabled={creando !== null}
                    onClick={() => setEligiendo(j)}
                  >
                    <IconoJuego id={j.id} tam={40} />
                    <strong>{j.nombre}</strong>
                    <span className="suave chico-texto">
                      {creando === j.id
                        ? t.creandoPartida
                        : [t.jugadores(j.jugadores.min, j.jugadores.max), textosJuego(j, idioma).duracion].filter(Boolean).join(" · ")}
                    </span>
                    {j.categoria === "prueba" && <span className="insignia prueba">{t.enPrueba}</span>}
                  </button>
                </li>
              ))}
            </ul>
            {JUEGOS.some((j) => j.categoria === "pronto") && (
              <div className="proximamente">
                <p className="rotulo">{t.proximamente}</p>
                <ul>
                  {JUEGOS.filter((j) => j.categoria === "pronto").map((j) => (
                    <li key={j.id}>
                      <button className="juego-pronto" style={{ "--juego": colorDe(j.id) } as CSSProperties} onClick={() => setPronto(j)}>
                        <IconoJuego id={j.id} tam={28} />
                        <span>{j.nombre}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {pronto && <AvisoProximamente juego={pronto} alCerrar={() => setPronto(null)} />}
            {errorCrear && <p className="error">{errorCrear}</p>}
          </section>

          <section className="tarjeta tus-salas" aria-labelledby="t-tus-salas">
            <h2 id="t-tus-salas">{t.tusSalas}</h2>
            {recientes.length > 0 && (
              <ul className="chips-salas">
                {recientes.map((r) => (
                  <li key={r.codigo}>
                    <button className="chip-sala" onClick={() => irA({ pantalla: "sala", codigo: r.codigo })} title={r.codigo}>
                      {r.nombre}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form className="tengo-codigo" onSubmit={unirse} noValidate>
              <label htmlFor="codigo">{t.tengoCodigo}</label>
              <div className="fila">
                <input
                  id="codigo"
                  className="codigo"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  maxLength={LARGO_CODIGO + 2}
                  value={codigo}
                  placeholder="K7Q2M"
                  aria-invalid={Boolean(errorCodigo)}
                  onChange={(e) => {
                    setCodigo(normalizarCodigo(e.target.value));
                    setErrorCodigo("");
                  }}
                />
                <button type="submit" className="secundario">
                  {t.entrar}
                </button>
              </div>
              {errorCodigo && <p className="error">{errorCodigo}</p>}
            </form>
            <button className="enlace chico-texto sala-vacia" disabled={creando !== null} onClick={crearVacia}>
              {creando === "vacia" ? t.creando : t.salaVacia}
            </button>
          </section>
        </div>
        <div className="inicio-lateral">
          <div className="amigos-inicio">
            <PanelAmigos />
          </div>
          <button className="tarjeta mini-perfil en-este-celular" onClick={() => irA({ pantalla: "en-este-celular" })}>
            <span aria-hidden="true" className="carrera-icono">
              📱
            </span>
            <span className="mini-perfil-texto">
              <strong>{t.enEsteCelularTitulo}</strong>
              <span className="suave chico-texto">{t.enEsteCelularResumen}</span>
            </span>
            <span className="mini-perfil-ir">→</span>
          </button>
        </div>
      </div>
      {eligiendo && (
        <ElegirModo
          juego={eligiendo}
          alCerrar={() => setEligiendo(null)}
          conOtros={() => rapida(eligiendo)}
          solo={eligiendo.solo ? (rivales) => rapidaSolo(eligiendo, rivales) : null}
          local={JUEGOS_LOCALES.some((l) => l.id === eligiendo.id) ? () => abrirEnEsteCelular(eligiendo.id, idioma) : null}
        />
      )}
      <footer className="pie-inicio">
        <Perfil usuario={usuario} />
        <EnlaceReportar />
      </footer>
    </main>
  );
}

/** ¿Cómo quieres jugar? Con otras personas (enlace), solo contra la máquina o en este celular. */
function ElegirModo(props: { juego: Juego; alCerrar: () => void; conOtros: () => void; solo: ((rivales?: number) => void) | null; local: (() => void) | null }) {
  const { juego, alCerrar, conOtros, solo, local } = props;
  const { t, idioma } = useIdioma();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const rival = juego.solo ? (idioma === "en" ? juego.solo.niveles[0].en : juego.solo.niveles[0].es) : "";
  return (
    <dialog
      ref={ref}
      className="hoja-invitar elegir-modo"
      onClose={alCerrar}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="t-modo"
      style={{ "--juego": colorDe(juego.id) } as CSSProperties}
    >
      <div className="hoja-cabeza">
        <div className="partida-titulo">
          <IconoJuego id={juego.id} tam={40} />
          <h2 id="t-modo">{juego.nombre}</h2>
        </div>
        <button className="secundario chico" onClick={() => ref.current?.close()} aria-label={t.cerrar}>
          ✕
        </button>
      </div>
      <p className="suave chico-texto">{t.comoQuieresJugar}</p>
      <div className="modos">
        <button className="modo" onClick={conOtros}>
          <span aria-hidden="true">👥</span>
          <span>
            <strong>{t.modoConOtros}</strong>
            <small>{t.modoConOtrosTexto(juego.jugadores.min, juego.jugadores.max)}</small>
          </span>
        </button>
        {/* Con varios ordenadores posibles: se elige cuántos y se empieza con ese toque. */}
        {solo && (juego.solo?.rivales?.length ?? 0) > 1 && (
          <div className="modo modo-rivales" role="group" aria-labelledby="t-contra-cuantos">
            <span aria-hidden="true">🤖</span>
            <span>
              <strong id="t-contra-cuantos">{t.modoSolo}</strong>
              <small>{t.contraCuantos}</small>
              <span className="chips-rivales">
                {juego.solo!.rivales!.map((n) => (
                  <button key={n} type="button" className="secundario chico" onClick={() => solo(n)}>
                    {t.ordenadores(n)}
                  </button>
                ))}
              </span>
            </span>
          </div>
        )}
        {solo && (juego.solo?.rivales?.length ?? 0) <= 1 && (
          <button className="modo" onClick={() => solo()}>
            <span aria-hidden="true">🤖</span>
            <span>
              <strong>{t.modoSolo}</strong>
              <small>{t.modoSoloTexto(rival)}</small>
            </span>
          </button>
        )}
        {local && (
          <button className="modo" onClick={local}>
            <span aria-hidden="true">📱</span>
            <span>
              <strong>{t.modoLocal}</strong>
              <small>{t.modoLocalTexto}</small>
            </span>
          </button>
        )}
      </div>
    </dialog>
  );
}

function Portada() {
  const { t } = useIdioma();
  return (
    <header className="portada">
      <div className="idioma-portada">
        <SelectorIdioma />
      </div>
      <h1>{t.nombreApp}</h1>
      <p>{t.lema}</p>
    </header>
  );
}
