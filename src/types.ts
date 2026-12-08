import type { ErrorMessage } from "./errors";
export interface CatalogEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  url: string;
  cover: string;
  capabilities: string[];
}

export interface Catalog {
  schema: number;
  extensions: CatalogEntry[];
}

export interface GaugeSpec {
  min: number;
  max: number;
}

export interface RegisterDef {
  address: number;
  // 翻译键的后半段，例如 position。改显示名时它不变，译文才不会丢。
  id?: string;
  name: string;
  area: string;
  access: string;
  size: number;
  signed: boolean;
  signBit?: number;
  scale: number;
  unit: string;
  role: string;
  chart: boolean;
  chartDefault: boolean;
  gauge?: GaugeSpec | null;
}

export interface MoveField {
  field: string;
  size: number;
  signed: boolean;
  const: number[];
}

export interface ByteWrite {
  address: number;
  data: number[];
  from: string;
  size: number;
  signed: boolean;
  id: string;
  follow: ByteWrite[];
}

export interface ExtensionInfo {
  apiVersion?: number;
  serial?: { dataBits: number; stopBits: number; parity: string };
  id: string;
  name: string;
  description: string;
  version: string;
  cover: string;
  baudrates: number[];
  defaultBaud: number;
  scan: { from: number; to: number };
  broadcastId: number;
  protocol: { family: string; txHeader: number[]; rxHeader: number[]; endian: string };
  motion: { min: number; max: number; center: number; speed?: number | null; accel?: number | null };
  registers: RegisterDef[];
  rows?: ViewRow[];
  operations: {
    move?: { address: number; fields: MoveField[] } | null;
    torqueOn?: ByteWrite | null;
    torqueOff?: ByteWrite | null;
    setCenter?: ByteWrite | null;
    unlockEprom?: ByteWrite | null;
    lockEprom?: ByteWrite | null;
    setId?: { address: number; size: number } | null;
    setBaud?: { address: number; encode: string; apply: string } | null;
    factoryReset?: ByteWrite | null;
  };
  resources: { name: string; url: string; key?: string }[];
  extraActions: { id: string; label: string; key?: string }[];
  buttons?: { id: string; group: string; label: string; key?: string; input?: string }[];
}

export interface ViewRow {
  id: string;
  name: string;
  address?: number;
  access: string;
  unit: string;
  role?: string;
  chart?: boolean;
  chartDefault?: boolean;
  gauge?: GaugeSpec | null;
}

export interface ParameterRow {
  id: string;
  name: string;
  access: string;
  unit: string;
  value: number | null;
  text?: string | null;
  error: ErrorMessage | null;
}

export interface RegisterValue {
  address: number;
  value: number | null;
  error: ErrorMessage | null;
}

export interface Sample {
  id?: string;
  address: number;
  role: string;
  name: string;
  value: number;
  unit: string;
}

export interface ActionResult {
  message: ErrorMessage;
  switchedBaud: number | null;
}
