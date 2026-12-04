export type Glossary = {
  strings: Record<string, string>;
  models?: Record<string, string | { description: string }>;
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const validKey = (key: string) => key.length > 0 && !key.split(".").some(part =>
  !part || ["__proto__", "prototype", "constructor"].includes(part));

export function isGlossary(value: unknown): value is Glossary {
  if (!record(value) || !record(value.strings)) return false;
  if (!Object.entries(value.strings).every(([key, text]) => validKey(key) && typeof text === "string" && !!text.trim())) return false;
  if (value.models !== undefined && (!record(value.models) || !Object.entries(value.models).every(([key, model]) =>
    validKey(key) && (typeof model === "string" ? !!model.trim() : record(model) && typeof model.description === "string" && !!model.description.trim())))) return false;
  return true;
}

// Keep SDK keys flat and literal: register IDs and model IDs may contain dots.
export function sdkBundle(glossary: Glossary): Record<string, string> {
  const flat = { ...glossary.strings };
  for (const [id, model] of Object.entries(glossary.models ?? {})) {
    flat[`model.${id}`] = typeof model === "string" ? model : model.description;
  }
  return flat;
}
