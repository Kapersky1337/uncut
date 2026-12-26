"""Stream Stanford QUOTUS archives into benchmark.mjs. No extracted files."""
from pathlib import Path
import codecs
import json
import sys
import tarfile

SEED = 20261226
BUDGET = 200_000
BASE = Path(sys.argv[1] if len(sys.argv)>1 else 'qa')


def records(name, member):
    """Decode one top-level JSON field at a time, keeping RAM bounded."""
    decoder = json.JSONDecoder()
    with tarfile.open(BASE / name, 'r|gz') as archive:
        for item in archive:
            if item.name != member:
                continue
            stream = codecs.getreader('utf-8')(archive.extractfile(item), errors='replace')
            chunk, cursor, eof = '', 0, False
            while True:
                if len(chunk)-cursor < 16384 and not eof:
                    more = stream.read(262144)
                    if not more:
                        eof = True
                    chunk = chunk[cursor:] + more
                    cursor = 0
                while cursor < len(chunk) and chunk[cursor] in ' \t\n\r{,':
                    cursor += 1
                if chunk[cursor:cursor+1] == '}':
                    return
                try:
                    key, at = decoder.raw_decode(chunk, cursor)
                    while at < len(chunk) and chunk[at] in ' \r\n\t:':
                        at += 1
                    value, cursor = decoder.raw_decode(chunk, at)
                except json.JSONDecodeError:
                    if eof:
                        raise
                    more = stream.read(262144)
                    eof = not more
                    chunk = chunk[cursor:] + more
                    cursor = 0
                    continue
                yield key, value
    raise ValueError(f'Missing JSON archive member {member}')


def transcripts():
    yield from records('transcripts.tar.gz', 'transcripts/transcripts.json')


def shuffled(values):
    state = SEED
    for i in range(len(values)-1, 0, -1):
        state ^= (state << 13) & 0xffffffff
        state ^= state >> 17
        state ^= (state << 5) & 0xffffffff
        j = state % (i+1)
        values[i], values[j] = values[j], values[i]
    return values


def main():
    lengths = {k: sum(len(p['words']) for p in v['paragraphs']) for k,v in transcripts()}
    ids, count = [], 0
    for k in shuffled(sorted(lengths)):
        if count + lengths[k] > BUDGET:
            break
        ids.append(k)
        count += lengths[k]
    allowed = set(ids)
    selected = {k: [p['words'] for p in v['paragraphs']] for k,v in transcripts() if k in allowed}
    cases, absent, seen = [], [], set()
    for _,cluster in records('quotes_json.tar.gz', 'quotes_json/quotes.json'):
        identity = cluster['Src']
        for quote in cluster['Quotes'].values():
            text = quote['Text']
            if not (10 <= len(text.split()) <= 100) or (identity,text) in seen:
                continue
            seen.add((identity,text))
            if identity not in allowed:
                if identity in lengths:
                    absent.append(text)
                continue
            paragraphs = quote['PNums'].split(',')
            alignments = quote['Align'].split(';')
            positions = []
            if len(paragraphs) == len(alignments):
                for p,indices in zip(paragraphs,alignments):
                    for word in indices.split(','):
                        if p.isdigit() and word.isdigit():
                            positions.append([int(p),int(word)])
            cases.append(dict(id=identity, text=text, positions=positions))

    # Keep the original candidate ordering for deterministic tie resolution.
    json.dump(dict(seed=SEED, rawWords=count, collection=len(lengths),
                   documents=[dict(id=k,paragraphs=selected[k]) for k in ids],
                   positive=cases, absent=shuffled(absent)[:500]), sys.stdout)


if __name__ == '__main__':
    main()
