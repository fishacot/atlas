import { DatabaseSync } from 'node:sqlite'

export class Store {
  constructor(file=':memory:') {
    const db=this.db=new DatabaseSync(file)
    db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS posts (
        seq INTEGER PRIMARY KEY, source TEXT REFERENCES sources, external TEXT NOT NULL,
        version INTEGER NOT NULL, published TEXT, received TEXT, post TEXT, ai TEXT,
        UNIQUE(source,external,version));
      CREATE TABLE IF NOT EXISTS facts (seq INTEGER PRIMARY KEY REFERENCES posts, data TEXT);
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY REFERENCES posts, data TEXT);
      CREATE TABLE IF NOT EXISTS restrictions (seq INTEGER PRIMARY KEY REFERENCES posts, data TEXT);
      CREATE TABLE IF NOT EXISTS actions (seq INTEGER REFERENCES posts, plan TEXT REFERENCES plans,
        data TEXT NOT NULL, PRIMARY KEY(seq,plan));
      CREATE TABLE IF NOT EXISTS vectors (seq INTEGER REFERENCES posts, model TEXT, data TEXT,
        PRIMARY KEY(seq,model));
      CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(body);
    `)
  }
  initialize(context,mode) {
    this.context=context
    const spec=JSON.stringify({context,mode})
    const old=this.db.prepare("SELECT value FROM settings WHERE key='scenario'").get()
    if (old && old.value!==spec) throw Error('Для другого сценария или режима выберите отдельный файл базы')
    this.db.prepare("INSERT OR IGNORE INTO settings VALUES ('scenario',?)").run(spec)
    for (const [id,src] of Object.entries(context.sources))
      this.db.prepare('INSERT OR IGNORE INTO sources VALUES (?,?)').run(id,JSON.stringify(src))
    for (const plan of context.plans)
      this.db.prepare('INSERT OR IGNORE INTO plans VALUES (?,?)').run(plan.id,JSON.stringify(plan))
  }
  latest(post) {
    const r=this.db.prepare('SELECT source,version,post FROM posts WHERE external=? ORDER BY version DESC LIMIT 1').get(post.id)
    if (r && post.source!==r.source) throw Error('ID поста уже занят другим источником')
    return r
  }
  rows() {
    return this.db.prepare(`SELECT seq,post,data FROM posts JOIN facts USING(seq)
      JOIN (SELECT min(seq) AS firstSeen, max(seq) AS seq FROM posts GROUP BY source, external)
      USING(seq) ORDER BY firstSeen`).all()
      .map(r=>({seq:r.seq,post:JSON.parse(r.post),fact:JSON.parse(r.data)}))
  }
  append({post,now,fact,ai,event,updates}) {
    const db=this.db
    db.exec('BEGIN IMMEDIATE')
    try {
      const {lastInsertRowid:seq}=db.prepare('INSERT INTO posts(source,external,version,published,received,post,ai) VALUES (?,?,?,?,?,?,?)')
        .run(post.source,post.id,post.version,post.day+'T'+post.time,now,JSON.stringify(post),JSON.stringify(ai||null))
      db.prepare('INSERT INTO facts VALUES (?,?)').run(seq,JSON.stringify(fact))
      db.prepare('INSERT INTO events VALUES (?,?)').run(seq,JSON.stringify(event))
      if (fact.path) db.prepare('INSERT INTO restrictions VALUES (?,?)').run(seq,JSON.stringify(fact))
      db.prepare('INSERT INTO search_index(rowid,body) VALUES (?,?)').run(seq,post.text)
      for (const item of updates) db.prepare('INSERT INTO actions VALUES (?,?,?)').run(seq,item.id,JSON.stringify(item))
      db.exec('COMMIT')
      return seq
    } catch(e) { db.exec('ROLLBACK'); throw e }
  }
  close(){this.db.close()}
}
