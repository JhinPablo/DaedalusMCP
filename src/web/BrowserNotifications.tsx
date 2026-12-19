import { useEffect, useRef, useState } from "react";
import type { Workspace } from "../shared/model";
import { readLocal, writeLocal } from "./persistence";
import { workspaceNotices } from "./notifications";
import {
  notificationTone,
  registerPwa,
  subscribePush,
  unsubscribePush,
  testPush,
} from "./pwa";
import { PwaInstall } from "./PwaInstall";
type PushState = "idle" | "connecting" | "connected" | "failed";
export function BrowserNotifications({
  state,
  openSession,
}: {
  state: Workspace | null;
  openSession: (id: string) => void;
}) {
  const supported = typeof Notification !== "undefined" && window.isSecureContext;
  const pushSupported = typeof window !== "undefined" && "PushManager" in window;
  const [enabled, setEnabled] = useState(() =>
    readLocal("notifications-enabled", false),
  );
  const [permission, setPermission] = useState(
    supported ? Notification.permission : "denied",
  );
  const [sound, setSound] = useState(() => readLocal("notifications-sound", true));
  const [push, setPush] = useState(false),
    [pushState, setPushState] = useState<PushState>(() =>
      pushSupported ? "idle" : "failed",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const seen = useRef(new Set<string>(readLocal<string[]>("notification-seen", []))),
    initialized = useRef(false),
    navigate = useRef(openSession);
  navigate.current = openSession;
  useEffect(() => {
    if (!enabled || permission !== "granted") return;
    if (!pushSupported) {
      setPush(false);
      setPushState("failed");
      return;
    }
    let disposed = false;
    setPushState("connecting");
    void subscribePush(sound)
      .then(() => {
        if (disposed) return;
        setPush(true);
        setPushState("connected");
        setError("");
      })
      .catch(() => {
        if (disposed) return;
        setPush(false);
        setPushState("failed");
        setError(
          "Push sin conexión. Los avisos locales seguirán activos en este dispositivo.",
        );
      });
    return () => {
      disposed = true;
    };
  }, [enabled, permission, sound, pushSupported]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (
        event.data?.type === "daedalus-open-session" &&
        typeof event.data.sessionId === "string"
      )
        navigate.current(event.data.sessionId);
      if (
        event.data?.type === "daedalus-notice" &&
        typeof event.data.id === "string"
      ) {
        const fresh = !seen.current.has(event.data.id);
        if (fresh) {
          seen.current.add(event.data.id);
          writeLocal("notification-seen", [...seen.current].slice(-500));
        }
        if (
          fresh &&
          enabled &&
          sound &&
          document.visibilityState === "visible"
        )
          void notificationTone().catch(() => {});
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => navigator.serviceWorker.removeEventListener("message", handler);
  }, [enabled, sound]);
  useEffect(() => {
    if (!state) return;
    const notices = workspaceNotices(state);
    if (!initialized.current) {
      for (const n of notices)
        if (!n.id.startsWith("permission:")) seen.current.add(n.id);
      initialized.current = true;
    }
    if (!enabled || !supported || permission !== "granted") {
      for (const n of notices)
        if (!n.id.startsWith("permission:")) seen.current.add(n.id);
      return;
    }
    if (pushSupported && pushState !== "failed") return;
    let disposed = false;
    void (async () => {
      let registration: ServiceWorkerRegistration | undefined;
      try {
        registration = await new Promise<ServiceWorkerRegistration | undefined>(
          (resolve, reject) => {
            const timeout = setTimeout(() => resolve(undefined), 4000);
            registerPwa().then(
              (value) => {
                clearTimeout(timeout);
                resolve(value);
              },
              (reason) => {
                clearTimeout(timeout);
                reject(reason);
              },
            );
          },
        );
      } catch {
        /* Desktop notification fallback. */
      }
      for (const n of notices) {
        if (disposed || seen.current.has(n.id)) continue;
        seen.current.add(n.id);
        const options = {
          body: n.body,
          tag: n.id,
          icon: "/icons/icon-192.png",
          badge: "/icons/badge.png",
          silent: !sound || document.visibilityState === "visible",
          data: { sessionId: n.sessionId },
        };
        try {
          if (registration) await registration.showNotification(n.title, options);
          else {
            const notice = new Notification(n.title, options);
            notice.onclick = () => {
              window.focus();
              if (n.sessionId) navigate.current(n.sessionId);
              notice.close();
            };
          }
          if (sound && document.visibilityState === "visible")
            void notificationTone().catch(() => {});
        } catch {
          setError("El navegador no pudo mostrar el aviso. Revisa sus permisos.");
        }
      }
      writeLocal("notification-seen", [...seen.current].slice(-500));
    })();
    return () => {
      disposed = true;
    };
  }, [
    state,
    enabled,
    permission,
    supported,
    pushSupported,
    pushState,
    sound,
  ]);
  useEffect(() => {
    if (!supported || typeof Notification === "undefined") return;
    const sync = () => {
      const next = Notification.permission;
      setPermission(next);
      if (next !== "granted") {
        setPush(false);
        setPushState(pushSupported ? "idle" : "failed");
        setEnabled(false);
        writeLocal("notifications-enabled", false);
      }
    };
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [supported, pushSupported]);
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (enabled && permission === "granted") {
        setEnabled(false);
        setPush(false);
        setPushState(pushSupported ? "idle" : "failed");
        writeLocal("notifications-enabled", false);
        if (pushSupported) {
          try {
            await unsubscribePush();
          } catch {
            setError(
              "Avisos locales pausados, pero no se pudo eliminar la suscripción push. Reintenta al recuperar la conexión.",
            );
          }
        }
        return;
      }
      if (sound) void notificationTone().catch(() => {});
      if (typeof Notification === "undefined") return;
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === "granted") {
        setEnabled(true);
        writeLocal("notifications-enabled", true);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No se pudo cambiar la configuración de avisos.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="browser-notifications">
      <button
        type="button"
        disabled={busy || !supported || permission === "denied"}
        onClick={() => void toggle()}
        aria-pressed={enabled && permission === "granted"}
      >
        {enabled && permission === "granted"
          ? "Pausar avisos"
          : "Activar notificaciones"}
      </button>
      <small>
        {!supported
          ? "En iPhone, añade Daedalus a la pantalla de inicio para activar push."
          : permission === "denied"
            ? "Notificaciones bloqueadas: habilítalas en los ajustes del sitio."
            : push
              ? "Push conectado: avisos de permisos, resultados y previews incluso con el panel cerrado."
              : enabled && pushState === "failed"
                ? "Avisos locales activos en este dispositivo. Push no disponible: con el panel cerrado no llegarán avisos."
                : "Activa los avisos en este dispositivo. En iPhone instala la app en la pantalla de inicio."}
      </small>
      <label>
        <input
          type="checkbox"
          checked={sound}
          onChange={(e) => {
            setSound(e.target.checked);
            writeLocal("notifications-sound", e.target.checked);
            if (e.target.checked) void notificationTone().catch(() => {});
          }}
        />{" "}
        Sonido de notificaciones
      </label>
      <small>
        Con la app abierta se usa un tono. En segundo plano el sonido depende del
        sistema, sus permisos y el modo silencio.
      </small>
      {push && (
        <button
          type="button"
          onClick={() =>
            void testPush().catch(() =>
              setError("No se pudo enviar el aviso de prueba."),
            )
          }
        >
          Probar notificación push
        </button>
      )}
      <PwaInstall />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
