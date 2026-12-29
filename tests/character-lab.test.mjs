import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import vm from 'node:vm';
import { createCharacterLab, isLocalNodeRuntime } from '../src/character-lab/index.js';
import {
  ASSET_TYPES,
  CARD_TEMPLATES,
  buildAssetAnalysisPrompt,
  buildAssetCodexInstruction,
  buildAssetImagePrompt,
  buildCardPrompt,
  buildProfileCompletePrompt,
  buildRenderCodexInstruction,
  buildRenderPrompt,
  profileFromTemplate,
} from '../src/character-lab/prompts.js';
import { getClientConfig, resolveSettings } from '../src/character-lab/settings.js';
import { extractPaths } from '../src/character-lab/codex.js';
import {
  MAX_REFERENCE_IMAGES,
  normalizeCharacter,
  normalizeCharacterCard,
  normalizeRender,
  readReferenceImageIds,
} from '../src/character-lab/storage.js';
import { migrateLegacyCharacterLab } from '../scripts/migrate-character-lab.mjs';
import { scriptPrompt } from '../scripts/codex-script-service.mjs';
import { webPlanPrompt } from '../scripts/codex-web-service.mjs';

const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function invokeRouter(handleRequest, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:4318', ...headers };
    if (body !== null) {
      req.push(Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
    }
    req.push(null);

    const chunks = [];
    let statusCode = 200;
    let resHeaders = {};
    const res = new EventEmitter();
    res.headersSent = false;
    res.writeHead = (status, hdrs = {}) => {
      statusCode = status;
      resHeaders = Object.fromEntries(Object.entries(hdrs).map(([k, v]) => [k.toLowerCase(), v]));
      res.headersSent = true;
    };
    res.end = chunk => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const buf = Buffer.concat(chunks);
      const ct = resHeaders['content-type'] || '';
      resolve({
        status: statusCode,
        headers: resHeaders,
        body: buf,
        json: () => (ct.includes('json') ? JSON.parse(buf.toString('utf8')) : null),
      });
    };

    handleRequest(req, res, new URL(urlPath, 'http://127.0.0.1:4318')).catch(reject);
  });
}

test('settings resolves defaults under local-data/character-lab, applies env overrides, validates errors, and redacts secrets', () => {
  const defaults = resolveSettings({}, {}, '');
  assert.ok(defaults.libraryDir.endsWith(path.join('local-data', 'character-lab')));
  assert.equal(defaults.version, '3.1.0');
  assert.equal(defaults.imageModel, 'gpt-6-sol');
  assert.equal(defaults.maxPromptChars, 8_000);
  assert.equal(defaults.maxRecentRenders, 8);

  const envResolved = resolveSettings({}, {
    JADE_CHARACTER_LAB_DIR: '~/custom-char-lab',
    JADE_CHARACTER_LAB_IMAGE_TIMEOUT_MS: '180000',
    JADE_CHARACTER_LAB_ALLOW_LOCAL_IMAGE_PATHS: 'false',
  }, '');
  assert.equal(envResolved.libraryDir, path.resolve(os.homedir(), 'custom-char-lab'));
  assert.equal(envResolved.imageTimeoutMs, 180_000);
  assert.equal(envResolved.allowLocalImagePaths, false);

  assert.throws(() => resolveSettings({ imageTimeoutMs: 1000 }, {}, ''), /imageTimeoutMs/);
  assert.throws(() => resolveSettings({ imageReasoningEffort: 'extreme' }, {}, ''), /imageReasoningEffort/);

  const clientCfg = getClientConfig(defaults);
  assert.equal('codexCommand' in clientCfg, false);
  assert.equal('codexHome' in clientCfg, false);
});

test('prompts build 4:3/3:2/16:9 cards, varied profile completion, asset types, and 3:4 asset-image render prompt', () => {
  assert.deepEqual(CARD_TEMPLATES.map(t => t.key), ['classic', 'studio', 'lineup']);

  const card = buildCardPrompt({ name: '宋栖', gender: '女', age: '24', region: '成都', height: '168 cm', occupation: '插画师', hobbies: '摄影' }, '短发留鬓角', 'classic');
  assert.ok(card.includes('CHARACTER STUDIO / 角色工坊'));
  assert.ok(card.includes('同一角色的多张参考图'));
  assert.ok(card.includes('4:3'));
  assert.ok(card.includes('素色运动内衣和平角运动短裤，赤足'));
  assert.ok(card.includes('宋栖'));
  assert.ok(card.includes('短发留鬓角'));

  const studioCard = buildCardPrompt({ name: '宋栖', gender: '女' }, '靠左光', 'studio');
  assert.ok(studioCard.includes('横版 3:2'));
  assert.ok(studioCard.includes('1) 大特写：占左侧加宽竖幅'));
  assert.ok(studioCard.includes('素色运动内衣和平角运动短裤，赤足'));
  assert.ok(studioCard.includes('靠左光'));

  const lineupCard = buildCardPrompt({ name: '宋栖', gender: '男' }, '', 'lineup');
  assert.ok(lineupCard.includes('横版 16:9'));
  assert.ok(lineupCard.includes('六个竖幅从左到右'));
  assert.ok(lineupCard.includes('素色运动内衣和平角运动短裤，赤足'));

  const profPrompt = buildProfileCompletePrompt({ region: '日本' }, '日式胶片感', {
    seed: 'abc12345',
    existingNames: ['林知遥', '高桥葵'],
    retryNote: '“高桥葵”已经用过，本轮必须换一个不同的名字。',
  });
  assert.ok(profPrompt.includes('region 是日本'));
  assert.ok(profPrompt.includes('命名要有变化'));
  assert.ok(profPrompt.includes('本次命名种子：abc12345'));
  assert.ok(profPrompt.includes('林知遥、高桥葵'));
  assert.ok(profPrompt.includes('高桥葵”已经用过'));
  assert.ok(profPrompt.includes('日式胶片感'));
  assert.ok(profPrompt.includes('多张参考图'));

  const analysisPrompt = buildAssetAnalysisPrompt();
  assert.ok(analysisPrompt.includes('第一张附件是主参考'));

  const shoeAssetPrompt = buildAssetImagePrompt('shoe', { desc: '黑色乐福鞋', prompt: 'black leather loafers', fields: { style: '乐福鞋' } });
  assert.ok(shoeAssetPrompt.includes('鞋履素材库展示图'));
  assert.ok(shoeAssetPrompt.includes('综合附件中同一角色的多张参考图'));
  assert.ok(shoeAssetPrompt.includes('不要出现真人的腿'));

  const poseAssetPrompt = buildAssetImagePrompt('pose', { desc: '单腿微屈站姿', prompt: 'one-leg raised pose', fields: { pose: '站姿' } });
  assert.ok(poseAssetPrompt.includes('以附件第一张（主参考）的姿势、机位和构图为唯一姿势依据'));
  assert.ok(buildAssetCodexInstruction('pose', poseAssetPrompt).includes('the first attached image is the pose reference'));
  assert.ok(buildAssetCodexInstruction('hair', '').includes('Use all attached images to confirm'));

  const renderWithShoe = buildRenderPrompt({
    hasReference: true,
    hasAssetReferences: true,
    character: { name: '宋栖', age: '24', region: '成都' },
    assets: {
      outfit: { desc: '米白风衣套装', prompt: 'beige trench coat set' },
      shoe: { desc: '酒红切尔西靴', prompt: 'burgundy chelsea boots' },
    },
    notes: '傍晚河堤微风',
  });
  assert.ok(renderWithShoe.includes('附件第一张是角色身份参考'));
  assert.ok(renderWithShoe.includes('附件后面的图是本次选中的素材参考'));
  assert.ok(renderWithShoe.includes('鞋履替换：用这双鞋替换服装自带的鞋'));
  assert.ok(renderWithShoe.includes('酒红切尔西靴'));
  assert.ok(renderWithShoe.includes('傍晚河堤微风'));

  const renderAssetsOnly = buildRenderPrompt({
    hasReference: false,
    hasAssetReferences: true,
    assets: { hair: { desc: '高马尾', prompt: 'high ponytail' } },
  });
  assert.ok(renderAssetsOnly.includes('没有角色身份参考；附件是本次选中的素材参考'));

  const renderInstructionBoth = buildRenderCodexInstruction('prompt text', {
    hasReference: true,
    assetTypes: ['hair', 'outfit', 'pose'],
  });
  assert.ok(renderInstructionBoth.includes('The first attached image is the character identity reference.'));
  assert.ok(renderInstructionBoth.includes('The following image(s) are selected asset references for: hair, outfit, pose.'));

  const renderInstructionAssetsOnly = buildRenderCodexInstruction('prompt text', {
    hasReference: false,
    assetTypes: ['outfit'],
  });
  assert.ok(renderInstructionAssetsOnly.includes('The attached image(s) are selected asset references for: outfit.'));

  assert.equal(normalizeCharacterCard({ imageId: 'img_1', template: 'studio' }).template, 'studio');
  assert.equal(normalizeCharacterCard({ imageId: 'img_2', template: 'lineup' }).template, 'lineup');
  assert.equal(normalizeCharacterCard({ imageId: 'img_3', template: 'unknown' }).template, 'classic');
  assert.equal(normalizeCharacterCard({ imageId: 'img_4' }).template, 'classic');

  const parsedLegacy = profileFromTemplate('名字：小林\n地域：杭州\n性格：沉静');
  assert.equal(parsedLegacy.name, '小林');
  assert.equal(parsedLegacy.region, '杭州');
});

test('extractPaths supports Windows drive paths, file URLs, and Unix paths while blocking traversal', () => {
  const root = path.resolve(os.tmpdir(), 'codex-home-test', 'generated_images');
  const winFile = path.join(root, 'thread_1', 'out.png');
  const outsideFile = path.resolve(os.tmpdir(), 'outside.png');
  const found = extractPaths(`Result:\nfile:///${winFile.replaceAll('\\', '/')}\n${outsideFile}`, root);
  assert.deepEqual(found, [winFile]);
});

test('end-to-end character lab workflow via router: card creation, asset analysis & generation, 3:4 render, and deletion', async () => {
  assert.equal(isLocalNodeRuntime(), true);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-scl-e2e-'));
  const libDir = path.join(tmp, 'character-lab');
  const codexHome = path.join(tmp, 'codex-home');
  const localRefFile = path.join(tmp, 'local-import.png');
  fs.writeFileSync(localRefFile, TINY_PNG_BYTES);

  let fakeRunCount = 0;
  let profileCompleteRunCount = 0;
  let simulateCollisionOnce = false;
  const recordedCalls = [];
  const fakeProcess = async (_cmd, args, options = {}) => {
    fakeRunCount++;
    const iPaths = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-i' && i + 1 < args.length) iPaths.push(args[i + 1]);
    }
    const stdinInputIdx = args.indexOf('--output-schema');
    recordedCalls.push({
      args,
      iPaths,
      stdinText: options.stdinText || '',
      schema: stdinInputIdx >= 0 ? path.basename(args[stdinInputIdx + 1]) : null,
    });
    const outIdx = args.indexOf('-o');
    const outFile = outIdx >= 0 ? args[outIdx + 1] : '';
    const schemaIdx = args.indexOf('--output-schema');
    if (schemaIdx >= 0 && outFile) {
      const schemaFile = args[schemaIdx + 1];
      if (schemaFile.endsWith('profile.schema.json')) {
        profileCompleteRunCount++;
        const returnedName = simulateCollisionOnce && profileCompleteRunCount === 2 ? '宋栖' : (simulateCollisionOnce ? '顾清晏' : '宋栖');
        fs.writeFileSync(outFile, JSON.stringify({
          name: returnedName,
          gender: '女',
          age: '25 岁',
          region: '成都',
          height: '168 cm',
          occupation: '玉雕设计助理',
          hobbies: '胶片摄影',
          personality: '沉静细腻',
        }));
      } else {
        fs.writeFileSync(outFile, JSON.stringify({
          summary: '中长黑直发搭配素色西装套装',
          hair: { name: '黑直发', nameEn: 'Straight Black Hair', desc: '齐肩直发', prompt: 'straight black hair', tags: ['直发'], fields: { length: '齐肩', bangs: '八字刘海', texture: '顺滑', color: '乌黑', styling: '自然垂落' } },
          outfit: { name: '素色套装', nameEn: 'Minimal Suit', desc: '米白西装外套与长裤配平底鞋', prompt: 'ivory blazer trousers flat shoes', tags: ['通勤'], fields: { silhouette: '直筒', pieces: ['西装外套', '直筒长裤'], layers: ['内搭'], fabrics: ['棉麻'], details: ['单排扣'], palette: ['米白'] } },
          shoe: { name: '米白乐福鞋', nameEn: 'Ivory Loafers', desc: '方头平底乐福鞋', prompt: 'ivory square toe loafers', tags: ['平底'], fields: { style: '乐福鞋', toe: '方头', heel: '平底', material: '哑光皮', color: '米白', details: ['车缝线'] } },
          pose: { name: '自然站姿', nameEn: 'Standing Pose', desc: '微侧站立平视镜头', prompt: 'natural standing three-quarter view', tags: ['全身'], fields: { pose: '站姿', camera: '平视', framing: '全身', mood: '沉静' } },
        }));
      }
      return { stdout: '', stderr: '' };
    }
    const genDir = path.join(codexHome, 'generated_images', 'thread_mock_' + fakeRunCount);
    fs.mkdirSync(genDir, { recursive: true });
    const imgPath = path.join(genDir, 'img.png');
    fs.writeFileSync(imgPath, TINY_PNG_BYTES);
    if (outFile) fs.writeFileSync(outFile, imgPath);
    return {
      stdout: `{"type":"thread.started","thread_id":"thread_mock_${fakeRunCount}"}\n`,
      stderr: '',
    };
  };

  try {
    const lab = createCharacterLab({
      config: { libraryDir: libDir, codexHome, codexCommand: 'mock-codex' },
      configFilePath: '',
      deps: { runProcess: fakeProcess },
    });

    // 1. Config & Health
    const cfgRes = await invokeRouter(lab.handleRequest, 'GET', '/api/character-lab/config');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.json().libraryDir, libDir);
    assert.equal('codexCommand' in cfgRes.json(), false);

    // 2. Import 2 reference images + complete profile + generate 4:3 card with multi-ref
    const impRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/reference/import', {
      body: { path: `"${localRefFile}"` },
    });
    assert.equal(impRes.status, 200);
    const refId = impRes.json().imageId;
    assert.ok(refId.startsWith('img_'));

    const refId2 = 'img_extra_ref2';
    const putRef2 = await invokeRouter(lab.handleRequest, 'PUT', `/api/character-lab/image/${refId2}`, { body: TINY_PNG_BYTES });
    assert.equal(putRef2.status, 200);

    const compRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/profile/complete', {
      body: { profile: { region: '成都' }, referenceImageIds: [refId, refId2] },
    });
    assert.equal(compRes.status, 200);
    assert.equal(compRes.json().profile.name, '宋栖');
    assert.ok(compRes.json().filled.includes('name'));
    assert.equal(recordedCalls.at(-1).iPaths.length, 2);

    const cardGenRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/generate', {
      body: { prompt: buildCardPrompt(compRes.json().profile, ''), referenceImageIds: [refId, refId2] },
    });
    assert.equal(cardGenRes.status, 200);
    assert.equal(cardGenRes.headers['content-type'], 'image/png');
    assert.equal(recordedCalls.at(-1).iPaths.length, 2);

    await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/image/img_card_1', {
      body: cardGenRes.body,
    });

    // Save v3 character with 'studio' template into library.json (multi-ref normalized cleanly)
    const saveLib = await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/library', {
      body: {
        schemaVersion: 3,
        characters: [{
          schemaVersion: 3,
          id: 'char_test_1',
          profile: compRes.json().profile,
          notes: '',
          referenceImageIds: [refId, refId2],
          referenceSource: 'path',
          referencePrompt: '',
          card: { imageId: 'img_card_1', prompt: 'card prompt', template: 'studio', width: 1, height: 1, createdAt: new Date().toISOString() },
        }],
        renders: [],
      },
    });
    assert.equal(saveLib.status, 200);

    // 2b. Profile completion reads existing names from library.json and retries on collision
    simulateCollisionOnce = true;
    const collisionCompRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/profile/complete', {
      body: { profile: { region: '成都' }, referenceImageIds: [refId] },
    });
    assert.equal(collisionCompRes.status, 200);
    assert.equal(collisionCompRes.json().profile.name, '顾清晏');
    assert.equal(profileCompleteRunCount, 3);
    assert.ok(recordedCalls.at(-2).stdinText.includes('宋栖'));
    assert.ok(recordedCalls.at(-1).stdinText.includes('“宋栖”已经用过'));

    // Verify scriptPrompt & webPlanPrompt read v3 bound characters from library.json
    const bound = JSON.parse(fs.readFileSync(path.join(libDir, 'library.json'), 'utf8')).characters;
    assert.equal(bound.length, 1);
    assert.equal(bound[0].card.template, 'studio');
    assert.deepEqual(bound[0].referenceImageIds, [refId, refId2]);
    assert.equal(bound[0].referenceImageId, refId);
    const calmTask = { id: 't1', kind: 'task', day: '2026-12-06', payload: { title: '测试绑定', channel: 'calm', duration: 60, characterIds: ['char_test_1'], stages: [], referenceIds: [], checks: {}, metrics: {} } };
    const outScript = scriptPrompt(calmTask, [], {}, bound.map(c => ({ id: c.id, name: c.profile.name, fictionalOnly: true, profile: c.profile, hasCardImage: true })));
    assert.ok(outScript.includes('宋栖'));
    const outWeb = webPlanPrompt({ title: '测试', duration: 60, provider: 'gemini', reference: false }, calmTask, [], {}, bound.map(c => ({ id: c.id, name: c.profile.name, fictionalOnly: true, profile: c.profile, hasCardImage: true })));
    assert.ok(outWeb.includes('宋栖'));

    // 3. Asset ingest: upload 2 refs -> analyze receives 2 -i -> hair/outfit/shoe receive 2 -i -> pose receives ONLY [0]
    assert.equal((await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/assets/reference/ref_a1', { body: TINY_PNG_BYTES })).status, 200);
    assert.equal((await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/assets/reference/ref_a2', { body: TINY_PNG_BYTES })).status, 200);

    const analyzeRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/assets/analyze', {
      body: { referenceImageIds: ['ref_a1', 'ref_a2'] },
    });
    assert.equal(analyzeRes.status, 200);
    assert.equal(recordedCalls.at(-1).iPaths.length, 2);
    const analysis = analyzeRes.json().analysis;

    const generatedAssets = {};
    for (const t of ASSET_TYPES) {
      const genAssetRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/assets/generate', {
        body: { type: t.key, referenceImageIds: ['ref_a1', 'ref_a2'], asset: analysis[t.key] },
      });
      assert.equal(genAssetRes.status, 200);
      const entry = genAssetRes.json().entry;
      generatedAssets[t.key] = entry;
      assert.equal(entry.source.images.length, 2);
      assert.equal(entry.source.image, '_sources/ref_a1.png');
      assert.equal(recordedCalls.at(-1).iPaths.length, t.key === 'pose' ? 1 : 2);
      if (t.key === 'pose') {
        assert.ok(recordedCalls.at(-1).iPaths[0].endsWith('ref_a1.png'));
      }
    }

    // Swapping primary reference puts ref_a2 first for pose generation, while keeping backward compatibility with legacy single referenceImageId
    const poseSwappedRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/assets/generate', {
      body: { type: 'pose', referenceImageIds: ['ref_a2', 'ref_a1'], asset: analysis.pose },
    });
    assert.equal(poseSwappedRes.status, 200);
    assert.equal(recordedCalls.at(-1).iPaths.length, 1);
    assert.ok(recordedCalls.at(-1).iPaths[0].endsWith('ref_a2.png'));

    const legacySingleAnalyze = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/assets/analyze', {
      body: { referenceImageId: 'ref_a1' },
    });
    assert.equal(legacySingleAnalyze.status, 200);
    assert.equal(recordedCalls.at(-1).iPaths.length, 1);

    const thumbRes = await invokeRouter(lab.handleRequest, 'PUT', `/api/character-lab/assets/hair/thumb/${generatedAssets.hair.id}`, {
      body: TINY_PNG_BYTES,
    });
    assert.equal(thumbRes.status, 200);
    assert.ok(thumbRes.json().entry.thumb.includes('hair/thumbs/'));

    // 4. Render 3:4 character image using saved card + selected asset images as -i attachments
    const renderRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/render', {
      body: {
        prompt: buildRenderPrompt({ hasReference: true, hasAssetReferences: true, character: compRes.json().profile, assets: generatedAssets, notes: '柔光棚拍' }),
        referenceImageId: 'img_card_1',
        assetRefs: [
          { type: 'hair', id: generatedAssets.hair.id },
          { type: 'outfit', id: generatedAssets.outfit.id },
          { type: 'pose', id: generatedAssets.pose.id },
        ],
      },
    });
    assert.equal(renderRes.status, 200);
    assert.equal(renderRes.headers['content-type'], 'image/png');
    const renderCall = recordedCalls.at(-1);
    assert.equal(renderCall.iPaths.length, 4);
    assert.ok(renderCall.iPaths[0].endsWith('img_card_1.png'));
    assert.ok(renderCall.iPaths[1].includes(generatedAssets.hair.id));
    assert.ok(renderCall.iPaths[2].includes(generatedAssets.outfit.id));
    assert.ok(renderCall.iPaths[3].includes(generatedAssets.pose.id));
    assert.ok(renderCall.stdinText.includes('The following image(s) are selected asset references for: hair, outfit, pose.'));

    // Render without identity card reference, only asset images -> 3 -i files
    const renderAssetsOnlyRes = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/render', {
      body: {
        prompt: buildRenderPrompt({ hasReference: false, hasAssetReferences: true, assets: generatedAssets }),
        referenceImageId: '',
        assetRefs: [
          { type: 'hair', id: generatedAssets.hair.id },
          { type: 'outfit', id: generatedAssets.outfit.id },
          { type: 'pose', id: generatedAssets.pose.id },
        ],
      },
    });
    assert.equal(renderAssetsOnlyRes.status, 200);
    assert.equal(recordedCalls.at(-1).iPaths.length, 3);
    assert.ok(recordedCalls.at(-1).stdinText.includes('The attached image(s) are selected asset references for: hair, outfit, pose.'));

    // Missing asset ID in render assetRefs returns 404
    const missingAssetRender = await invokeRouter(lab.handleRequest, 'POST', '/api/character-lab/render', {
      body: {
        prompt: 'test',
        assetRefs: [{ type: 'hair', id: 'hair_missing_id' }],
      },
    });
    assert.equal(missingAssetRender.status, 404);

    const delAssetRes = await invokeRouter(lab.handleRequest, 'DELETE', `/api/character-lab/assets/shoe/${generatedAssets.shoe.id}`);
    assert.equal(delAssetRes.status, 200);

    // 5. Reject path traversal and disabled remote fetch
    const badPathRes = await invokeRouter(lab.handleRequest, 'GET', '/api/character-lab/image/..%2Fsecret');
    assert.equal(badPathRes.status, 400);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('storage auto-migrates legacy v1 and v2 library.json into v3', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-scl-v12-'));
  try {
    const lab = createCharacterLab({ config: { libraryDir: tmp }, configFilePath: '' });
    await lab.storage.ensureLibrary();
    fs.writeFileSync(path.join(tmp, 'images', 'cardimg1.png'), TINY_PNG_BYTES);
    fs.writeFileSync(path.join(tmp, 'library.json'), JSON.stringify({
      schemaVersion: 2,
      draft: { profile: { name: '草稿角', region: '苏州' }, notes: '保留备注', referenceImageId: null },
      cards: [{ imageId: 'cardimg1', prompt: 'p', profile: { name: '正式角', region: '成都' }, width: 100, height: 75 }],
    }));
    const read = await lab.storage.readLibrary();
    assert.equal(read.schemaVersion, 3);
    assert.equal(read.migrated, true);
    assert.equal(read.characters.length, 2);
    assert.equal(read.characters[0].profile.name, '草稿角');
    assert.deepEqual(read.characters[0].referenceImageIds, []);
    assert.equal(read.characters[1].profile.name, '正式角');
    assert.deepEqual(read.characters[1].referenceImageIds, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('readReferenceImageIds deduplicates, caps at 6, and falls back to referenceImageId', () => {
  assert.equal(MAX_REFERENCE_IMAGES, 6);
  const ids = readReferenceImageIds({
    referenceImageIds: ['img_1', 'img_2', 'img_1', 'bad/id', 'img_3', 'img_4', 'img_5', 'img_6', 'img_7'],
    referenceImageId: 'img_0',
  });
  assert.deepEqual(ids, ['img_1', 'img_2', 'img_3', 'img_4', 'img_5', 'img_6']);
  assert.deepEqual(readReferenceImageIds({ referenceImageId: 'img_legacy' }), ['img_legacy']);
  const ch = normalizeCharacter({ id: 'c_1', referenceImageId: 'img_solo', profile: { name: '测试' } });
  assert.deepEqual(ch.referenceImageIds, ['img_solo']);
  assert.equal(ch.referenceImageId, 'img_solo');
});

test('migrateLegacyCharacterLab migrates legacy local-data/characters format idempotently without modifying source', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-scl-mig-'));
  try {
    const fromDir = path.join(tmp, 'characters');
    const toDir = path.join(tmp, 'character-lab');
    const charFolder = path.join(fromDir, 'char-abc-1');
    fs.mkdirSync(charFolder, { recursive: true });
    fs.writeFileSync(path.join(charFolder, 'ref-1.png'), TINY_PNG_BYTES);
    fs.writeFileSync(path.join(charFolder, 'card-v1.png'), TINY_PNG_BYTES);
    fs.writeFileSync(path.join(fromDir, 'index.json'), JSON.stringify({
      characters: [{
        id: 'char-abc-1',
        name: '杨树明',
        roleType: 'story_character',
        template: 'jade',
        step1Prompt: '中年玉雕师',
        profile: { name: '杨树明', gender: '男', region: '腾冲', height: '171', occupation: '玉雕师', interests: '雕刻、茶道' },
        referenceImage: { file: 'ref-1.png' },
        cards: [{ id: 'card-1', version: 1, file: 'card-v1.png', prompt: 'old card prompt', createdAt: '2026-12-04T00:00:00Z' }],
        activeCardId: 'card-1',
        createdAt: '2026-12-04T00:00:00Z',
        updatedAt: '2026-12-04T00:00:00Z',
      }],
    }));

    const first = await migrateLegacyCharacterLab({ fromDir, toDir });
    assert.equal(first.migrated, 1);
    const second = await migrateLegacyCharacterLab({ fromDir, toDir });
    assert.equal(second.migrated, 0);
    assert.equal(second.skipped, 1);

    const lib = JSON.parse(fs.readFileSync(path.join(toDir, 'library.json'), 'utf8'));
    assert.equal(lib.schemaVersion, 3);
    assert.equal(lib.characters.length, 1);
    assert.equal(lib.characters[0].profile.name, '杨树明');
    assert.equal(lib.characters[0].profile.hobbies, '雕刻、茶道');
    assert.equal(lib.characters[0].profile.height, '171 cm');
    assert.ok(lib.characters[0].card.imageId);
    assert.ok(fs.existsSync(fromDir));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Cloudflare Workers build stays isolated from local character-lab module and child_process', () => {
  const workerSrc = fs.readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.equal(workerSrc.includes('character-lab'), false);
  assert.equal(workerSrc.includes('child_process'), false);

  const buildSrc = fs.readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  assert.equal(buildSrc.includes('character-lab'), false);
});

test('character-lab client UI exposes status filter, compact list toggle, 3 card templates, tabbed render assets, and zoom toggle', () => {
  let modalHtml = '';
  const modalClassSet = new Set();
  const modalEl = {
    dataset: {},
    classList: {
      add: c => modalClassSet.add(c),
      remove: c => modalClassSet.delete(c),
      contains: c => modalClassSet.has(c),
    },
    addEventListener() {},
  };
  const ctx = {
    query: '',
    rows: [],
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toSimple: s => String(s ?? ''),
    tasks: () => [],
    api: async () => ({}),
    modal: html => { modalHtml = html; },
    confirm: () => true,
    document: {
      addEventListener() {},
      querySelector: sel => (sel === '#modal' ? modalEl : null),
    },
    window: { addEventListener() {} },
    setInterval() {},
    setTimeout,
    clearTimeout,
    queueMicrotask() {},
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/character-lab/prompts.js', import.meta.url), 'utf8').replaceAll('export ', ''), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/character-lab/client.js', import.meta.url), 'utf8'), ctx);

  vm.runInContext(`
    characterLabList = [
      { id: 'c1', profile: { name: '宋栖', region: '成都' }, referenceImageIds: ['img_r1'], card: { imageId: 'img_c1', template: 'studio', createdAt: '2026-12-10T00:00:00Z' }, updatedAt: '2026-12-10T00:00:00Z' },
      { id: 'c2', profile: { name: '林知遥', region: '苏州' }, referenceImageIds: ['img_r2'], card: null, updatedAt: '2026-12-09T00:00:00Z' }
    ];
    charLabListFilter = 'ready';
    charLabListCompact = true;
    charAssetData = {
      hair: { items: [{ id: 'hair_1', name: '齐肩短发' }] },
      outfit: { items: [{ id: 'outfit_1', name: '米白风衣' }] },
      shoe: { items: [] },
      pose: { items: [] }
    };
    charRenderSelected = { hair: 'hair_1', outfit: '', shoe: '', pose: '' };
  `, ctx);

  const listHtml = ctx.charListHtml();
  assert.ok(listHtml.includes('data-char-list-filter="all"'));
  assert.ok(listHtml.includes('已出卡 1'));
  assert.ok(listHtml.includes('草稿 1'));
  assert.ok(listHtml.includes('data-char-list-view="compact"'));
  assert.ok(listHtml.includes('char-card-grid is-compact'));
  assert.ok(listHtml.includes('宋栖'));
  assert.equal(listHtml.includes('林知遥'), false);
  assert.ok(listHtml.includes('3:2 灰棚'));

  vm.runInContext("characterLabSelectedId = 'c1'; charLabCardTemplate = 'lineup';", ctx);
  const step2Html = ctx.charStep2Html(ctx.characterLabList[0], '本地上传', false);
  assert.ok(step2Html.includes('data-char-card-template="classic"'));
  assert.ok(step2Html.includes('data-char-card-template="studio"'));
  assert.ok(step2Html.includes('data-char-card-template="lineup"'));
  assert.ok(step2Html.includes('data-char-template-popover'));
  assert.ok(step2Html.includes('char-template-art'));

  const emptyStudioStage = ctx.characterLabStageHtml({ id: 'c2', profile: { name: '林知遥' }, referenceImageIds: ['img_r2'] }, null, '', false, 'studio');
  assert.ok(emptyStudioStage.includes('灰棚四格'));
  assert.ok(emptyStudioStage.includes('char-blueprint-diagram'));

  const renderHtml = ctx.charRenderPanelHtml();
  assert.ok(renderHtml.includes('data-char-render-asset-tab="hair"'));
  assert.ok(renderHtml.includes('data-char-render-asset-tab="outfit"'));
  assert.ok(renderHtml.includes('发型：齐肩短发'));
  assert.equal(renderHtml.includes('米白风衣'), false); // hidden until 'outfit' tab is active

  ctx.charOpenImageZoom('/api/character-lab/image/img_c1', '宋栖角色卡');
  assert.equal(modalClassSet.has('is-char-zoom'), true);
  assert.ok(modalHtml.includes('data-char-zoom-toggle'));
  assert.ok(modalHtml.includes('data-char-zoom-toggle-btn'));
  assert.ok(modalHtml.includes('查看原图'));
});

test('normalizeRender and character-lab library persist directly uploaded finished renders alongside generated renders', async () => {
  const uploaded = normalizeRender({
    id: 'render_up_1',
    imageId: 'img_up_1',
    origin: 'uploaded',
    title: '宋栖茶室精修成品',
    originalFileName: 'songqi-tea.png',
    prompt: '',
    characterId: 'char_1',
    characterName: '宋栖',
    sourceType: 'character',
    notes: '商业成片，免生成直接入库',
    width: 1080,
    height: 1920,
  });
  assert.equal(uploaded.origin, 'uploaded');
  assert.equal(uploaded.title, '宋栖茶室精修成品');
  assert.equal(uploaded.originalFileName, 'songqi-tea.png');
  assert.equal(uploaded.prompt, '');
  assert.equal(uploaded.width, 1080);
  assert.equal(uploaded.height, 1920);

  const legacy = normalizeRender({
    id: 'render_gen_1',
    imageId: 'img_gen_1',
    prompt: 'legacy generated prompt',
  });
  assert.equal(legacy.origin, 'generated');
  assert.equal(legacy.title, '');
  assert.equal(legacy.originalFileName, '');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'char-lab-direct-render-'));
  try {
    const lab = createCharacterLab({ config: { libraryDir: tmpDir }, env: {}, configFilePath: '' });
    assert.equal(lab.settings.libraryDir, path.resolve(tmpDir));
    const putImg = await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/image/img_up_1', {
      headers: { 'content-type': 'image/png' },
      body: TINY_PNG_BYTES,
    });
    assert.equal(putImg.status, 200);

    const saveLib = await invokeRouter(lab.handleRequest, 'PUT', '/api/character-lab/library', {
      headers: { 'content-type': 'application/json' },
      body: {
        schemaVersion: 3,
        characters: [],
        renders: [uploaded, legacy],
      },
    });
    assert.equal(saveLib.status, 200);

    const readLib = await invokeRouter(lab.handleRequest, 'GET', '/api/character-lab/library');
    assert.equal(readLib.status, 200);
    const data = readLib.json();
    assert.equal(data.renders.length, 2);
    assert.equal(data.renders[0].origin, 'uploaded');
    assert.equal(data.renders[0].title, '宋栖茶室精修成品');
    assert.equal(data.renders[1].origin, 'generated');

    const getImg = await invokeRouter(lab.handleRequest, 'GET', '/api/character-lab/image/img_up_1');
    assert.equal(getImg.status, 200);
    assert.equal(getImg.headers['content-type'], 'image/png');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('character-lab client UI supports direct finished-image upload mode, full asset listing (>8), origin filters, and edit modal', () => {
  let modalHtml = '';
  const ctx = {
    query: '',
    rows: [],
    esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toSimple: s => String(s ?? ''),
    tasks: () => [],
    api: async () => ({}),
    modal: html => { modalHtml = html; },
    confirm: () => true,
    document: { addEventListener() {}, querySelector: () => null },
    window: { addEventListener() {} },
    setInterval() {},
    setTimeout,
    clearTimeout,
    queueMicrotask() {},
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/character-lab/prompts.js', import.meta.url), 'utf8').replaceAll('export ', ''), ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/character-lab/client.js', import.meta.url), 'utf8'), ctx);

  vm.runInContext(`
    characterLabList = [
      { id: 'c1', profile: { name: '宋栖' }, referenceImageIds: ['img_r1'], card: null, updatedAt: '2026-12-10T00:00:00Z' }
    ];
    charRenderPanelMode = 'upload';
    charLabRenders = Array.from({ length: 10 }, (_, idx) => ({
      id: 'render_' + idx,
      imageId: 'img_' + idx,
      origin: idx < 3 ? 'uploaded' : 'generated',
      title: idx < 3 ? ('成品图_' + idx) : ('生成图_' + idx),
      originalFileName: idx < 3 ? ('finished_' + idx + '.png') : '',
      characterId: idx === 0 ? 'c1' : null,
      characterName: idx === 0 ? '宋栖' : '',
      notes: idx === 0 ? '精修定妆' : '',
      width: 1080,
      height: 1920,
      createdAt: '2026-12-29T00:00:00Z',
    }));
  `, ctx);

  const uploadModeHtml = ctx.charRenderPanelHtml();
  assert.ok(uploadModeHtml.includes('data-char-render-panel-mode="upload"'));
  assert.ok(uploadModeHtml.includes('data-char-render-direct-upload'));
  assert.ok(uploadModeHtml.includes('data-char-drop="render-direct"'));
  assert.ok(uploadModeHtml.includes('data-char-render-quick-upload'));
  assert.ok(uploadModeHtml.includes('角色图资产'));
  assert.ok(uploadModeHtml.includes('本地上传'));
  // Ensure all 10 assets render (not truncated to maxRecentRenders=8)
  assert.ok(uploadModeHtml.includes('data-char-render-select="render_9"'));

  vm.runInContext("charRenderFilterOrigin = 'uploaded';", ctx);
  const filteredHtml = ctx.charRenderPanelHtml();
  assert.ok(filteredHtml.includes('data-char-render-select="render_0"'));
  assert.equal(filteredHtml.includes('data-char-render-select="render_5"'), false);

  ctx.charOpenRenderEditModal('render_0');
  assert.ok(modalHtml.includes('编辑角色图资产'));
  assert.ok(modalHtml.includes('data-char-render-edit-save="render_0"'));
  assert.ok(modalHtml.includes('成品图_0'));
});
