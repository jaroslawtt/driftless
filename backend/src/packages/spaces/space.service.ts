import {
  DocumentAccess,
  DocumentRole,
  type DocumentRoleValue,
  SpaceErrorCode,
  type SpaceDto,
  type SpaceFolderDto,
  type SpaceLinkJoinResponseDto,
  type SpaceListResponseDto,
  type SpaceMemberResponseDto,
  SpaceRule,
  type SpaceSharingResponseDto,
  type SpaceShareLinkResponseDto,
} from "@shared/index";
import { z } from "zod";
import { SpaceError } from "./libs/exceptions/exceptions";
import {
  type ISpaceAccessGrantListener,
  type SpaceAccessGrant,
} from "./libs/interfaces/interfaces";
import { type SpaceMemberObject } from "./libs/types/types";
import { type SpaceAccessService } from "./space-access.service";
import { type SpaceRepository } from "./space.repository";
import { notifyDetached } from "~/libs/helpers/helpers";
import { type Database } from "~/libs/packages/database/database";
import { type Token } from "~/libs/packages/token/token";

type Constructor = {
  database: Pick<Database, "transaction">;
  spaceAccessService: Pick<SpaceAccessService, "announce" | "recomputeSpace">;
  spaceRepository: Pick<
    SpaceRepository,
    | "countDocuments"
    | "countFolders"
    | "countMembers"
    | "countOwned"
    | "create"
    | "createFolder"
    | "delete"
    | "deleteFolder"
    | "deleteLink"
    | "deleteMember"
    | "findAccessible"
    | "findAccessibleOne"
    | "findFolder"
    | "findLink"
    | "findLinkSpace"
    | "findMemberRole"
    | "findMembers"
    | "findOneOwned"
    | "lockOwner"
    | "rename"
    | "renameFolder"
    | "replaceToken"
    | "updateMemberRole"
    | "upsertLink"
    | "upsertMember"
  >;
  token: Pick<Token, "generate">;
};

const NO_ACCESS_GRANT_LISTENER: ISpaceAccessGrantListener = {
  onSpaceAccessGranted: () => {},
};

// A first join or a higher role (ADR-0021, decision 3.2): the only changes
// that notify.
const isGrant = ({
  previousRole,
  role,
}: Pick<SpaceAccessGrant, "previousRole" | "role">): boolean =>
  previousRole === null ||
  (previousRole === DocumentRole.VIEWER && role === DocumentRole.EDITOR);

// A member id that is not a UUID names no member; no query is run.
const memberIdSchema = z.guid();

const toMemberResponse = ({
  joinedAt,
  ...member
}: SpaceMemberObject): SpaceMemberResponseDto => {
  return { ...member, joinedAt: joinedAt.toISOString() };
};

// Spaces and their folders for their owner (ADR-0020, decisions 2, 5, 6 and
// 7). Knows nothing about HTTP: a space, folder or id the caller does not own
// rejects with SpaceError "not-found" / "folder-not-found", a limit or a
// delete of a non-empty space with the 409 codes. Locks run in the order of
// the ADR: the owner's advisory lock (only a create counts under it), then the
// space's row FOR UPDATE, under which its folders and documents are counted.
class SpaceService {
  private accessGrantListener: ISpaceAccessGrantListener =
    NO_ACCESS_GRANT_LISTENER;

  private readonly database: Constructor["database"];

  private readonly spaceAccessService: Constructor["spaceAccessService"];

  private readonly spaceRepository: Constructor["spaceRepository"];

  private readonly token: Constructor["token"];

  public constructor({
    database,
    spaceAccessService,
    spaceRepository,
    token,
  }: Constructor) {
    this.database = database;
    this.spaceAccessService = spaceAccessService;
    this.spaceRepository = spaceRepository;
    this.token = token;
  }

  // Called once, by the notifications barrel (ADR-0021, decision 3.2): a
  // join or a raised role is told after the commit, once per action, never
  // awaited.
  public setAccessGrantListener(listener: ISpaceAccessGrantListener): void {
    this.accessGrantListener = listener;
  }

  // The spaces the user owns and those they are a member of; members and
  // links are never part of it.
  public async list(userId: string): Promise<SpaceListResponseDto> {
    const spaces = await this.spaceRepository.findAccessible(userId);

    return { spaces: spaces.map((space) => space.toDto()) };
  }

  public async create({
    name,
    ownerId,
  }: {
    name: string;
    ownerId: string;
  }): Promise<SpaceDto> {
    return await this.database.transaction(async (executor) => {
      await this.spaceRepository.lockOwner(ownerId, executor);

      if (
        (await this.spaceRepository.countOwned(ownerId, executor)) >=
        SpaceRule.SPACES_MAX
      ) {
        throw new SpaceError(SpaceErrorCode.SPACE_LIMIT);
      }

      const space = await this.spaceRepository.create(
        { name, ownerId },
        executor,
      );

      return space.toDto();
    });
  }

  public async rename({
    id,
    name,
    ownerId,
  }: {
    id: string;
    name: string;
    ownerId: string;
  }): Promise<SpaceDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id, ownerId }, executor);
      await this.spaceRepository.rename({ id, name }, executor);

      const space = await this.spaceRepository.findOneOwned(
        { id, ownerId },
        executor,
      );

      if (space === null) {
        throw new SpaceError("not-found");
      }

      return space.toDto();
    });
  }

  // Only an empty space: no document in any state (409 space-not-empty).
  // Its folders go by cascade; nothing is moved for the owner.
  public async delete({
    id,
    ownerId,
  }: {
    id: string;
    ownerId: string;
  }): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.lockSpace({ id, ownerId }, executor);

      if ((await this.spaceRepository.countDocuments(id, executor)) > 0) {
        throw new SpaceError(SpaceErrorCode.SPACE_NOT_EMPTY);
      }

      await this.spaceRepository.delete(id, executor);
    });
  }

  public async createFolder({
    name,
    ownerId,
    spaceId,
  }: {
    name: string;
    ownerId: string;
    spaceId: string;
  }): Promise<SpaceFolderDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);

      if (
        (await this.spaceRepository.countFolders(spaceId, executor)) >=
        SpaceRule.FOLDERS_MAX
      ) {
        throw new SpaceError(SpaceErrorCode.FOLDER_LIMIT);
      }

      const folder = await this.spaceRepository.createFolder(
        { name, spaceId },
        executor,
      );

      return folder.toDto();
    });
  }

  public async renameFolder({
    folderId,
    name,
    ownerId,
    spaceId,
  }: {
    folderId: string;
    name: string;
    ownerId: string;
    spaceId: string;
  }): Promise<SpaceFolderDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);
      await this.requireFolder({ id: folderId, spaceId }, executor);

      const folder = await this.spaceRepository.renameFolder(
        { id: folderId, name },
        executor,
      );

      return folder.toDto();
    });
  }

  // The folder's documents go to the space's root in the same transaction.
  public async deleteFolder({
    folderId,
    ownerId,
    spaceId,
  }: {
    folderId: string;
    ownerId: string;
    spaceId: string;
  }): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);
      await this.requireFolder({ id: folderId, spaceId }, executor);
      await this.spaceRepository.deleteFolder(
        { id: folderId, spaceId },
        executor,
      );
    });
  }

  // The owner's view of the space's access: the link and the members with
  // their emails (ADR-0020, "Что видит кто"). A member is refused (403), a
  // user with no access gets "not-found".
  public async findSharing({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }): Promise<SpaceSharingResponseDto> {
    await this.assertOwner({ spaceId, userId });

    const [link, members] = await Promise.all([
      this.spaceRepository.findLink(spaceId),
      this.spaceRepository.findMembers(spaceId),
    ]);

    return { link, members: members.map(toMemberResponse) };
  }

  // Creates the link or changes its role; an existing link keeps its token.
  public async setLink({
    role,
    spaceId,
    userId,
  }: {
    role: DocumentRoleValue;
    spaceId: string;
    userId: string;
  }): Promise<SpaceShareLinkResponseDto> {
    await this.assertOwner({ spaceId, userId });

    return await this.spaceRepository.upsertLink({
      role,
      spaceId,
      token: this.token.generate(),
    });
  }

  // A new token: the old one stops joining; members stay.
  public async regenerateLink({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }): Promise<SpaceShareLinkResponseDto> {
    await this.assertOwner({ spaceId, userId });

    const link = await this.spaceRepository.replaceToken({
      spaceId,
      token: this.token.generate(),
    });

    if (link === null) {
      throw new SpaceError("link-not-found");
    }

    return link;
  }

  // Disables the link: nobody joins by it again; members stay.
  public async deleteLink({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }): Promise<void> {
    await this.assertOwner({ spaceId, userId });
    await this.spaceRepository.deleteLink(spaceId);
  }

  // A member's new role: the recompute gives every document of the space the
  // new space role, in the same transaction.
  public async updateMember({
    memberId,
    role,
    spaceId,
    userId,
  }: {
    memberId: string;
    role: DocumentRoleValue;
    spaceId: string;
    userId: string;
  }): Promise<SpaceMemberResponseDto> {
    const { changes, member, previousRole } = await this.database.transaction(
      async (executor) => {
        await this.lockOwnedSpace({ id: spaceId, userId }, executor);

        // Under the space's row lock, before the write: no one else changes
        // the role in between.
        const previousRole = memberIdSchema.safeParse(memberId).success
          ? await this.spaceRepository.findMemberRole(
              { spaceId, userId: memberId },
              executor,
            )
          : null;
        const updated = memberIdSchema.safeParse(memberId).success
          ? await this.spaceRepository.updateMemberRole(
              { role, spaceId, userId: memberId },
              executor,
            )
          : null;

        if (updated === null) {
          throw new SpaceError("member-not-found");
        }

        return {
          changes: await this.spaceAccessService.recomputeSpace(
            { spaceId, userId: memberId },
            executor,
          ),
          member: updated,
          previousRole,
        };
      },
    );

    this.spaceAccessService.announce(changes);
    this.notifyGrant({
      actorId: userId,
      previousRole,
      role: member.role,
      spaceId,
      userId: memberId,
    });

    return toMemberResponse(member);
  }

  // Removes the member and the space role from every document; a direct role
  // on a document survives (ADR-0020, decision 1). A user who is not a member
  // is left as is.
  public async deleteMember({
    memberId,
    spaceId,
    userId,
  }: {
    memberId: string;
    spaceId: string;
    userId: string;
  }): Promise<void> {
    const changes = await this.database.transaction(async (executor) => {
      await this.lockOwnedSpace({ id: spaceId, userId }, executor);

      if (
        !memberIdSchema.safeParse(memberId).success ||
        !(await this.spaceRepository.deleteMember(
          { spaceId, userId: memberId },
          executor,
        ))
      ) {
        return [];
      }

      return await this.spaceAccessService.recomputeSpace(
        { spaceId, userId: memberId },
        executor,
      );
    });

    this.spaceAccessService.announce(changes);
  }

  // Joins the user to the space of the link (ADR-0020, decision 4): a new
  // member gets the link's role, a member the higher of their role and the
  // link's, the owner nothing (and `owner`). One transaction: the space's row
  // FOR UPDATE, under which the members are counted, the membership, then
  // the recompute of every document of the space.
  public async join({
    token,
    userId,
  }: {
    token: string;
    userId: string;
  }): Promise<SpaceLinkJoinResponseDto> {
    const link = await this.spaceRepository.findLinkSpace(token);

    if (link === null) {
      throw new SpaceError("link-not-found");
    }

    if (link.ownerId === userId) {
      return { spaceId: link.spaceId, access: DocumentAccess.OWNER };
    }

    const { changes, held, role } = await this.database.transaction(
      async (executor) => {
        // The link may have been reset or removed since the first read.
        const locked = await this.spaceRepository.findLinkSpace(
          token,
          executor,
          { lock: true },
        );

        if (locked === null) {
          throw new SpaceError("link-not-found");
        }

        const held = await this.spaceRepository.findMemberRole(
          { spaceId: locked.spaceId, userId },
          executor,
        );

        if (
          held === null &&
          (await this.spaceRepository.countMembers(locked.spaceId, executor)) >=
            SpaceRule.MEMBERS_MAX
        ) {
          throw new SpaceError(SpaceErrorCode.MEMBER_LIMIT);
        }

        const now = await this.spaceRepository.upsertMember(
          { role: locked.role, spaceId: locked.spaceId, userId },
          executor,
        );

        return {
          // Already a member with this role: nothing to write.
          changes:
            held === now
              ? []
              : await this.spaceAccessService.recomputeSpace(
                  { spaceId: locked.spaceId, userId },
                  executor,
                ),
          held,
          role: now,
        };
      },
    );

    this.spaceAccessService.announce(changes);
    this.notifyGrant({
      actorId: link.ownerId,
      previousRole: held,
      role,
      spaceId: link.spaceId,
      userId,
    });

    return { spaceId: link.spaceId, access: role };
  }

  private notifyGrant(grant: SpaceAccessGrant): void {
    if (!isGrant(grant)) return;

    notifyDetached("Telling a space access grant failed", () =>
      this.accessGrantListener.onSpaceAccessGranted(grant),
    );
  }

  // The space for the owner alone: a member is refused, anyone else gets
  // "not-found".
  private async assertOwner({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }): Promise<void> {
    const space = await this.spaceRepository.findAccessibleOne({
      id: spaceId,
      userId,
    });

    if (space === null) {
      throw new SpaceError("not-found");
    }

    if (space.toObject().access !== DocumentAccess.OWNER) {
      throw new SpaceError("forbidden");
    }
  }

  // The space's row FOR UPDATE: "not-found" for anyone without access,
  // "forbidden" for a member.
  private async lockOwnedSpace(
    { id, userId }: { id: string; userId: string },
    executor: Parameters<SpaceRepository["findOneOwned"]>[1],
  ): Promise<void> {
    const space = await this.spaceRepository.findAccessibleOne(
      { id, userId },
      executor,
      { lock: true },
    );

    if (space === null) {
      throw new SpaceError("not-found");
    }

    if (space.toObject().access !== DocumentAccess.OWNER) {
      throw new SpaceError("forbidden");
    }
  }

  // The caller's space, its row locked FOR UPDATE until the transaction ends;
  // "not-found" for anyone else's.
  private async lockSpace(
    { id, ownerId }: { id: string; ownerId: string },
    executor: Parameters<SpaceRepository["findOneOwned"]>[1],
  ): Promise<void> {
    const space = await this.spaceRepository.findOneOwned(
      { id, ownerId },
      executor,
      { lock: true },
    );

    if (space === null) {
      throw new SpaceError("not-found");
    }
  }

  private async requireFolder(
    { id, spaceId }: { id: string; spaceId: string },
    executor: Parameters<SpaceRepository["findOneOwned"]>[1],
  ): Promise<void> {
    if (
      (await this.spaceRepository.findFolder({ id, spaceId }, executor)) ===
      null
    ) {
      throw new SpaceError("folder-not-found");
    }
  }
}

export { SpaceService };
