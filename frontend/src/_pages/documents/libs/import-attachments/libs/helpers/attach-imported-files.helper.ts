import { DocumentAccess } from "@shared/index";
import { type Doc } from "yjs";
import { type ImportAttachment } from "../../../import-document/libs/types/types";
import { getDeliveryFailureMessage } from "./get-delivery-failure-message.helper";
import {
  placeImportAttachments,
  type PlaceImportAttachmentsEntry,
  type Placement,
} from "./place-import-attachments.helper";
import {
  uploadImportAttachments,
  type UploadImportAttachmentsOptions,
  type UploadOutcome,
} from "./upload-import-attachments.helper";
import { createPendingChanges } from "~/_pages/document-editor/libs/helpers/create-collaboration-connection.helper";
import {
  deliverDocumentChanges,
  type DeliverDocumentChangesOptions,
  type DeliveryOutcome,
} from "~/_pages/document-editor/libs/helpers/deliver-document-changes.helper";
import { collaborationTicketAfterLeavingAction } from "~/packages/documents/documents";

const PLACEMENT_MESSAGE = {
  gone: "its place in the text was deleted meanwhile",
  "not-allowed": "its place in the text can't hold a picture or a file",
} as const;

type AttachImportedFilesOptions = {
  attachments: readonly ImportAttachment[];
  // The new document's own Y.Doc, the one the placeholders live in.
  document: Doc;
  documentId: string;
  onProgress?: (text: string) => void;
  userId: string;
  // For tests.
  deliver?: (options: DeliverDocumentChangesOptions) => void;
  upload?: UploadImportAttachmentsOptions["upload"];
  wait?: UploadImportAttachmentsOptions["wait"];
};

type AttachImportedFilesResult = {
  // Lines for the file's summary: what was uploaded, and for each file left
  // as text, why.
  lines: string[];
  // Attachments with bytes whose placeholder stays "… not imported": the
  // summary counts them with the ones that never had bytes.
  notImported: { files: number; images: number };
};

const plural = (count: number, one: string, many: string): string => {
  return `${String(count)} ${count === 1 ? one : many}`;
};

// Uploads the pictures and files of an imported file to its new document and
// puts a node in the place of each placeholder paragraph (ADR-0025,
// decision 5). The uploads go one at a time (uploadImportAttachments). The
// replacement is made in the document's own Y.Doc, which connects to the
// room outside any editor page (deliverDocumentChanges, the connection of
// sendAfterLeaving): after the first sync it replaces each placeholder, and
// the connection closes on the room's acknowledgement. Whatever fails
// leaves the placeholders as they are, the text "… not imported" that the
// document had from its creation, and the lines say why. Never throws.
const attachImportedFiles = async ({
  attachments,
  deliver = deliverDocumentChanges,
  document,
  documentId,
  onProgress,
  upload,
  userId,
  wait,
}: AttachImportedFilesOptions): Promise<AttachImportedFilesResult> => {
  const lines: string[] = [];
  const withBytes = attachments.filter((entry) => entry.bytes !== null);

  if (withBytes.length === 0) {
    return { lines, notImported: { files: 0, images: 0 } };
  }

  const stays = new Set<ImportAttachment>(withBytes);
  const outcomes = await uploadImportAttachments({
    attachments,
    documentId,
    ...(onProgress === undefined
      ? {}
      : {
          onProgress: (done, total) => {
            onProgress(
              `Uploading pictures and files: ${String(done)} of ${String(total)}`,
            );
          },
        }),
    ...(upload === undefined ? {} : { upload }),
    ...(wait === undefined ? {} : { wait }),
  });
  const uploads: PlaceImportAttachmentsEntry[] = [];

  for (const [index, entry] of attachments.entries()) {
    const outcome: null | UploadOutcome = outcomes[index] ?? null;

    if (outcome?.status === "uploaded") {
      uploads.push({ attachment: entry, uploaded: outcome.attachment });
    } else if (outcome?.status === "refused") {
      lines.push(`${entry.name} wasn't uploaded: ${outcome.message}`);
    }
  }

  if (uploads.length > 0) {
    onProgress?.("Placing the uploaded files in the document");

    let placements: Placement[] = [];
    const delivery = await new Promise<DeliveryOutcome>((resolve) => {
      deliver({
        access: DocumentAccess.OWNER,
        document,
        documentId,
        generation: { current: null },
        // The room was made from this Y.Doc's state: if it lacks these
        // structs when the connection syncs, it was rebuilt from the stored
        // JSON, and this Y.Doc must not merge into it.
        knownClientIds: new Set([document.clientID]),
        pendingChanges: createPendingChanges(),
        userId,
        getTicket: collaborationTicketAfterLeavingAction,
        onSynced: () => {
          placements = placeImportAttachments(uploads);
        },
        onEnd: resolve,
      });
    });

    if (delivery.status === "saved") {
      const placed = {
        file: 0,
        image: 0,
      };

      for (const [position, entry] of uploads.entries()) {
        const placement = placements[position] ?? "gone";

        if (placement === "placed") {
          placed[entry.uploaded.kind] += 1;
          stays.delete(entry.attachment);
        } else {
          lines.push(
            `${entry.attachment.name} was uploaded but couldn't be placed: ${PLACEMENT_MESSAGE[placement]}`,
          );
        }
      }

      if (placed.image > 0) {
        lines.unshift(
          plural(placed.image, "image uploaded", "images uploaded"),
        );
      }

      if (placed.file > 0) {
        lines.unshift(plural(placed.file, "file uploaded", "files uploaded"));
      }
    } else {
      lines.push(
        `The pictures were uploaded but couldn't be placed: open the document and add them again (${getDeliveryFailureMessage(delivery.reason)}; ${uploads.map(({ attachment }) => attachment.name).join(", ")})`,
      );
    }
  }

  const left = [...stays];

  return {
    lines,
    notImported: {
      files: left.filter((entry) => entry.kind === "file").length,
      images: left.filter((entry) => entry.kind === "image").length,
    },
  };
};

export {
  attachImportedFiles,
  type AttachImportedFilesOptions,
  type AttachImportedFilesResult,
};
