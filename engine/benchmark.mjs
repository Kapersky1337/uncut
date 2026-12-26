// The local QA dataset is piped in and never bundled in the engine or report.
import {readFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import {compile} from './index.ts'

const {seed,rawWords,collection,documents,positive,absent}=JSON.parse(readFileSync(0,'utf8'))
if (!documents.length || !positive.length) throw Error('No evaluation cases were decoded.')
const words=text=>Array.from(text.matchAll(/[\p{L}\p{N}\p{M}]+(?:['’‘ʼ][\p{L}\p{N}\p{M}]+)*/gu))
const normalized=text=>' '+words(text).map(hit=>hit[0].normalize('NFKC').toLowerCase().replace(/[’‘ʼ]/g,"'")).join(' ')+' '
const docs=documents.map(({id,paragraphs})=>{
  const positions=[]
  let text=''
  for(const [p,paragraph] of paragraphs.entries()){
    for(const [i,w] of paragraph.entries()){
      if(text)text+=' '
      const start=text.length
      text+=w
      if(/[\p{L}\p{N}]/u.test(w))positions.push({key:p+'-'+i,start,end:text.length})
    }
  }
  return {id,text,normalized:normalized(text),positions}
})
const byId=new Map(docs.map(doc=>[doc.id,doc]))
const now=performance.now()
const search=compile(docs.map(({id,text})=>({id,text})))
const compileMs=performance.now()-now
const methods=['literal','normalized','uncut']
const counter=()=>Object.fromEntries(methods.map(k=>[k,{top1:0,abstain:0,wrong:0}]))
const all=counter(),edited=counter()
const timing=Object.fromEntries(methods.map(k=>[k,[]]))
let editedN=0,spanN=0,f1=0,uniqueTop=0,tied=0,multiple=0,top5=0
function timed(name,f){
  const start=performance.now()
  const result=f()
  timing[name].push(performance.now()-start)
  return result
}
for(const {id,text,positions} of positive){
  const literal=timed('literal',()=>docs.filter(d=>d.text.includes(text)))
  const exact=timed('normalized',()=>{
    const normalizedQuery=normalized(text)
    return docs.filter(d=>d.normalized.includes(normalizedQuery))
  })
  const ranked=timed('uncut',()=>search(text))
  const nonliteral=!exact.some(d=>d.id===id)
  if(nonliteral)editedN++
  for(const [key,hits] of Object.entries({literal,normalized:exact,uncut:ranked})){
    const status=!hits.length?'abstain':hits[0].id===id?'top1':'wrong'
    all[key][status]++
    if(nonliteral)edited[key][status]++
  }
  if(ranked.length>1) multiple++
  const isTie=ranked.length>1&&ranked[0].score===ranked[1].score
  if(isTie)tied++
  if(!isTie&&ranked[0]?.id===id) uniqueTop++
  if(ranked.some(r=>r.id===id)) top5++
  const doc=byId.get(id)
  const truth=new Set(positions.map(([p,i])=>p+'-'+i))
  const reference=doc.positions.filter(t=>truth.has(t.key))
  if(!reference.length)continue
  spanN++
  if(ranked[0]?.id!==id) continue
  const predicted=doc.positions.filter(t=>ranked[0].spans.some(s=>s.start<t.end&&s.end>t.start))
  const intersection=predicted.filter(t=>truth.has(t.key)).length
  f1+=2*intersection/(reference.length+predicted.length)
}

const absentResults={queries:absent.length,literal:0,normalized:0,uncut:0}
for(const q of absent){
  const n=normalized(q)
  if(docs.some(d=>d.text.includes(q))) absentResults.literal++
  if(docs.some(d=>d.normalized.includes(n))) absentResults.normalized++
  if(search(q).length) absentResults.uncut++
}

// Three artificial operation controls on each long-enough speech. Slices are
// constructed using character offsets without changing original punctuation.
const controls={casesPerOperation:0,omission:0,reversal:0,replacement:0}
for (const {id,text} of docs){
  const tokens=words(text)
  if(tokens.length<24)continue
  controls.casesPerOperation++
  const at=Math.floor((tokens.length-24)/2)
  const part=start=>{
    const first=tokens[at+start],last=tokens[at+start+7]
    const a=first.index,b=last.index+last[0].length
    return {start:a,end:b,text:text.slice(a,b)}
  }
  const a=part(0),b=part(16),c=part(9)
  function check(first,second,sep){
    const query=first.text+sep+second.text
    const hit=search(query)[0]
    if(hit?.id!==id||hit.spans.length!==2)return false
    const [x,y]=hit.spans
    return x.start===first.start&&x.end===first.end&&y.start===second.start&&y.end===second.end
      && x.qStart===0&&x.qEnd===first.text.length&&y.qStart===first.text.length+sep.length&&y.qEnd===query.length
  }
  if(check(a,b,' … '))controls.omission++
  if(check(b,a,' '))controls.reversal++
  if(check(a,c,' insertedplaceholder '))controls.replacement++
}
const percentiles=Object.fromEntries(methods.map(name=>{
  const t=timing[name].sort((a,b)=>a-b)
  const p=f=>Math.round(t[Math.floor((t.length-1)*f)]*1000)/1000
  return [name,{p50:p(.50),p95:p(.95)}]
}))
console.log(JSON.stringify({
  corpus:{seed,collection,indexed:docs.length,words:rawWords,distinctQuotedSources:new Set(positive.map(p=>p.id)).size},
  real:{count:positive.length,all,top5,multiple,tied,uniqueTop,nonContiguous:{count:editedN,edited},
    alignedCases:spanN,meanSourceWordF1:Number((f1/spanN).toFixed(5))},
  sourceWithheldReturns:absentResults,generated:controls,
  timingMs:{node:process.version,platform:process.platform,arch:process.arch,compile:Math.round(compileMs),queries:percentiles}
},null,2))
