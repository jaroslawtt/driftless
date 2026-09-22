type ActionResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; message: string };

export { type ActionResult };
