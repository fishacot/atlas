import { readFileSync } from 'node:fs'

export function scenario(file = new URL('../research/atlas-brain-case.json', import.meta.url)) {
  const {posts,...context} = JSON.parse(readFileSync(file,'utf8'))
  return {context, posts}
}

export async function replay({context,posts}, consume, until = posts.length) {
  if (!Number.isInteger(until) || until < 0 || until > posts.length)
    throw new Error('Укажите число сообщений от 0 до ' + posts.length)
  for (const raw of posts.slice(0,until)) {
    if (!Object.hasOwn(context.sources,raw.source)) throw new Error('Неизвестный источник')
    const post = { ...raw, day:raw.day ?? context.date, version:raw.version ?? 1 }
    const now = post.day + 'T' + post.time
    await consume(post,now)
  }
}
