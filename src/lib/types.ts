export const MAX_BRANCHES = 40;
export const SQUARE_LABEL_MAX = 40;

export interface MediaRef {
  id: string;
  mime: string;
  name: string;
}

export interface ImageCredit {
  title: string;
  creator: string;
  license: string;
  sourceUrl: string;
}

export interface Square {
  id: string;
  number: number;
  parentId: string | null;
  /** 1-based position among siblings. Null only on the root. */
  branchIndex: number | null;
  media: MediaRef | null;
  /** Optional name typed by the user. Empty means the square is still "Square N". */
  label: string;
  /** True after the branch-count question has been answered for this square. */
  branchesChosen: boolean;
  childIds: string[];
  /** Extra connections to existing squares. Not part of the branch tree. */
  linkIds: string[];
  /** Openverse attribution for a downloaded picture. Absent for drawn or user images. */
  credit?: ImageCredit;
}

export interface ProjectFile {
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  nextNumber: number;
  rootId: string;
  squares: Record<string, Square>;
  /** When true, branch labels omit the sibling total. */
  lostWorld?: boolean;
}

export interface MediaRecord {
  id: string;
  projectId: string;
  blob: Blob;
  mime: string;
  name: string;
}
