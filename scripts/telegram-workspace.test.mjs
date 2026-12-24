import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
test('Telegram webhook, account isolation, delivery receipts and shared chats',()=>{
 const env={...process.env};delete env.NODE_TEST_CONTEXT;
 const run=spawnSync(process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','src/lib/social/telegram-workspace.test.ts'],{env,encoding:'utf8',timeout:120000});
 if(run.status===0)return;
 // Say which step failed instead of only that the child process did.
 const at=run.stdout.indexOf('not ok');
 throw new Error((at<0?run.stdout.slice(-1500):run.stdout.slice(at,at+1500))+run.stderr.slice(-500));
});
