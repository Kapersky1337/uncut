/** Matches literal fragments. All coordinates are half-open UTF-16 ranges. */
export type Passage = { id: string; text: string }
export type Span = { qStart: number; qEnd: number; start: number; end: number }
export type Match = { id: string; score: number; spans: Span[] }

type Word = { key: string; start: number; end: number }
type Posting = { doc: number; pos: number }
type Run = { q: number; s: number; n: number }
type Chain = { run: Run; weight: number; prev?: Chain }

function tokenize(text: string): Word[] {
  const out: Word[] = []
  for (const hit of text.matchAll(/[\p{L}\p{N}\p{M}]+(?:['’‘ʼ][\p{L}\p{N}\p{M}]+)*/gu)) {
    const key = hit[0].normalize('NFKC').toLowerCase().replace(/[’‘ʼ]/g, "'")
    out.push({ key, start: hit.index, end: hit.index + hit[0].length })
  }
  return out
}
const pair = (w: Word[], i: number) => w[i].key + ' ' + w[i+1].key

// Once a strong fragment is anchored, an adjacent short one can be useful.
// A jump far across a transcript must be supported by at least several words.
function jump(gap: number, unmatched: number): number {
  if (gap < 0 || gap > 24) return 2.65 + Math.min(.7, Math.log1p(Math.abs(gap)) / 15)
  return .35 + .38 * Math.log2(1 + gap) + .16 * Math.min(6, unmatched)
}
function overlaps(chain: Chain, s: number, n: number): boolean {
  for (let p: Chain | undefined = chain; p; p = p.prev) {
    if (p.run.s < s+n && s < p.run.s+p.run.n) return true
  }
  return false
}

// Longest weighted path in order of query ends. Source order is deliberately
// unconstrained. A path can never explain two excerpts with the same words.
function select(runs: Run[]): Run[] {
  if (runs.length > 220) {
    runs.sort((a,b) => b.n-a.n || a.q-b.q || a.s-b.s)
    runs.length = 220
  }
  runs.sort((a,b) => (a.q+a.n)-(b.q+b.n) || b.n-a.n || a.s-b.s)
  const chains: Chain[] = []
  let best: Chain | undefined
  for (const run of runs) {
    let choice: Chain = { run, weight: run.n }
    for (const previous of chains) {
      const a = previous.run
      const dq = run.q-a.q-a.n
      const trim = Math.max(0, -dq)
      const n = run.n-trim
      if (n < 2 || previous.weight+n <= choice.weight) continue
      const s = run.s+trim
      const weight = previous.weight+n-jump(s-a.s-a.n, Math.max(0,dq))
      if (weight <= choice.weight || overlaps(previous,s,n)) continue
      choice = { weight, run: {q: run.q+trim, s, n}, prev: previous }
    }
    chains.push(choice)
    if (!best || best.weight < choice.weight) best = choice
  }
  const found: Run[] = []
  for (let p = best; p; p = p.prev) found.push(p.run)
  return found.reverse()
}

// Retain isolated aligned words inside a short local edit, but never invent
// a match inside a long cut or across a reordering. Only accept exact words.
function bridge(runs: Run[], source: Word[], query: Word[]): Run[] {
  const out: Run[] = []
  for (const b of runs) {
    const a = out.at(-1)
    if (a) {
      const from = a.q+a.n, offset = a.s+a.n
      const gap = b.q-from
      if (gap > 0 && gap <= 6 && b.s-offset === gap) {
        for (let i=0; i<gap; i++) {
          const s = offset+i, q = from+i
          if (query[q].key !== source[s].key) continue
          if (!runs.some(r => r.s <= s && s < r.s+r.n)) out.push({q,s,n:1})
        }
      }
    }
    out.push(b)
  }
  const merged: Run[] = []
  for (const r of out) {
    const a = merged.at(-1)
    if (a && r.q === a.q+a.n && r.s === a.s+a.n) a.n += r.n
    else merged.push({...r})
  }
  return merged
}

function explain(id: string, source: Word[], query: Word[], seeds: Run[]): Match | undefined {
  const runs = bridge(select(seeds),source,query)
  const covered = runs.reduce((n,r) => n+r.n,0)
  const largest = runs.reduce((n,r) => Math.max(n,r.n),0)
  const fraction = covered / query.length
  // Permit a substantial partial match so both sources of a splice can surface.
  if (!((largest >= 4 && covered >= Math.min(query.length,6) && fraction >= .54)
      || (largest >= 3 && covered >= 8 && fraction >= .78)
      || (largest >= 8 && fraction >= .35))) return
  const score = fraction * (.82 + .18 * largest/covered)
  const spans = runs.map(({q,s,n}) => ({
    qStart: query[q].start, qEnd: query[q+n-1].end,
    start: source[s].start, end: source[s+n-1].end
  }))
  return {id, score: Math.min(1,score), spans}
}

/**
 * Index once per source collection. Passages are independent and require
 * distinct IDs. Queries of 4–512 word tokens are supported. Scores measure
 * literal coverage and contiguity, not attribution confidence.
 */
export function compile(passages: Passage[]): (query: string) => Match[] {
  const seen = new Set<string>()
  const postings = new Map<string,Posting[]>()
  const docs = passages.map(({id,text},doc) => {
    if (seen.has(id)) throw Error('Each source needs a unique ID.')
    seen.add(id)
    const words = tokenize(text)
    for (let pos=0; pos+1<words.length; pos++) {
      const k = pair(words,pos)
      const hits = postings.get(k)
      if (hits) hits.push({doc,pos})
      else postings.set(k,[{doc,pos}])
    }
    return {id,words}
  })

  return (text: string): Match[] => {
    const query = tokenize(text)
    if (query.length<4 || query.length>512) return []
    const votes = new Map<number,number>()
    const windows: {q: number; hits: Posting[]}[] = []
    for (let q=0; q+1<query.length; q++) {
      const hits = postings.get(pair(query,q))
      if (!hits || hits.length>4096) continue
      windows.push({q,hits})
      const weight = 1 / (1 + Math.log2(hits.length))
      let last = -1
      // Posting lists are sorted by source. One vote per source and query pair.
      for (const {doc} of hits) {
        if (doc===last) continue
        votes.set(doc,(votes.get(doc)??0)+weight)
        last=doc
      }
    }
    const shortlist = [...votes].sort((a,b) => b[1]-a[1] || a[0]-b[0]).slice(0,16)
    const candidates = new Map<number,Run[]>()
    for (const [doc] of shortlist) candidates.set(doc,[])
    for (const {q,hits} of windows) {
      for (const {doc,pos} of hits) {
        const seeds = candidates.get(doc)
        if (!seeds) continue
        const source = docs[doc].words
        let start=q, s=pos
        // Normally the preceding pair already emitted this same maximal run.
        if (q && pos && query[q-1].key===source[pos-1].key) {
          if ((postings.get(pair(query,q-1))?.length??0)<=4096) continue
          while (start>0 && s>0 && query[start-1].key===source[s-1].key) { start--; s-- }
        }
        let n=q+2-start
        while (start+n<query.length && s+n<source.length && query[start+n].key===source[s+n].key) n++
        seeds.push({q:start,s,n})
      }
    }
    const results: Match[] = []
    for (const [doc,seeds] of candidates) {
      if (!seeds.length) continue
      const candidate = explain(docs[doc].id,docs[doc].words,query,seeds)
      if (candidate) results.push(candidate)
    }
    return results.sort((a,b) => b.score-a.score).slice(0,5)
  }
}
