export type TreeErrorCode =
  | "not-found"
  | "invalid-name"
  | "invalid-parent"
  | "invalid-move"
  | "note-exists"
  | "no-note"
  | "invalid-note"
  | "trashed"
  | "not-trashed"
  | "invalid-property"
  | "invalid-icon"
  | "not-a-document"
  | "invalid-display";

export class TreeError extends Error {
  constructor(
    readonly code: TreeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "TreeError";
  }
}
