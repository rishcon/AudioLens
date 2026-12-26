"""Dev-machine only: builds public/bench from open datasets (FLEURS CC-BY-4.0, kazakh-codeswitch-asr CC-BY-4.0).
Clip and keyword choice depends only on the references and a fixed seed, never on model output."""
import csv, json, os, random, re, subprocess
import soundfile as sf
D=".cache/dl/"; OUT="public/bench/"; os.makedirs(OUT+"audio",exist_ok=True)
items=[]; kw={}
for lang in ("ru","kk"):
    seen=set(); rows=[]
    for r in csv.reader(open(f"{D}fleurs/{lang}.tsv",encoding="utf8"),delimiter="\t",quoting=3):
        p=f"{D}fleurs/{lang}/test/{r[1]}"
        # digits have no single spoken form; repeated sentences would inflate keyword counts
        if r[0] in seen or not os.path.exists(p) or re.search(r"[0-9a-zA-Z]",r[2]): continue
        if sf.info(p).frames!=int(r[5]): continue
        seen.add(r[0]); rows.append((r[1],p,r[2],int(r[5])/16000))
    rows=sorted(rows)[:40]; rnd=random.Random(2026); words=[]
    for n,p,t,s in rows:
        f=f"audio/{lang}-{n}"
        x,sr=sf.read(p,dtype="float32")  # source files are float WAV
        assert sr==16000 and abs(x).max()>0.001, p
        sf.write(OUT+f,x,sr,subtype="PCM_16")
        items.append(dict(id=f"{lang}-{n[:-4]}",set=lang,file=f,refs=[t],seconds=round(s,2)))
        w=re.sub(r"[^\w\s]","",re.sub(r"[-–—]"," ",t.lower())).split()
        words.append(rnd.choice([x for x in w if len(x)>=6]))
        if len(words)%4==0:
            i=rnd.choice([i for i in range(len(w)-1) if len(w[i])>=4 and len(w[i+1])>=4] or [0]); words.append(" ".join(w[i:i+2]))
    kw[lang]=[dict(id=w,variants=[w]) for w in dict.fromkeys(words)]
for r in csv.DictReader(open(D+"cs/metadata.csv",encoding="utf8")):
    f=f"audio/{r['audio_id']}.wav"
    subprocess.run(["ffmpeg","-v","error","-y","-i",D+"cs/"+r["file_name"],"-ac","1","-ar","16000",OUT+f],check=True)
    c=lambda s:re.sub(r"\S+-\[false_start\]","",s).strip()
    items.append(dict(id=r["audio_id"],set="mixed",file=f,refs=[c(r["transcript_verbatim"]),c(r["transcript_normalized_written"])],seconds=round(sf.info(OUT+f).duration,2)))
# chosen by hand from the references before any model was run; variants = spellings of the same spoken word
M=[["вложение","влажение"],["в общем","вообщем","воопщем"],["конечно","канешно"],["короче","кароче"],["специально"],["ощущение","ащущение"],["званием"],["звание"],["стоп"],["потолок"],["просто"],["ютуб"],["спорт"],["эфирге"],["спонсор"],["интерес"],["прогресс"],["пакетке"],["сестрасы"],["тупой"],["тиктокқа"],["психологияның"],["мемлекеттік"],["құттықтап"],["бақытты"],["қонақ"],["азаматтар"],["азамат"],["тілек"],["қызмет"],["қорқынышты","қорқынышт"],["мүмкін"],["бәрібір"],["дипломменен"],["қызым саған аманат"],["бірден жауап"],["ең бірінші"],["тұрмыс құрса"]]
kw["mixed"]=[dict(id=v[0],variants=v) for v in M]
json.dump(dict(items=items,keywords=kw),open(OUT+"bench.json","w",encoding="utf8"),ensure_ascii=False,indent=1)
open(OUT+"ATTRIBUTION.txt","w",encoding="utf8").write("FLEURS (Google), CC-BY-4.0, https://huggingface.co/datasets/google/fleurs\nKazakh Code-Switching ASR Benchmark (Timur Seidalin), CC-BY-4.0, https://huggingface.co/datasets/Tim2190/kazakh-codeswitch-asr ; converted to 16 kHz mono\n")
for s in ("ru","kk","mixed"): print(s,sum(i["set"]==s for i in items),"clips",round(sum(i["seconds"] for i in items if i["set"]==s)),"s",len(kw[s]),"keywords")
