(function (root) {
  const nodes = {
    A:[75,92,'Дом на западе'], B:[210,92,'Западная улица'], C:[345,92,'Западный берег'],
    D:[515,92,'Восточный берег'], E:[755,92,'Школа'],
    F:[75,250,'Дом у рынка'], G:[210,250,'Рынок'], H:[345,250,'Набережная'],
    I:[515,250,'Восточная улица'], J:[755,250,'Поликлиника'],
    K:[75,410,'Дом на юге'], L:[210,410,'Южная улица'], M:[345,410,'Южный берег'],
    N:[515,410,'Южный мост'], O:[755,410,'Парк']
  };
  const edges = [
    ['A','B'],['B','C'],['C','D'],['D','E'],['F','G'],['G','H'],['I','J'],
    ['K','L'],['L','M'],['M','N',true],['N','O'],
    ['A','F'],['F','K'],['B','G'],['G','L'],['C','H'],['H','M',true],
    ['D','I',true],['I','N'],['E','J'],['J','O']
  ].map(([a,b,stairs])=>({id:a+b,a,b,stairs:!!stairs}));
  const actions = [
    {id:'rampSouth',name:'Пандус на южном мосту',cost:3,ramp:'MN'},
    {id:'bridge',name:'Временная переправа в центре',cost:6,edge:['H','I']},
    {id:'rampEast',name:'Пандус на восточной улице',cost:2,ramp:'DI'},
    {id:'rampWest',name:'Пандус на набережной',cost:2,ramp:'HM'},
    {id:'westLink',name:'Дорожка от рынка к южному берегу',cost:4,edge:['G','M']},
    {id:'parkLink',name:'Дорожка от восточной улицы к парку',cost:3,edge:['I','O']}
  ];
  const scenarios = {
    repair:{name:'Ремонт главного моста',closed:['CD']},
    street:{name:'Ремонт восточной улицы',closed:['IN','IJ']},
    normal:{name:'Обычный день',closed:[]}
  };
  const trips = [
    {a:'A',b:'E',people:45,wheel:8}, {a:'F',b:'J',people:40,wheel:12},
    {a:'K',b:'O',people:30,wheel:8}, {a:'A',b:'J',people:20,wheel:5},
    {a:'K',b:'E',people:15,wheel:4}
  ];
  function distance(a,b) {return Math.round(Math.hypot(nodes[a][0]-nodes[b][0],nodes[a][1]-nodes[b][1])*.75)}
  function network(scenario,selected=[]) {
    const chosen=actions.filter(a=>selected.includes(a.id));
    const ramps=new Set(chosen.map(a=>a.ramp).filter(Boolean));
    const closed=new Set(scenarios[scenario].closed);
    return [...edges.map(e=>({...e,stairs:e.stairs&&!ramps.has(e.id),closed:closed.has(e.id),upgraded:ramps.has(e.id)})),
      ...chosen.filter(a=>a.edge).map(a=>({id:a.edge.join(''),a:a.edge[0],b:a.edge[1],stairs:false,closed:false,upgraded:true}))];
  }
  function route(net,start,end,accessible) {
    const dist=Object.fromEntries(Object.keys(nodes).map(n=>[n,Infinity])), prev={}, done=new Set();
    dist[start]=0;
    while(true) {
      const n=Object.keys(nodes).filter(k=>!done.has(k)).sort((a,b)=>dist[a]-dist[b])[0];
      if(!n||!Number.isFinite(dist[n])) return null;
      if(n===end) break;
      done.add(n);
      for(const e of net) {
        if(e.closed||(accessible&&e.stairs)||(e.a!==n&&e.b!==n)) continue;
        const next=e.a===n?e.b:e.a, d=dist[n]+distance(n,next);
        if(d<dist[next]) {dist[next]=d;prev[next]=n}
      }
    }
    const path=[end]; while(path[0]!==start) path.unshift(prev[path[0]]);
    return {path,meters:dist[end]};
  }
  function evaluate(scenario,selected) {
    const net=network(scenario,selected), routes=[];
    let total=0,reached=0,wheelTotal=0,wheelReached=0,meters=0,score=0;
    for(const t of trips) for(const accessible of [false,true]) {
      const count=accessible?t.wheel:t.people-t.wheel;
      const r=route(net,t.a,t.b,accessible);
      total+=count; if(accessible) wheelTotal+=count;
      if(r) {reached+=count;meters+=count*r.meters;if(accessible)wheelReached+=count}
      score+=count*(r?r.meters:2500);
      routes.push({...t,accessible,count,route:r});
    }
    return {net,routes,total,reached,wheelTotal,wheelReached,average:reached?meters/reached:null,score};
  }
  function optimize(scenario,budget) {
    let best={selected:[],result:evaluate(scenario,[])};
    for(let mask=1;mask<(1<<actions.length);mask++) {
      const chosen=actions.filter((_,i)=>mask&(1<<i)),cost=chosen.reduce((s,a)=>s+a.cost,0);
      if(cost>budget) continue;
      const selected=chosen.map(a=>a.id),result=evaluate(scenario,selected);
      const bestCost=actions.filter(a=>best.selected.includes(a.id)).reduce((s,a)=>s+a.cost,0);
      if(result.score<best.result.score||(result.score===best.result.score&&cost<bestCost)) best={selected,result};
    }
    return best.selected;
  }
  const api={nodes,edges,actions,scenarios,trips,distance,network,route,evaluate,optimize};
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  root.CityEngine=api;
})(globalThis);
