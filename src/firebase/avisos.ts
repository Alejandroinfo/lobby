/**
 * Avisos al celular (Web Push): «te toca», invitaciones y solicitudes de amistad. Cada aparato que
 * los activa guarda su suscripción en `jugadores/{uid}/avisos/{id}`; las funciones de Vercel
 * (api/turno.js, api/aviso.js) la leen para mandar el aviso. El service worker lo muestra.
 */
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "./config";

/** Clave pública VAPID (la privada vive solo en Vercel: VAPID_PRIVATE_KEY). Igual que en api/_avisos.js. */
const VAPID_PUBLICA = "BORxHxET5grSLZGCuMd2BTxslI8p1ZkInmcBwOTp0IKKMAG8_EPsXeMcDlLMaXS6M1bBtiWDz-fveO9k21feEcM";
const CLAVE_LOCAL = "lobby_avisos_id";

export type EstadoAvisos = "sin-soporte" | "falta-instalar" | "bloqueados" | "apagados" | "activos";

const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const esApp = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function estadoAvisos(): Promise<EstadoAvisos> {
  // En iPhone los avisos solo existen con la app instalada en la pantalla de inicio.
  if (esIOS() && !esApp()) return "falta-instalar";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "sin-soporte";
  if (Notification.permission === "denied") return "bloqueados";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "activos" : "apagados";
}

function aBytes(base64: string): Uint8Array {
  const relleno = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = atob((base64 + relleno).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function idDe(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(hash)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Por qué no se pudieron activar (para decirlo claro en pantalla). */
export type MotivoErrorAvisos = "navegador" | "sin-preparar" | "guardar" | "otro";

export class ErrorAvisos extends Error {
  constructor(
    public motivo: MotivoErrorAvisos,
    public detalle: string,
  ) {
    super(`Avisos (${motivo}): ${detalle}`);
  }
}

const describir = (e: unknown) => {
  const x = e as { name?: string; code?: string; message?: string };
  return `${x?.name ?? ""}${x?.code ? ` [${x.code}]` : ""} ${x?.message ?? String(e)}`.trim().slice(0, 300);
};

const esperar = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);

/** El service worker listo. Si todavía no se registró (pasa en la computadora si se toca muy rápido), se registra aquí. */
async function registroListo(): Promise<ServiceWorkerRegistration> {
  const listo = await esperar(navigator.serviceWorker.ready, 4000);
  if (listo) return listo;
  try {
    await navigator.serviceWorker.register("/sw.js");
  } catch (e) {
    throw new ErrorAvisos("sin-preparar", describir(e));
  }
  const otraVez = await esperar(navigator.serviceWorker.ready, 8000);
  if (!otraVez) throw new ErrorAvisos("sin-preparar", "service worker sin activar");
  return otraVez;
}

const mismaClave = (sub: PushSubscription, clave: Uint8Array) => {
  const k = sub.options?.applicationServerKey;
  if (!k) return true; // el navegador no lo dice: se usa tal cual
  const a = new Uint8Array(k);
  return a.length === clave.length && a.every((x, i) => x === clave[i]);
};

/** La suscripción de este aparato: la que ya hay (si es de esta clave) o una nueva. */
async function suscribir(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const clave = aBytes(VAPID_PUBLICA);
  const previa = await reg.pushManager.getSubscription();
  if (previa && mismaClave(previa, clave)) return previa;
  if (previa) await previa.unsubscribe().catch(() => {}); // de otra clave: no serviría
  const nueva = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave.buffer as ArrayBuffer });
  try {
    return await nueva();
  } catch (e) {
    const nombre = (e as { name?: string })?.name;
    // Quedó una suscripción vieja a medias: se borra y se intenta una vez más.
    if (nombre === "InvalidStateError") {
      await (await reg.pushManager.getSubscription())?.unsubscribe().catch(() => {});
      try {
        return await nueva();
      } catch (e2) {
        throw new ErrorAvisos("otro", describir(e2));
      }
    }
    // «Registration failed - push service error / not available»: el navegador no tiene servicio
    // de avisos (Brave con esa opción apagada, ventanas de incógnito, algunos navegadores).
    if (nombre === "AbortError" || nombre === "NotSupportedError" || /push service/i.test(String((e as Error)?.message))) {
      throw new ErrorAvisos("navegador", describir(e));
    }
    throw new ErrorAvisos("otro", describir(e));
  }
}

/** Pide permiso y registra este aparato. Devuelve el nuevo estado; si falla, lanza ErrorAvisos. */
export async function activarAvisos(uid: string, idioma: string): Promise<EstadoAvisos> {
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return permiso === "denied" ? "bloqueados" : "apagados";
  const reg = await registroListo();
  const sub = await suscribir(reg);
  const datos = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const id = await idDe(datos.endpoint);
  try {
    await setDoc(doc(db, "jugadores", uid, "avisos", id), {
      suscripcion: { endpoint: datos.endpoint, keys: { p256dh: datos.keys.p256dh, auth: datos.keys.auth } },
      idioma: idioma === "en" ? "en" : "es",
      aparato: navigator.userAgent.slice(0, 160),
      creado: serverTimestamp(),
    });
  } catch (e) {
    throw new ErrorAvisos("guardar", describir(e));
  }
  try {
    localStorage.setItem(CLAVE_LOCAL, id);
  } catch {
    /* sin almacenamiento */
  }
  return "activos";
}

export async function desactivarAvisos(uid: string): Promise<EstadoAvisos> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await deleteDoc(doc(db, "jugadores", uid, "avisos", await idDe(sub.endpoint))).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return "apagados";
}

/** Pide al servidor que avise al celular de otra persona (invitación o solicitud recién hecha). */
export function pedirAviso(datos: { tipo: "sala" | "partida" | "solicitud" | "mensaje"; para: string; de?: string; sala?: string; partida?: string }) {
  fetch("/api/aviso", { method: "POST", body: JSON.stringify(datos), keepalive: true }).catch(() => {});
}

/** Avisa al servidor que una partida terminó (para quitarla de «Tus partidas en curso» de todos). */
export function avisarFinDePartida(sala: string, partida: string) {
  const base = partida.replace(/-r(\d+)$/, "");
  const ronda = Number(partida.match(/-r(\d+)$/)?.[1] ?? 1);
  fetch("/api/turno", { method: "POST", body: JSON.stringify({ sala, partida: base, ronda, fin: true }), keepalive: true }).catch(() => {});
}
