import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  mergeEmptyProfileFields,
  buildCharacterCardPrompt,
  safeMediaPath,
  extractThreadIdFromJsonl,
  findLatestGeneratedImage,
  createCharacterLabService
} from '../scripts/character-lab-service.mjs';
import { scriptPrompt } from '../scripts/codex-script-service.mjs';
import { validateItem } from '../src/worker.js';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('mergeEmptyProfileFields fills blank fields only, preserves user values, and simplifies Chinese', () => {
  const existing = { name: '林晚晴', gender: '', region: '台灣台北', occupation: '已有职业' };
  const suggested = {
    name: '張小美',
    gender: '女',
    age: '26',
    region: '新加坡',
    occupation: '花藝師',
    personality: '溫柔細緻',
    extraRequirements: '保留微卷短髮'
  };
  const { merged, filledKeys } = mergeEmptyProfileFields(existing, suggested);
  assert.equal(merged.name, '林晚晴');
  assert.equal(merged.occupation, '已有职业');
  assert.equal(merged.region, '台灣台北');
  assert.equal(merged.gender, '女');
  assert.equal(merged.age, '26');
  assert.equal(merged.personality, '温柔细致');
  assert.equal(merged.extraRequirements, '保留微卷短发');
  assert.deepEqual(filledKeys.sort(), ['age', 'extraRequirements', 'gender', 'personality']);
});

test('buildCharacterCardPrompt switches details between jade and general templates with fictional guardrails', () => {
  const jadePrompt = buildCharacterCardPrompt({
    name: '陈知微',
    template: 'jade',
    step1Prompt: '柔和日光，米白亚麻衬衫',
    profile: { name: '陈知微', gender: '女', age: '28', region: '台湾台中', height: '164', occupation: '茶室主理人', outfitStyle: '米白棉麻' }
  });
  assert.ok(jadePrompt.includes('NECK & COLLARBONE'));
  assert.ok(jadePrompt.includes('HANDS & WRISTS'));
  assert.ok(jadePrompt.includes('温暖放松'));
  assert.ok(jadePrompt.includes('FICTIONAL AI CHARACTER SHEET'));

  const generalPrompt = buildCharacterCardPrompt({
    name: '林晨',
    template: 'general',
    profile: { name: '林晨', gender: '男', age: '30', region: '新加坡' }
  });
  assert.ok(generalPrompt.includes('FRONT ATTIRE'));
  assert.ok(generalPrompt.includes('紧张'));
  assert.equal(generalPrompt.includes('HANDS & WRISTS'), false);
});

test('safeMediaPath rejects traversal, invalid IDs, and unsupported extensions', () => {
  const base = path.join(os.tmpdir(), 'char-lab-safe-test');
  assert.throws(() => safeMediaPath(base, '../evil', 'a.png'));
  assert.throws(() => safeMediaPath(base, 'char-abc', '../secret.png'));
  assert.throws(() => safeMediaPath(base, 'char-abc', 'payload.js'));
  const ok = safeMediaPath(base, 'char-abc_1', 'card-v1.png');
  assert.ok(ok.endsWith(path.join('char-abc_1', 'card-v1.png')));
});

test('extractThreadIdFromJsonl and findLatestGeneratedImage locate Codex generated image by thread_id', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-codex-img-'));
  try {
    const stdout = [
      '{"type":"thread.started","thread_id":"01a23ff7-72aa-7e93-984d-93db7bd1e42b"}',
      '{"type":"turn.started"}',
      '{"type":"turn.completed"}'
    ].join('\n');
    const threadId = extractThreadIdFromJsonl(stdout);
    assert.equal(threadId, '01a23ff7-72aa-7e93-984d-93db7bd1e42b');

    const imgDir = path.join(tmp, 'generated_images', threadId);
    fs.mkdirSync(imgDir, { recursive: true });
    const oldImg = path.join(imgDir, 'exec-old.png');
    const newImg = path.join(imgDir, 'exec-new.png');
    fs.writeFileSync(oldImg, Buffer.from(TINY_PNG_BASE64, 'base64'));
    fs.writeFileSync(newImg, Buffer.from(TINY_PNG_BASE64, 'base64'));
    fs.utimesSync(oldImg, new Date(1000), new Date(1000));
    fs.utimesSync(newImg, new Date(5000), new Date(5000));
    assert.equal(findLatestGeneratedImage(tmp, threadId), newImg);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('characterLabService lifecycle: create, upload ref, codex complete, generate card, sync reference, delete', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-charlab-'));
  try {
    let workspace = { items: [] };
    const fakeGenerated = path.join(tmp, 'generated-card-src.png');
    fs.writeFileSync(fakeGenerated, Buffer.from(TINY_PNG_BASE64, 'base64'));

    const service = createCharacterLabService(
      tmp,
      () => workspace,
      next => { workspace = next; },
      {
        codexAvailable: true,
        dreaminaAvailable: false,
        codexCompleter: async () => ({
          name: '被忽略的覆盖姓名',
          gender: '女',
          age: '27',
          region: '台灣高雄',
          height: '165',
          occupation: '平面設計師',
          interests: '茶席與老物件',
          personality: '细腻温暖',
          outfitStyle: '米白亚麻衬衫',
          voiceNotes: '柔和平稳',
          jadeFocus: '白冰平安扣吊坠',
          extraRequirements: '保留及肩微卷发'
        }),
        codexCardRunner: async () => ({ imagePath: fakeGenerated, threadId: 'thread-mock-1', message: 'ok' })
      }
    );

    const created = service.create({ name: '许静安', roleType: 'story_character', template: 'jade', profile: { name: '许静安' } });
    assert.ok(created.id.startsWith('char-'));

    const refRes = service.uploadReference(created.id, { filename: 'ref.png', mimeType: 'image/png', dataBase64: TINY_PNG_BASE64 });
    assert.ok(refRes.character.referenceImage?.file.endsWith('.png'));

    const completed = await service.completeProfile(created.id);
    assert.equal(completed.character.profile.name, '许静安');
    assert.equal(completed.character.profile.occupation, '平面设计师');
    assert.equal(completed.filledKeys.includes('name'), false);

    const job = service.startCardGeneration(created.id, { engine: 'codex', template: 'jade' });
    assert.equal(job.status, 'running');
    let settled = service.getJob(job.id);
    for (let i = 0; i < 20 && settled.status === 'running'; i++) {
      await new Promise(r => setTimeout(r, 20));
      settled = service.getJob(job.id);
    }
    assert.equal(settled.status, 'ready');
    const detail = service.get(created.id);
    assert.equal(detail.character.cards.length, 1);

    const synced = service.syncToWorkspaceReference(created.id);
    assert.doesNotThrow(() => validateItem(synced.reference));
    assert.equal(synced.reference.kind, 'reference');
    assert.equal(synced.reference.payload.type, '人物 / 声音');
    assert.equal(synced.reference.payload.storyVerified, false);

    const media = service.readMedia(created.id, detail.character.cards[0].file);
    assert.equal(media.contentType, 'image/png');
    assert.ok(media.buffer.length > 0);

    service.remove(created.id);
    assert.equal(service.list().length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('scriptPrompt injects boundCharacters for calm story tasks and omits them for factory tasks', () => {
  const chars = [{ id: 'char-1', name: '许静安', roleType: 'story_character', fictionalOnly: true, profile: { name: '许静安', outfitStyle: '米白亚麻' } }];
  const calmTask = { id: 't1', kind: 'task', day: '2026-12-04', payload: { title: '老玉扣心愿', channel: 'calm', duration: 60, market: '台湾', stages: [], referenceIds: [], checks: {}, metrics: {} } };
  const factoryTask = { ...calmTask, payload: { ...calmTask.payload, channel: 'factory' } };

  const calmOut = scriptPrompt(calmTask, [], {}, chars);
  assert.ok(calmOut.includes('boundCharacters'));
  assert.ok(calmOut.includes('许静安'));

  const factoryOut = scriptPrompt(factoryTask, [], {}, chars);
  assert.equal(factoryOut.includes('boundCharacters'), false);
});
