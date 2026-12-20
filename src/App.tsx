import { useEffect, useState } from "react";
import { EditorScreen } from "./components/EditorScreen";
import { LibraryScreen } from "./components/LibraryScreen";
import { getStore } from "./lib/storage";
import { buildLostWorld, lostWorldName, paintLostWorld } from "./lib/lostWorld";
import { createProject, renameProject } from "./lib/tree";
import type { ProjectFile } from "./lib/types";

export function App() {
  const [projects, setProjects] = useState<ProjectFile[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [forming, setForming] = useState(false);
  const [startInViewer, setStartInViewer] = useState(false);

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

  async function onLostWorld() {
    if (forming) return;
    setForming(true);
    try {
      const store = await getStore();
      const existing = (await store.list()).map((project) => project.name);
      const built = buildLostWorld({ name: lostWorldName(existing) });
      const media = await paintLostWorld(built.project, built.seeds);
      for (const record of media) await store.saveMedia(record);
      await store.saveProject(built.project);
      await refresh();
      setStartInViewer(true);
      setOpenId(built.project.id);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not open the Lost World.");
    } finally {
      setForming(false);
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
          startInViewer={startInViewer}
          onBack={() => {
            setOpenId(null);
            setStartInViewer(false);
            void refresh();
          }}
        />
      ) : projects ? (
        <LibraryScreen
          projects={projects}
          onCreate={onCreate}
          onOpen={(id) => {
            setStartInViewer(false);
            setOpenId(id);
          }}
          onRename={onRename}
          onDelete={onDelete}
          onLostWorld={() => void onLostWorld()}
          forming={forming}
        />
      ) : (
        <p className="empty-copy">Opening…</p>
      )}
    </div>
  );
}
