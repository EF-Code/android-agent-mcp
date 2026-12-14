# Tiny tap ranker: offline pilot

This experiment ranks visible clickable elements against an explicit step
instruction. It does not generate instructions, call the MCP server, dispatch
taps, or enable any runtime behavior. Its output is a ranked suggestion.

## Data and reproduction

The source is the Apache-2.0 [Google Research AndroidControl release](https://github.com/google-research/google-research/tree/master/android_control).
Download byte ranges 0–167772159 (shards 00–03) and 0–100663295 (04–11)
from storage.googleapis.com/gresearch/android_control/android_control-000NN-of-00020
into 00.gz through 11.gz. Verify HTTP 206 and the hashes in
shard-prefixes.sha256. Only complete records in those gzip prefixes are used.
The subset is not the official benchmark split. No screenshots, raw accessibility
text, or instructions are distributed here.

```sh
python -m pip install -r requirements.txt
python extract.py /path/to/shards/{00,01,02,03,04,05,06,07,08,09,10,11}.gz --out /tmp/features.jsonl
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python train.py /tmp/features.jsonl --out results
python -m unittest -v
node rank.mjs results/tap-ranker.tpr /tmp/features.jsonl > /tmp/scores.jsonl
```

The extractor uses active-task traces, assigns each episode to its dominant
clickable application package, and discards candidates from other packages.
For an example to enter the benchmark there must be 2–160 distinct visible,
enabled clickable candidate rectangles and at least one containing the
demonstrated coordinate. The smallest containing rectangle is the proxy label.
An unambiguous-only analysis excludes overlapping labels. Tabs, coordinates,
package identities, and generated labels are not model input as raw text; the
model uses relative geometry, UI flags, class indicators, lexical match features
and previous action type. App and episode labels are not fed to the model.
The split groups by dominant package, not by app title or category; the model
cannot establish equivalent labels for visually distinct correct actions.

## Results

The 937-parameter MLP stores int8 weights and FP32 biases and scale factors.
Weight file: 1,026 bytes. Compute after unpacking is floating-point.
Training had 887 target decisions from 122 package groups. Validation used
170 from 35 groups. Test used 174 from 33 previously unseen groups.

| System | Test top-1 | Test top-3 |
|--|--:|--:|
| First candidate | 15/174 | 49/174 |
| Lexical rules | 83/174 | 108/174 |
| Linear | 86/174 | 124/174 |
| FP32-weight MLP | 86/174 | 118/174 |
| Int8-weight MLP | 84/174 | 119/174 |

App-clustered bootstrap interval for int8 minus lexical top-1:
−8.8 to +8.2 percentage points. Not a demonstrated improvement.
Using each model's own validation-set margin threshold, the int8 MLP
got 59/75 accepted predictions right (79%, 43% coverage); lexical rules got
51/63 right (81%, 36% coverage). These are not matched-risk comparisons.
Host NumPy p95 was ~9 µs for scoring precomputed features and taking argmax.
It does not include UI tree capture, feature extraction, transport, dispatch or
app response time. No end-to-end Android latency claim is supported.

Do not promote to autonomous taps on this evidence. Next: evaluate shadow-only
predictions on fresh emulator workflows using the real MCP input format; measure
coverage at a fixed error limit including screen states with no safe candidate.
If improving offline ranking first, target steps without a literal label match,
and hold out a new app cohort before comparing semantic features.
