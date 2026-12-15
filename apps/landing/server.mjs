import {createServer} from 'node:http';
import {createReadStream, statSync} from 'node:fs';
import {resolve, sep, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./site/',import.meta.url));
const port=Number(process.argv[2] || 4186);
const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',mp4:'video/mp4',woff2:'font/woff2',ttf:'font/ttf',txt:'text/plain; charset=utf-8'};
createServer((req,res)=>{
  try{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(root,'.'+(path==='/'?'/index.html':path));
    if(!file.startsWith(resolve(root)+sep)) throw new Error('path');
    const info=statSync(file);
    if(!info.isFile()) throw new Error('file');
    const type=types[extname(file).slice(1)] || 'application/octet-stream';
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
    const start=range?Number(range[1]):0;
    const end=Math.min((range?.[2]?Number(range[2]):info.size-1),info.size-1);
    if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+info.size}).end();return;}
    res.writeHead(range?206:200,{'Content-Type':type,'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+info.size}:{})});
    if(req.method==='HEAD')res.end();
    else createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
  }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Página não encontrada.');}
}).listen(port,'127.0.0.1',()=>console.log('Vitry em http://127.0.0.1:'+port));
