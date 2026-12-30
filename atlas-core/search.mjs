import {embed,embedModel} from './extract.mjs'
import {subjects,fallback,named,atSite,normalize} from './catalog.mjs'
import {sessions,dateOf} from './resolve.mjs'

function candidates(store,rows,query) {
  const {events=fallback,date}=store.context
  const allowed=subjects(query,events)
  const day=dateOf(query,date)
  const time=query.replace(/[«"][^»"]+[»"]/gu,' ').match(/(?:[01]?\d|2[0-3]):[0-5]\d/u)?.[0].padStart(5,'0')
  const allowedIds=new Set(allowed.map(e=>e.id))
  const matches=sessions(rows).filter(({event:e})=>e && allowedIds.has(e.eventId)
    && (!day || day===e.date) && (!time || time===e.start))
  return {matches,specific:events.some(e=>named(query,e)||atSite(query,e)),
    invalid:!allowed.length,day,time}
}

function cosine(a,b) {
  if (a.length!==b.length) throw Error('Разная размерность векторов')
  const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0)
  return dot(a,b)/(Math.sqrt(dot(a,a)*dot(b,b))||1)
}
export async function search(store,query,{semantic=false,limit=5,vectorize=embed}={}) {
  const active=store.rows()
  const {matches,specific,invalid,day,time}=candidates(store,active,query)
  if (invalid) return []
  const selected=new Set(matches.flatMap(g=>g.items.map(i=>i.post.id)))
  const rows=active.filter(r=>!r.post.repost_of && !['review','ignore','rumor'].includes(r.fact.action)
     && (!day || day===r.fact.date)
     && (!(specific||time) || !r.fact.eventId || selected.has(r.post.id)))
  const terms=[...new Set(query.toLowerCase().match(/[\p{L}\d]{3,}/gu)||[])]
  const match=terms.slice(0,18).map(t=>'"'+t.slice(0,5)+'"*').join(' OR ')
  const hits=match?store.db.prepare('SELECT rowid AS seq FROM search_index WHERE search_index MATCH ? ORDER BY rank').all(match):[]
  const scores=new Map()
  const boost=(seq,value)=>scores.set(seq,(scores.get(seq)||0)+value)
  hits.forEach(({seq},i)=>boost(seq,1/(10+i)))
  // Расширяем запрос до подтверждённой цепочки сеанса. Старая афиша
  // может оставаться единственным источником времени входа.
  const byId=new Map(rows.map(r=>[r.post.id,r]))
  for (const {event:e,items} of matches) {
    if (!specific && !items.some(i=>scores.has(byId.get(i.post.id)?.seq))) continue
    const current=new Set([e.venueRef,e.deadlineRef,e.timeRef,e.cancelled,e.conflict])
    for (const {post} of items) {
      const r=byId.get(post.id)
      if (r) boost(r.seq,current.has(post.id)?0.24:0.04)
    }
  }
  if (semantic && rows.length) {
    const q=await vectorize(query)
    const order=[]
    for (const row of rows) {
      const old=store.db.prepare('SELECT data FROM vectors WHERE seq=? AND model=?').get(row.seq,embedModel)
      const v=old?JSON.parse(old.data):await vectorize(row.post.text)
      if (!old) store.db.prepare('INSERT OR IGNORE INTO vectors VALUES (?,?,?)').run(row.seq,embedModel,JSON.stringify(v))
      order.push({seq:row.seq,score:cosine(q,v)})
    }
    order.sort((a,b)=>b.score-a.score).slice(0,limit).forEach(({seq},i)=>boost(seq,1/(10+i)))
  }
  return rows.filter(r=>scores.has(r.seq)).sort((a,b)=>scores.get(b.seq)-scores.get(a.seq))
    .slice(0,limit).map(r=>r.post)
}

// Ответы о конкретном сеансе строятся только по принятым полям и их источникам.
export function answer(worker,question) {
  const missing={answer:'В доступных публикациях нет подтверждённого ответа.',sources:[]}
  const rows=worker.store.rows()
  const {matches,specific}=candidates(worker.store,rows,question)
  const q=normalize(question)
  if (/цен|стоим|сколько стоит|почем|кто |парков|возраст|билет|ведущ|выступ|длится|телефон|адрес|регистрац|кофе|гардероб|туалет|буфет|остановк|метро|автобус|туда добраться|законч|заверш/iu.test(q)) return missing
  if (!specific && /(?:где|когда|куда) (?:будет |пройд[её]т )?(?:фестиваль|выставка|шоу|концерт|лекция) [а-я]{3,}/iu.test(q)) return missing
  if (!matches.length) return missing
  if (matches.length>1) {
    const options=matches.slice(0,5).map(({event:e})=>{
      const subject=(worker.context.events||fallback).find(s=>s.id===e.eventId)
      return '«'+subject.title+'», '+subject.site+', '+e.date+' '+e.start
    })
    return {answer:'Уточни площадку, дату или сеанс. '+options.join(' / '),sources:[]}
  }
  const {event,items}=matches[0]
  if (items.some(i=>rows.some(r=>r.post.id===i.post.id && r.fact.action==='review'))) return missing
  const deadlineAsked=/до скольк|до како|впуска|пускают|пустят|закрыва.*вход|крайнее время/iu.test(q)
  const statusAsked=/отмен|состоит|будет ли|пройдет ли/iu.test(q)
  if (!deadlineAsked && !statusAsked && !/зал|где|вход|войти|куда|во сколько|начн|время|когда|начало/iu.test(q)) return missing
  const refs=[]
  let message
  if (event.cancelled) {message='Сеанс отменён.';refs.push(event.cancelled)}
  else if (event.conflict) {message='Сведения расходятся. Нужно уточнение.';refs.push(event.venueRef,event.conflict)}
  else if (deadlineAsked && !event.deadline) return missing
  else {
    message=(statusAsked?'Отмена не подтверждена. ':'')+event.hall+', начало в '+event.start+'. '
    refs.push(event.venueRef,event.timeRef)
    if (event.deadline) { message+='Вход до '+event.deadline+'.';refs.push(event.deadlineRef) }
    else message+='Срок входа неизвестен.'
  }
  const sources=[...new Set(refs)].map(id=>items.find(i=>i.post.id===id)?.post)
  if (sources.some(p=>!p)) return missing
  return {answer:message,sources}
}
