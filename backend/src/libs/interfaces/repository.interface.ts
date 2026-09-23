// Generic data-access contract (architecture.md §4). A repository that does not
// need every method implements a `Pick` or `Omit` of it rather than throwing.
interface IRepository<T = unknown> {
  create(payload: unknown): Promise<T>;
  delete(id: unknown): Promise<boolean>;
  find(id: unknown): Promise<null | T>;
  findAll(): Promise<T[]>;
  update(id: unknown, payload: unknown): Promise<T>;
}

export { type IRepository };
