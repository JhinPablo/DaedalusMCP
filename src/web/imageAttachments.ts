import {
  MAX_CHAT_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_TOTAL_BYTES,
  dataUrlApproxBytes,
  type ChatImage,
} from "../shared/model";

/** Forma mínima de un fichero de clipboard/drop/input (testeable sin DOM real). */
export interface ImageFileLike {
  type?: string;
  name?: string;
  size?: number;
}

export const MAX_IMAGE_SIDE_PX = 1280;
export const IMAGE_JPEG_QUALITY = 0.8;

/** Extrae solo ficheros imagen de una lista tipo clipboardData/drop; ignora texto y otros tipos. */
export function extractImageFiles(
  list: Iterable<ImageFileLike | null | undefined> | null | undefined,
): ImageFileLike[] {
  if (!list) return [];
  const out: ImageFileLike[] = [];
  for (const f of list) {
    if (f && typeof f.type === "string" && f.type.startsWith("image/")) out.push(f);
  }
  return out;
}

/** Extrae imágenes desde items de DataTransfer (kind=file) o desde files. */
export function imageFilesFromTransfer(transfer: {
  items?: Iterable<{ kind?: string; type?: string; getAsFile?: () => unknown }> | null;
  files?: Iterable<ImageFileLike | null | undefined> | null;
}): ImageFileLike[] {
  const fromFiles = extractImageFiles(transfer.files);
  if (fromFiles.length) return fromFiles;
  const out: ImageFileLike[] = [];
  if (transfer.items) {
    for (const item of transfer.items) {
      if (!item || item.kind !== "file") continue;
      if (typeof item.type !== "string" || !item.type.startsWith("image/")) continue;
      const file = item.getAsFile?.();
      if (file && typeof file === "object") out.push(file as ImageFileLike);
    }
  }
  return out;
}

/** Nombre saneado y truncado (<=120 chars) solo para mostrar. */
export function sanitizeImageName(name: string | undefined, fallback = "imagen"): string {
  const cleaned = (name ?? "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function formatImageSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** ¿Cabe `next` respetando máx. de imágenes y topes de tamaño? Devuelve motivo si no. */
export function checkImageLimits(
  current: ChatImage[],
  candidateSizes: number[],
): string | null {
  if (current.length + candidateSizes.length > MAX_CHAT_IMAGES)
    return `Máximo ${MAX_CHAT_IMAGES} imágenes por mensaje; solo se adjuntaron las que cabían.`;
  const currentBytes = current.reduce((n, i) => n + dataUrlApproxBytes(i.dataUrl), 0);
  let running = currentBytes;
  for (const size of candidateSizes) {
    if (size > MAX_IMAGE_BYTES)
      return `Una imagen supera el máximo de ${formatImageSize(MAX_IMAGE_BYTES)} tras la compresión y no se adjuntó.`;
    running += size;
    if (running > MAX_IMAGES_TOTAL_BYTES)
      return `Las imágenes superan el máximo total de ${formatImageSize(MAX_IMAGES_TOTAL_BYTES)} por mensaje; alguna no se adjuntó.`;
  }
  return null;
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer la imagen."));
    reader.readAsDataURL(blob);
  });

const loadBitmap = async (
  file: Blob,
): Promise<{ source: ImageBitmap | HTMLImageElement; width: number; height: number }> => {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo decodificar la imagen."));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Comprime una imagen en cliente: máx. 1280px por el lado mayor, JPEG ~0,8.
 * Mantiene el original si es PNG y más pequeño. Ante fallo de decodificación
 * usa el dataUrl original solo si cumple los topes. Browser-only.
 */
export async function compressImageFile(file: File): Promise<ChatImage> {
  const name = sanitizeImageName(file.name, "imagen pegada");
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `img-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const { source, width, height } = await loadBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_SIDE_PX / Math.max(width, height, 1));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas no disponible.");
    ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", IMAGE_JPEG_QUALITY),
    );
    if (jpeg && jpeg.size <= MAX_IMAGE_BYTES) {
      // PNG original más pequeño (y dentro de topes): se conserva tal cual.
      if (file.type === "image/png" && file.size < jpeg.size && file.size <= MAX_IMAGE_BYTES) {
        return {
          id,
          name,
          mimeType: "image/png",
          dataUrl: await blobToDataUrl(file),
          width,
          height,
        };
      }
      return {
        id,
        name,
        mimeType: "image/jpeg",
        dataUrl: await blobToDataUrl(jpeg),
        width: w,
        height: h,
      };
    }
    throw new Error("La imagen comprimida supera el tamaño máximo.");
  } catch {
    const dataUrl = await blobToDataUrl(file);
    const mime = file.type.startsWith("image/") ? file.type : "image/jpeg";
    if (
      dataUrl.startsWith(`data:${mime};base64,`) &&
      dataUrlApproxBytes(dataUrl) <= MAX_IMAGE_BYTES
    ) {
      return {
        id,
        name,
        mimeType: mime as ChatImage["mimeType"],
        dataUrl,
      };
    }
    throw new Error(
      `No se pudo preparar «${name}»: supera el máximo de ${formatImageSize(MAX_IMAGE_BYTES)} por imagen.`,
    );
  }
}
