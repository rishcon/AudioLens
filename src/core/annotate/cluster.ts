/** One voice inside one window. `seconds` = how much of its speech the print is made from. */
export interface VoicePrint { window: number; voice: number; vector: Float32Array; seconds: number }

/** Chosen on 24 real phone calls, checked on 37 others (docs/models.md). */
export const SAME_VOICE = 0.4;
const MIN_SECONDS = 3, MIN_SHARE = 0.05;

/** Joins the closest voices while they are alike (average linkage). Returns a speaker number for every print. */
export function clusterVoices(prints: VoicePrint[], threshold = SAME_VOICE): Int32Array {
  const n = prints.length, label = new Int32Array(n);
  if (n < 2) return label;
  const sum = new Float32Array(n * n); // sum of similarities between members of two clusters
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = prints[i]!, b = prints[j]!;
    let s = 0;
    if (a.window === b.window) s = -1; // two voices heard side by side are different people
    else for (let k = 0; k < a.vector.length; k++) s += a.vector[k]! * b.vector[k]!;
    sum[i * n + j] = sum[j * n + i] = s;
  }
  const size = new Int32Array(n).fill(1), live = new Set(prints.keys()), parent = Int32Array.from({ length: n }, (_, i) => i);
  const mean = (i: number, j: number) => sum[i * n + j]! / (size[i]! * size[j]!);
  const near = new Int32Array(n).fill(-1);
  const refresh = (i: number) => { let best = -1; for (const j of live) if (j !== i && (best < 0 || mean(i, j) > mean(i, best))) best = j; near[i] = best; };
  const join = (a: number, b: number) => {
    live.delete(b); parent[b] = a;
    for (const j of live) if (j !== a) sum[a * n + j] = sum[j * n + a] = sum[a * n + j]! + sum[b * n + j]!;
    size[a]! += size[b]!;
  };
  for (const i of live) refresh(i);
  while (live.size > 1) {
    let a = -1;
    for (const i of live) if (a < 0 || mean(i, near[i]!) > mean(a, near[a]!)) a = i;
    const b = near[a]!;
    if (mean(a, b) < threshold) break;
    join(a, b);
    refresh(a);
    for (const j of live) if (j !== a) { if (near[j] === a || near[j] === b) refresh(j); else if (mean(j, a) > mean(j, near[j]!)) near[j] = a; }
  }
  const root = (i: number) => { while (parent[i] !== i) i = parent[i]!; return i; };
  const weight = new Float64Array(n);
  let total = 0;
  prints.forEach((p, i) => { weight[root(i)]! += p.seconds; total += p.seconds; });
  // A voice heard for a moment is almost always a mistake: it goes to the most similar one.
  let big = [...live].filter((i) => weight[i]! >= Math.max(MIN_SECONDS, MIN_SHARE * total));
  if (!big.length) big = [[...live].reduce((a, b) => (weight[b]! > weight[a]! ? b : a))];
  const home = new Map(big.map((b) => [b, b]));
  for (const i of live) if (!home.has(i)) home.set(i, big.reduce((a, b) => (mean(i, b) > mean(i, a) ? b : a)));
  prints.forEach((_, i) => { label[i] = home.get(root(i))!; });
  return label;
}
