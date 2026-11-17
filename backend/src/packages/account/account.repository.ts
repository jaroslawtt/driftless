import { type AccountDeletionSummaryResponseDto } from "@shared/index";
import { sql } from "drizzle-orm";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type SummaryRow = {
  documents: number;
  people: number;
  shared_documents: number;
  spaces: number;
};

// What account deletion reads across the tables it takes with it (ADR-0024,
// decision 11): the summary shown before it and the locks taken in it.
class AccountRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // One statement, so one snapshot: the caller's own documents in any state,
  // those with at least one member, the other users who lose access to
  // something (a member of one of those documents or of one of the
  // caller's spaces, each once; the owner is never a member row, ADR-0008)
  // and the caller's own spaces.
  public async findDeletionSummary(
    userId: string,
  ): Promise<AccountDeletionSummaryResponseDto> {
    const rows = await this.client.execute<SummaryRow>(sql`
      select
        (select count(*)::int from documents d
          where d.owner_id = ${userId}::uuid) as documents,
        (select count(*)::int from documents d
          where d.owner_id = ${userId}::uuid
            and exists (
              select 1 from document_members m where m.document_id = d.id
            )) as shared_documents,
        (select count(*)::int from (
          select m.user_id from document_members m
            inner join documents d on d.id = m.document_id
            where d.owner_id = ${userId}::uuid
          union
          select sm.user_id from space_members sm
            inner join spaces s on s.id = sm.space_id
            where s.owner_id = ${userId}::uuid
        ) as people) as people,
        (select count(*)::int from spaces s
          where s.owner_id = ${userId}::uuid) as spaces
    `);
    const [row] = rows;

    return {
      documents: row?.documents ?? 0,
      sharedDocuments: row?.shared_documents ?? 0,
      people: row?.people ?? 0,
      spaces: row?.spaces ?? 0,
    };
  }

  // Inside the deletion's transaction: the caller's spaces, then their
  // documents, each FOR UPDATE in id order, the order a move takes them
  // (spaces before documents, ADR-0020) and a purge takes documents (by id,
  // ADR-0011), so the deletion waits for those instead of deadlocking with
  // them. Answers the documents' ids, in any state.
  public async lockOwnedForDeletion(
    userId: string,
    executor: DatabaseExecutor,
  ): Promise<string[]> {
    await executor.execute(sql`
      select id from spaces
      where owner_id = ${userId}::uuid
      order by id
      for update
    `);

    const documents = await executor.execute<{ id: string }>(sql`
      select id from documents
      where owner_id = ${userId}::uuid
      order by id
      for update
    `);

    return documents.map(({ id }) => id);
  }
}

export { AccountRepository };
