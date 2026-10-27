// Read by tag, not instanceof: a structured clone may come back from
// another realm (jsdom's tests, a worker).
const isBytes = (value: unknown): value is Uint8Array => {
  return Object.prototype.toString.call(value) === "[object Uint8Array]";
};

export { isBytes };
