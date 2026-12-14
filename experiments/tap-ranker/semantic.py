"""Compare fixed app-agnostic aliases, character similarity, and a linear ranker."""
import argparse
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression

import extract as source
from train import ci_delta, lexical, metrics, partition, predictions, unpack

# Defined before inspecting fresh shards. Tokens can map to several concepts.
GROUPS = [
    "new create add compose plus",
    "save store apply commit",
    "confirm yes ok okay done finish accept",
    "cancel dismiss abort",
    "back previous return",
    "next continue proceed forward",
    "delete remove trash discard bin",
    "edit modify rename change pencil",
    "search find lookup magnifier",
    "settings preferences options configuration gear",
    "overflow more ellipsis kebab menu",
    "refresh reload sync update",
    "attach upload import paperclip",
    "download export",
    "share send forward",
    "photo image picture gallery camera",
    "select choose pick",
    "close exit cross",
    "expand unfold show reveal",
    "collapse fold hide minimize",
    "play start resume",
    "pause suspend",
    "favorite favourites favorites star bookmark",
    "signin login logon authenticate",
    "help support information info",
    "enable activate turnon",
    "disable deactivate turnoff",
    "navigate navigation drawer hamburger",
    "account profile avatar user",
    "mute silence silent",
    "volume audio sound",
    "folder directory",
    "home dashboard main",
    "map location gps",
    "note memo notepad",
    "alarm reminder clock timer",
]
INDEX = defaultdict(set)
for k, group in enumerate(GROUPS):
    for token in group.split():
        INDEX[token].add(k)

def concepts(ts):
    return set().union(*(INDEX.get(t, ()) for t in ts)) if ts else set()

def trigrams(word):
    padded="^"+word+"$"
    return {padded[i:i+3] for i in range(len(padded)-2)}

def extras(instruction, element):
    q=source.words(instruction)-source.STOP
    tags=concepts(q)
    gq=set().union(*(trigrams(w) for w in q)) if q else set()
    out=[]
    for s in element[3:6]:
        tokens=source.words(s)-source.STOP
        c=concepts(tokens)
        g=set().union(*(trigrams(w) for w in tokens)) if tokens else set()
        out += [len(tags & c)/max(1,len(c)),len(tags & c)/max(1,len(tags)),
                len(gq & g)/max(1,len(gq|g))]
    return out

def featurize(paths,out):
    original=source.features
    def append(instruction, entry, w, h, prev):
        return original(instruction, entry, w, h, prev)+extras(instruction,entry)
    source.features=append
    try:
        source.extract(paths,out)
    finally:
        source.features=original

def read(path):
    with open(path) as stream:
        return [json.loads(l) for l in stream]

def has_overlap(r):
    return bool(np.asarray(r["x"])[:,[0,3,6]].max())

def fit(rows,d):
    x=[];y=[];w=[]
    for r in rows:
        for j,v in enumerate(r["x"]):
            a=int(j==r["target"])
            x.append(v[:d]);y.append(a);w.append(1 if a else 1/(len(r["x"])-1))
    return LogisticRegression(max_iter=250).fit(np.asarray(x,dtype=np.float32),y,sample_weight=w)

def fn(model,d):
    return lambda xs: model.decision_function(np.asarray(xs,dtype=np.float32)[:,:d])

def quantized(model):
    w=model.coef_[0]
    scale=float(np.abs(w).max())/127
    q=np.rint(w/scale).clip(-127,127).astype(np.int8)
    data=struct.pack("<4sBff",b"TPL1",len(q),scale,model.intercept_[0])+q.tobytes()
    _,d,s,b=struct.unpack_from("<4sBff",data)
    deq=np.frombuffer(data,np.int8,d,13).astype(np.float32)*s
    return data,lambda x: np.asarray(x,dtype=np.float32)[:,:d]@deq+b

def stats(rows):
    return {"decisions":len(rows),"apps":len({r["app_group"] for r in rows}),
            "episodes":len({r["episode"] for r in rows})}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="action",required=True)
    ext=sub.add_parser("extract"); ext.add_argument("shards",nargs="+");ext.add_argument("--out",required=True)
    ev=sub.add_parser("evaluate")
    for name in ("prior","fresh","checkpoint","out"):
        ev.add_argument("--"+name,required=True)
    a=p.parse_args()
    if a.action=="extract":
        featurize(a.shards,a.out);return
    prior=read(a.prior); all_fresh=read(a.fresh)
    previous_apps={r["app_group"] for r in prior}
    previous_eps={r["episode"] for r in prior}
    fresh=[r for r in all_fresh if r["app_group"] not in previous_apps and r["episode"] not in previous_eps]
    train=[r for r in prior if partition(r)=="train"]
    val=[r for r in prior if partition(r)=="validation"]
    assert all((fresh,train,val)) and len({len(x) for r in prior+fresh for x in r["x"]})==1
    base=fit(train,37); new=fit(train,46)
    checkpoint,tiny=quantized(new)
    old=unpack(Path(a.checkpoint).read_bytes())
    methods={"lexical":lexical,"original_mlp":lambda xs:old(np.asarray(xs)[:,:37]),
             "linear37":fn(base,37),
             "rules_alias":lambda xs:lexical(xs)+.45*np.asarray(xs)[:,[37,40,43]].max(axis=1),
             "linear46":fn(new,46),"linear46_int8":tiny}
    report={"train":stats(train),"validation":stats(val),"fresh_source":stats(all_fresh),
            "fresh_after_exclusion":stats(fresh),"excluded":len(all_fresh)-len(fresh),
            "checkpoint_bytes":len(checkpoint),"results":{}}
    for label,rows in [("validation",val),("fresh",fresh),("fresh_no_overlap",[r for r in fresh if not has_overlap(r)]),
                       ("fresh_unique_geometry",[r for r in fresh if not r["overlap"]])]:
        ranked={k:predictions(rows,m) for k,m in methods.items()}
        report["results"][label]={"cohort":stats(rows),"metrics":{k:metrics(v) for k,v in ranked.items()},
             "int8_minus_linear37_top1_95ci_app_bootstrap":ci_delta(ranked["linear46_int8"],ranked["linear37"])}
    out=Path(a.out); out.mkdir(parents=True,exist_ok=True)
    (out/"semantic-linear-int8.tpl").write_bytes(checkpoint)
    (out/"semantic-results.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))

if __name__=="__main__":
    main()
