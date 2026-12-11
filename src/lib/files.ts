export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (bucket enforces the same limit)

export const ALLOWED_TYPES: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
};

export const ACCEPT_ATTR = Object.entries(ALLOWED_TYPES)
  .flatMap(([mime, exts]) => [mime, ...exts])
  .join(",");

/** Quick client-side check; the server repeats it against the real bytes. */
export function precheckFile(file: { name: string; size: number; type: string }): string | null {
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_FILE_BYTES) return `File is too large (max ${MAX_FILE_BYTES / 1024 / 1024} MB).`;
  const ext = file.name.toLowerCase().slice(file.name.lastIndexOf("."));
  const exts = ALLOWED_TYPES[file.type];
  if (!exts || !exts.includes(ext)) return "Only PDF, PNG, JPEG or WebP invoices and credit notes are accepted.";
  return null;
}

/** Detect the real type from the file's first bytes, ignoring the claimed type. */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) return "image/webp";
  return null;
}

export function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120) || "document";
}
