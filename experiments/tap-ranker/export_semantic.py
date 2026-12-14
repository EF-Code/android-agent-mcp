"""Export numeric splits without source package names, episode IDs, or raw UI data."""
import argparse
import json
import math
from contextlib import ExitStack
from pathlib import Path

from semantic import read
from train import partition

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("prior","fresh","out"):
        p.add_argument("--"+name,required=True)
    a=p.parse_args()
    prior=read(a.prior);fresh=read(a.fresh)
    previous_apps={r["app_group"] for r in prior}
    previous_episodes={r["episode"] for r in prior}
    subsets={
        "train":[r for r in prior if partition(r)=="train"],
        "validation":[r for r in prior if partition(r)=="validation"],
        "test":[r for r in fresh if r["app_group"] not in previous_apps and r["episode"] not in previous_episodes]
    }
    app_ids={}; episode_ids={}; assigned={}
    out=Path(a.out); out.mkdir(parents=True,exist_ok=True)
    with ExitStack() as stack:
        files={s:stack.enter_context((out/(s+".jsonl")).open("w")) for s in subsets}
        for s, rows in subsets.items():
            for r in rows:
                app=r["app_group"]; episode=r["episode"]; x=r["x"]
                assert assigned.setdefault(app,s)==s, "overlapping app group"
                assert 2<=len(x)<=160 and 0<=r["target"]<len(x)
                assert all(len(v)==46 and all(type(z) in (int,float) and math.isfinite(z) and 0<=z<=1 for z in v) for v in x)
                item=dict(app_group=app_ids.setdefault(app,len(app_ids)),
                          episode=episode_ids.setdefault(episode,len(episode_ids)),
                          step=r["step"],overlap=r["overlap"],target=r["target"],x=x)
                files[s].write(json.dumps(item,separators=(",",":"))+"\n")
    print({s:len(v) for s,v in subsets.items()})

if __name__=="__main__":
    main()
