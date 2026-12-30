// Политика доверия задаётся владельцем сценария, не текстом постов.
export const policy = {
  eventSource:'fest', venueSource:'park', title:/«свет[а-я]*»/iu, site:/«луч»/iu,
  passages:[
    {name:'крытая галерея',match:/галере[яиюе]/iu},
    {name:'восточная лестница',match:/восточн\p{L}* лестниц/iu},
    {name:'южная дорожка',match:/южн\p{L}* дорожк/iu},
    {name:'аллея',match:/алле[яиюе]/iu}
  ]
}
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')
function dateOf(text,day) {
  const m=Array.from(text.matchAll(/(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?/giu))
    .find(x=>months.includes(x[2].toLowerCase()))
  const month=m && months.indexOf(m[2].toLowerCase())+1
  if (month) return [m[3]||day.slice(0,4),String(month).padStart(2,'0'),m[1].padStart(2,'0')].join('-')
  if (/завтра/iu.test(text)) return new Date(Date.parse(day)+86400000).toISOString().slice(0,10)
  return /сегодня/iu.test(text)?day:null
}
const clock = /(?:[01]\d|2[0-3]):[0-5]\d/g
export function parse(post,config=policy) {
  const {text,source,day}=post
  if (post.repost_of) return {action:'copy'}
  if (/слышал|кажется|слух|вроде|\?/iu.test(text)) return {action:'rumor'}
  if (!config.site.test(text)) return {action:'ignore'}
  const date=dateOf(text,day)
  if (!date) return {action:'review'}
  const times=text.match(clock)||[]
  if (source===config.venueSource) {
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
  if (source!==config.eventSource || !config.title.test(text)) return {action:'ignore'}
  if (/отмен[её]н|не состоится/iu.test(text)) return {action:'cancel_event',date,start:times[0]}
  const halls=Array.from(text.matchAll(/зал[аеу]?\s+([а-яё])(?=[\s.,!]|$)/giu),m=>'зал '+m[1].toUpperCase())
  const deadline=text.match(/(?:не позднее|вход до|войти до)\s+((?:[01]\d|2[0-3]):[0-5]\d)/iu)?.[1]
  const start=times.find(t=>t!==deadline)
  if (!halls.length || !start) return {action:'review'}
  return {action:/перенос|перенес/iu.test(text)?'move':'announce',date,start,
    previous:halls.length>1?halls[0]:undefined,hall:halls.at(-1),deadline}
}

// Для применения изменений нужны подтверждённые тип, дата и параметры.
// Не берём названия проходов, время и полномочия из генерации модели.
export function reconcile(post,ai) {
  const fact=parse(post)
  if (!ai || ['ignore','copy','rumor','review'].includes(fact.action)) return fact
  if (ai.review || !ai.facts.some(f=>f.action===fact.action && !f.uncertain))
    return {action:'review',candidate:fact,reason:'Модель и проверка текста не согласованы'}
  return fact
}

export function resolve(rows,context) {
  const restrictions=[],reviews=[]
  let event=null
  for (const {post,fact} of rows) {
    const ref=post.id
    if (fact.action==='review') reviews.push(ref)
    const f=fact.retained||fact
    if (f.date!==context.date) continue
    if (f.path) { restrictions.push({...f,ref}); continue }
    if (!event) {
      if (f.action==='announce' && context.plans.some(p=>p.event_post===ref)) {
        event={hall:f.hall,start:f.start,deadline:f.deadline,venueRef:ref,timeRef:ref,deadlineRef:f.deadline?ref:null}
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
  return {event,restrictions,reviews}
}
