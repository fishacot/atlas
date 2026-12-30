import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scenario,replay} from './scenario.mjs'
import {Store} from './store.mjs'
import {Worker} from './worker.mjs'
import {answer,search} from './search.mjs'
import {extract} from './extract.mjs'
import {askDeadline} from './agent.mjs'

async function run(t,{data=scenario(),until,reader,file}={}) {
  const store=new Store(file)
  t.after(()=>{if(store.db.isOpen)store.close()})
  const worker=new Worker(store,data.context,reader)
  const log=[]
  await replay(data,async(p,now)=>log.push(await worker.accept(p,now)),until)
  return {store,worker,log,data}
}
test('Воспроизведение до p06 изолировано от будущих сообщений',async t=>{
  const calls=[]
  const reader=async(p,c)=>{
    assert.equal(c.posts,undefined)
    calls.push(p.id)
    return {facts:[],review:true}
  }
  const {store,log}=await run(t,{until:6,reader})
  assert.equal(log.at(-1).now,'2027-01-23T10:15')
  assert.deepEqual(calls,['p01','p02','p03','p04','p05','p06'])
  assert.equal(store.rows().length,6)
  assert.deepEqual(await search(store,'восточная лестница'),[])
  assert.equal(log.flatMap(r=>r.updates).length,0)
})
test('12 публикаций, два посетителя, позднее восстановление и повторяемость',async t=>{
  const {log}=await run(t)
  assert.deepEqual(log,(await run(t)).log)
  assert.deepEqual(log.map(r=>r.updates.map(p=>p.id).join('')),['AB','','','','','AB','','','','A','AB',''])
  assert.equal(log[2].fact.action,'rumor')
  assert.equal(log[8].fact.action,'ignore')
  assert.deepEqual(log[0].plans.map(p=>p.arrival),['15:43','15:43'])
  assert.deepEqual(log[5].plans.map(p=>[p.arrival,p.margin,p.suggestion]),[['15:53',2,null],['15:59',-4,'15:31']])
  assert.deepEqual(log[9].plans.map(p=>p.arrival),['15:59','15:59'])
  assert.deepEqual(log[11].plans.map(p=>p.arrival),['15:47','15:47'])
  assert.deepEqual(log[10].plans[0].refs,['p06','p01','p11'])
})
test('Без закрытия галереи оба успевают сразу при переносе',async t=>{
  const data=scenario()
  data.posts=data.posts.slice(0,6).filter(p=>p.id!=='p05')
  const {worker}=await run(t,{data})
  assert.deepEqual(worker.state().plans.map(p=>p.margin),[8,8])
})
test('Срок входа и зал взяты из разных источников, цена неизвестна',async t=>{
  const {worker,store}=await run(t,{until:7})
  const a=answer(worker,'Где встречаемся и до скольких можно войти?')
  assert.match(a.answer,/зал Б.*15:55/)
  assert.deepEqual(a.sources.map(p=>p.id),['p06','p01'])
  assert.deepEqual(answer(worker,'Сколько стоит вход?').sources,[])
  assert.ok((await search(store,'Свет парк')).some(p=>p.id==='p01'))
})
test('База после перезапуска и повторный импорт без новых действий',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'atlas-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'test.sqlite')
  const first=await run(t,{file})
  const state=first.worker.state()
  first.store.close()
  const {worker,store,log}=await run(t,{file})
  assert.deepEqual(worker.state(),state)
  assert.ok(log.every(r=>r.duplicate))
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM posts').get().n,12)
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM actions').get().n,7)
  store.close()
})
test('Исправление имеет версию, старый текст доступен только в истории',async t=>{
  const {worker,store}=await run(t,{until:6})
  const p=store.rows().at(-1).post
  await assert.rejects(worker.accept({...p,text:'Другой текст'}),/версии/)
  await worker.accept({...p,version:2,text:p.text.replace('зал Б','зал В')})
  assert.equal(worker.state().event.hall,'зал В')
  assert.equal(store.rows().length,6)
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM posts').get().n,7)
})
test('Официальное противоречие отправляется на проверку',async t=>{
  const {worker,store}=await run(t,{until:6})
  const p=store.rows()[0].post
  await worker.accept({...p,id:'new',text:p.text.replace('зале А','зале В')})
  assert.equal(worker.state().event.conflict,'new')
  assert.deepEqual(worker.state().plans.map(p=>p.status),['review','review'])
})
test('Непроверенная цитата отклоняется, повтор ровно один раз',async()=>{
  const {posts,context}=scenario()
  let n=0
  const result=await extract(posts[0],context,async()=>{
    n++
    return {message:{content:JSON.stringify({facts:[{action:'move',object:'',oldValue:'',newValue:'',period:'',uncertain:false,quote:'вымысел'}]})}}
  })
  assert.equal(result.review,true)
  assert.equal(n,2)
})
test('Исправление при недоступной модели сохраняет действующее закрытие',async t=>{
  const {worker,store}=await run(t,{until:6})
  const p=store.rows()[4].post
  worker.reader=async()=>({facts:[],review:true})
  const r=await worker.accept({...p,version:2,text:p.text.replace('закрыта','снова открыта')})
  assert.deepEqual(r.updates,[])
  assert.ok(r.reviews.includes(p.id))
})
test('Поиск модели ограничен, без афиши агент не угадывает время',async t=>{
  for (const hide of [false,true]) {
    const data=scenario()
    if(hide)data.posts=data.posts.filter(p=>p.id!=='p01' && p.repost_of!=='p01')
    const {store}=await run(t,{data})
    const call=async(_,req)=>({message:req.tools?{tool_calls:[{function:{name:'search_posts',arguments:{query:'Свет парк'}}}]}:{content:'18:00'}})
    const a=await askDeadline(store,store.rows().find(r=>r.post.id==='p06').post,{call})
    assert.match(a.answer,hide?/неизвестен/:/15:55/)
    assert.equal(a.trace.filter(r=>r.tool==='search_posts').length,1)
  }
})
test('Посторонний вызов модели запрещён',async t=>{
  const {store}=await run(t,{until:6})
  const call=async()=>({message:{tool_calls:[{function:{name:'edit_calendar',arguments:{query:'x'}}}]}})
  await assert.rejects(askDeadline(store,store.rows().at(-1).post,{call}),/Недопустимый/)
})
test('Векторный индекс кэшируется, копии отсеиваются',async t=>{
  const {store}=await run(t,{until:7})
  let n=0
  const vectorize=async s=>{n++;return s.includes('галерея')||s==='арка'?[1,0]:[0,1]}
  const query=()=>search(store,'арка',{semantic:true,vectorize})
  assert.equal((await query())[0].id,'p05')
  const before=n
  await query()
  assert.equal(n,before+1)
})
