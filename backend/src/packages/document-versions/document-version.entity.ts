import { type DocumentVersionMetadataDto } from "@shared/index";
import { type documentVersionModel } from "./document-version.model";
type DocumentVersionObject = typeof documentVersionModel.$inferSelect;
class DocumentVersionEntity {
  private readonly value: DocumentVersionObject;
  private constructor(value: DocumentVersionObject) {
    this.value = value;
  }
  public static initialize(
    value: DocumentVersionObject,
  ): DocumentVersionEntity {
    return new DocumentVersionEntity(value);
  }
  public toObject(): DocumentVersionObject {
    return this.value;
  }
  public toMetadata(): DocumentVersionMetadataDto {
    const value = this.value;
    return {
      id: value.id,
      documentId: value.documentId,
      historySequence: value.historySequence,
      createdAt: value.createdAt.toISOString(),
      schemaVersion: value.schemaVersion,
      contentHash: value.contentHash,
      contentBytes: value.contentBytes,
      kind: value.kind,
      name: value.name,
      checkpointCreatorId: value.checkpointCreatorId,
      sourceGeneration: value.sourceGeneration,
    };
  }
}
export { DocumentVersionEntity };
