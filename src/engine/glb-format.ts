export interface GlbDocument {
  json: Record<string, unknown>;
  version: number;
  byteLength: number;
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK_TYPE = 0x4e4f534a;
const GLB_HEADER_BYTES = 12;
const GLB_CHUNK_HEADER_BYTES = 8;

interface Utf8DecoderConstructor {
  new (): { decode(input: Uint8Array): string };
}

export function readGlbDocument(bytes: ArrayBuffer): GlbDocument {
  if (bytes.byteLength < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES) {
    throw new TypeError("GLB file is truncated: the header or JSON chunk is missing.");
  }
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== GLB_MAGIC) {
    throw new TypeError("File is not a binary glTF (GLB): expected the glTF magic header.");
  }
  const version = view.getUint32(4, true);
  if (version !== 2) throw new TypeError(`Unsupported GLB version ${version}; only version 2 is supported.`);
  const declaredLength = view.getUint32(8, true);
  if (declaredLength !== bytes.byteLength) {
    throw new TypeError(`GLB length mismatch: header declares ${declaredLength} bytes, received ${bytes.byteLength} bytes.`);
  }
  const jsonLength = view.getUint32(GLB_HEADER_BYTES, true);
  const jsonType = view.getUint32(GLB_HEADER_BYTES + 4, true);
  if (jsonType !== JSON_CHUNK_TYPE) throw new TypeError("Invalid GLB: the first chunk must contain JSON.");
  const jsonStart = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES;
  const jsonEnd = jsonStart + jsonLength;
  if (jsonLength < 2 || jsonEnd > bytes.byteLength) throw new TypeError("GLB JSON chunk is truncated or has an invalid length.");
  let parsed: unknown;
  try {
    const Decoder = (globalThis as typeof globalThis & { TextDecoder?: Utf8DecoderConstructor }).TextDecoder;
    if (!Decoder) throw new TypeError("UTF-8 decoding is unavailable in this runtime.");
    const text = new Decoder().decode(new Uint8Array(bytes, jsonStart, jsonLength)).replace(/[\u0000\u0020]+$/g, "");
    parsed = JSON.parse(text);
  } catch {
    throw new TypeError("GLB JSON chunk could not be decoded.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError("GLB JSON chunk must contain a glTF object.");
  return { json: parsed as Record<string, unknown>, version, byteLength: bytes.byteLength };
}

export function glbUsesExtension(document: GlbDocument, extension: string): boolean {
  const used = document.json["extensionsUsed"];
  const required = document.json["extensionsRequired"];
  return (Array.isArray(used) && used.includes(extension)) || (Array.isArray(required) && required.includes(extension));
}
