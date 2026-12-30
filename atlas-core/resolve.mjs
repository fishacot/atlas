import {fallback,identify} from './catalog.mjs'
// Политика доверия задаётся владельцем сценария, не текстом постов.
export const policy = {
  venueSource:'park', site:/«луч»/iu,
  passages:[
    {name:'крытая галерея',match:/галере[яиюе]/iu},
    {name:'восточная лестница',match:/восточн\p{L}* лестниц/iu},
    {name:'южная дорожка',match:/южн\p{L}* дорожк/iu},
    {name:'аллея',match:/алле[яиюе]/iu}
  ]
}
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')
export function dateOf(text,day) {
  // Дата и время внутри названия не определяют день и сеанс.
  text=text.replace(/[«"][^»"]+[»"]/gu,' ')
  const m=Array.from(text.matchAll(/(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?/giu))
    .find(x=>months.includes(x[2].toLowerCase()))
  const month=m && months.indexOf(m[2].toLowerCase())+1
  if (month) return [m[3]||day.slice(0,4),String(month).padStart(2,'0'),m[1].padStart(2,'0')].join('-')
  const iso=text.match(/\d{4}-\d{2}-\d{2}/u)?.[0]
  if (iso) return iso
  if (/послезавтра/iu.test(text)) return new Date(Date.parse(day)+172800000).toISOString().slice(0,10)
  if (/завтра/iu.test(text)) return new Date(Date.parse(day)+86400000).toISOString().slice(0,10)
  return /сегодня/iu.test(text)?day:null
}
const clock = /(?:[01]\d|2[0-3]):[0-5]\d/g
export function parse(post,events=fallback) {
  const {text,source,day}=post
  if (post.repost_of) return {action:'copy'}
  if (/слышал|кажется|слух|вроде|\?/iu.test(text)) return {action:'rumor'}
  const config=policy
  const subject=identify(post,events)
  const venue=source===config.venueSource && config.site.test(text)
  if (!venue && !subject) return {action:'ignore'}
  const date=dateOf(text,day)
  if (!date) return {action:'review'}
  const times=text.replace(/[«"][^»"]+[»"]/gu,' ').match(clock)||[]
  if (venue) {
    const mentioned=config.passages.filter(p=>p.match.test(text))
    if (mentioned.length!==1) return {action:'review'}
    const path=mentioned[0].name
    const opened=/закрытие[^.]*отменя|останется откры|снова открыт/iu.test(text)
    const closed=/закрыт[аоы]?(?:\s|[.,]|$)/iu.test(text)
    if ((!opened && !closed) || (times.length!==0 && times.length!==2) ||
        (!opened && !times.length && !/весь день/iu.test(text)))
      return {action:'review'}
    const [from='00:00',to='24:00']=times
    if (to<=from) return {action:'review'}
    return {action:opened?'open_path':'close_path',date,path,from,to}
  }
  const eventId=subject.id
  if (/не\s+отмен[её]н|отмена отменена/iu.test(text)) return {action:'review'}
  if (/отмен[её]н|не состоится/iu.test(text)) return times.length===1 ?
    {action:'cancel_event',date,start:times[0],eventId} : {action:'review'}
  const halls=Array.from(text.matchAll(/зал[аеу]?\s+№?\s*([а-яё]|\d{1,4})(?=[\s.,!;]|$)/giu),m=>'зал '+m[1].toUpperCase())
  const deadline=text.match(/(?:не позднее|вход до|войти до)\s+((?:[01]\d|2[0-3]):[0-5]\d)/iu)?.[1]
  const starts=times.filter(t=>t!==deadline)
  if (starts.length!==1 || halls.length>2) return {action:'review'}
  const start=starts[0]
  if (!halls.length || !start) return {action:'review'}
  return {action:/перенос|перенес/iu.test(text)?'move':'announce',eventId,date,start,
    previous:halls.length>1?halls[0]:undefined,hall:halls.at(-1),deadline}
}

// Для применения изменений нужны подтверждённые тип, дата и параметры.
// Не берём названия проходов, время и полномочия из генерации модели.
export function reconcile(post,ai,events) {
  const fact=parse(post,events)
  if (!ai || ['ignore','copy','rumor','review'].includes(fact.action)) return fact
  if (ai.review || !ai.facts.some(f=>f.action===fact.action && !f.uncertain))
    return {action:'review',candidate:fact,reason:'Модель и проверка текста не согласованы'}
  return fact
}

export function sessions(rows) {
  const groups=new Map()
  for (const {post,fact} of rows) {
    const f=fact.retained||fact
    if (!f.eventId || !f.start || !f.date) continue
    const key=JSON.stringify([f.eventId,f.date,f.start])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push({post,fact:f})
  }
  return Array.from(groups.values(),items=>({...summarize(items),items}))
}

function summarize(rows) {
  const reviews=[]
  let event=null
  for (const {post,fact} of rows) {
    const ref=post.id
    const f=fact
    if (!event) {
      if (f.action==='announce') {
        event={eventId:f.eventId,date:f.date,hall:f.hall,start:f.start,deadline:f.deadline,venueRef:ref,timeRef:ref,deadlineRef:f.deadline?ref:null}
      }
      continue
    }
    if (!f.start || f.start!==event.start) continue
    if (f.action==='cancel_event') {event.cancelled=ref;continue}
    if (f.action==='move' && (!f.previous || f.previous===event.hall)) {
      event.hall=f.hall
      event.venueRef=ref
      if (f.deadline) {event.deadline=f.deadline;event.deadlineRef=ref}
      delete event.conflict
    } else if (f.hall && (f.hall!==event.hall || (f.deadline && f.deadline!==event.deadline))) {
      event.conflict=ref
      reviews.push(ref)
    }
  }
  return {event,reviews}
}

export function resolve(rows,context) {
  const reviews=rows.filter(r=>r.fact.action==='review').map(r=>r.post.id)
  const restrictions=[]
  for (const {post,fact} of rows) {
    const f=fact.retained||fact
    if (f.path && f.date===context.date) restrictions.push({...f,ref:post.id})
  }
  const groups=sessions(rows)
  const plansBySession=groups.filter(g=>g.event?.date===context.date)
    .map(g=>({...g,plans:context.plans.filter(p=>g.items.some(i=>i.post.id===p.event_post))}))
    .filter(g=>g.plans.length)
  for (const g of groups) reviews.push(...g.reviews)
  return {event:plansBySession[0]?.event??null,restrictions,reviews,plansBySession}
}
