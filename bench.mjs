// Benchmark: naive includes vs plain split+Set vs chosen range-hash (no per-row strings).
// Approaches considered:
//  A split('\n')+Set+join — rejected: array + slice for every row, dupes included.
//  B indexOf scan + Set of slices — rejected: still slices & hashes every duplicate row.
//  C range-hash over raw Buffer — chosen: O(1) sampled hash, exact byte compare on
//    probe, kept ranges copied once into one pre-sized output buffer.
export function dedupeRange(buf) {
  const n = buf.length;
  if (!n) return Buffer.alloc(0);
  let cap = 1024;
  while (cap < n / 16) cap <<= 1; // ~one slot per 16 input bytes, grows if needed
  let starts = new Int32Array(cap).fill(-1), lens = new Int32Array(cap), used = 0;
  const out = Buffer.allocUnsafe(n + 1);
  let o = 0;
  const hash = (s, e) => {
    const l = e - s; let h = (l * 2654435761) >>> 0;
    // sample up to 6 spread 32-bit words: O(1) however long the row; compare stays exact
    if (l >= 4) for (let k = 0; k < 6; k++)
      h = Math.imul(h ^ buf.readUInt32LE(s + (((l - 4) * k) / 5 | 0)), 16777619);
    else for (let k = 0; k < l; k++) h = Math.imul(h ^ buf[s + k], 16777619);
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return h >>> 0;
  };
  const eq = (s, e, s2, l2) => {
    if (e - s !== l2) return false;
    for (let i = 0; i < l2; i++) if (buf[s + i] !== buf[s2 + i]) return false;
    return true;
  };
  const grow = () => {
    const os = starts, ol = lens; cap <<= 1;
    starts = new Int32Array(cap).fill(-1); lens = new Int32Array(cap);
    for (let i = 0; i < os.length; i++) if (os[i] >= 0) {
      let p = hash(os[i], os[i] + ol[i]) & (cap - 1);
      while (starts[p] >= 0) p = (p + 1) & (cap - 1);
      starts[p] = os[i]; lens[p] = ol[i];
    }
  };
  // returns true if row [s,e) is new (and records it)
  const fresh = (s, e) => {
    if (used * 10 > cap * 7) grow();
    let p = hash(s, e) & (cap - 1);
    while (starts[p] >= 0) {
      if (eq(s, e, starts[p], lens[p])) return false;
      p = (p + 1) & (cap - 1);
    }
    starts[p] = s; lens[p] = e - s; used++;
    return true;
  };
  let pos = 0;
  while (pos < n) {
    let nl = buf.indexOf(10, pos); if (nl < 0) nl = n;
    let e = nl; if (e > pos && buf[e - 1] === 13) e--; // CRLF -> LF
    if (fresh(pos, e)) { buf.copy(out, o, pos, e); o += e - pos; out[o++] = 10; }
    pos = nl + 1;
  }
  return out.subarray(0, o);
}

function dedupeSet(text) {
  const lines = text.split('\n'), seen = new Set(), keep = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i]; if (l.endsWith('\r')) l = l.slice(0, -1);
    if (i === lines.length - 1 && l === '') break;
    if (!seen.has(l)) { seen.add(l); keep.push(l); }
  }
  return keep.length ? keep.join('\n') + '\n' : '';
}
function dedupeNaive(text) {
  const lines = text.split('\n'), keep = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i]; if (l.endsWith('\r')) l = l.slice(0, -1);
    if (i === lines.length - 1 && l === '') break;
    if (!keep.includes(l)) keep.push(l);
  }
  return keep.length ? keep.join('\n') + '\n' : '';
}

// deterministic generated input: similar-prefix rows, ~50% duplicates
function gen(rows, uniq) {
  const parts = ['id,name,city,amount,note'];
  let seed = 123456789;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < rows; i++) {
    const id = Math.floor(rnd() * uniq);
    parts.push(`${id},customer-${id},city-${id % 97},${(id * 37) % 10000}.50,standard-note-${id % 13}`);
  }
  return parts.join('\n') + '\n';
}
function time(label, fn, arg, reps) {
  fn(arg); // warmup
  const t0 = process.hrtime.bigint();
  let r;
  for (let i = 0; i < reps; i++) r = fn(arg);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / reps;
  console.log(`${label}: ${ms.toFixed(1)} ms/run, out ${r.length} bytes`);
  return ms;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [rows, uniq] of [[200000, 100000], [1000000, 500000], [1000000, 50000]]) {
    const text = gen(rows, uniq), buf = Buffer.from(text);
    console.log(`\n${rows} rows, ${uniq} unique, ${(buf.length / 1048576).toFixed(1)} MiB`);
    const a = dedupeRange(buf).toString(), b = dedupeSet(text);
    console.log('range == set output:', a === b);
    time('range-hash (chosen)', dedupeRange, buf, 5);
    time('split+Set        ', dedupeSet, text, 5);
  }
  const small = gen(20000, 10000);
  console.log(`\n20000 rows, 10000 unique (naive is O(n^2), shown small)`);
  time('range-hash (chosen)', dedupeRange, Buffer.from(small), 20);
  time('split+Set        ', dedupeSet, small, 20);
  time('naive includes   ', dedupeNaive, small, 3);
}
