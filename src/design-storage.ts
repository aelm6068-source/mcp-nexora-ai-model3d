import type { SceneStateData } from "./engine/schemas";
import type { QualityLevel } from "./engine/limits";

export interface StoredProjectMetadata {
  id: string;
  name: string;
  level: QualityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface StoredDesign {
  id: string;
  schemaVersion: 1;
  project: StoredProjectMetadata;
  scene: SceneStateData;
  hiddenIds: string[];
  savedAt: string;
}

export interface StoredTextureAnalysis {
  name: string;
  width: number;
  height: number;
  optimizedWidth: number;
  optimizedHeight: number;
  resized: boolean;
}

export interface StoredMeshAnalysis {
  name: string;
  originalTriangles: number;
  triangles: number;
}

export interface StoredAssetAnalysis {
  originalTriangles: number;
  triangles: number;
  originalMeshes: number;
  meshes: number;
  originalBytes: number;
  optimizedBytes: number;
  imageCount: number;
  missingMaterialCount: number;
  meshDetails: StoredMeshAnalysis[];
  textures: StoredTextureAnalysis[];
  optimizationNotes: string[];
}

export interface StoredGlbAsset {
  projectId: string;
  assetId: string;
  fileName: string;
  sourceKind: "local" | "url";
  sourceLabel: string;
  original: Blob;
  optimized: Blob;
  analysis: StoredAssetAnalysis;
  savedAt: string;
}

export interface StoredReferenceImage {
  projectId: string;
  fileName: string;
  width: number;
  height: number;
  blob: Blob;
  savedAt: string;
}

const DATABASE_NAME = "nexora-designs";
const DATABASE_VERSION = 3;
const PROJECT_STORE = "projects";
const ASSET_STORE = "assets";
const REFERENCE_STORE = "references";

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!("indexedDB" in globalThis)) return Promise.reject(new Error("IndexedDB is not available in this browser."));
  if (databasePromise) return databasePromise;

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_STORE)) {
        database.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(ASSET_STORE)) {
        const assets = database.createObjectStore(ASSET_STORE, { keyPath: ["projectId", "assetId"] });
        assets.createIndex("projectId", "projectId", { unique: false });
      }
      if (!database.objectStoreNames.contains(REFERENCE_STORE)) {
        database.createObjectStore(REFERENCE_STORE, { keyPath: "projectId" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open the local design database."));
    request.onblocked = () => reject(new Error("The local design database is blocked by another open tab."));
  });
  databasePromise = opening.catch((error: unknown) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

function transactionCompletion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("The local design transaction was aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("The local design transaction failed."));
  });
}

export async function readStoredDesign(projectId: string): Promise<StoredDesign | null> {
  const database = await openDatabase();
  const transaction = database.transaction(PROJECT_STORE, "readonly");
  const completion = transactionCompletion(transaction);
  const request = transaction.objectStore(PROJECT_STORE).get(projectId) as IDBRequest<StoredDesign | undefined>;
  const result = await new Promise<StoredDesign | null>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the local design."));
  });
  await completion;
  return result;
}

export async function writeStoredDesign(design: StoredDesign): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(PROJECT_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(PROJECT_STORE).put(design);
  await completion;
}

export async function readStoredAssets(projectId: string): Promise<StoredGlbAsset[]> {
  const database = await openDatabase();
  const transaction = database.transaction(ASSET_STORE, "readonly");
  const completion = transactionCompletion(transaction);
  const request = transaction.objectStore(ASSET_STORE).index("projectId").getAll(projectId) as IDBRequest<StoredGlbAsset[]>;
  const result = await new Promise<StoredGlbAsset[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? []);
    request.onerror = () => reject(request.error ?? new Error("Could not read local GLB assets."));
  });
  await completion;
  return result;
}

export async function writeStoredAsset(asset: StoredGlbAsset): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(ASSET_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(ASSET_STORE).put(asset);
  await completion;
}

export async function deleteStoredAsset(projectId: string, assetId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(ASSET_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(ASSET_STORE).delete([projectId, assetId]);
  await completion;
}

export async function deleteStoredAssets(projectId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(ASSET_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  const index = transaction.objectStore(ASSET_STORE).index("projectId");
  const request = index.openKeyCursor(IDBKeyRange.only(projectId));
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    transaction.objectStore(ASSET_STORE).delete(cursor.primaryKey);
    cursor.continue();
  };
  await completion;
}

export async function readStoredReference(projectId: string): Promise<StoredReferenceImage | null> {
  const database = await openDatabase();
  const transaction = database.transaction(REFERENCE_STORE, "readonly");
  const completion = transactionCompletion(transaction);
  const request = transaction.objectStore(REFERENCE_STORE).get(projectId) as IDBRequest<StoredReferenceImage | undefined>;
  const result = await new Promise<StoredReferenceImage | null>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the project reference image."));
  });
  await completion;
  return result;
}

export async function writeStoredReference(reference: StoredReferenceImage): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(REFERENCE_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(REFERENCE_STORE).put(reference);
  await completion;
}

export async function deleteStoredReference(projectId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(REFERENCE_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(REFERENCE_STORE).delete(projectId);
  await completion;
}

export async function deleteStoredDesign(projectId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(PROJECT_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(PROJECT_STORE).delete(projectId);
  await completion;
}
