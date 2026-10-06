import { type LiveDocumentObject } from "../types/types";

// Where DocumentService reads a document that is open for real-time editing
// (ADR-0010, decision 7). The collaboration package's room registry
// implements it and is handed to the service in that package's barrel, so
// documents never import collaboration. null: no open room, or a room
// without changes since it read the row.
interface ILiveDocumentSource {
  findLive(documentId: string): LiveDocumentObject | null;
}

export { type ILiveDocumentSource };
