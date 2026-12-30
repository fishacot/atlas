import {parseArgs} from 'node:util'
import {createInterface} from 'node:readline'
import {scenario,replay} from './scenario.mjs'
import {Store} from './store.mjs'
import {Worker,extract} from './worker.mjs'
import {answer,search} from './search.mjs'
import {askDeadline} from './agent.mjs'

const string={type:'string'},flag={type:'boolean'}
const {values:v}=parseArgs({options:{until:string,file:string,db:string,ask:string,search:string,ai:flag,semantic:flag,tool:flag,json:flag,listen:flag}})
const data=scenario(v.file)
const store=new Store(v.db)
try {
  const worker=new Worker(store,data.context,v.ai?extract:null)
  const until=v.until==null?data.posts.length:Number(v.until)
  const existing=store.rows()
  if (v.until && existing.some(r=>!data.posts.slice(0,until).some(p=>p.id===r.post.id && p.source===r.post.source && (p.version??1)>=r.post.version)))
    throw Error('В базе есть более поздние посты. Для воспроизведения уберите --db.')
  if (!v.json) console.log('ATLAS · учебный сценарий · '+(v.ai?'Ollama + проверка':'только правила'))
  await replay(data,async(post,now)=>{
    const r=await worker.accept(post,now)
    if (r.duplicate) return
    if (v.json) return console.log(JSON.stringify(r))
    console.log(post.time,post.id,r.fact.action,r.ai?.attempts.at(-1)?.error??'')
    for (const p of r.updates) {
      const time=p.arrival?' · '+p.arrival+(p.margin>=0?' · запас '+p.margin+' мин':' · опоздание '+(-p.margin)+' мин'):''
      console.log('  '+p.id+' → '+(p.via?p.hall+', '+p.via:p.status)+time+
        (p.suggestion?' · выйти до '+p.suggestion:'')+' ['+p.refs.join(', ')+']')
    }
  },until)
  if (v.ask) {
    const a=answer(worker,v.ask)
    console.log(a.answer)
    for (const p of a.sources) console.log('['+p.id+'] '+p.text)
  }
  if (v.search) console.log(JSON.stringify(await search(store,v.search,{semantic:v.semantic})))
  if (v.tool) {
    const anchor=store.rows().findLast(r=>r.fact.action==='move')
    if (!anchor) throw Error('Нужна публикация о переносе')
    console.log(JSON.stringify(await askDeadline(store,anchor.post,{semantic:v.semantic})))
  }
  if (!v.json) console.log('Публикаций в памяти',store.rows().length,'· на проверку',worker.state().reviews)
  if (v.listen) {
    if (!v.json) console.log('Новый пост в формате JSON или вопрос с префиксом ? · выход /exit')
    for await (const line of createInterface({input:process.stdin})) {
      if (line.trim()==='/exit') break
      if (!line.trim()) continue
      try {
        if (line.startsWith('?')) console.log(JSON.stringify(answer(worker,line.slice(1))))
        else {
          const post={day:data.context.date,...JSON.parse(line)}
          if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(post.time)) throw Error('Укажите time в формате ЧЧ:ММ')
          console.log(JSON.stringify(await worker.accept(post)))
        }
      } catch(e) {console.error(e.message)}
    }
  }
} finally { store.close() }
