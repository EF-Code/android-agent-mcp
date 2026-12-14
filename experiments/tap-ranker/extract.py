"""Read AndroidControl TFRecord prefixes; save no screenshots, UI text or instructions."""
import argparse
import gzip
import json
import struct
from collections import Counter, defaultdict
from hashlib import sha256

def varint(b, i):
    v = 0
    for s in range(0, 70, 7):
        c = b[i]; i += 1
        v |= (c & 127) << s
        if c < 128:
            return v, i
    raise ValueError("bad varint")

def fields(b):
    d = defaultdict(list)
    i = 0
    while i < len(b):
        tag, i = varint(b, i)
        w = tag & 7
        if w == 0:
            v, i = varint(b, i)
        elif w == 2:
            n, i = varint(b, i)
            if i + n > len(b):
                raise ValueError("truncated field")
            v = b[i:i+n]; i += n
        elif w in (1, 5):
            n = 8 if w == 1 else 4
            v = b[i:i+n]; i += n
        else:
            raise ValueError(f"unsupported protobuf wire type {w}")
        d[tag >> 3].append(v)
    return d

def get(d, i, default=0):
    return d[i][0] if d.get(i) else default

def strings(d, i):
    return get(d, i, b"").decode(errors="replace")

def i32(x):
    x &= 0xffffffff
    return x if x < 2**31 else x - 2**32

def nodes(raw, w, h):
    result = []
    for wb in fields(raw)[1]:
        win = fields(wb)
        if get(win, 6) != 1:
            continue
        for nb in fields(get(win, 11, b""))[1]:
            n = fields(nb)
            if not all(get(n, k) for k in (14,16,23)) or get(n,20):
                continue
            rect = fields(get(n, 2, b""))
            l,t,r,b = (i32(get(rect,i)) for i in range(1,5))
            box = (max(0,l),max(0,t),min(w,r),min(h,b))
            if box[2] <= box[0] or box[3] <= box[1]:
                continue
            if (box[2]-box[0])*(box[3]-box[1]) > w*h*.85:
                continue
            result.append((strings(n,6),box,strings(n,3).split(".")[-1],
                           strings(n,7),strings(n,4),strings(n,10).split("/")[-1],
                           [int(bool(get(n,k))) for k in (12,15,17,19,21,22)], get(n,27)))
    return result

def episodes(path):
    with gzip.open(path, "rb") as f:
        while True:
            try:
                header = f.read(12)
                if not header:
                    return
                if len(header) != 12:
                    return
                n = struct.unpack("<Q",header[:8])[0]
                if n > 128*1024*1024:
                    raise ValueError("record too large")
                body = f.read(n)
                if len(body) != n or len(f.read(4)) != 4:
                    return
            except EOFError:
                return  # truncated gzip prefix, incomplete final record only
            m = {}
            for entry in fields(fields(body)[1][0])[1]:
                p = fields(entry); key = p[1][0].decode()
                if key not in {"episode_id","accessibility_trees","screenshot_widths","screenshot_heights","actions","step_instructions"}:
                    continue
                fr = fields(p[2][0])
                if 1 in fr:
                    m[key] = fields(fr[1][0])[1]
                elif 3 in fr:
                    packed = fields(fr[3][0])[1]
                    m[key] = []
                    for v in packed:
                        if isinstance(v,int):
                            m[key].append(v)
                        else:
                            i = 0
                            while i < len(v):
                                val,i = varint(v,i); m[key].append(val)
            yield m

import re
def words(s):
    s = re.sub(r"([a-z])([A-Z])",r"\1 \2",s)
    return set(re.findall(r"[a-z0-9]+",s.lower()))
STOP = words("the a an on of to click tap press select button icon at field by and in")
TYPES = ("Button","ImageButton","EditText","TextView","CheckBox","Switch","RadioButton")
HISTORY = ("click","long_press","scroll","open_app","input_text","navigate_back")
def square(box):
    return (box[2]-box[0])*(box[3]-box[1])
def features(instruction, entry, w, h, prev):
    _,box,cls,label,desc,rid,flags,depth = entry
    q = words(instruction) - STOP
    def sim(s):
        a=words(s)-STOP
        return [len(q & a)/max(1,len(a)),len(q & a)/max(1,len(q)),float(bool(a) and a<=q)]
    l,t,r,b=box
    return sim(label)+sim(desc)+sim(rid)+[
        float(bool(label)),float(bool(desc)),float(bool(rid)),
        (l+r)/(2*w),(t+b)/(2*h),(r-l)/w,(b-t)/h,square(box)/(w*h),
        min(depth,30)/30,
        *[float(cls==c) for c in TYPES],*flags,*[float(prev==p) for p in HISTORY]
    ]

def extract(paths, out):
    counts = Counter(); seen = set()
    with open(out, "w") as f:
        for path in paths:
            for m in episodes(path):
                required=("episode_id","actions","step_instructions","accessibility_trees",
                          "screenshot_widths","screenshot_heights")
                if any(not m.get(k) for k in required):
                    counts["incomplete_episode"]+=1
                    continue
                if len(m["step_instructions"])!=len(m["actions"]) or any(
                    len(m[k])<len(m["actions"])
                    for k in ("accessibility_trees","screenshot_widths","screenshot_heights")
                ):
                    counts["incomplete_episode"]+=1
                    continue
                eid=m["episode_id"][0]
                if eid in seen:
                    continue
                seen.add(eid)
                counts["episodes"]+=1
                a=[json.loads(r) for r in m["actions"]]
                screens=[]
                for i,(raw,w,h) in enumerate(zip(m["accessibility_trees"],m["screenshot_widths"],m["screenshot_heights"])):
                    if i>=len(a):
                        break
                    screens.append((nodes(raw,w,h),w,h))
                packages=Counter(el[0] for ns,_,_ in screens for el in ns if el[0])
                if not packages:
                    continue
                app=packages.most_common(1)[0][0]
                for i,(ns,w,h) in enumerate(screens):
                    act=a[i]
                    if act.get("action_type") != "click":
                        continue
                    counts["clicks"] += 1
                    dedup={}
                    for el in ns:
                        if el[0] != app:
                            continue
                        key=el[1]
                        if key not in dedup or sum(bool(v) for v in el[3:6]) > sum(bool(v) for v in dedup[key][3:6]):
                            dedup[key]=el
                    ns=list(sorted(dedup.values(),key=lambda el: (el[1][1],el[1][0],square(el[1]))))
                    if not 2 <= len(ns) <= 160:
                        counts["candidate_count"]+=1
                        continue
                    x,y=act["x"],act["y"]
                    hits=[j for j,el in enumerate(ns) if el[1][0]<=x<el[1][2] and el[1][1]<=y<el[1][3]]
                    if not hits:
                        counts["no_hit"]+=1
                        continue
                    hits.sort(key=lambda j:square(ns[j][1]))
                    if len(hits)>1:
                        counts["multiple_hits"]+=1
                    inst=m["step_instructions"][i].decode(errors="replace")
                    prev=a[i-1]["action_type"] if i else ""
                    row={"app_group":sha256(app.encode()).hexdigest()[:16],"episode":eid,"step":i,
                         "overlap":len(hits)>1,"target":hits[0],
                         "x":[features(inst,el,w,h,prev) for el in ns]}
                    f.write(json.dumps(row,separators=(",",":"))+"\n")
                    counts["retained"]+=1
    print(dict(counts))

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("shards",nargs="+"); p.add_argument("--out",required=True)
    a=p.parse_args(); extract(a.shards,a.out)
