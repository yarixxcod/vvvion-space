import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const run = (source) => execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `import assert from 'node:assert/strict'; import * as t from './src/lib/social/grab-tool.ts'; ${source}`], { encoding: "utf8" });

test("a page of formats becomes a short list of choices", () => {
  run(`const f=[{vcodec:'none',acodec:'mp4a',ext:'m4a',filesize:3e6},{vcodec:'avc1',acodec:'none',height:1920,width:1080,filesize:5e7,ext:'mp4'},{vcodec:'vp9',acodec:'none',height:1920,width:1080,filesize:9e7,ext:'webm'},{vcodec:'avc1',acodec:'mp4a',height:1280,width:720,filesize:3e7,ext:'mp4'},{vcodec:'none',acodec:'none',ext:'mhtml',height:90}];
    const o=t.optionsOf({duration:60,formats:f});
    assert.deepEqual(o.map(x=>[x.id,x.bytes]),[['1080',53e6],['720',3e7],['mp3',1440000],['m4a',3e6]]);
    assert.deepEqual(t.optionsOf({duration:10,formats:[{ext:'mp4',vcodec:undefined,acodec:undefined,height:576,width:320,tbr:800}]}).map(x=>x.id),['360','mp3','m4a']);
    assert.deepEqual(t.optionsOf({formats:[{ext:'mp3',vcodec:'none',acodec:'mp3'}],duration:5}).map(x=>x.kind),['audio','audio']);
    assert.deepEqual(t.optionsOf({formats:[]}),[]);assert.deepEqual(t.optionsOf({entries:[null]}),[]);`);
});
test("only known choices reach the downloader", () => {
  run(`assert.ok(t.takeArgs('720').join(' ').includes('res:720'));assert.ok(!t.takeArgs('1;rm').join(' ').includes('1;'));assert.ok(t.takeArgs('mp3').includes('mp3'));`);
});
test("progress and reasons are read", () => {
  run(`assert.deepEqual(t.readProgress('vv|500|NA|1000.5|250.2|2|3|137'),{loaded:500,total:1001,speed:250,index:2,count:3,part:'137'});assert.equal(t.readProgress('[download] x'),null);
    assert.match(t.whyFailed('ERROR: [youtube] x: Private video','YouTube'),/закрытая/);assert.match(t.whyFailed("Sign in to confirm you're not a bot",'YouTube'),/без входа/);assert.equal(t.whyFailed('No video could be found in this tweet','X'),null);
    assert.equal(t.safeName('../../a/b: "c" 🦊','mp4'),'a b c.mp4');assert.equal(t.typeOf('exe'),null);`);
});
test("only the cookies of the chosen network are taken from a file", () => {
  run(`const {cookieFile}=await import('./src/lib/social/grab-cookies.ts'); const row=(d)=>[d,'TRUE','/','TRUE','1999999999','SID','v'].join('\\t');
    const file=cookieFile(['# Netscape HTTP Cookie File',row('.youtube.com'),'#HttpOnly_'+row('.google.com'),row('mail.google.com'),row('.bank.test'),row('.youtube.com.evil.test'),'junk'].join('\\n'),'youtube');
    assert.equal(file.split('\\n').filter(l=>l.includes('SID')).length,2);assert.ok(!file.includes('bank')&&!file.includes('mail'));assert.equal(cookieFile('x','vk'),'');`);
});
