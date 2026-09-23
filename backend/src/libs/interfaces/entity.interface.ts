// Generic domain-entity contract (architecture.md §4). `toObject()` is the
// shape that may leave the backend; `toNewObject()` is the shape the
// repository persists and may hold fields that must never reach a response.
interface IEntity<TObject = unknown, TNewObject = unknown> {
  toNewObject(): TNewObject;
  toObject(): TObject;
}

export { type IEntity };
