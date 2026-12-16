/**
 * Inicio: «Mesas por empezar». Las partidas que se están armando (todavía sin lanzar) en tus salas,
 * donde eres quien la organiza o alguien te invitó: un toque y estás en la mesa, sin buscar sala
 * por sala. Primero las que esperan tu respuesta.
 *
 * Las salas que se miran son las de este aparato (salas recientes) y las de tus partidas en curso.
 * Se escuchan en tiempo real, así se ve cuando alguien acepta. Una por sala, con la misma consulta
 * que usa la sala (no hace falta ningún índice ni cambio en las reglas de Firestore).
 */
import { IconoJuego } from "../datos/iconos";
import { useEffect, useMemo, useState } from "react";
import { collection, limitToLast, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../firebase/config";
import { juegoPorId } from "../datos/catalogo";
import type { Partida } from "../firebase/tipos";
import { irA } from "../navegacion";
import { useIdioma } from "../i18n";
import { useReintento } from "../hooks/useSala";

export interface MesaPorEmpezar {
  sala: string;
  nombreSala: string;
  partida: Partida;
}

/** ¿Es una mesa sin lanzar en la que estoy (la organizo, o me invitaron y no dije que no)? */
export function esMiMesaPorEmpezar(p: Partida, uid: string): boolean {
  if (p.estado !== "invitando" || !juegoPorId(p.juego) || !p.invitados || typeof p.invitados !== "object") return false;
  if (p.anfitrion === uid) return true;
  const yo = p.invitados?.[uid];
  return !!yo && yo.respuesta !== "rechaza";
}

/** Escucha las partidas de esas salas y devuelve mis mesas por empezar (las más nuevas primero). */
export function useMesasPorEmpezar(uid: string, salas: { codigo: string; nombre: string }[]): MesaPorEmpezar[] {
  const [porSala, setPorSala] = useState<Record<string, MesaPorEmpezar[]>>({});
  const clave = salas.map((s) => s.codigo).join(",");
  // Al volver a la pestaña (o recuperar la red) las escuchas se reabren: así se ve quién entró
  // mientras mirabas otra cosa, sin refrescar.
  const intento = useReintento();

  useEffect(() => {
    const quitar = salas.map(({ codigo, nombre }) =>
      onSnapshot(
        query(collection(db, "salas", codigo, "partidas"), orderBy("creada"), limitToLast(10)),
        (snap) => {
          intento.exito();
          const mias = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Partida, "id">) }))
            .filter((p) => esMiMesaPorEmpezar(p, uid))
            .map((partida) => ({ sala: codigo, nombreSala: nombre, partida }));
          setPorSala((antes) => ({ ...antes, [codigo]: mias }));
        },
        // Sala de la que ya no eres miembro, o sin conexión: simplemente no se muestra.
        () => setPorSala((antes) => ({ ...antes, [codigo]: [] })),
      ),
    );
    return () => quitar.forEach((f) => f());
  }, [uid, clave, intento.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => {
    const vigentes = new Set(salas.map((s) => s.codigo));
    return Object.entries(porSala)
      .filter(([codigo]) => vigentes.has(codigo))
      .flatMap(([, l]) => l)
      .sort((a, b) => (b.partida.creada?.toMillis?.() ?? 0) - (a.partida.creada?.toMillis?.() ?? 0));
  }, [porSala, clave]); // eslint-disable-line react-hooks/exhaustive-deps
}

const faltaMiRespuesta = (m: MesaPorEmpezar, uid: string) => m.partida.anfitrion !== uid && m.partida.invitados[uid]?.respuesta === "pendiente";

export function MesasPorEmpezar({ mesas, uid }: { mesas: MesaPorEmpezar[]; uid: string }) {
  const { t } = useIdioma();
  if (!mesas.length) return null;
  const lista = [...mesas].sort((a, b) => Number(faltaMiRespuesta(b, uid)) - Number(faltaMiRespuesta(a, uid)));
  const meEsperan = lista.filter((m) => faltaMiRespuesta(m, uid)).length;
  return (
    <section className="tarjeta en-curso por-empezar" aria-labelledby="t-por-empezar">
      <h2 id="t-por-empezar">
        {t.porEmpezarTitulo} {meEsperan > 0 && <span className="insignia te-toca">{t.porEmpezarTeEsperan(meEsperan)}</span>}
      </h2>
      <ul className="lista-en-curso">
        {lista.map((m) => {
          const p = m.partida;
          const juego = juegoPorId(p.juego)!;
          const jugadores = Object.values(p.invitados).filter((i) => i.rol === "jugador");
          const aceptaron = jugadores.filter((i) => i.respuesta === "acepta").length;
          const organiza = p.invitados[p.anfitrion]?.nombre ?? "";
          const pendiente = faltaMiRespuesta(m, uid);
          const estado =
            p.anfitrion === uid
              ? t.porEmpezarOrganizas(aceptaron, jugadores.length)
              : pendiente
                ? t.porEmpezarTeInvito(organiza)
                : t.porEmpezarEsperandoA(organiza);
          return (
            <li key={`${m.sala}/${p.id}`} className={pendiente ? "mi-turno" : ""}>
              <IconoJuego id={p.juego} tam={36} />
              <div className="en-curso-info">
                <strong>{juego.nombre}</strong> <span className="suave chico-texto">· {m.nombreSala}</span>
                <br />
                <span className={pendiente ? "te-toca-texto" : "suave chico-texto"}>{estado}</span>
              </div>
              <button className={pendiente ? "primario" : "secundario"} onClick={() => irA({ pantalla: "sala", codigo: m.sala })}>
                {pendiente ? t.porEmpezarResponder : t.porEmpezarAbrir}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
