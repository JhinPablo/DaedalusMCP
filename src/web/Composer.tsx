import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { Button } from "./Button";
import {
  AddIcon,
  ArrowUpIcon,
  ChevronIcon,
  FolderIcon,
  HandIcon,
  MicIcon,
} from "./icons";
import {
  dataUrlApproxBytes,
  type ChatImage,
  type EngineSelection,
  type ModelOption,
} from "../shared/model";
import {
  checkImageLimits,
  compressImageFile,
  formatImageSize,
  imageFilesFromTransfer,
  sanitizeImageName,
} from "./imageAttachments";

export function filterOpencodeGoModels(
  models: ModelOption[] | undefined,
): ModelOption[] {
  return (models ?? []).filter((m) => m.providerID === "opencode-go");
}

export function supportsDictation(
  win: { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | undefined | null,
): boolean {
  return !!win && !!(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export function modelLabel(
  selection: EngineSelection | { model?: string } | undefined | null,
  models: ModelOption[] | undefined,
): string {
  const found = (models ?? []).find((m) => m.id === selection?.model);
  return found?.name ?? selection?.model ?? "Modelo";
}

export interface ComposerProps {
  message: string;
  onChange: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
  busy: boolean;
  hasActive?: boolean;
  /** Run activo cuyo conector ya no está vivo; se muestra estado honesto. */
  orphanReason?: string;
  onReviewActive?: () => void;
  canSubmitProject: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  projects: { id: string; name: string }[];
  targetProject: string;
  onSelectProject: (id: string) => void;
  showTray: boolean;
  connectLabel?: string;
  onOpenConnections: () => void;
  models?: ModelOption[];
  selection?: EngineSelection;
  act: (path: string, body?: unknown) => Promise<unknown>;
  onNewChat: () => void;
  onGoWaiting: () => void;
  onOpenVisual: () => void;
  images?: ChatImage[];
  onImagesChange?: (images: ChatImage[]) => void;
  /** Enfoca el selector de proyecto de la sidenav (bandeja sin sesión). */
  onFocusProjectSelector?: () => void;
}

type OpenMenu = "add" | "approval" | "model" | null;

function readStoredModel(): { model: string; variant: string } | null {
  try {
    const raw = localStorage.getItem("daedalus:model-picker");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { model?: unknown; variant?: unknown };
    if (typeof parsed.model !== "string" || !parsed.model) return null;
    return {
      model: parsed.model,
      variant: typeof parsed.variant === "string" ? parsed.variant : "",
    };
  } catch {
    return null;
  }
}

export function Composer(props: ComposerProps) {
  const {
    message,
    onChange,
    onSubmit,
    busy,
    hasActive,
    orphanReason,
    onReviewActive,
    canSubmitProject,
    inputRef,
    projects,
    targetProject,
    showTray,
    connectLabel,
    onOpenConnections,
    models,
    selection,
    act,
    onNewChat,
    onGoWaiting,
    onOpenVisual,
    images = [],
    onImagesChange,
    onFocusProjectSelector,
  } = props;

  const formRef = useRef<HTMLFormElement | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const approvalRef = useRef<HTMLButtonElement | null>(null);
  const modelRef = useRef<HTMLButtonElement | null>(null);
  const messageRef = useRef(message);
  messageRef.current = message;

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [announce, setAnnounce] = useState("");
  const [interim, setInterim] = useState("");
  const [isComposing, setIsComposing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [imageWarning, setImageWarning] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const recordingRef = useRef(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  const dictationSupported = useMemo(
    () =>
      supportsDictation(
        typeof window === "undefined"
          ? undefined
          : (window as unknown as {
              SpeechRecognition?: unknown;
              webkitSpeechRecognition?: unknown;
            }),
      ),
    [],
  );

  const goModels = useMemo(() => filterOpencodeGoModels(models), [models]);
  const [stored, setStored] = useState(readStoredModel);
  const effectiveModel =
    goModels.find((m) => m.id === selection?.model) ??
    goModels.find((m) => m.id === stored?.model) ??
    goModels[0];
  const effectiveVariant =
    (selection && effectiveModel && selection.model === effectiveModel.id
      ? selection.variant
      : stored && effectiveModel && stored.model === effectiveModel.id
        ? stored.variant
        : undefined) ?? "";
  const displayName =
    (selection
      ? goModels.find((m) => m.id === selection.model)?.name
      : undefined) ??
    (stored ? goModels.find((m) => m.id === stored.model)?.name : undefined) ??
    effectiveModel?.name ??
    "Modelo";

  // Autogrow textarea, max 200px (luego scroll interno).
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const sh = ta.scrollHeight;
    ta.style.height = `${Math.min(sh, 200)}px`;
    ta.style.overflowY = sh > 200 ? "auto" : "";
  }, [message, inputRef]);

  const addImageFiles = useCallback(
    async (files: File[]) => {
      if (!files.length || !onImagesChange) return;
      setImageWarning("");
      const compressed: ChatImage[] = [];
      const errors: string[] = [];
      for (const file of files) {
        try {
          compressed.push(await compressImageFile(file));
        } catch (e) {
          errors.push(e instanceof Error ? e.message : "No se pudo adjuntar una imagen.");
        }
      }
      const current = imagesRef.current;
      if (compressed.length) {
        const sizes = compressed.map((c) => dataUrlApproxBytes(c.dataUrl));
        const limitMsg = checkImageLimits(current, sizes);
        // Acepta solo las que caben respetando count y topes de tamaño.
        const accepted: ChatImage[] = [];
        let running = current.reduce(
          (n, i) => n + dataUrlApproxBytes(i.dataUrl),
          0,
        );
        for (const [idx, img] of compressed.entries()) {
          if (current.length + accepted.length >= 4) break;
          const size = sizes[idx];
          if (size > 350 * 1024 || running + size > 900 * 1024) continue;
          accepted.push(img);
          running += size;
        }
        if (accepted.length) onImagesChange([...current, ...accepted]);
        const warning = [limitMsg, ...errors].filter(Boolean).join(" ");
        if (warning) setImageWarning(warning);
      } else if (errors.length) {
        setImageWarning(errors.join(" "));
      }
    },
    [onImagesChange],
  );

  const handlePaste = (e: React.ClipboardEvent) => {
    const files = imageFilesFromTransfer(e.clipboardData) as File[];
    if (!files.length) return; // texto pegado normal: no interceptar
    e.preventDefault();
    void addImageFiles(files);
  };

  const stopDictation = useCallback((discard = false) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        if (discard && typeof rec.abort === "function") rec.abort();
        else if (typeof rec.stop === "function") rec.stop();
      } catch {
        /* noop */
      }
    }
    recordingRef.current = false;
    setRecording(false);
    setInterim("");
  }, []);

  const startDictation = useCallback(() => {
    if (typeof window === "undefined") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rec: any;
    try {
      rec = new Ctor();
    } catch {
      return;
    }
    rec.lang = "es-ES";
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (event: {
      resultIndex?: number;
      results: ArrayLike<{ isFinal?: boolean; [index: number]: { transcript?: string } }>;
    }) => {
      let interimText = "";
      let finalText = "";
      const start = typeof event.resultIndex === "number" ? event.resultIndex : 0;
      for (let i = start; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      if (finalText) {
        const next = messageRef.current + finalText;
        messageRef.current = next;
        onChange(next);
      }
      setInterim(interimText);
    };
    rec.onerror = () => {
      recognitionRef.current = null;
      recordingRef.current = false;
      setRecording(false);
      setInterim("");
    };
    rec.onend = () => {
      if (recognitionRef.current === rec) recognitionRef.current = null;
      recordingRef.current = false;
      setRecording(false);
      setInterim("");
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      return;
    }
    recordingRef.current = true;
    setRecording(true);
  }, [onChange]);

  // Stop dictation on unmount.
  useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          if (typeof rec.abort === "function") rec.abort();
          else if (typeof rec.stop === "function") rec.stop();
        } catch {
          /* noop */
        }
      }
    };
  }, []);

  // Esc while recording stops and discards interim.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopDictation(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [recording, stopDictation]);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) =>
    setOpenMenu((cur) => (cur === menu ? null : menu));

  const triggerRefFor = (menu: Exclude<OpenMenu, null>) =>
    menu === "add" ? addRef : menu === "approval" ? approvalRef : modelRef;

  // Esc closes popover and refocuses its trigger.
  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || recordingRef.current) return;
      const menu = openMenu;
      setOpenMenu(null);
      triggerRefFor(menu).current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openMenu]);

  // Click outside the form closes popovers.
  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: globalThis.MouseEvent) => {
      const form = formRef.current;
      if (form && e.target instanceof Node && !form.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [openMenu]);

  const handleSubmit = (e: FormEvent) => {
    stopDictation();
    onSubmit(e);
  };

  const handleBoxClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button,select,a,input")) return;
    inputRef.current?.focus();
  };

  const chooseModel = (model: ModelOption, variant: string) => {
    void Promise.resolve(
      act("/engines/opencode", { model: model.id, variant: variant || undefined }),
    ).catch(() => {});
    try {
      localStorage.setItem(
        "daedalus:model-picker",
        JSON.stringify({ model: model.id, variant }),
      );
      setStored({ model: model.id, variant });
    } catch {
      /* noop */
    }
    setAnnounce(`Modelo: ${model.name}`);
    setOpenMenu(null);
    modelRef.current?.focus();
  };

  const defaultVariant = (model: ModelOption) =>
    model.variants.includes("high") ? "high" : (model.variants[0] ?? "");

  const selectedProjectName =
    projects.find((p) => p.id === targetProject)?.name ?? "";

  return (
    <form ref={formRef} className="composer composer-compact" onSubmit={handleSubmit}>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
      <div
        className={"composer-box" + (dragOver ? " drag-over" : "")}
        onClick={handleBoxClick}
        onPaste={handlePaste}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const files = imageFilesFromTransfer(e.dataTransfer) as File[];
          if (files.length) void addImageFiles(files);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void addImageFiles(files);
          }}
        />
        <textarea
          id="planner-message"
          ref={inputRef}
          value={message}
          onChange={(e) => {
            messageRef.current = e.target.value;
            onChange(e.target.value);
          }}
          placeholder="Escribe aquí qué necesitas…"
          aria-label="Tu petición"
          rows={1}
          onCompositionStart={() => setIsComposing(true)}
          onCompositionEnd={() => setIsComposing(false)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !isComposing &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {interim && (
          <p className="composer-dictation composer-interim" aria-hidden="true">
            Escuchando… {interim}
          </p>
        )}
        {images.length > 0 && (
          <ul className="composer-attachments" aria-label="Imágenes adjuntas">
            {images.map((img) => (
              <li key={img.id} className="composer-attachment">
                <img src={img.dataUrl} alt={img.name} />
                <span className="composer-attachment-meta">
                  <span className="ellipsis" title={img.name}>
                    {sanitizeImageName(img.name)}
                  </span>
                  <span>{formatImageSize(dataUrlApproxBytes(img.dataUrl))}</span>
                </span>
                <button
                  type="button"
                  className="composer-attachment-remove"
                  aria-label={`Quitar imagen ${img.name}`}
                  onClick={() =>
                    onImagesChange?.(images.filter((i) => i.id !== img.id))
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {imageWarning && (
          <p className="composer-image-warning" role="alert">
            {imageWarning}
          </p>
        )}
        <div className="composer-row">
          <span className="composer-controls">
            <span>
              <button
                ref={addRef}
                type="button"
                className="icon-button"
                aria-label="Añadir"
                aria-haspopup="menu"
                aria-expanded={openMenu === "add"}
                onClick={() => toggleMenu("add")}
              >
                <AddIcon size={16} />
              </button>
              {openMenu === "add" && (
                <div className="composer-menu" role="menu" aria-label="Añadir" data-anchor="add">
                  <button
                    type="button"
                    className="composer-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      fileInputRef.current?.click();
                    }}
                  >
                    Adjuntar imagen
                  </button>
                  <button
                    type="button"
                    className="composer-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onNewChat();
                    }}
                  >
                    Crear chat nuevo
                  </button>
                  <button
                    type="button"
                    className="composer-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onGoWaiting();
                    }}
                  >
                    Ir a Te esperan
                  </button>
                  <button
                    type="button"
                    className="composer-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenVisual();
                    }}
                  >
                    Abrir Visual
                  </button>
                  <button
                    type="button"
                    className="composer-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenConnections();
                    }}
                  >
                    Conexiones
                  </button>
                </div>
              )}
            </span>
            <span>
              <button
                ref={approvalRef}
                type="button"
                className="composer-approval"
                aria-haspopup="dialog"
                aria-expanded={openMenu === "approval"}
                onClick={() => toggleMenu("approval")}
              >
                <HandIcon size={14} />
                <span className="composer-approval-label">Requiere tu aprobación</span>
              </button>
              {openMenu === "approval" && (
                <div
                  className="composer-menu"
                  role="dialog"
                  aria-label="Requiere tu aprobación"
                  data-anchor="approval"
                >
                  <p>
                    Los planes y los permisos sensibles siempre se aprueban en el
                    panel; sin modos automáticos.
                  </p>
                </div>
              )}
            </span>
          </span>
          <span className="composer-row-right">
            {goModels.length > 0 && (
              <span>
                <button
                  ref={modelRef}
                  type="button"
                  className="composer-model-picker"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "model"}
                  aria-label={`Modelo: ${displayName}`}
                  onClick={() => toggleMenu("model")}
                >
                  {displayName}
                  <ChevronIcon size={14} />
                </button>
                {openMenu === "model" && (
                  <div className="composer-menu" role="listbox" aria-label="Modelo" data-anchor="model">
                    {goModels.map((m) => {
                      const isCurrent = effectiveModel?.id === m.id;
                      return (
                        <div key={m.id}>
                          <button
                            type="button"
                            className="composer-menu-item"
                            role="option"
                            aria-selected={isCurrent}
                            onClick={() => chooseModel(m, defaultVariant(m))}
                          >
                            {m.name}
                          </button>
                          {isCurrent && m.variants.length > 0 && (
                            <div role="radiogroup" aria-label={`Modalidad de ${m.name}`}>
                              {m.variants.map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  className="composer-menu-item composer-variant"
                                  role="radio"
                                  aria-checked={effectiveVariant === v}
                                  onClick={() => chooseModel(m, v)}
                                >
                                  {v}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </span>
            )}
            {dictationSupported && (
              <button
                type="button"
                className="icon-button"
                aria-label="Dictar por voz"
                aria-pressed={recording}
                onClick={() => {
                  if (recording) stopDictation();
                  else startDictation();
                }}
              >
                <MicIcon size={16} />
              </button>
            )}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={<ArrowUpIcon size={14} />}
              aria-label="Enviar petición"
              disabled={
                busy || (!message.trim() && images.length === 0) || !canSubmitProject
              }
            />
          </span>
        </div>
      </div>
      {orphanReason ? (
        <div className="composer-hint composer-hint-orphan subtle" role="status">
          <span>
            Sin conexión con tu equipo · ejecución huérfana. Si envías un mensaje,
            Daedalus la cerrará y empezará un ciclo nuevo.
          </span>
          {onReviewActive && (
            <button type="button" className="text-button" onClick={onReviewActive}>
              Revisar
            </button>
          )}
          <button type="button" className="text-button" onClick={onNewChat}>
            Abrir chat nuevo
          </button>
        </div>
      ) : hasActive ? (
        <div className="composer-hint subtle" role="status">
          <span>
            Hay trabajo en curso en este chat: tu mensaje quedará en el historial y
            se aplicará en el siguiente ciclo.
          </span>
          <button type="button" className="text-button" onClick={onNewChat}>
            Abrir chat nuevo
          </button>
        </div>
      ) : null}
      {showTray && (
        <div className="composer-tray">
          <button
            type="button"
            className="composer-tray-project"
            title={
              selectedProjectName || "Conecta un proyecto para comenzar"
            }
            aria-label={
              selectedProjectName
                ? `Proyecto de la conversación: ${selectedProjectName}. Cambiar proyecto`
                : "Conecta un proyecto para comenzar"
            }
            disabled={projects.length === 0}
            onClick={() => onFocusProjectSelector?.()}
          >
            <FolderIcon size={14} />
            <span className="ellipsis">
              {selectedProjectName || "Conecta un proyecto para comenzar"}
            </span>
          </button>
          <button type="button" className="text-button" onClick={onOpenConnections}>
            Conectar apps
            {connectLabel ? <span>{connectLabel}</span> : null}
          </button>
        </div>
      )}
    </form>
  );
}
