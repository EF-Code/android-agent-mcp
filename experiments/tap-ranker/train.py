"""Train and evaluate an opt-in offline tap ranker; no Android action is dispatched."""
import argparse
import hashlib
import json
import math
import struct
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier

def partition(r):
    # App-disjoint, fixed hash assignment independent of outcomes.
    x = int(hashlib.sha256(("tap-ranker-v1:" + r["app_group"]).encode()).hexdigest()[:8],16)%100
    return "train" if x<65 else "validation" if x<82 else "test"

def unpack(p):
    a=np.frombuffer(p,dtype=np.uint8)
    if len(a)<14 or p[:4]!=b"TPR1":
        raise ValueError("bad tap-ranker checkpoint")
    d,h=struct.unpack_from("<BB",p,4)
    s1,s2=struct.unpack_from("<ff",p,6)
    if not d or not h or len(p)!=18+d*h+5*h or not all(math.isfinite(s) and s>0 for s in (s1,s2)):
        raise ValueError("invalid checkpoint shape/scales")
    o=14
    w1=np.frombuffer(p,np.int8,d*h,o).reshape(d,h)*s1; o+=d*h
    b1=np.frombuffer(p,"<f4",h,o); o+=4*h
    w2=np.frombuffer(p,np.int8,h,o)*s2; o+=h
    b2=struct.unpack_from("<f",p,o)[0]
    if not np.isfinite(b1).all() or not math.isfinite(b2):
        raise ValueError("non-finite bias")
    return lambda x: np.maximum(0,np.asarray(x,dtype=np.float32)@w1+b1)@w2+b2

def pack(model):
    w1,w2=model.coefs_; b1,b2=model.intercepts_
    d,h=w1.shape
    def q(w):
        m=max(1e-8,float(np.abs(w).max()))/127
        return m,np.rint(w/m).clip(-127,127).astype("i1").tobytes()
    s1,q1=q(w1);s2,q2=q(w2)
    return struct.pack("<4sBBff",b"TPR1",d,h,s1,s2)+q1+np.asarray(b1,dtype="<f4").tobytes()+q2+struct.pack("<f",b2[0])

def lexical(x):
    x=np.asarray(x); return np.max(x[:,[0,3,6]] + .35*x[:,[1,4,7]] + .15*x[:,[2,5,8]],axis=1)

def predictions(rows, fn):
    res=[]
    for r in rows:
        scores=fn(r["x"])
        order=np.argsort(-scores,kind="stable")
        rank=int(np.flatnonzero(order==r["target"])[0])+1
        res.append((r,rank,float(scores[order[0]]-scores[order[1]])))
    return res

def metrics(results, threshold=None):
    stats=defaultdict(list)
    accepted=[(r,k) for r,k,m in results if threshold is None or m>=threshold]
    for r,k in accepted:
        stats[r["app_group"]].append(k==1)
    return dict(total=len(results),accepted=len(accepted),correct=sum(k==1 for _,k in accepted),
                top3=sum(k<=3 for _,k in accepted),coverage=len(accepted)/len(results) if results else None,
                accuracy=sum(k==1 for _,k in accepted)/len(accepted) if accepted else None,
                macro_app_accuracy=float(np.mean([np.mean(v) for v in stats.values()])) if stats else None)

def threshold(vals):
    # Keep highest coverage on validation at >=80% empirical precision and >=20 accepts.
    # This is not a guarantee on a new app.
    n=k=0; best=None
    vals=sorted(vals,key=lambda p:-p[2])
    for i,(_,rank,gap) in enumerate(vals):
        n+=1;k+=rank==1
        if i+1<len(vals) and vals[i+1][2]==gap:
            continue
        if gap>0 and n>=20 and k/n>=.8:
            best=gap
    return best

def ci_delta(p, b):
    groups=defaultdict(list)
    for (r,k,_),(q,j,_) in zip(p,b,strict=True):
        assert r is q
        groups[r["app_group"]].append(int(k==1)-int(j==1))
    arr=np.array([(sum(v),len(v)) for v in groups.values()])
    rng=np.random.default_rng(11); est=[]
    for _ in range(4000):
        vals=arr[rng.integers(0,len(arr),len(arr))].sum(axis=0)
        est.append(vals[0]/vals[1])
    return np.quantile(est,[.025,.975]).tolist()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("features");parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    partitions=defaultdict(list)
    for line in Path(args.features).open():
        r=json.loads(line); partitions[partition(r)].append(r)
    training=partitions["train"]; val=partitions["validation"]; test=partitions["test"]
    assert all((training,val,test)), "all three partitions needed"
    X=[];Y=[];weights=[]
    for r in training:
        for j,x in enumerate(r["x"]):
            y=int(j==r["target"]);X.append(x);Y.append(y)
            weights.append(1.0 if y else 1/(len(r["x"])-1))
    X=np.asarray(X,dtype=np.float32)
    linear=LogisticRegression(max_iter=250).fit(X,Y,sample_weight=weights)
    model=MLPClassifier(hidden_layer_sizes=(24,),solver="lbfgs", alpha=.5,
                        random_state=6,max_iter=500,max_fun=12000).fit(X,Y,sample_weight=weights)
    ckpt=pack(model)
    tiny=unpack(ckpt)
    def fp(x):
        return np.maximum(0,np.asarray(x,dtype=np.float32)@model.coefs_[0]+model.intercepts_[0])@model.coefs_[1][:,0]+model.intercepts_[1][0]
    rules={
        "first_clickable":lambda xs: -np.arange(len(xs)),
        "lexical":lexical,
        "linear":lambda xs: linear.decision_function(xs),
        "mlp_fp32":fp, "mlp_int8_weights":tiny
    }
    summary={"model_bytes":len(ckpt),"parameters":sum(w.size for w in model.coefs_+model.intercepts_),
             "splits":{k:{"rows":len(v),"episodes":len({r["episode"] for r in v}),
                          "apps":len({r["app_group"] for r in v}),"overlapping_labels":sum(r["overlap"] for r in v)}
                       for k,v in partitions.items()},"results":{}}
    runs={k:predictions(test,v) for k,v in rules.items()}
    for k,fn in rules.items():
        vr=predictions(val,fn); tr=runs[k]; th=threshold(vr)
        summary["results"][k]={"validation":metrics(vr),"test":metrics(tr),
            "unambiguous_test":metrics([(r,j,c) for r,j,c in tr if not r["overlap"]]),
            "threshold":th,"selective_validation":metrics(vr,th) if th is not None else None,
            "selective_test":metrics(tr,th) if th is not None else None}
    summary["mlp_minus_lexical_app_bootstrap_95ci"]=ci_delta(runs["mlp_int8_weights"],runs["lexical"])
    arrays=[np.array(r["x"],dtype=np.float32) for r in test]
    for a in arrays: tiny(a).argmax()
    timings=[]
    for _ in range(20):
        for a in arrays:
            t=time.perf_counter_ns(); tiny(a).argmax(); timings.append(time.perf_counter_ns()-t)
    summary["host_rank_only_ms_p50_p95"]=np.quantile(timings,[.5,.95]).tolist()
    summary["host_rank_only_ms_p50_p95"]=[v/1e6 for v in summary["host_rank_only_ms_p50_p95"]]
    args.out.mkdir(exist_ok=True,parents=True)
    (args.out/"tap-ranker.tpr").write_bytes(ckpt)
    (args.out/"results.json").write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps(summary,indent=2))

if __name__=="__main__":
    main()
