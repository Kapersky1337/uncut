import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from './index.ts'

const before='We could finish the entire prototype by Friday'
const middle='only if the parts arrive and all tests pass'
const after='Otherwise we need another full week to complete it'
const text='🎤 '+before+', '+middle+'. '+after+'.'
const search=compile([{id:'one',text},{id:'two',text:'Everyone on the team was expecting a different question today.'}])
function pairs(query) {
  const [match]=search(query)
  assert.equal(match.id,'one')
  assert.ok(match.score > 0 && match.score <= 1)
  return match.spans.map(r=>[query.slice(r.qStart,r.qEnd),text.slice(r.start,r.end)])
}
test('UTF-16 offsets survive quotes, emoji and punctuation',()=>{
  const q='🌒 “'+before.toUpperCase().replace('THE','THE,')+'!”'
  assert.equal(search(q)[0].score,1)
  assert.deepEqual(pairs(q),[[q.slice(4,-2),before]])
})
test('reinstates skipped words with both original ranges preserved',()=>{
  const q=before+' … '+after
  assert.deepEqual(pairs(q),[[before,before],[after,after]])
  const [a,b]=search(q)[0].spans
  assert.equal(text.slice(a.end,b.start),', '+middle+'. ')
})
test('backward source jumps remain in query order',()=>{
  const q=after+' / '+before
  assert.deepEqual(pairs(q),[[after,after],[before,before]])
  const [a,b]=search(q)[0].spans
  assert.ok(a.start>b.start && a.qStart<b.qStart)
})
test('insertions and substitutions are not silently accepted',()=>{
  const q='We could never finish the entire prototype by Friday'
  assert.deepEqual(pairs(q),[['We could','We could'],['finish the entire prototype by Friday','finish the entire prototype by Friday']])
  const change=(before+' '+middle).replace('Friday','Monday')
  const [a,b]=search(change)[0].spans
  assert.equal(change.slice(a.qEnd,b.qStart).trim(),'Monday')
  assert.equal(text.slice(a.end,b.start),' Friday, ')
})
test('single dropped negation remains a source gap',()=>{
  const query='The new operator is expected to change these settings manually'
  const source=query.replace('expected','not expected')
  const [a,b]=compile([{id:'x',text:source}])(query)[0].spans
  assert.equal(source.slice(a.end,b.start),' not ')
})
test('two-source splice can surface both passages',()=>{
  const second='Everyone on the team was expecting a different question today'
  assert.deepEqual(new Set(search(before+' '+second).map(m=>m.id)),new Set(['one','two']))
})
test('abstains on weak, empty or unrelated evidence',()=>{
  for (const q of ['','🪸?!','We could','We could measure the quality of coastal light by a different method','word '.repeat(513)]) {
    assert.deepEqual(search(q),[])
  }
})
test('duplicate IDs rejected, shared phrases stay tied',()=>{
  assert.throws(()=>compile([{id:'x',text},{id:'x',text}]))
  const hits=compile([{id:'x',text},{id:'y',text}])(before)
  assert.deepEqual(hits.map(m=>m.score),[1,1])
})
test('repeated query cannot reuse source evidence',()=>{
  const q=before+' '+before
  assert.equal(search(q)[0].spans.length,1)
  assert.equal(search(q)[0].score,.5)
})
test('Unicode combining characters and apostrophes preserve raw slices',()=>{
  const source="Belén’s name was printed on the blue sheet"
  const q="Bele\u0301n's name was printed on the blue sheet"
  const [r]=compile([{id:'u',text:source}])(q)[0].spans
  assert.equal(r.qEnd,q.length)
  assert.equal(r.end,source.length)
})
test('repeated vocabulary, moved fragments and edits preserve evidence invariants',()=>{
  let seed=83019
  const random=limit=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed%limit
  }
  const vocabulary=['the','to','a','to','blue','red','café','fern','sleet','rain','moss']
  let returned=0
  for(let i=0;i<250;i++){
    const tokens=Array.from({length:100},()=>vocabulary[random(vocabulary.length)])
    const source=tokens.join(' ')
    const a=random(50),b=random(70)
    const query=[...tokens.slice(a,a+12),'inserted',...tokens.slice(b,b+10)].join(' ')
    const [hit]=compile([{id:'s',text:source}])(query)
    if(!hit)continue
    returned++
    const visited=[]
    let cursor=0
    for(const r of hit.spans){
      assert.ok(r.qStart>=cursor && r.qEnd>r.qStart && r.qEnd<=query.length)
      assert.ok(r.start>=0 && r.end>r.start && r.end<=source.length)
      assert.equal(query.slice(r.qStart,r.qEnd),source.slice(r.start,r.end))
      assert.ok(visited.every(v=>r.end<=v.start||r.start>=v.end))
      cursor=r.qEnd
      visited.push(r)
    }
  }
  assert.equal(returned,250)
})
