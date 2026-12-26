# Uncut · local quotation search

Uncut finds literal fragments of a quote across a collection you supply. It returns the original character ranges in reading order, even if the fragments changed places. Run it in the browser or in Node with no network connection, model or runtime dependency.

```ts
import {compile} from './index.ts'

const text = 'We can launch on Friday if the tests pass. Otherwise the date will move.'
const query = 'We can launch on Friday … Otherwise the date will move.'
const search = compile([{ id: 'meeting', text }])
const [match] = search(query)
const [a, b] = match.spans
console.log(text.slice(a.end, b.start)) // ' if the tests pass. '
```

## Reading a match

Use a unique string ID per passage. Index once and search repeatedly. A query returns up to five matches in decreasing fit, or an empty array if evidence is weak or the query falls outside 4–512 tokens. The evaluation covers 10–100 words.

Each span maps `query.slice(qStart, qEnd)` to `text.slice(start, end)`. These are half-open UTF-16 ranges into the untouched strings. Spans follow the **query**. If the second span starts earlier in the source, read it as a jump back. To recover omitted words, sort a copy of the spans by source position and inspect the intervening text. Inspect query gaps separately for unmatched words. A gap on both sides can indicate a replacement. Check the displayed text before drawing a conclusion.

* The index uses Unicode letters, numbers and marks with internal apostrophes. It applies NFKC and lowercase to each word, and folds common apostrophe variants. Other punctuation and spaces separate tokens. This can obscure meaningful symbols such as a minus sign.
* Adjacent word pairs vote for passages with more weight for rare pairs. Pairs with over 4,096 occurrences are skipped as seeds. The top 16 passages contribute up to 220 long matching runs each. A dynamic program chains runs with penalties for gaps and reversals, avoiding reuse of the same source words. A final pass recovers equal words inside short, aligned edits.
* Score equals `(0.82 × covered words + 0.18 × longest run) / query words`. A score of 1 means all normalized words appear together. Scores describe text overlap only. Ties retain the shortlist order, with equal votes resolved by passage order. Partial results may expose two sources of a splice.
* Repeated lines, very short fragments, edge edits, paraphrase, unsegmented scripts and boilerplate are difficult. The search is bounded and heuristic. Multiple equally good positions inside a passage produce one alignment. Missing context, speaker identity, authorship, intent and truth all require separate checks.

## Real quotations

The [selection plan](protocol.md) fixed the matcher, seed, corpus size and primary comparisons before retrieval results were examined. [Stanford QUOTUS](https://snap.stanford.edu/quotus/) contains automatically aligned quotations from media coverage of White House events. We sampled 62 of 4,525 transcripts, totaling 198,666 transcript words, and tested all 1,965 eligible distinct quote and source pairs in that sample. The quotes came from 54 of the 62 transcripts. The references identify transcripts, which can contain many speakers.

| Retrieval method | Correct first transcript | Wrong first | No result |
|---|---:|---:|---:|
| Literal case-sensitive substring | 91 | 0 | 1,874 |
| Contiguous normalized words | 1,054 | 1 | 910 |
| BM25, added after the primary run | 1,867 | 98 | 0 |
| Uncut | 1,960 | 4 | 1 |

Uncut recovered the designated transcript for **906 of 910** pairs where the normalized sequence was absent from that transcript. A mismatch can come from transcription differences, punctuation conventions or editing. The provenance of the change is unknown. The literal baseline is especially sensitive to casing in the supplied data. The additional BM25 comparison uses the same word normalization, positive IDF, k1 = 1.2 and b = 0.75. BM25 alone was correct on two cases, Uncut alone on 95. Neither matched on three.

* The reference appeared in Uncut's first five on 1,963 cases. There were 87 queries with multiple candidates and two ties at the top.
* Mean per-query F1 for the set of source words in the returned spans was **0.98467** over 1,965 cases. For each query, compare the source word positions overlapped by the first result against QUOTUS's nonnegative paragraph and word positions, ignoring punctuation-only tokens. Wrong or absent first results score zero. This measures word coverage and location. It cannot measure edit intent or the sequence of the cuts.
* With the labeled transcript outside the index, Uncut still suggested a candidate for **19 of 500** queries. Similar phrases can recur across events. Use a candidate as an invitation to inspect the text. BM25 ranks whenever any token overlaps and has no rejection threshold here.
* On one arm64 Mac with Node 24.15.0, indexing took 103 ms. Median search took 0.216 ms, with a 95th percentile of 1.913 ms. These are in-process timings from one pass through the positive queries, excluding loading, rendering and networking. Times will vary.
* In a separate **generated** test, each of the 62 transcripts supplied a central 24-word window. Omission, reversal and single-word replacement each passed 62 of 62 checks for the selected document and both exact boundaries on each side. These scripted edits use two eight-word anchors each.

QUOTUS selected quotes that had already been matched automatically. It favors recoverable examples. Different versions of one quote can be closely related, and repeated language can make more than one source plausible. This is a small closed collection from a single domain. Generalization to web search or arbitrary statements remains untested.

## Reproduce

Use Node 24 and Python 3. The Python reader streams the two compressed archives and passes the selected data directly to Node. Never distribute the archives or the intermediate stream with the app. From this directory run

```sh
node --test index.test.mjs
mkdir -p qa
curl -fSL https://snap.stanford.edu/quotus/srcdata/quotes_json.tar.gz -o qa/quotes_json.tar.gz
curl -fSL https://snap.stanford.edu/quotus/srcdata/transcripts.tar.gz -o qa/transcripts.tar.gz
shasum -a 256 qa/*.tar.gz index.ts
python3 prepare.py | node benchmark.mjs
python3 prepare.py | node lexical.mjs
```

Compare the counts to [results.json](results.json) and [lexical.json](lexical.json). The reader replaces malformed UTF-8 bytes. No selected positive or withheld query text contained replacement characters in this run. Archive and engine SHA-256 digests were

```text
3bbbf30d970519026359c19943c3cc1abc2dab60de93c701b8ca55f034c38155  qa/quotes_json.tar.gz
6fa41d7ff724acabd1889eb23c4e44f05fa9e2877485dc858ec97f18a14bd27c  qa/transcripts.tar.gz
2451f4e74808fa8cede2bb07181ff1a0b05f0671de2656f991b7e42f06025f73  index.ts
```

**Data credit** — Vlad Niculae, Caroline Suen, Justine Zhang, Cristian Danescu-Niculescu-Mizil and Jure Leskovec. [QUOTUS: The Structure of Political Media Coverage as Revealed by Quoting Patterns](https://snap.stanford.edu/quotus/), WWW 2015. See the [quotation schema](https://snap.stanford.edu/quotus/srcdata/quotes_json-readme.txt) and [transcript schema](https://snap.stanford.edu/quotus/srcdata/transcripts-readme.txt).
