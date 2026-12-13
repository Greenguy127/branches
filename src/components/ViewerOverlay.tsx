import { useState } from "react";
import { branchLinkLabel, squareTitle, branchDesignation } from "../lib/tree";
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
  const designation = branchDesignation(project, square.id);
  const caption = designation ? `${designation} · ${squareTitle(square.number)}` : squareTitle(square.number);
  const mediaUrl = square.media ? urls[square.media.id] : null;
  const video = square.media ? isVideoMime(square.media.mime, square.media.name) : false;

  function back() {
    if (stack.length > 1) setStack((prev) => prev.slice(0, -1));
    else onClose();
  }

  return (
    <div className="viewer" data-testid="viewer" role="dialog" aria-label={caption}>
      <button className="viewer-back" type="button" onClick={back} aria-label="Back" data-testid="viewer-back">
        ←
      </button>
      <div className="viewer-media">
        {mediaUrl && video ? (
          <video key={square.id} src={mediaUrl} controls loop autoPlay playsInline />
        ) : mediaUrl ? (
          <img key={square.id} src={mediaUrl} alt={caption} />
        ) : (
          <p className="viewer-empty">{caption}</p>
        )}
      </div>
      <div className="viewer-panel">
        <p className="viewer-caption" data-testid="viewer-caption">
          {caption}
        </p>
        <div className="viewer-branches">
          {square.childIds.map((childId) => (
            <button
              key={childId}
              type="button"
              className="branch"
              data-testid="branch-link"
              onClick={() => setStack((prev) => [...prev, childId])}
            >
              {branchLinkLabel(project, childId)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
