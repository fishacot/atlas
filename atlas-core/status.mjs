import {scenario,replay} from './scenario.mjs'
import {Store} from './store.mjs'
import {Worker} from './worker.mjs'
import {execFileSync} from 'node:child_process'

let rev='локальная копия без Git'
try {rev=execFileSync('git',['rev-parse','--short=12','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()} catch {}
console.log('ATLAS ·',rev,'· Node',process.version)
console.log('Режим правил · учебные данные · вызовов ИИ нет')
const data=scenario()
const store=new Store()
try {
  const worker=new Worker(store,data.context)
  await replay(data,async (post,now)=>{
    const step=await worker.accept(post,now)
    if (step.updates.length) console.log(post.id,step.updates.map(p=>p.id+' '+(p.arrival||p.status)).join(' · '))
  })
  console.log('Постов',store.rows().length,'· записей изменений',store.db.prepare('SELECT count(*) AS n FROM actions').get().n)
  console.log('План разработки · research/ATLAS-plan.md')
} finally {store.close()}
