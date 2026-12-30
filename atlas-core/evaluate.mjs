import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {scenario,replay} from './scenario.mjs'
import {Store} from './store.mjs'
import {Worker} from './worker.mjs'
import {answer,search} from './search.mjs'

export async function evaluate() {
  const data=scenario(new URL('../research/atlas-events.json',import.meta.url))
  const questions=JSON.parse(readFileSync(new URL('./questions.json',import.meta.url),'utf8'))
  const store=new Store()
  const results=[]
  try {
    const worker=new Worker(store,data.context)
    await replay(data,(p,now)=>worker.accept(p,now))
    for (const {q,want,ids} of questions) {
      const top=(await search(store,q,{limit:5})).map(p=>p.id)
      const a=answer(worker,q)
      const refs=a.sources.map(p=>p.id)
      const found=ids.every(id=>top.includes(id))
      const ok=ids.length?want.every(t=>a.answer.toLowerCase().includes(t.toLowerCase())) &&
        ids.every(id=>refs.includes(id)) && refs.every(id=>top.includes(id)):
        !refs.length && /нет подтвержд|уточни|неизвест/iu.test(a.answer)
      results.push({q,found,ok,unknown:!ids.length,expected:ids,top,refs,text:a.answer})
    }
    return results
  } finally {store.close()}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const results=await evaluate()
  const known=results.filter(r=>!r.unknown), unknown=results.filter(r=>r.unknown)
  console.log('Учебная лента · 30 вопросов · поиск без модели')
  console.log('Все нужные посты в первой пятёрке',known.filter(r=>r.found).length,'из',known.length)
  console.log('Контрольные фразы и источники',known.filter(r=>r.ok).length,'из',known.length)
  console.log('Воздержался при нехватке данных',unknown.filter(r=>r.ok).length,'из',unknown.length)
  if (process.argv.includes('--details'))
    for (const r of results.filter(r=>!r.ok || !r.found)) console.log(JSON.stringify(r))
}
