const {nodes,actions,scenarios,trips,evaluate,optimize,distance}=CityEngine;
const $=id=>document.getElementById(id);
let selected=[], state=null;
const pct=(a,b)=>Math.round(100*a/b);
const signed=n=>(n>0?'+':'')+n;
const line=(a,b,attrs)=>`<line x1="${nodes[a][0]}" y1="${nodes[a][1]}" x2="${nodes[b][0]}" y2="${nodes[b][1]}" ${attrs}/>`;
const cost=()=>actions.filter(a=>selected.includes(a.id)).reduce((s,a)=>s+a.cost,0);
const scenario=()=>$('scenario').value;
const budget=()=>Number($('budget').value);
function best() {selected=optimize(scenario(),budget());render('Найден набор с наименьшей суммарной длиной пути с учётом недоступных маршрутов.')}
function render(message) {
  state=evaluate(scenario(),selected);
  const base=evaluate(scenario(),[]);
  const cover=pct(state.reached,state.total),w=pct(state.wheelReached,state.wheelTotal);
  $('coverage').textContent=cover+'%';
  $('coverage-delta').textContent=signed(cover-pct(base.reached,base.total))+' п.п. к варианту без изменений';
  $('wheel').textContent=w+'%';
  $('wheel-delta').textContent=state.wheelReached+' из '+state.wheelTotal+' жителей этой группы';
  $('average').textContent=state.average===null?'—':Math.round(state.average)+' м';
  $('average-delta').textContent=base.average===null?'Нет базы для сравнения':signed(Math.round(state.average-base.average))+' м к исходному варианту';
  $('budget-label').textContent=budget()+' ед.';
  $('spent').textContent=cost()+' / '+budget()+' ед.';
  $('map-status').textContent=scenarios[scenario()].name;
  if(message) $('result').textContent=message;
  $('roads').innerHTML=state.net.map(e=>{
    let color=e.closed?'#b84e43':e.upgraded?'#16826c':e.stairs?'#837284':'#716f7e';
    let dash=e.closed?'stroke-dasharray="9 8"':e.stairs?'stroke-dasharray="3 5"':'';
    return line(e.a,e.b,`stroke="#f7f6ef" stroke-width="14" stroke-linecap="round"`)+
      line(e.a,e.b,`stroke="${color}" stroke-width="${e.upgraded?9:6}" stroke-linecap="round" ${dash}`);
  }).join('');
  const t=trips[Number($('trip').value)],accessible=$('mode').value==='wheel';
  const route=state.routes.find(r=>r.a===t.a&&r.b===t.b&&r.accessible===accessible)?.route;
  $('selected-route').innerHTML=route?route.path.slice(1).map((b,i)=>
    line(route.path[i],b,'stroke="#5545c3" stroke-width="4" stroke-linecap="round" stroke-dasharray="7 5"')).join(''):'';
  $('route-info').textContent=route?'Длина выбранного маршрута — '+route.meters+' м. Фиолетовый пунктир показывает путь.':'Маршрут с такими условиями отсутствует.';
  const landmarks=new Set(['A','E','F','J','K','O']);
  $('labels').innerHTML=Object.entries(nodes).map(([id,[x,y,name]])=>{
    let important=landmarks.has(id);
    let label=important?`<rect x="${x-53}" y="${y-36}" width="106" height="23" rx="6" fill="#302957"/><text x="${x}" y="${y-20}" text-anchor="middle" fill="white" font-size="11.5" font-weight="700">${name}</text>`:'';
    return `<g><circle cx="${x}" cy="${y}" r="${important?8:5}" fill="${important?'#302957':'#f7f6ef'}" stroke="#302957" stroke-width="2"/>${label}</g>`;
  }).join('');
  $('actions').innerHTML=actions.map(a=>`<label class="check"><input type="checkbox" data-id="${a.id}" ${selected.includes(a.id)?'checked':''}><span>${a.name}</span><i class="cost">${a.cost} ед.</i></label>`).join('');
  $('actions').querySelectorAll('input').forEach(input=>input.onchange=()=>{
    const id=input.dataset.id;
    if(input.checked) {
      const a=actions.find(x=>x.id===id);
      if(cost()+a.cost>budget()) {render('На это изменение не хватает бюджета. Сними другое изменение или увеличь бюджет.');return}
      selected.push(id);
    } else selected=selected.filter(x=>x!==id);
    render('Маршруты пересчитаны для выбранных изменений.');
  });
}
$('scenario').innerHTML=Object.entries(scenarios).map(([id,s])=>`<option value="${id}">${s.name}</option>`).join('');
$('trip').innerHTML=trips.map((t,i)=>`<option value="${i}">${nodes[t.a][2]} → ${nodes[t.b][2]}</option>`).join('');
$('scenario').onchange=best;
$('budget').oninput=best;
$('optimize').onclick=best;
$('trip').onchange=()=>render();
$('mode').onchange=()=>render();
best();

let dots=[];
const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function position(path,phase) {
  const lengths=path.slice(1).map((b,i)=>distance(path[i],b));
  let d=phase*lengths.reduce((a,b)=>a+b,0);
  for(let i=0;i<lengths.length;i++) {
    if(d<=lengths[i]||i===lengths.length-1) {
      const a=nodes[path[i]],b=nodes[path[i+1]],f=Math.min(1,d/lengths[i]);
      return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];
    }
    d-=lengths[i];
  }
  return nodes[path[0]];
}
function animate(time) {
  if(state) {
    dots=[];
    state.routes.forEach((r,i)=>{
      if(!r.route||!r.count)return;
      const count=Math.max(1,Math.round(r.count/5));
      for(let j=0;j<count;j++) {
        const phase=(j/count+i*.137+(reduceMotion?0:time/18000))%1;
        const [x,y]=position(r.route.path,phase);
        dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.accessible?4.8:3.6}" fill="${r.accessible?'#df7723':'#5846c4'}" stroke="#fff" stroke-width="1.2"/>`);
      }
    });
    $('agents').innerHTML=dots.join('');
  }
  if(!reduceMotion)requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
