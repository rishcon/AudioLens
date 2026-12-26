"""Dev machine only. Dialogues with a known answer: real phone calls (simsamu) and ru/kk turns cut from two FLEURS clips each."""
import io, json, os, sys
import numpy as np, soundfile as sf, pyarrow.parquet as pq
out = ".cache/samples/dialogs/"; os.makedirs(out, exist_ok=True); ref = {}
rows = pq.ParquetFile(".cache/dl/diar/simsamu.parquet").read().slice(24, 8).to_pylist()
for k, r in enumerate(rows):
    x, sr = sf.read(io.BytesIO(r["audio"]["bytes"]), dtype="float32"); x = x if x.ndim == 1 else x.mean(1)
    n = 75; sf.write(f"{out}call{k}.wav", x[: sr * n], sr)
    ref[f"call{k}"] = [[a, min(b, n), s] for a, b, s in zip(r["timestamps_start"], r["timestamps_end"], r["speakers"]) if a < n]
bench = json.load(open("public/bench/bench.json", encoding="utf8"))
def quiet_cut(x):  # the quietest moment near the middle
    e = np.convolve(x**2, np.ones(1600), "same"); a, b = len(x) * 2 // 5, len(x) * 3 // 5
    return a + int(e[a:b].argmin())
for lang in ("ru", "kk"):
    # FLEURS does not name its readers; a man and a woman are certainly two people.
    sex = {l.split("\t")[1][:-4]: l.rstrip().split("\t")[-1] for l in open(f".cache/dl/fleurs/{lang}.tsv", encoding="utf8")}
    of = lambda g: [i for i in bench["items"] if i["set"] == lang and i["seconds"] > 9 and sex.get(i["id"].split("-", 1)[1]) == g]
    clips = [c for pair in zip(of("MALE"), of("FEMALE")) for c in pair]
    for k in range(4):
        parts = []
        for c in (clips[2 * k], clips[2 * k + 1]):
            x, sr = sf.read("public/bench/" + c["file"], dtype="float32"); m = quiet_cut(x); parts.append((x[:m], x[m:]))
        t = 0; res = []; turns = []
        for s, p in ((0, parts[0][0]), (1, parts[1][0]), (0, parts[0][1]), (1, parts[1][1])):
            turns.append([t / sr, (t + len(p)) / sr, str(s)]); res += [p, np.zeros(sr // 3, "float32")]; t += len(p) + sr // 3
        sf.write(f"{out}{lang}{k}.wav", np.concatenate(res), sr); ref[f"{lang}{k}"] = turns
json.dump(ref, open(out + "ref.json", "w")); print({k: len(v) for k, v in ref.items()})
