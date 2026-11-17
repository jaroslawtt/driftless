// The new email is the account's own after normalization. The controller
// answers 422 `same-email`; nothing is written and no mail goes (ADR-0024,
// decision 5).
class SameEmailError extends Error {
  public constructor() {
    super("Same email");
    this.name = "SameEmailError";
  }
}

export { SameEmailError };
