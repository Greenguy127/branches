import { useState } from "react";
import { branchLinkParts, viewerTitle } from "../lib/tree";
import type { ProjectFile } from "../lib/types";
import { isVideoMime } from "../lib/media";

export function ViewerOverlay({
  project,
  startId,
  urls,
  onClose,
}: {
  project: ProjectFile;
  startId: string;
  urls: Record<string, string>;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<string[]>([startId]);
  const currentId = stack[stack.length - 1];
  const square = project.squares[currentId];
  if (!square) return null;
  const view = viewerTitle(project, square.id);
  const mediaUrl = square.media ? urls[square.media.id] : null;
  const video = square.media ? isVideoMime(square.media.mime, square.media.name) : false;

  function back() {
    if (stack.length > 1) setStack((prev) => prev.slice(0, -1));
    else onClose();
  }

  return (
    <div className="viewer" data-testid="viewer" role="dialog" aria-label={view.title}>
      <button className="viewer-back" type="button" onClick={back} aria-label="Back" data-testid="viewer-back">
        ←
      </button>
      <div className="viewer-media">
        {mediaUrl && video ? (
          <video key={square.id} src={mediaUrl} controls loop autoPlay playsInline />
        ) : mediaUrl ? (
          <img key={square.id} src={mediaUrl} alt={view.title} />
        ) : (
          <p className="viewer-empty">{view.title}</p>
        )}
      </div>
      <div className="viewer-panel">
        <p className="viewer-caption" data-testid="viewer-caption">
          {view.title}
        </p>
        {view.detail && <p className="viewer-detail">{view.detail}</p>}
        <div className="viewer-branches">
          {square.childIds.map((childId) => {
            const link = branchLinkParts(project, childId);
            return (
              <button
                key={childId}
                type="button"
                className="branch"
                data-testid="branch-link"
                onClick={() => setStack((prev) => [...prev, childId])}
              >
                <span className="branch-name">{link.label}</span>
                {link.detail && <span className="branch-detail">{link.detail}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
