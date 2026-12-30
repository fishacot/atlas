import {scenario,replay} from './scenario.mjs'
import {extract} from './extract.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'

mkdirSync(new URL('run/',import.meta.url),{recursive:true})
const data=scenario()
const report=[]
await replay(data,async post=>{
  const result=await extract(post,data.context)
  report.push({post,...result})
  writeFileSync(new URL('run/measure.json',import.meta.url), JSON.stringify(report,null,2))
  console.log(post.id,result.facts.map(f=>f.action).join(','),result.attempts)
},Number(process.argv[2]||data.posts.length))
