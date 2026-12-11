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

const DATABASE_NAME = "nexora-designs";
const DATABASE_VERSION = 1;
const PROJECT_STORE = "projects";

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

export async function deleteStoredDesign(projectId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(PROJECT_STORE, "readwrite");
  const completion = transactionCompletion(transaction);
  transaction.objectStore(PROJECT_STORE).delete(projectId);
  await completion;
}
