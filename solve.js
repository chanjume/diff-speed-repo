// Fast Myers line diff, byte-identical to makefun-diff 1.0.0.
//
// Idea: the reference spends its time allocating one linked-list path object
// per (d, k) step of Myers' search. This module does the same greedy search
// with the same tie-break (deletion wins ties, no edge pruning), but keeps
// only one Int32 per (d, k) — the furthest old-line count reached — in a
// per-d trace, then walks the trace backwards to recover the exact script.
// Lines are interned to small integers first, so the inner snake loop
// compares ints instead of strings.
//
// Line rules (same as the reference): a text is cut after every "\n" only;
// "\r" is part of the line; a last line without "\n" is a line too; the empty
// text has no lines; "\n" has one empty line. Two lines are equal only when
// identical code units, newline included.

const KEEP = 0;
const DEL = 1;
const INS = 2;
const CONTEXT = 3;

/** Split a text into lines, each carrying its "\n" except a bare last line. */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(last + (parts[last] !== '' ? 1 : 0));
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  return lines;
}

/**
 * Myers' greedy search on integer line ids, returning the edit runs
 * [{kind, count}] in order. Mirrors the reference exactly: d = 0, 1, ...;
 * k from -d to d in steps of 2; a diagonal's furthest point comes from the
 * (d-1) point on k-1 plus one deletion, or on k+1 plus one insertion,
 * whichever reaches further into the old text, deletion on a tie; a move
 * past either text's end is no candidate; no edge diagonal is pruned; from
 * the chosen point every run of equal lines is followed as far as it goes.
 *
 * Speed: the trace is one flat Int32Array, row d starting at offset d*d
 * (rows 0..d-1 hold d*d entries in total), each slot holding u = X+1 where
 * X is the old-line count reached (u = 0 means the diagonal was unreachable,
 * so no fill pass is ever needed), and the inner loop walks the previous
 * row with rising pointers instead of recomputing indexes.
 */
function myersRuns(A, B) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  if (N === 0) return [{ kind: INS, count: M }];
  if (M === 0) return [{ kind: DEL, count: N }];

  // Flat trace, reused across calls: row d starts at offset d*d and holds
  // 2d+1 u values. Unreachable diagonals are written as 0, so stale slots
  // from an earlier call can never be mistaken for a path.
  if (traceBuf === null) {
    traceCap = 512;
    traceBuf = new Int32Array(traceCap * traceCap);
  }
  let flat = traceBuf;
  let cap = traceCap;
  let D = -1;
  for (let d = 0; ; d++) {
    if (d >= cap) {
      const ncap = cap * 2;
      const nflat = new Int32Array(ncap * ncap);
      nflat.set(flat);
      flat = nflat;
      traceBuf = nflat;
      traceCap = ncap;
      cap = ncap;
    }
    const base = d * d;
    if (d === 0) {
      let x = 0;
      let y = 0;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      flat[0] = x + 1;
      if (x === N && y === M) { D = 0; break; }
      continue;
    }
    const pbase = (d - 1) * (d - 1);
    const poff = d - 1; // previous row's slot for diagonal kk is pbase + kk + poff
    let done = false;
    // Edge k = -d: only an insertion can reach it (from k+1 = -(d-1)).
    {
      const k = -d;
      const uIns = flat[pbase + (k + 1) + poff];
      if (uIns > 0 && uIns <= M + k + 1) {
        let x = uIns - 1;
        let y = x - k;
        while (x < N && y < M && A[x] === B[y]) { x++; y++; }
        flat[base + k + d] = x + 1;
        if (x === N && y === M) done = true;
      } else flat[base + k + d] = 0;
    }
    // Interior k: both neighbours exist in the previous row.
    if (!done) {
      let pDel = pbase + 0; // slot of diagonal k-1 = -d+1 in the previous row
      let pIns = pbase + 2; // slot of diagonal k+1 = -d+3 in the previous row
      let c = base + (-d + 2) + d; // slot of diagonal k
      for (let k = -d + 2; k <= d - 2; k += 2, pDel += 2, pIns += 2, c += 2) {
        const uDel = flat[pDel];
        const uIns = flat[pIns];
        const canDel = uDel > 0 && uDel <= N;
        const canIns = uIns > 0 && uIns <= M + k + 1;
        const byDel = canDel ? uDel + 1 : 0;
        const byIns = canIns ? uIns : 0;
        if (byDel === 0 && byIns === 0) { flat[c] = 0; continue; }
        let x = (byDel >= byIns ? byDel : byIns) - 1;
        let y = x - k;
        while (x < N && y < M && A[x] === B[y]) { x++; y++; }
        flat[c] = x + 1;
        if (x === N && y === M) { done = true; break; }
      }
    }
    // Edge k = d: only a deletion can reach it (from k-1 = d-1).
    if (!done) {
      const k = d;
      const uDel = flat[pbase + (k - 1) + poff];
      if (uDel > 0 && uDel <= N) {
        let x = uDel; // (uDel - 1) + 1: one deletion past the (d-1) point
        let y = x - k;
        while (x < N && y < M && A[x] === B[y]) { x++; y++; }
        flat[base + k + d] = x + 1;
        if (x === N && y === M) done = true;
      } else flat[base + k + d] = 0;
    }
    if (done) { D = d; break; }
    if (d >= N + M) throw new Error('diff: search ended without reaching both ends');
  }

  // Walk the trace backwards, collecting one op per line in reverse order.
  // (X, Y) are consumed-line counts, starting at the ends.
  const ops = new Int8Array(N + M);
  let oi = 0;
  let X = N;
  let Y = M;
  for (let d = D; d >= 1; d--) {
    const k = X - Y;
    const pbase = (d - 1) * (d - 1);
    const poff = d - 1;
    const uDel = (k - 1 >= -(d - 1) && k - 1 <= d - 1) ? flat[pbase + (k - 1) + poff] : 0;
    const uIns = (k + 1 >= -(d - 1) && k + 1 <= d - 1) ? flat[pbase + (k + 1) + poff] : 0;
    const canDel = uDel > 0 && uDel <= N;
    const canIns = uIns > 0 && uIns <= M + k + 1;
    const byDel = canDel ? uDel + 1 : 0;
    const byIns = canIns ? uIns : 0;
    const isDel = byDel >= byIns;
    const xs = (isDel ? byDel : byIns) - 1; // pre-snake old count on diagonal k
    const ys = xs - k; // pre-snake new count
    // The snake from (xs, ys) to (X, Y) is kept lines.
    for (let i = X - xs; i > 0; i--) ops[oi++] = KEEP;
    if (isDel) {
      ops[oi++] = DEL;
      X = uDel - 1;
      Y = uDel - k;
    } else {
      ops[oi++] = INS;
      X = uIns - 1;
      Y = uIns - k - 2;
    }
  }
  // The d = 0 snake from (0, 0) to (X, Y) is kept lines.
  for (let i = X; i > 0; i--) ops[oi++] = KEEP;

  // Reverse the ops into runs.
  const runs = [];
  for (let i = oi - 1; i >= 0; i--) {
    const kind = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** Reusable flat trace buffer (kept across run() calls in one process). */
let traceBuf = null;
let traceCap = 0;
function written(op, line, out) {
  if (line.charCodeAt(line.length - 1) === 10) out.push(op + line);
  else out.push(op + line + '\n%\n');
}

/** makefun-diff 1.0.0's patch of input { old, new }, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  if (oldText === newText) {
    const n = oldText === '' ? 0 : oldText.split('\n').length - (oldText.endsWith('\n') ? 1 : 0);
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const n = a.length;
  const m = b.length;

  // Longest common prefix, then longest common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // Intern the middle lines to integers (a line id is unique per line text
  // including its newline; the bare last line keeps its own id).
  const midA = a.slice(prefix, n - suffix);
  const midB = b.slice(prefix, m - suffix);
  const ids = new Map();
  let nextId = 0;
  const A = new Int32Array(midA.length);
  for (let i = 0; i < midA.length; i++) {
    let id = ids.get(midA[i]);
    if (id === undefined) { id = nextId++; ids.set(midA[i], id); }
    A[i] = id;
  }
  const B = new Int32Array(midB.length);
  for (let i = 0; i < midB.length; i++) {
    let id = ids.get(midB[i]);
    if (id === undefined) { id = nextId++; ids.set(midB[i], id); }
    B[i] = id;
  }

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(A, B));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Change runs: each a stretch of deletions/insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // Hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) written('=', a[at], out);
      for (let i = 0; i < c.dels; i++) written('-', a[c.o + i], out);
      for (let i = 0; i < c.ins; i++) written('+', b[c.p + i], out);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) written('=', a[at], out);
  }
  return out.join('');
}
