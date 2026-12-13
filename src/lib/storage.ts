import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { parseProject, serializeProject } from "./tree";
import type { MediaRecord, ProjectFile } from "./types";

interface BranchesDB extends DBSchema {
  projects: {
    key: string;
    value: { id: string; json: string };
  };
  media: {
    key: string;
    value: MediaRecord;
    indexes: { "by-project": string };
  };
}

export interface BranchesStore {
  list(): Promise<ProjectFile[]>;
  load(id: string): Promise<{ project: ProjectFile; media: MediaRecord[] } | null>;
  saveProject(project: ProjectFile): Promise<void>;
  saveMedia(record: MediaRecord): Promise<void>;
  deleteMedia(ids: string[]): Promise<void>;
  deleteProject(id: string): Promise<void>;
  close(): void;
}

export async function openBranchesStore(dbName = "branches"): Promise<BranchesStore> {
  const db = await openDB<BranchesDB>(dbName, 1, {
    upgrade(database) {
      database.createObjectStore("projects", { keyPath: "id" });
      const media = database.createObjectStore("media", { keyPath: "id" });
      media.createIndex("by-project", "projectId");
    },
  });
  return createStore(db);
}

let singleton: Promise<BranchesStore> | null = null;

export function getStore(): Promise<BranchesStore> {
  if (!singleton) {
    singleton = openBranchesStore().catch((error) => {
      singleton = null;
      throw error;
    });
  }
  return singleton;
}

function createStore(db: IDBPDatabase<BranchesDB>): BranchesStore {
  return {
    async list() {
      const rows = await db.getAll("projects");
      return rows.map((row) => parseProject(row.json));
    },
    async load(id) {
      const row = await db.get("projects", id);
      if (!row) return null;
      const project = parseProject(row.json);
      const media = await db.getAllFromIndex("media", "by-project", id);
      return { project, media };
    },
    async saveProject(project) {
      try {
        await db.put("projects", { id: project.id, json: serializeProject(project) });
      } catch (error) {
        throw wrapStoreError(error);
      }
    },
    async saveMedia(record) {
      try {
        await db.put("media", record);
      } catch (error) {
        throw wrapStoreError(error);
      }
    },
    async deleteMedia(ids) {
      if (ids.length === 0) return;
      const tx = db.transaction("media", "readwrite");
      await Promise.all(ids.map((id) => tx.store.delete(id)));
      await tx.done;
    },
    async deleteProject(id) {
      const tx = db.transaction("media", "readwrite");
      const keys: string[] = [];
      let cursor = await tx.store.index("by-project").openKeyCursor(id);
      while (cursor) {
        keys.push(String(cursor.primaryKey));
        cursor = await cursor.continue();
      }
      await Promise.all(keys.map((key) => tx.store.delete(key)));
      await tx.done;
      await db.delete("projects", id);
    },
    close() {
      db.close();
    },
  };
}

function wrapStoreError(error: unknown): Error {
  if (error && typeof error === "object" && "name" in error && (error as { name: string }).name === "QuotaExceededError") {
    return new Error("This phone is out of space for Branches. Remove a file or a large video and try again.");
  }
  return error instanceof Error ? error : new Error("Could not save on this phone.");
}
