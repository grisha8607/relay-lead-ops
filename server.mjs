import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createLead, revise, seed} from './core.mjs';

import {previewAgent,runModel,recordAgentResult} from './agent.mjs';

const db = new DatabaseSync(process.env.RELAY_DB || 'relay.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, payload TEXT NOT NULL, received_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS telegram_updates (id INTEGER PRIMARY KEY);');
const all = db.prepare('SELECT payload FROM leads ORDER BY received_at DESC, rowid DESC');
const find = db.prepare('SELECT payload FROM leads WHERE id = ?');
const store = db.prepare('INSERT INTO leads (id,payload,received_at) VALUES (?,?,?)');
const update = db.prepare('UPDATE leads SET payload = ? WHERE id = ?');
const addUpdate = db.prepare('INSERT OR IGNORE INTO telegram_updates VALUES (?)');
const lastUpdate = db.prepare('SELECT MAX(id) AS id FROM telegram_updates');
function insert(lead) {
  store.run(lead.id,JSON.stringify(lead),lead.events[0].at);
  return lead;
}
if (process.env.RELAY_SEED === '1' && !all.get()) seed().reverse().forEach(insert);

const files = {'/':'index.html','/index.html':'index.html','/style.css':'style.css','/app.js':'app.js','/core.mjs':'core.mjs','/agent.mjs':'agent.mjs'};
const formats = {html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript'};
const send = (res,status,value) => {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(value));
};
async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new Error('Use application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32_000) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const port = Number(process.env.PORT ?? 8789);
const host = '127.0.0.1';
const server = createServer(async (req,res) => {
  const validHosts = new Set([host + ':' + port,'localhost:' + port]);
  if (!validHosts.has(req.headers.host)) return send(res,403,{error:'Use the local workspace address.'});
  const path = new URL(req.url,'http://127.0.0.1').pathname;
  try {
    if (path === '/api/leads' && req.method === 'GET') return send(res,200,all.all().map(row => JSON.parse(row.payload)));
    if (req.method === 'POST' && path.startsWith('/api/')) {
      if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return send(res,403,{error:'Request origin is not allowed.'});
      const data = await readJson(req);
      if (path === '/api/leads') {
        return send(res,201,insert(createLead({name:data.name,email:data.email,message:data.message})));
      }
      const agentMatch = path.match(/^\/api\/leads\/([0-9a-f-]{36})\/analyze$/);
      if (agentMatch) {
        const row = find.get(agentMatch[1]);
        if (!row) return send(res,404,{error:'Lead not found.'});
        const lead = JSON.parse(row.payload);
        if (lead.status === 'Approved') return send(res,409,{error:'Reopen the lead before analyzing it.'});
        const model = process.env.RELAY_OLLAMA_MODEL;
        let result;
        try { result = model ? await runModel(lead,model) : previewAgent(lead); }
        catch { return send(res,502,{error:'Model analysis failed. Check the local model service and try again.'}); }
        const current = find.get(lead.id);
        if (current?.payload !== row.payload) return send(res,409,{error:'The lead changed during analysis. Refresh and retry.'});
        const updated = recordAgentResult(lead,result,model ? 'model' : 'preview');
        update.run(JSON.stringify(updated),lead.id);
        return send(res,200,updated);
      }
      const match = path.match(/^\/api\/leads\/([0-9a-f-]{36})$/);
      if (match) {
        const row = find.get(match[1]);
        if (!row) return send(res,404,{error:'Lead not found.'});
        const lead = revise(JSON.parse(row.payload),data.action,data.draft);
        update.run(JSON.stringify(lead),lead.id);
        return send(res,200,lead);
      }
    }
    const filename = Object.hasOwn(files,path) && files[path];
    if (req.method === 'GET' && filename) {
      const file = await readFile(new URL(filename,import.meta.url));
      res.writeHead(200,{'Content-Type':formats[filename.split('.').at(-1)] + '; charset=utf-8','X-Content-Type-Options':'nosniff'});
      return res.end(file);
    }
    send(res,404,{error:'Route not found.'});
  } catch (error) {
    if (error.code?.startsWith('ERR_SQLITE')) return send(res,500,{error:'Storage is unavailable.'});
    send(res,400,{error:error instanceof SyntaxError ? 'Invalid JSON.' : error.message});
  }
});

async function telegram(token) {
  if (!/^\d+:[\w-]+$/.test(token)) {
    console.error('Telegram token format is invalid.');
    return;
  }
  for (;;) {
    try {
      const offset = (lastUpdate.get().id ?? -1) + 1;
      const response = await fetch('https://api.telegram.org/bot' + token + '/getUpdates',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({offset,timeout:25,allowed_updates:['message']}),
        signal:AbortSignal.timeout(35_000)
      });
      const result = await response.json();
      if (!result.ok) throw new Error('Telegram request failed.');
      for (const entry of result.result) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const message = entry.message;
          if (addUpdate.run(entry.update_id).changes && message?.chat?.type === 'private' && message.text?.trim()) {
            insert(createLead({name:(message.from?.first_name || 'Telegram contact').slice(0,80),
              message:message.text.slice(0,5000),source:'Telegram'}));
          }
          db.exec('COMMIT');
        } catch { db.exec('ROLLBACK'); throw new Error('Telegram update could not be stored.'); }
      }
    } catch {
      console.error('Telegram intake unavailable. Retrying in 15 seconds.');
      await new Promise(resolve => setTimeout(resolve,15000));
    }
  }
}

server.listen(port,host,() => {
  console.log('Relay workspace http://' + host + ':' + port);
  if (process.env.RELAY_TELEGRAM_TOKEN) void telegram(process.env.RELAY_TELEGRAM_TOKEN);
});

