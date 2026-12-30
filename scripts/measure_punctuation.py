"""Dev machine only. Compares punctuation models on texts whose real punctuation is known.
usage: measure_punctuation.py <dev|test> <model>... | export   models: app (the one in the extension) xlm (uncompressed) p47 (used before 0.6) small medium
Sources: FLEURS (news style), Tatoeba (everyday phrases, questions), "mix" = Russian and Kazakh sentences in turn.
dev is for choosing, test is looked at once for the final numbers. Sentences are split by hash, so they never overlap."""
import bz2, collections, hashlib, json, os, random, re, sys, time
import numpy as np, onnxruntime as ort
P = ".cache/dl/punct/"
o = ort.SessionOptions(); o.intra_op_num_threads = 4

def words_marks(t):
    out = []
    for w in t.replace("—", " ").replace("–", " ").replace("…", ".").split():
        core = re.sub(r"[^\w-]", "", w).strip("-")
        if not core: continue
        m = re.search(r"([.,?!;:])[»\"”)]*$", w); m = m.group(1) if m else ""
        out.append((core, {"!": ".", ";": ",", ":": ","}.get(m, m)))
    return out

def fits(s):  # what the recognizer could have produced: words only, one or more whole sentences
    return not re.search(r"\d|[a-zA-Z]|№|%", s) and re.search(r"[.?!]»?$", s) and s[0].isupper() and len(s.split()) > 1

def load(part):
    want = lambda s: (hashlib.md5(s.encode()).digest()[0] % 2 == 0) == (part == "dev")
    fl = {l: sorted({r.split("\t")[2].strip('"').replace('""', '"') for r in open(f".cache/dl/fleurs/{l}.tsv", encoding="utf8")}) for l in ("ru", "kk")}
    ta = {l: sorted({r.split("\t")[2].strip() for r in bz2.open(f"{P}tat/{f}.bz2", "rt", encoding="utf8")}) for l, f in (("ru", "rus"), ("kk", "kaz"))}
    rnd, sets = random.Random(7), {}
    for l in ("ru", "kk"):
        for name, src, limit, sizes in (("news", fl[l], 10**6, (3, 3)), ("talk", ta[l], 900, (3, 7))):
            s = [x for x in src if fits(x) and want(x)]; rnd.shuffle(s); s = s[:limit]; out = []
            while s: k = rnd.randint(*sizes); out.append(s[:k]); s = s[k:]
            sets[f"{l} {name}"] = out
    for name in ("news", "talk"):
        a, b = ([x for t in sets[f"{l} {name}"] for x in t] for l in ("ru", "kk"))
        pairs = list(zip(a, b)); sets[f"mix {name}"] = [[x for p in pairs[i:i + 2] for x in p] for i in range(0, len(pairs), 2)]
    return {k: [words_marks(" ".join(t)) for t in v] for k, v in sets.items()}

def windows(parts, limit, edge, run):
    """Same overlapping windows as the application. run(ids of words) -> [(mark, upper)]"""
    out, start = [], 0
    while len(out) < len(parts):
        end = start; size = 0
        while end < len(parts) and (size + len(parts[end]) <= limit or end == start): size += len(parts[end]); end += 1
        r = run(start, end); keep = end
        if end < len(parts):
            left = 0
            while keep > start + 1 and left < edge: keep -= 1; left += len(parts[keep])
        out += r[len(out) - start:keep - start]
        back = keep; left = 0
        while back > start + 1 and left < edge: back -= 1; left += len(parts[back])
        start = back
    return out

def pcs(model, spm_file, limit, post, keep=None):
    """keep = ids of the original vocabulary that are left in a trimmed model"""
    import sentencepiece as spm
    new = {old: i for i, old in enumerate(json.load(open(keep)))} if keep else None
    s = ort.InferenceSession(model, o); sp = spm.SentencePieceProcessor(spm_file); names = [x.name for x in s.get_outputs()]
    ip = next(i for i, n in enumerate(names) if "post" in n); ic = next(i for i, n in enumerate(names) if "cap" in n)
    def fn(low):
        parts = [sp.encode(w) for w in low]
        def run(a, b):
            ids = [sp.bos_id()] + [t for p in parts[a:b] for t in p] + [sp.eos_id()]
            if new: ids = [new.get(i, sp.unk_id()) for i in ids]
            r = s.run(None, {s.get_inputs()[0].name: np.array([ids[:limit + 2]], dtype=np.int64)}); at, out = 1, []
            for p in parts[a:b]:
                first = sp.id_to_piece(p[0]); alone = first == "▁" and len(p) > 1
                out.append((post.get(int(r[ip][0][at + len(p) - 1]), ""), bool(r[ic][0][at + 1][0] if alone else r[ic][0][at][1]))); at += len(p)
            return out
        return windows(parts, limit, 20, run)
    return fn

MK = {"PERIOD": ".", "COMMA": ",", "QUESTION": "?", "VOSKL": ".", "DVOETOCHIE": ",", "PERIODCOMMA": ",", "MNOGOTOCHIE": ".", "QUESTIONVOSKL": "?"}
def rup(folder):
    import torch, transformers
    from tokenizers import Tokenizer
    transformers.logging.set_verbosity_error(); torch.set_num_threads(4)
    cfg = transformers.AutoConfig.from_pretrained(P + folder); m = transformers.AutoModelForTokenClassification.from_config(cfg)
    sd = torch.load(P + folder + "/pytorch_model.bin", weights_only=True, map_location="cpu")
    miss = m.load_state_dict(sd, strict=False); assert not miss.missing_keys, miss.missing_keys[:5]
    m.eval(); tk = Tokenizer.from_file(P + folder + "/tokenizer.json"); tk.no_truncation(); tk.no_padding(); cls, sep = tk.token_to_id("[CLS]"), tk.token_to_id("[SEP]")
    def fn(low):
        parts = [tk.encode(w, add_special_tokens=False).ids or [tk.token_to_id("[UNK]")] for w in low]
        def run(a, b):
            ids = [cls] + [t for p in parts[a:b] for t in p] + [sep]
            with torch.inference_mode(): l = m(input_ids=torch.tensor([ids])).logits[0].argmax(-1).tolist()
            at, out = 1, []
            for p in parts[a:b]: x = cfg.id2label[l[at]]; out.append((MK.get(x.split("_")[-1], ""), x.startswith("UPPER"))); at += len(p)
            return out
        return windows(parts, 250, 20, run)
    return fn

POST = {1: ".", 2: ",", 3: "?"}
XPOST = {2: ".", 3: ",", 4: "?"}
def make(name):
    if name == "p47": return pcs(P + "p47/model.int8.onnx", P + "p47/spe.model", 126, POST)
    if name == "xlm": return pcs(P + "xlm/model.onnx", P + "xlm/sp.model", 250, XPOST)
    if name == "app": return pcs(P + "xlm/trim/model.int8.onnx", P + "xlm/sp.model", 250, XPOST, P + "xlm/trim/keep.json")
    return rup({"small": "rup", "medium": "med", "big": "big"}[name])

def score(data, fn):
    c = collections.defaultdict(lambda: [0, 0, 0]); t = time.time(); n = 0
    for g in data:
        p = fn([w.lower() for w, _ in g]); assert len(p) == len(g); n += len(g)
        for (w, m), (pm, pc) in zip(g, p):
            for k in ".,?": c[k][0] += m == k == pm; c[k][1] += pm == k != m; c[k][2] += m == k != pm
            e, pe = m in (".", "?"), pm in (".", "?"); c["end"][0] += e and pe; c["end"][1] += pe and not e; c["end"][2] += e and not pe
            u = w[0].isupper(); c["Aa"][0] += u and pc; c["Aa"][1] += pc and not u; c["Aa"][2] += u and not pc
    return {k: 200 * a[0] / max(1, 2 * a[0] + a[1] + a[2]) for k, a in c.items()}, 1000 * (time.time() - t) / n

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8")
    if sys.argv[1] == "export":  # for tests/heavy/punctuation.test.ts; "long" checks the overlapping windows
        d = {k: v[:40] for k, v in load("test").items()}; d["long"] = [[w for t in d["ru news"] for w in t][:1500]]; fn = make("app")
        json.dump({k: [[[w.lower(), m, w[0].isupper(), *p] for (w, m), p in zip(t, fn([w.lower() for w, _ in t]))] for t in v] for k, v in d.items()}, open(".cache/samples/punctuation.json", "w", encoding="utf8"), ensure_ascii=False)
        sys.exit()
    data = load(sys.argv[1])
    print("texts/words/questions:", {k: (len(v), sum(map(len, v)), sum(m == "?" for t in v for _, m in t)) for k, v in data.items()})
    for name in sys.argv[2:]:
        fn = make(name)
        for k, v in data.items():
            f, ms = score(v, fn); print(f"{name:7} {k:9}", "  ".join(f"{x} {f.get(x, 0):4.0f}" for x in (".", ",", "?", "end", "Aa")), f"  {ms:.1f} ms/word", flush=True)
