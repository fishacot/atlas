const minutes = t=>Number(t.slice(0,2))*60+Number(t.slice(-2))
const clock = n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')

// В учебной сети каждый путь считается одним участком.
function available(path,depart,restrictions) {
  const refs=new Set()
  for (let t=depart;t<depart+path.minutes;t++) {
    const rule=restrictions.findLast(r=>r.path===path.via && minutes(r.from)<=t && t<minutes(r.to))
    if (rule) refs.add(rule.ref)
    if (rule?.action==='close_path') return {open:false,refs:[...refs]}
  }
  return {open:true,refs:[...refs]}
}

export function routes({event,restrictions},context) {
  if (!event) return []
  return context.plans.map(plan=>{
    const refs=new Set([event.venueRef,event.deadlineRef,event.timeRef].filter(Boolean))
    const result=(status,extra={})=>({id:plan.id,status,...extra,refs:[...refs]})
    if (event.cancelled) { refs.add(event.cancelled); return result('cancelled') }
    if (event.conflict) { refs.add(event.conflict); return result('review') }
    if (!event.deadline) return result('unknown')
    const possible=context.paths.filter(p=>p.from===plan.start && p.to===event.hall && (plan.stairs_allowed || !p.stairs))
      .sort((a,b)=>a.minutes-b.minutes)
    if (!possible.length) return result('unknown')
    const departure=minutes(plan.depart),deadline=minutes(event.deadline)
    for (const p of possible) {
      const checked=available(p,departure,restrictions)
      checked.refs.forEach(ref=>refs.add(ref))
      if (!checked.open) continue
      const arrival=departure+p.minutes, margin=deadline-arrival
      const latest=deadline-p.minutes
      const suggestion=margin<0 && latest>=0 && available(p,latest,restrictions).open ? clock(latest):null
      return result(margin>=0?'ok':'late',{via:p.via,hall:event.hall,arrival:clock(arrival),margin,suggestion})
    }
    return result('blocked')
  })
}

export function changes(before,after) {
  const value=({refs,...rest})=>JSON.stringify(rest)
  return after.filter(r=>{
    const prev=before.find(p=>p.id===r.id)
    return !prev || value(prev)!==value(r)
  })
}
