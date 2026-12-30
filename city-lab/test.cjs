const test=require('node:test');
const assert=require('node:assert/strict');
const e=require('./engine.js');
test('ремонт моста разрывает маршруты без лестниц',()=>{
  const before=e.evaluate('repair',[]);
  assert.equal(before.wheelReached,0);
  const after=e.evaluate('repair',e.optimize('repair',6));
  assert.equal(after.wheelReached,after.wheelTotal);
  assert.equal(after.reached,after.total);
});
test('маршруты соблюдают закрытия и ограничения по лестницам',()=>{
  for(const scenario of Object.keys(e.scenarios)) {
    const selected=e.optimize(scenario,8), result=e.evaluate(scenario,selected);
    for(const r of result.routes) if(r.route) {
      for(let i=1;i<r.route.path.length;i++) {
        const a=r.route.path[i-1],b=r.route.path[i];
        const edge=result.net.find(x=>(x.a===a&&x.b===b)||(x.a===b&&x.b===a));
        assert.ok(edge&&!edge.closed&&(!r.accessible||!edge.stairs));
      }
    }
  }
});
test('оптимизация соблюдает бюджет, результат не ухудшается при его увеличении',()=>{
  for(const scenario of Object.keys(e.scenarios)) {
    let previous=Infinity;
    for(let budget=0;budget<=16;budget++) {
      const ids=e.optimize(scenario,budget);
      const cost=e.actions.filter(a=>ids.includes(a.id)).reduce((s,a)=>s+a.cost,0);
      const score=e.evaluate(scenario,ids).score;
      assert.ok(cost<=budget);
      assert.ok(score<=previous);
      previous=score;
    }
  }
});
