const OP_EQUAL = 0;
const OP_DELETE = 1;
const OP_INSERT = 2;

type EditOp = typeof OP_DELETE | typeof OP_EQUAL | typeof OP_INSERT;

// Work done by the runs of one meter: the sum of D² of every run, a run
// that gave up included (its memory and time grow with D²).
type WorkMeter = { work: number };

// The least number of insertions and deletions is at least the number of
// elements the two sides cannot share.
const getLowerBound = (
  first: readonly number[],
  second: readonly number[],
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number,
): number => {
  const counts = new Map<number, number>();

  for (let index = firstStart; index < firstEnd; index += 1) {
    const element = first[index] as number;

    counts.set(element, (counts.get(element) ?? 0) + 1);
  }

  let common = 0;

  for (let index = secondStart; index < secondEnd; index += 1) {
    const element = second[index] as number;
    const count = counts.get(element) ?? 0;

    if (count > 0) {
      common += 1;
      counts.set(element, count - 1);
    }
  }

  return firstEnd - firstStart + (secondEnd - secondStart) - 2 * common;
};

// Myers' O(ND) shortest edit script over arrays of element ids, with the
// common start and end cut off first and an upper bound `maxD` on the edit
// distance (ADR-0027, decisions 1 and 4). Returns one op per step in order
// (the equal elements included), or null when the distance exceeds `maxD`.
const diffSequences = (
  first: readonly number[],
  second: readonly number[],
  maxD: number,
  meter?: WorkMeter,
): EditOp[] | null => {
  const shorter = Math.min(first.length, second.length);
  let start = 0;

  while (start < shorter && first[start] === second[start]) {
    start += 1;
  }

  let firstEnd = first.length;
  let secondEnd = second.length;

  while (
    firstEnd > start &&
    secondEnd > start &&
    first[firstEnd - 1] === second[secondEnd - 1]
  ) {
    firstEnd -= 1;
    secondEnd -= 1;
  }

  const n = firstEnd - start;
  const m = secondEnd - start;
  const ops: EditOp[] = [];

  for (let index = 0; index < start; index += 1) {
    ops.push(OP_EQUAL);
  }

  if (n > 0 || m > 0) {
    let middle: EditOp[] | null;

    if (n === 0) {
      middle = m <= maxD ? new Array<EditOp>(m).fill(OP_INSERT) : null;
    } else if (m === 0) {
      middle = n <= maxD ? new Array<EditOp>(n).fill(OP_DELETE) : null;
    } else {
      middle =
        getLowerBound(first, second, start, firstEnd, start, secondEnd) > maxD
          ? null
          : runMyers(first, second, start, n, m, maxD, meter);
    }

    if (middle === null) {
      return null;
    }

    for (const op of middle) {
      ops.push(op);
    }
  }

  for (let index = firstEnd; index < first.length; index += 1) {
    ops.push(OP_EQUAL);
  }

  return ops;
};

const runMyers = (
  first: readonly number[],
  second: readonly number[],
  start: number,
  n: number,
  m: number,
  maxD: number,
  meter: WorkMeter | undefined,
): EditOp[] | null => {
  const limit = Math.min(n + m, maxD);
  const offset = limit + 1;
  const furthest = new Int32Array(2 * limit + 3);
  // The state before each step, for the walk back; x never passes n.
  const Snapshot = n < 32_768 ? Int16Array : Int32Array;
  const trace: (Int16Array | Int32Array)[] = [];

  for (let d = 0; d <= limit; d += 1) {
    if (d > 0) {
      const snapshot = new Snapshot(2 * d - 1);

      for (let k = -(d - 1); k <= d - 1; k += 1) {
        snapshot[k + d - 1] = furthest[offset + k] as number;
      }

      trace.push(snapshot);
    } else {
      trace.push(new Snapshot(0));
    }

    for (let k = -d; k <= d; k += 2) {
      let x: number;

      if (
        k === -d ||
        (k !== d &&
          (furthest[offset + k - 1] as number) <
            (furthest[offset + k + 1] as number))
      ) {
        x = furthest[offset + k + 1] as number;
      } else {
        x = (furthest[offset + k - 1] as number) + 1;
      }

      let y = x - k;

      while (x < n && y < m && first[start + x] === second[start + y]) {
        x += 1;
        y += 1;
      }

      furthest[offset + k] = x;

      if (x >= n && y >= m) {
        if (meter !== undefined) {
          meter.work += d * d;
        }

        return walkBack(trace, n, m, d);
      }
    }
  }

  if (meter !== undefined) {
    meter.work += limit * limit;
  }

  return null;
};

const walkBack = (
  trace: (Int16Array | Int32Array)[],
  n: number,
  m: number,
  distance: number,
): EditOp[] => {
  const reversed: EditOp[] = [];
  let x = n;
  let y = m;

  for (let d = distance; d > 0; d -= 1) {
    const snapshot = trace[d] as Int16Array | Int32Array;
    const k = x - y;
    const fromAbove =
      k === -d ||
      (k !== d &&
        (snapshot[k - 1 + d - 1] as number) <
          (snapshot[k + 1 + d - 1] as number));
    const previousK = fromAbove ? k + 1 : k - 1;
    const previousX = snapshot[previousK + d - 1] as number;
    const previousY = previousX - previousK;

    while (x > previousX && y > previousY) {
      reversed.push(OP_EQUAL);
      x -= 1;
      y -= 1;
    }

    if (fromAbove) {
      reversed.push(OP_INSERT);
      y -= 1;
    } else {
      reversed.push(OP_DELETE);
      x -= 1;
    }
  }

  while (x > 0 && y > 0) {
    reversed.push(OP_EQUAL);
    x -= 1;
    y -= 1;
  }

  return reversed.reverse();
};

export {
  diffSequences,
  type EditOp,
  OP_DELETE,
  OP_EQUAL,
  OP_INSERT,
  type WorkMeter,
};
