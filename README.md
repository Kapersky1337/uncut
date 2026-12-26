# Uncut

**Hear what got cut from a clip. See the words missing from a quote.** By [Zeel Patel](https://github.com/Kapersky1337).

[Try a clip](https://kapersky1337.github.io/uncut/) · [Try a quote](https://kapersky1337.github.io/uncut/#quote) · [Inspect the text benchmark](engine/README.md) · [Inspect the audio tests](qa/stress.mjs)

[![Uncut maps a 7.38-second test edit onto a 17.11-second NASA recording. Two gaps total 9.73 seconds.](docs/preview.png)](https://kapersky1337.github.io/uncut/)

## Try it

**Clip** · Press **Play clip** and then **Gap 1**. You can hear the first missing exchange. Press **Try a reordered edit** and follow the crossing ribbons. Click either waveform to start there. The sample is an intentional test edit of NASA radio audio.

**Quote** · Read the promise about free service, then read the orange words. They change how long the offer lasts. The example is fictional. Paste a quote and the original article, or use **Find in transcripts** to search a folder’s worth of TXT, SRT or WebVTT files. Choose among candidate sources. Caption timestamps identify the start of the relevant cue.

**Save comparison** · Download a PNG of the result. A quote card includes the quote and excerpts of the source, which may be shortened. An audio card contains the map without the sound. File names are omitted. Check what the image reveals before you pass it on.

You supply the source material. Uncut cannot search the entire internet for an original video. The demo can be saved as a [single HTML file](docs/index.html) and opened offline. Files are processed in the browser. There is no sign-in, tracking script, upload service or remote model. Visiting the hosted page contacts GitHub Pages. External links open their respective sites.

## How the comparison works

- **Sound.** [align.ts](src/align.ts) takes mono PCM at 12 kHz. It computes a 32-band log spectrum over 512-sample Hann windows at 16 ms intervals. Four sets of spectral and temporal comparisons vote for candidate offsets. Local waveform correlations check those offsets, estimate boundaries and split low-correlation interiors. A forward jump between adjacent matches in the clip suggests an omission. Overlaps, reverse jumps and intervals without clear sound on both tracks are handled separately. The browser decodes files locally and runs alignment in a worker.
- **Words.** The [text engine](engine/index.ts) weights unusual adjacent words, retrieves candidate passages and chains matching spans. Character offsets point into the original source. Backward jumps retain quote order. Punctuation, symbols and case are ignored during search. This can conceal a meaningful change such as a minus sign.
- **Interpretation.** A match is evidence of shared sound or language. It cannot establish authenticity, speaker, attribution, intent or the reason for an edit. A recording can be missing, mislabeled or itself edited. Repeated audio or boilerplate can point to the wrong occurrence. Inspect the full source.

Browser support varies by codec. Try WAV for comparison if video import fails. The app accepts clips up to 2 minutes, sources up to 45 minutes, and 160 MB per file. Large files can exceed available browser memory, particularly on phones. Use the same recording at normal speed. Tiny edits, retiming, pitch changes, layered audio, re-recordings, noise and silence can all break or obscure matches. Text search accepts 4–512 words per query and up to 100 files totaling 2.4 MB. Editing the displayed source switches to that text alone.

## What worked and where it failed

### Audio

Across **200 generated three-part edits of just two recordings**, Uncut recovered all three fragments and the expected jumps in 199 cases. It recovered 598 of 600 individual fragments. Cross-checking the same edits against the other recording produced zero candidate regions in 200 comparisons. The sources were also used during development. This test measures controlled edits on known audio. It does **not** estimate accuracy on social video.

| Length of each part | Added noise | Complete maps | Matched parts |
|---|---|---:|---:|
| 0.65 s | None | 50 / 50 | 150 / 150 |
| 1.35 s | None | 49 / 50 | 148 / 150 |
| 2.65 s | None | 50 / 50 | 150 / 150 |
| 2.65 s | Uniform ±0.0045 | 50 / 50 | 150 / 150 |

The [seeded harness](qa/stress.mjs) takes one part from each third of a recording, varies the start points, applies gain 0.73, and sometimes reverses the order of the three parts. It requires every start and end on both timelines to be within 85 ms. Complete maps also require exactly three matches and both expected jumps. [Recorded results](qa/stress.json).

[Additional regression tests](qa/audio.mjs) cover two deliberate cuts, reordering, an unrelated recording, silence, noise, MP3 encoding, a repeated passage, overlap, replacement and a 12-minute synthetic background with the 17-second recording inserted at 586.37 seconds. The two gaps in the demo are 5.46 and 4.27 seconds by construction.

### Text

On 1,965 eligible quote and transcript pairs drawn from a 62-transcript sample of [Stanford QUOTUS](https://snap.stanford.edu/quotus/), the labeled transcript ranked first 1,960 times. A BM25 baseline added after the primary run returned 1,867 correct first results. Contiguous normalized word search returned 1,054. **When the labeled source was withheld, Uncut still suggested a candidate for 19 of 500 queries.** The collection contains automatically aligned quotes and favors retrievable examples. These results apply to this sample. See the [protocol](engine/protocol.md), [counts](engine/results.json), [BM25 comparison](engine/lexical.json) and [reproduction instructions](engine/README.md). No Stanford corpus files are distributed here.

## Reproduce locally

Use Node 24, npm, FFmpeg with libx264 and an installed Chrome browser. The browser suite runs against Chrome and Playwright WebKit. It checks playback, downloads, subtitle search, WAV imports, and AAC inside an MP4 in Chrome. It uses a generated solid-color video test pattern and NASA audio. It never opens a camera or microphone.

```sh
npm ci
npx playwright install webkit
npm test
node qa/stress.mjs
```

Open `dist/index.html` in a browser. For just the app, use `npm run build`. To refresh the checked-in Pages file from source, use `npm run pages`. The [text benchmark](engine/README.md) is a separate download and run.

## Credits

NASA is the source of the underlying [Apollo 13 mission radio](https://www.nasa.gov/wp-content/uploads/2015/01/574928main_houston_problem.mp3) and [Apollo 11 launch countdown](https://www.nasa.gov/wp-content/uploads/2015/01/590320main_ringtone_apollo11_countdown.mp3) from [Historical Sounds](https://www.nasa.gov/historical-sounds/). The WAV copies are resampled. The app makes deliberate test edits for illustration. No NASA endorsement is implied.

The text evaluation uses QUOTUS by Vlad Niculae, Caroline Suen, Justine Zhang, Cristian Danescu-Niculescu-Mizil and Jure Leskovec (WWW 2015).
