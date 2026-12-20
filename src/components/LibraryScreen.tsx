import { useState } from "react";
import { Sheet } from "./Sheet";
import type { ProjectFile } from "../lib/types";

export function LibraryScreen({
  projects,
  onCreate,
  onOpen,
  onRename,
  onDelete,
  onLostWorld,
  forming,
}: {
  projects: ProjectFile[];
  onCreate: (name: string) => void;
  onOpen: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onLostWorld: () => void;
  forming: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const renaming = projects.find((project) => project.id === renameId) ?? null;
  const deleting = projects.find((project) => project.id === deleteId) ?? null;

  return (
    <div className="library">
      <div className="library-inner">
        <header className="library-head">
          <p className="eyebrow">On this phone</p>
          <h1>Branches</h1>
          <p className="lede">A tree of squares for photos, GIFs, and videos.</p>
        </header>
        {projects.length === 0 ? (
          <p className="empty-copy">No files yet. Start with Square 1.</p>
        ) : (
          <ul className="file-list">
            {projects.map((project) => (
              <li key={project.id} className="file-card">
                <button
                  type="button"
                  className="file-open"
                  data-testid="open-file"
                  data-project-id={project.id}
                  onClick={() => onOpen(project.id)}
                >
                  <span className="file-name">{project.name}</span>
                  <span className="file-meta">
                    {project.lostWorld
                      ? formatWhen(project.updatedAt)
                      : `${Object.keys(project.squares).length} ${Object.keys(project.squares).length === 1 ? "square" : "squares"} · ${formatWhen(project.updatedAt)}`}
                  </span>
                </button>
                <div className="file-actions">
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      setRenameId(project.id);
                      setRenameValue(project.name);
                    }}
                  >
                    Rename
                  </button>
                  <button type="button" className="text-btn danger" onClick={() => setDeleteId(project.id)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="library-footer">
        <button
          type="button"
          className="btn ghost"
          data-testid="lost-world"
          disabled={forming}
          onClick={onLostWorld}
        >
          {forming ? "The world is forming…" : "Lost World"}
        </button>
        <button
          type="button"
          className="btn primary"
          data-testid="new-file"
          onClick={() => {
            setName("");
            setCreating(true);
          }}
        >
          New file
        </button>
      </div>
      {creating && (
        <Sheet title="New file" onClose={() => setCreating(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onCreate(name);
              setCreating(false);
            }}
          >
            <label className="field" htmlFor="file-name">
              Name
            </label>
            <input
              id="file-name"
              data-testid="file-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Untitled"
              maxLength={60}
              autoFocus
            />
            <button className="btn primary" type="submit" data-testid="create-file">
              Create
            </button>
          </form>
        </Sheet>
      )}
      {renaming && (
        <Sheet title="Rename file" onClose={() => setRenameId(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onRename(renaming.id, renameValue);
              setRenameId(null);
            }}
          >
            <label className="field" htmlFor="rename-name">
              Name
            </label>
            <input
              id="rename-name"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              maxLength={60}
              autoFocus
            />
            <button className="btn primary" type="submit">
              Save name
            </button>
          </form>
        </Sheet>
      )}
      {deleting && (
        <Sheet title="Delete this file?" onClose={() => setDeleteId(null)}>
          <p>
            “{deleting.name}” and everything in its squares will be removed from this phone.
          </p>
          <button
            className="btn danger"
            type="button"
            onClick={() => {
              onDelete(deleting.id);
              setDeleteId(null);
            }}
          >
            Delete
          </button>
          <button className="btn ghost" type="button" onClick={() => setDeleteId(null)}>
            Keep
          </button>
        </Sheet>
      )}
    </div>
  );
}

function formatWhen(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
