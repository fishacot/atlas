import {embed,embedModel} from './extract.mjs'

function cosine(a,b) {
  if (a.length!==b.length) throw Error('Разная размерность векторов')
  const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0)
  return dot(a,b)/(Math.sqrt(dot(a,a)*dot(b,b))||1)
}
export async function search(store,query,{semantic=false,limit=5,vectorize=embed}={}) {
  const rows=store.rows().filter(r=>!r.post.repost_of && !['review','ignore'].includes(r.fact.action))
  const terms=[...new Set(query.toLowerCase().match(/[\p{L}\d]{3,}/gu)||[])]
  const match=terms.slice(0,18).map(t=>'"'+t.slice(0,5)+'"*').join(' OR ')
  const hits=match?store.db.prepare('SELECT rowid AS seq FROM search_index WHERE search_index MATCH ? ORDER BY rank').all(match):[]
  const scores=new Map()
  const boost=(seq,value)=>scores.set(seq,(scores.get(seq)||0)+value)
  hits.forEach(({seq},i)=>boost(seq,1/(10+i)))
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
  const {event}=worker.state()
  const missing={answer:'В доступных публикациях нет подтверждённого ответа.',sources:[]}
  if (!event || /цен|стоим|сколько стоит|поч[её]м/iu.test(question)) return missing
  const refs=[]
  let message
  if (event.cancelled) {message='Сеанс отменён.';refs.push(event.cancelled)}
  else if (event.conflict) {message='Сведения расходятся. Нужно уточнение.';refs.push(event.venueRef,event.conflict)}
  else if (/зал|где|вход|войти|скольких|куда|во сколько|начн|время/iu.test(question)) {
    message=event.hall+', начало в '+event.start+'. '
    refs.push(event.venueRef,event.timeRef)
    if (event.deadline) { message+='Вход до '+event.deadline+'.';refs.push(event.deadlineRef) }
    else message+='Срок входа неизвестен.'
  } else return missing
  const posts=worker.store.rows().map(r=>r.post)
  return {answer:message,sources:[...new Set(refs)].map(id=>posts.find(p=>p.id===id))}
}
