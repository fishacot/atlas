// В реестре хранятся только названия и источники. Время, зал и статус
// восстанавливаются из версий публикаций, доступных на текущем шаге.
export const fallback=[{id:'default',source:'fest',site:'Луч',title:'Свет',aliases:['Света']}]
export function normalize(value) {
  return value.toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\d]+/gu,' ').trim()
}
const includes=(text,name)=>(' '+normalize(text)+' ').includes(' '+normalize(name)+' ')
const titles=e=>[e.title,...e.aliases||[]]
export const named=(text,e)=>titles(e).some(name=>includes(text,name))
export const atSite=(text,e)=>includes(text,e.site)

export function identify(post,events) {
  const matches=events.filter(e=>post.source===e.source && named(post.text,e) && atSite(post.text,e))
  return matches.length===1?matches[0]:null
}

export function subjects(question,events) {
  const byName=events.filter(e=>named(question,e))
  const bySite=events.filter(e=>atSite(question,e))
  const quoted=Array.from(question.matchAll(/[«"]([^»"]+)[»"]/gu),m=>normalize(m[1]))
  const known=new Set(events.flatMap(e=>[...titles(e),e.site]).map(normalize))
  if (quoted.some(name=>!known.has(name))) return []
  const candidates=byName.length?byName:events
  return candidates.filter(e=>!bySite.length || bySite.includes(e))
}
