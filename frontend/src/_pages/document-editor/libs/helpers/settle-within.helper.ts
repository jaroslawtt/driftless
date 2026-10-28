// Settles with `promise`, or with null after `timeout` ms, whichever comes
// first; the timer is cleared either way. A rejection of `promise` passes
// through. The page bounds its reads and writes of local copies with it:
// a store that never answers does not hold the editor or a create.
const settleWithin = <Value>(
  promise: Promise<Value>,
  timeout: number,
): Promise<null | Value> => {
  let timer: null | ReturnType<typeof setTimeout> = null;

  return Promise.race([
    promise,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
      }, timeout);
    }),
  ]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
};

export { settleWithin };
