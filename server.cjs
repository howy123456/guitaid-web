'use strict';
// Dependency-free server. Singing and score processing stay in the browser.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {makeCoachHandler}=require('./coach-api.cjs');
const root = path.join(__dirname, 'public');
const mime = {'.mjs':'application/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.gz':'application/gzip','.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.pdf':'application/pdf'};
function createServer(options={}) {
  const coach=makeCoachHandler(options);
  return http.createServer(async (req, res) => {
    const json = (status, data) => { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); };
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { return json(400, {error:'網址格式不正確。'}); }
    if (pathname.startsWith('/api/coach')) {await coach.handle(req,res,pathname);return;}
    if(pathname==='/app-config.js'&&['GET','HEAD'].includes(req.method)){
      res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
      if(req.method==='HEAD')return res.end();
      return res.end('window.GuitAIdConfig = { youtubeEnabled: false, apiBase: "", coachEnabled: '+String(coach.config.enabled)+', coachApiBase: "" };');
    }
    if (pathname === '/health') return json(200, {ok:true, analysisConfigured:false, mode:'web-demo'});
    if (pathname === '/analyze') return json(503, {error:'目前未啟用 YouTube 聲音分析。請加入吉他譜圖片、PDF 或文字譜，繼續讀譜與轉調。'});
    if (!['GET','HEAD'].includes(req.method)) return json(405, {error:'不支援此操作。'});
    if (pathname.split('/').some(part => part.startsWith('.') || part.includes('\\'))) return json(404, {error:'找不到檔案。'});
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return json(404, {error:'找不到檔案。'});
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) return json(404, {error:'找不到檔案。'});
      res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream','Content-Length':stat.size,'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':pathname === '/' || file.endsWith('.html') || file.endsWith('app-config.js') ? 'no-cache' : 'public, max-age=3600'});
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(file); stream.on('error', () => res.destroy()); stream.pipe(res);
    });
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  createServer().listen(port, '0.0.0.0', () => console.log('GuitAId ready: http://localhost:' + port));
}
module.exports = {createServer};
