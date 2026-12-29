// Run after VITE_AUTH_ENABLED=true NITRO_PRESET=node-server npm run build:web.
// Uses disposable PGLite, test-only account and fake upstream audio (no real voice/keys).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { serializeSignedCookie } from 'better-call';
import { chromium } from 'playwright';
const dir=await mkdtemp(join(tmpdir(),'voice-studio-'));
const base='http://127.0.0.1:8871', secret='synthetic-voice-test-only-key-0123456789';
const token='fixture-session-token';
const cookieName='__Host-grok-auth.session_token';
let server,browser;
try {
 const pg=new PGlite(dir);
 try {
  await pg.exec('create table _migrations(name text primary key, applied_at timestamptz not null default now())');
  for(const name of (await readdir('migrations')).filter(x=>x.endsWith('.sql')).sort()) await pg.transaction(async tx=>{await tx.exec(await readFile(join('migrations',name),'utf8'));await tx.query('insert into _migrations(name) values ($1)',[name]);});
  await pg.exec(`insert into "user" (id,name,email,"emailVerified") values ('voice-user','Voice','voice@example.invalid',true); insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('voice-session','voice-user','${token}',now()+interval '1 hour',now()); insert into user_interests (user_id,topics,tone,skipped) values ('voice-user','','clear',true); insert into members (user_id,role) values ('voice-user','member'); insert into "user" (id,name,email,"emailVerified") values ('voice-ui','Voice UI','voice-ui@example.invalid',true); insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('voice-ui-session','voice-ui','fixture-ui-token',now()+interval '1 hour',now()); insert into user_interests (user_id,topics,tone,skipped) values ('voice-ui','','clear',true); insert into members (user_id,role) values ('voice-ui','member');`);
 }finally{await pg.close();}
 const audio=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=4','-ac','1','-ar','24000','-c:a','pcm_s16le','-f','wav','pipe:1']);
 const canonical=Buffer.alloc(44+4*48000);canonical.write('RIFF');canonical.writeUInt32LE(canonical.length-8,4);canonical.write('WAVEfmt ',8);canonical.writeUInt32LE(16,16);canonical.writeUInt16LE(1,20);canonical.writeUInt16LE(1,22);canonical.writeUInt32LE(24000,24);canonical.writeUInt32LE(48000,28);canonical.writeUInt16LE(2,32);canonical.writeUInt16LE(16,34);canonical.write('data',36);canonical.writeUInt32LE(canonical.length-44,40);
 const ogg=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=330:duration=4','-c:a','libopus','-f','ogg','pipe:1']);
 const guard=join(dir,'mock.cjs');
 await writeFile(guard,`const orig=global.fetch; const {decode}=require(${JSON.stringify(process.cwd()+'/node_modules/@msgpack/msgpack')}); global.fetch=async(url,opts)=>{if(String(url)==='https://worker.invalid/synthesize'){if(JSON.parse(opts.body).provider!=='qwen')throw Error('bad qwen');return new Response(Buffer.from('${ogg.toString('base64')}','base64'),{headers:{'content-type':'audio/ogg'}});}if(String(url)==='https://api.fish.audio/v1/tts'){const body=decode(opts.body);if(opts.headers.model!=='s3-pro-free'||body.format!=='opus'||!body.references[0].text||body.references[0].audio[0]!==82)throw Error('bad fish');return new Response(Buffer.from('${ogg.toString('base64')}','base64'),{headers:{'content-type':'audio/opus'}});}if(String(url).startsWith('https://fixture001.ap-southeast-1.maas.aliyuncs.com/')){const data=JSON.parse(opts.body);if(data.input.action==='create_voice'){return Response.json({output:{voice_id:data.input.target_model+'-'+data.input.prefix+'-fake'}});}if(data.input.action==='delete_voice'){require('node:fs').writeFileSync(${JSON.stringify(join(dir,'deleted'))},data.input.voice_id);return Response.json({output:{}});}if(data.model==='qwen-audio-3.1-tts-flash'&&data.input.format==='opus')return new Response('data: '+JSON.stringify({output:{audio:{data:'${ogg.toString('base64')}'}}})+'\\n\\ndata: '+JSON.stringify({output:{finish_reason:'stop'}})+'\\n\\n',{headers:{'content-type':'text/event-stream'}});throw Error('unexpected cloud call');}if(new URL(String(url)).hostname==='127.0.0.1')return orig(url,opts);throw Error('network disabled');};`);
 server=spawn(process.execPath,['--require',guard,'.output/server/index.mjs'],{env:{PATH:process.env.PATH,DATABASE_URL:'',PGLITE_DATA_DIR:dir,PORT:'8871',HOST:'127.0.0.1',NITRO_PORT:'8871',NITRO_HOST:'127.0.0.1',BETTER_AUTH_URL:base,BETTER_AUTH_SECRET:secret,VITE_AUTH_ENABLED:'true',NODE_ENV:'production',VVVION_VOICE_WORKER_URL:'https://worker.invalid/',VVVION_VOICE_WORKER_TOKEN:'a'.repeat(32),VVVION_FISH_API_KEY:'fixture',VVVION_FISH_HOSTED_APPROVED:'1',VVVION_QWEN_CLOUD_ENABLED:'1',VVVION_QWEN_API_KEY:'fixture',VVVION_QWEN_WORKSPACE:'fixture001'},stdio:['ignore','ignore','inherit']});
 for(let i=0;i<50;i++){if(await fetch(base+'/api/health').then(r=>r.ok,()=>false))break;if(i===49)throw Error('Nitro unavailable');await delay(400);}
 assert.equal((await fetch(base+'/api/voice-studio')).status,401);
 const signed=await serializeSignedCookie(cookieName,token,secret);const cookie=signed.split(';')[0];
 const access=await fetch(base+'/api/voice-studio',{headers:{cookie}}); assert.equal(access.status,200);assert.deepEqual((await access.json()).providers,{elevenlabs:false,qwen:true,fish:true,'qwen-cloud':true});
 const foreign=await fetch(base+'/api/voice-studio',{method:'POST',headers:{cookie,origin:'https://evil.invalid','content-type':'application/json'},body:'{}'});assert.equal(foreign.status,403);
 const malformed=await fetch(base+'/api/voice-studio',{method:'POST',headers:{cookie,origin:base,'content-type':'application/json'},body:'{}'});assert.equal(malformed.status,400);
 for(const provider of ['qwen','fish','qwen-cloud']){const r=await fetch(base+'/api/voice-studio',{method:'POST',headers:{cookie,origin:base,'content-type':'application/json'},body:JSON.stringify({text:'Тест',transcript:'Образец',consent:true,provider,reference:canonical.toString('base64')})});assert.equal(r.status,200,provider);assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,4).toString(),'OggS');}
 assert.match(await readFile(join(dir,'deleted'),'utf8'),/^qwen-audio-3.1-tts-flash-vv/);
 const limited=await fetch(base+'/api/voice-studio',{method:'POST',headers:{cookie,origin:base,'content-type':'application/json'},body:JSON.stringify({text:'Тест',transcript:'Образец',consent:true,provider:'fish',reference:canonical.toString('base64')})});assert.equal(limited.status,429);
 console.log('HTTP: guest denial, free account, origin guard, invalid input, three provider adapters, cloud cleanup, OGG and shared quota passed.');
 if(process.env.SKIP_UI !== '1'){
 // Reset only test rate windows for the UI portion.
 const reset=await fetch(base+'/api/health');assert.ok(reset.ok);
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU',acceptDownloads:true});
 await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const uiCookie=(await serializeSignedCookie(cookieName,'fixture-ui-token',secret)).split(';')[0]; await page.context().addCookies([{name:cookieName,value:uiCookie.slice(cookieName.length+1),domain:'127.0.0.1',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
 await page.goto(base+'/?place=services&svc=voice&lang=ru');
 await page.getByRole('heading',{name:'Voice Studio'}).waitFor({timeout:20000});
 await page.getByRole('button',{name:/Qwen3-TTS/}).waitFor();
 assert.ok(await page.getByRole('button',{name:/Qwen3-TTS/}).isEnabled()); await page.getByRole('button',{name:/Qwen3-TTS/}).click();
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 await page.setViewportSize({width:390,height:844});
 await page.locator('input[type=file]').setInputFiles({name:'fixture.wav',mimeType:'audio/wav',buffer:audio});
 await page.getByRole('textbox',{name:'02 · Текст для синтеза'}).fill('Привет!');
 await page.getByRole('checkbox',{name:/Это мой голос/}).check();
 await page.getByRole('button',{name:'Создать аудио'}).click();
 await page.getByRole('link',{name:'Скачать OGG'}).waitFor({timeout:20000});
 const player=page.locator('[data-voice-player]').last();
 await player.getByRole('button',{name:'Воспроизвести'}).click();
 await player.getByRole('button',{name:'Пауза'}).waitFor();
 await player.getByRole('button',{name:'Скорость 1×'}).click();
 assert.equal(await player.locator('audio').evaluate(el=>el.playbackRate),1.5);
 await player.getByRole('slider',{name:'Позиция воспроизведения'}).waitFor();
 await page.waitForFunction(()=>Number.isFinite(Array.from(document.querySelectorAll('audio')).at(-1)?.duration)&&Array.from(document.querySelectorAll('audio')).at(-1)?.duration>0);
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 await page.setViewportSize({width:390,height:844});
 const download=page.waitForEvent('download');await page.getByRole('link',{name:'Скачать OGG'}).click();assert.equal((await download).suggestedFilename(),'vvvion-voice.ogg');
 await page.getByRole('button',{name:/Fish Audio/}).click();assert.equal(await page.getByRole('button',{name:'Создать аудио'}).isEnabled(),false);
 await page.getByPlaceholder('Что сказано в записи').fill('Образец');await page.getByRole('checkbox',{name:/Это мой голос/}).check();await page.getByRole('button',{name:'Создать аудио'}).click();await page.getByRole('link',{name:'Скачать OGG'}).waitFor({timeout:20000});
 await page.locator('[data-voice-player]').last().scrollIntoViewIfNeeded();
 await page.screenshot({path:'/tmp/vvvion-voice-studio-390.png',fullPage:true});
 console.log('Free account, both providers, OGG download, and 320/390/1280 layout passed (mock audio).');
 }
}finally{await browser?.close();server?.kill();if(server)await new Promise(r=>server.once('exit',r));await rm(dir,{recursive:true,force:true});}
