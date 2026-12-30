import {extract,model} from './extract.mjs'
import {resolve,reconcile} from './resolve.mjs'
import {changes,routes} from './impact.mjs'

const norm=t=>t.toLowerCase().replace(/\s+/gu,' ').trim()
export class Worker {
  constructor(store,context,reader=null) {
    this.store=store
    this.context=context
    this.reader=reader
    store.initialize(context,reader?model:'rules')
    this.queue=Promise.resolve()
  }
  state(rows=this.store.rows()) {
    const {plansBySession,...state}=resolve(rows,this.context)
    const plans=plansBySession.flatMap(g=>routes({event:g.event,restrictions:state.restrictions},
      {...this.context,plans:g.plans}))
    return {...state,plans}
  }
  accept(post,now=post.day+'T'+post.time) {
    const next=this.queue.then(()=>this.process({...post,version:post.version??1},now))
    this.queue=next.catch(()=>{})
    return next
  }
  async process(post,now) {
    if (!Object.hasOwn(this.context.sources,post.source) || typeof post.text!=='string' ||
        !post.text.trim() || !post.id || !Number.isSafeInteger(post.version) || post.version<1)
      throw Error('Некорректная публикация')
    const old=this.store.latest(post)
    if (old && old.version>=post.version) {
      if (old.version===post.version && JSON.parse(old.post).text!==post.text)
        throw Error('Изменение текста требует новой версии')
      return {duplicate:true,updates:[]}
    }
    const rows=this.store.rows()
    const previous=this.state(rows)
    const same=rows.find(r=>r.post.day===post.day && r.post.id!==post.id &&
      r.post.source===post.source && norm(r.post.text)===norm(post.text))
    if (same && !post.repost_of && !old) post.repost_of=same.post.id
    const ai=this.reader ? await this.reader(post,this.context):null
    const fact=reconcile(post,ai,this.context.events)
    // Без успешного разбора исправление не должно снимать действующие ограничения.
    const prior=rows.find(r=>r.post.id===post.id)
    if (prior && (ai?.review || ['review','ignore','rumor','copy'].includes(fact.action))) {
      fact.action='review'
      fact.retained=prior.fact.retained||prior.fact
    }
    const current=this.state(prior ? rows.map(r=>r===prior?{post,fact}:r) : [...rows,{post,fact}])
    const updates=changes(previous.plans,current.plans)
    const seq=this.store.append({post,now,fact,ai,event:current.event,updates})
    return {seq,id:post.id,now,fact,ai,updates,...current}
  }
}
export {extract}
