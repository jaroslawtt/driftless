import { type SpaceAccessChange } from "./libs/types/types";
import { type SpaceAccessRepository } from "./space-access.repository";
import { type RecomputeScope } from "./space-access.repository";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { type IDocumentAccessListener } from "~/packages/document-sharing/document-sharing";

type Constructor = {
  spaceAccessRepository: Pick<
    SpaceAccessRepository,
    "lockDocuments" | "recompute"
  >;
};

const NO_ACCESS_LISTENER: IDocumentAccessListener = {
  onMemberRemoved: () => {},
  onRoleChanged: () => {},
};

// The one recompute of `document_members` for the space role and the calls
// to the room registry that follow it (ADR-0020, decision 1). Its callers run
// `recompute` inside their transaction, after the locks of the ADR's order,
// and `announce` after the commit.
class SpaceAccessService {
  private accessListener: IDocumentAccessListener = NO_ACCESS_LISTENER;

  private readonly spaceAccessRepository: Constructor["spaceAccessRepository"];

  public constructor({ spaceAccessRepository }: Constructor) {
    this.spaceAccessRepository = spaceAccessRepository;
  }

  // Called once by the collaboration barrel with its room registry, as
  // DocumentSharingService's is: spaces never imports collaboration.
  public setAccessListener(listener: IDocumentAccessListener): void {
    this.accessListener = listener;
  }

  // For the documents of one space (a member joined, changed role or was
  // removed): locks them FOR KEY SHARE in id order first.
  public async recomputeSpace(
    { spaceId, userId }: { spaceId: string; userId: string },
    executor: DatabaseExecutor,
  ): Promise<SpaceAccessChange[]> {
    await this.spaceAccessRepository.lockDocuments(spaceId, executor);

    return await this.spaceAccessRepository.recompute(
      { scope: { spaceId }, userId },
      executor,
    );
  }

  // For documents that changed space: the caller already holds them
  // FOR UPDATE (the move's own lock), which is the stronger one.
  public async recomputeDocuments(
    documentIds: readonly string[],
    executor: DatabaseExecutor,
  ): Promise<SpaceAccessChange[]> {
    const scope: RecomputeScope = { documentIds };

    return await this.spaceAccessRepository.recompute({ scope }, executor);
  }

  // After the commit, outside the transaction: a pair with no role left is
  // removed (4403), one with another role or a new row is a role change
  // (4000 where a connection had another role; for a new row it fills the
  // registry's one-minute memory, ADR-0010, decision 10). A listener that
  // throws is logged and changes nothing.
  public announce(changes: readonly SpaceAccessChange[]): void {
    for (const { after, documentId, userId } of changes) {
      try {
        if (after === null) {
          this.accessListener.onMemberRemoved({ documentId, userId });
        } else {
          this.accessListener.onRoleChanged({
            documentId,
            role: after,
            userId,
          });
        }
      } catch (error: unknown) {
        console.error(
          "Announcing a space access change failed",
          toSafeLogEntry(error),
        );
      }
    }
  }
}

export { SpaceAccessService };
