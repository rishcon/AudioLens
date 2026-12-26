"""Dev-machine only: reference features/transcripts from onnx-asr preprocessors + native ORT.
The browser engine is compared with these in tests/unit/parity.test.ts."""
import json, sys, glob, time
import numpy as np, onnxruntime as ort, soundfile as sf
from onnx_asr.preprocessors.numpy_preprocessor import GigaamPreprocessorNumpy, NemoPreprocessorNumpy
D=".cache/dl/"
so=ort.SessionOptions(); so.intra_op_num_threads=2
def vocab(p):
    v={}
    for l in open(p,encoding="utf8"):
        l=l.rstrip("\n")
        if not l: continue
        t,i=l.rsplit(" ",1); v[int(i)]=t if t else " "
    return v
def greedy(lp,v,blank):
    ids=lp.argmax(-1); out=[];prev=-1
    for i in ids:
        if i!=prev and i!=blank: out.append(v[int(i)])
        prev=i
    return "".join(out).replace("\u2581"," ").strip()
files=[sorted(glob.glob(D+"fleurs/ru/test/*.wav"))[3],sorted(glob.glob(D+"fleurs/kk/test/*.wav"))[3]]
G=ort.InferenceSession(D+"gigaam/model.int8.onnx",so); gv=vocab(D+"gigaam/tokens.txt"); gp=GigaamPreprocessorNumpy("gigaam_v4")
fv=vocab(D+"fastconformer/vocab.txt"); np_=NemoPreprocessorNumpy("nemo80")
F={}
for n in ("model.onnx","model.int8.onnx"):
    try: F[n]=ort.InferenceSession(D+"fastconformer/"+n,so)
    except Exception as e: print("FC",n,"LOAD FAIL",str(e)[:200])
fix=[]
for f in files:
    x,sr=sf.read(f,dtype="float32"); assert sr==16000 and x.ndim==1
    w=x[None]; L=np.array([len(x)],dtype=np.int64)
    a,al=gp(w.copy(),L); a=a.astype(np.float32)
    t=time.time(); o=G.run(["log_probs"],{"features":a,"feature_lengths":al.astype(np.int64)})[0][0]
    r={"file":f.replace("\\","/"),"gigaam":greedy(o,gv,70)}; print("G",round(time.time()-t,2),o.shape,r["gigaam"])
    b,bl=np_(w.copy(),L); b=b.astype(np.float32)
    for n,s in F.items():
        t=time.time(); o=s.run(None,{"audio_signal":b,"length":bl.astype(np.int64)})[0][0]
        r["fc_"+n]=greedy(o,fv,max(fv)); print(n,round(time.time()-t,2),o.shape,r["fc_"+n])
    sl=lambda m:[[float(m[0,i,j]) for i in range(0,m.shape[1],7)] for j in range(0,m.shape[2],50)]
    r["gigaam_shape"]=list(a.shape); r["gigaam_feat"]=sl(a); r["nemo_shape"]=list(b.shape); r["nemo_feat"]=sl(b); r["lens"]=[int(al[0]),int(bl[0])]
    fix.append(r)
json.dump(fix,open("tests/fixtures/reference.json","w",encoding="utf8"),ensure_ascii=False)
