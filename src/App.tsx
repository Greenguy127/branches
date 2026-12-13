import { useEffect, useState } from "react";
import { EditorScreen } from "./components/EditorScreen";
import { LibraryScreen } from "./components/LibraryScreen";
import { getStore } from "./lib/storage";
import { createProject, renameProject } from "./lib/tree";
import type { ProjectFile } from "./lib/types";

export function App() {
  const [projects, setProjects] = useState<ProjectFile[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  async function refresh() {
    const store = await getStore();
    const list = await store.list();
    list.sort((a, b) => b.updatedAt - a.updatedAt);
    setProjects(list);
  }

  useEffect(() => {
    void refresh().catch((error: unknown) => {
      setBanner(error instanceof Error ? error.message : "Could not read saved files.");
    });
  }, []);

  async function onCreate(name: string) {
    try {
      const project = createProject(name);
      const store = await getStore();
      await store.saveProject(project);
      await refresh();
      setOpenId(project.id);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not create the file.");
    }
  }

  async function onRename(id: string, name: string) {
    try {
      const store = await getStore();
      const loaded = await store.load(id);
      if (!loaded) return;
      await store.saveProject(renameProject(loaded.project, name));
      await refresh();
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not rename the file.");
    }
  }

  async function onDelete(id: string) {
    try {
      const store = await getStore();
      await store.deleteProject(id);
      await refresh();
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not delete the file.");
    }
  }

  return (
    <div className="app">
      {banner && (
        <div className="banner" role="alert">
          <p>{banner}</p>
          <button type="button" onClick={() => setBanner(null)}>
            Close
          </button>
        </div>
      )}
      {openId ? (
        <EditorScreen
          projectId={openId}
          onBack={() => {
            setOpenId(null);
            void refresh();
          }}
        />
      ) : projects ? (
        <LibraryScreen projects={projects} onCreate={onCreate} onOpen={setOpenId} onRename={onRename} onDelete={onDelete} />
      ) : (
        <p className="empty-copy">Opening…</p>
      )}
    </div>
  );
}
