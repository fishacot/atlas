import {readFileSync, writeFileSync} from 'node:fs'
import {scenario,replay} from './scenario.mjs'
import {Store} from './store.mjs'
import {Worker} from './worker.mjs'
import {askDeadline} from './agent.mjs'
import {search} from './search.mjs'

const data=scenario()
const log=JSON.parse(readFileSync(new URL('run/measure.json',import.meta.url),'utf8'))
const read=async post=>{
  const result=log.find(r=>r.post.id===post.id)
  if (!result || JSON.stringify(result.post)!==JSON.stringify(post)) throw Error('Повторите measure.mjs для '+post.id)
  return result
}
const store=new Store()
const worker=new Worker(store,data.context,read)
const actual=[]
const errors=[]
await replay(data,async(p,now)=>{
  const step=await worker.accept(p,now)
  actual.push({id:p.id,action:step.fact.action,changes:step.updates.map(r=>r.id),arrivals:step.plans.map(r=>r.arrival)})
  if(step.fact.action==='review') errors.push(p.id)
})
const report={actual,errors}
const save=()=>writeFileSync(new URL('run/check.json',import.meta.url),JSON.stringify(report,null,2))
save()
console.log('На проверку',errors)
if (!process.argv.includes('--skip-tool')) {
  for (const hidden of [false,true]) {
    const subset=new Store()
    const w=new Worker(subset,data.context,read)
    await replay(data,(p,now)=>hidden && (p.id==='p01' || p.repost_of==='p01') ? null : w.accept(p,now),6)
    const anchor=subset.rows().at(-1).post
    const result=await askDeadline(subset,anchor)
    const key=hidden?'hidden':'visible'
    report[key]=result
    console.log(key,result.answer,result.trace.map(s=>s.tool))
    save()
    subset.close()
  }
}
if (!process.argv.includes('--skip-embed')) {
  report.ranking=[]
  for (const query of ['Где фестиваль Свет в парке Луч?', 'До какого времени можно войти?', 'Проход без ступенек через галерею']) {
    const lexical=(await search(store,query)).map(p=>p.id)
    const combined=(await search(store,query,{semantic:true})).map(p=>p.id)
    report.ranking.push({query,lexical,combined})
    console.log(query,lexical,combined)
    save()
  }
}
store.close()
if(errors.length)process.exitCode=1
