/** Serializable across Tauri IPC, Workers and extension packages. */
export interface ErrorMessage {
  code: string;
  params: Record<string, string | number>;
  detail?: string;
}

export function isErrorMessage(value: unknown): value is ErrorMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as ErrorMessage;
  return typeof message.code === "string" && message.code.length < 160
    && !!message.params && typeof message.params === "object" && !Array.isArray(message.params)
    && Object.entries(message.params).every(([key, value]) => !["__proto__", "constructor", "prototype"].includes(key)
      && (typeof value === "string" || typeof value === "number" && Number.isFinite(value)));
}

export function extensionError(error: unknown): ErrorMessage {
  if (isErrorMessage(error)) return { code: error.code, params: { ...error.params } };
  return { code: "errors.extensionReported", params: {}, detail: error instanceof Error ? error.message : String(error) };
}

/** Stable assertions for new vectors; legacy vectors can still match diagnostic text. */
export function errorIdentity(error: unknown): string {
  if (!error) return "";
  return isErrorMessage(error) ? `${error.code} ${error.detail ?? ""}` : String(error);
}
