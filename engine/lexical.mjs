// Post-hoc comparison to a simple bag-of-words retriever. No engine tuning.
// Okapi BM25 with positive Robertson/Sparck Jones IDF, repeated query terms
// counted repeatedly. No stemming or stopword removal. Fixed k1=1.2, b=.75.
import {readFileSync} from 'node:fs'
import {compile} from './index.ts'

const {documents,positive,absent}=JSON.parse(readFileSync(0,'utf8'))
const words=text=>Array.from(
  text.matchAll(/[\p{L}\p{N}\p{M}]+(?:['’‘ʼ][\p{L}\p{N}\p{M}]+)*/gu),
  hit=>hit[0].normalize('NFKC').toLowerCase().replace(/[’‘ʼ]/g,"'")
)
const docs=documents.map(({id,paragraphs})=>({id,text:paragraphs.flat().join(' ')}))
const N=docs.length, k1=1.2, b=.75
const index=new Map()
const lengths=docs.map(({text},i)=>{
  const terms=words(text)
  for(const word of terms){
    if(!index.has(word))index.set(word,new Map())
    const postings=index.get(word)
    postings.set(i,(postings.get(i)??0)+1)
  }
  return terms.length
})
const avg=lengths.reduce((a,b)=>a+b,0)/N
function bm25(query){
  const scores=new Float64Array(N)
  for(const term of words(query)){
    const postings=index.get(term)
    if(!postings) continue
    const idf=Math.log(1+(N-postings.size+.5)/(postings.size+.5))
    for(const [doc,freq] of postings){
      const denominator=freq+k1*(1-b+b*lengths[doc]/avg)
      scores[doc]+=idf*freq*(k1+1)/denominator
    }
  }
  return docs.map(({id},i)=>({id,score:scores[i]}))
    .filter(hit=>hit.score>0).sort((a,b)=>b.score-a.score)
}
const search=compile(docs)
const comparisons={both:0,uncutOnly:0,bm25Only:0,neither:0}
let top5=0,abstain=0
for(const {id,text} of positive){
  const lexical=bm25(text)
  if(!lexical.length)abstain++
  if(lexical.slice(0,5).some(hit=>hit.id===id))top5++
  const b=lexical[0]?.id===id,u=search(text)[0]?.id===id
  comparisons[u?b?'both':'uncutOnly':b?'bm25Only':'neither']++
}
console.log(JSON.stringify({
  method:'BM25',postHoc:true,k1,b,
  count:positive.length,top1:comparisons.both+comparisons.bm25Only,top5,abstain,
  top1Comparisons:comparisons,
  sourceWithheldReturns:{queries:absent.length,bm25:absent.filter(q=>bm25(q).length>0).length}
},null,2))
