import assert from 'node:assert/strict';
import test from 'node:test';
import { audioKind } from '../src/lib/voice-studio.ts';
import { isCloner, ownVoice, speakInput, toneOf } from '../src/lib/voice-engines.ts';
import { serviceView } from '../src/lib/service-view.ts';

test('sounds are known by their first bytes', () => {
  assert.equal(audioKind(Buffer.from('524946460000000057415645', 'hex')), 'wav');
  assert.equal(audioKind(Buffer.from('not audio')), null);
  assert.equal(serviceView('voice'), 'voice');
});
test('a request to speak is trimmed to what the engines take', () => {
  const id = '0f0e0d0c-1111-4222-8333-444455556666';
  assert.equal(ownVoice(`own:${id}`), id);
  assert.equal(ownVoice('own:../../x'), null);
  assert.equal(speakInput({ voice: 'evil:x', text: 'Привет' }), null);
  assert.equal(speakInput({ voice: 'site:1', text: 'x'.repeat(3_001) }), null);
  const said = speakInput({ voice: `own:${id}`, text: ' Привет ', speed: 7, tone: { stability: 9, style: -1 }, format: 'exe', lang: 'russian' });
  assert.deepEqual(said, { voice: `own:${id}`, text: 'Привет', speed: 1, tone: { stability: 1, similarity: 0.75, style: 0 }, lang: undefined, format: undefined });
  assert.equal(toneOf('loud'), undefined);
  assert.equal(isCloner('openai'), false);
});
