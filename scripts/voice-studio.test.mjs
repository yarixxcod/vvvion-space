import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVoiceInput, audioKind, MAX_TEXT, MAX_REFERENCE_BYTES } from '../src/lib/voice-studio.ts';
import { serviceView } from '../src/lib/service-view.ts';
const wav=Buffer.from('524946460000000057415645','hex');
const good={text:'Привет',transcript:'',reference:wav.toString('base64'),consent:true,provider:'qwen'};
test('reference checks and explicit consent',()=>{
 assert.deepEqual(validateVoiceInput(good),good);
 assert.equal(validateVoiceInput({...good,provider:'fish'}),null);
 assert.equal(validateVoiceInput({...good,provider:'anything'}),null);
 for(const invalid of [{consent:false},{consent:'true'},{text:' '},{text:'x'.repeat(MAX_TEXT+1)},{reference:'not base64'},{reference:Buffer.from('<script>').toString('base64')},{transcript:'x'.repeat(1001)},{reference:Buffer.alloc(MAX_REFERENCE_BYTES+1).toString('base64')}]) assert.equal(validateVoiceInput({...good,...invalid}),null);
 assert.equal(audioKind(wav),'wav'); assert.equal(audioKind(Buffer.from('not audio')),null);
 assert.equal(serviceView('voice'),'voice');
});
