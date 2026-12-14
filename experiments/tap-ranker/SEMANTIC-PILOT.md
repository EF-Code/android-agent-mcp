# Semantic features for Android tap ranking

On new AndroidControl shard prefixes (12–19, first 192 MiB each), evaluated
437 eligible decisions across 107 app groups absent from the previous pilot.
All app groups or episodes observed in the previous pilot were excluded from
the new test cohort. Models were fit on the same 887 old training decisions;
the old validation set was not used to select this external cohort.

The 46-feature linear ranker adds three features each for label, accessibility
description and resource-name suffix: two normalized overlaps between fixed
semantic groups, and character trigram Jaccard similarity. The fixed concept
table and source attribution are in the implementation. Prior numeric features
and labels are otherwise unchanged. The quantized weight file is 59 bytes;
this excludes the runtime, the lexicon, and all feature extraction code.

| Method | Top-1 on unseen apps | Top-3 on unseen apps |
|---|---:|---:|
| Lexical rule | 179/437 | 240/437 |
| Original int8 MLP | 193/437 | 271/437 |
| Same linear model, original 37 features | 205/437 | 279/437 |
| Linear + semantic features (59-byte int8 checkpoint) | 207/437 | 286/437 |

The same linear model without semantic features closes most of the gap.
The paired, app-cluster bootstrap interval for top-1 improvement over this
ablation is −1.4 to +2.4 percentage points. On the 204 examples without
literal token overlap across all candidates, semantic top-1 is 48 versus
47; top-three is 99 versus 94. These results do not establish broad semantic
generalization. This is an offline shortlist model, not a tap controller.
No device, accessibility-capture or end-to-end latency tests were run.

Data: Google Research [AndroidControl](https://github.com/google-research/google-research/tree/master/android_control)
(Apache-2.0; Copyright 2024 The Google Research Authors). See Li et al.,
[On the Effects of Data Scale on UI Control Agents](https://arxiv.org/abs/2406.03679).
The 46-feature dataset is separate from the original 37-feature split.
