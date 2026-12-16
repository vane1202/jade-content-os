import { getClientConfig } from './settings.js';
import {
  ASSET_TYPE_KEYS,
  ASSET_TYPE_SET,
  ID_PATTERN,
  httpError,
  readReferenceImageIds,
} from './storage.js';

const MAX_JSON_BODY = 8 * 1024 * 1024;

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendBinary(res, status, bytes, contentType, cacheControl = 'no-store') {
  res.writeHead(status, {
    'content-type': contentType,
    'cache-control': cacheControl,
    'content-length': bytes.length,
  });
  res.end(bytes);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(httpError(413, 'request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const raw = await readBody(req, limit);
  try {
    return JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'invalid JSON body');
  }
}

export function createCharacterLabRouter({ settings, storage, codex, apiPrefix = '/api/character-lab' }) {
  const locks = {
    generating: false,
    analyzing: false,
    generatingAsset: false,
    completingProfile: false,
    generatingReference: false,
    rendering: false,
  };

  async function handleAssetRoute(req, res, sub) {
    if (sub === '/assets' && req.method === 'GET') {
      const types = await storage.readAllAssetIndexes();
      return sendJson(res, 200, { libraryDir: storage.assetsDir, types });
    }

    if (sub === '/assets/info' && req.method === 'GET') {
      const types = await storage.readAllAssetIndexes();
      const counts = Object.fromEntries(ASSET_TYPE_KEYS.map(type => [type, types[type].items.length]));
      return sendJson(res, 200, { libraryDir: storage.assetsDir, counts });
    }

    if (sub === '/assets/fetch' && req.method === 'POST') {
      if (!settings.allowRemoteImageFetch) throw httpError(403, '当前配置禁用了网络图片抓取');
      const body = await readJson(req, 16 * 1024);
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!url) throw httpError(400, '缺少图片链接');
      const image = await storage.fetchRemoteImage(url);
      const id = 'ref_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      await storage.saveAssetSource(id, image.bytes, image.format);
      return sendJson(res, 200, { id, url: image.finalUrl, mime: image.format.mime });
    }

    const sourceMatch = /^\/assets\/reference\/([^/]+)$/.exec(sub);
    if (sourceMatch) {
      const id = decodeURIComponent(sourceMatch[1]);
      if (!ID_PATTERN.test(id)) throw httpError(400, '参考图 ID 不合法');
      if (req.method === 'GET') {
        const source = await storage.existingAssetSource(id);
        if (!source) throw httpError(404, '参考图不存在');
        const { readFile } = await import('node:fs/promises');
        const bytes = await readFile(source.file);
        return sendBinary(res, 200, bytes, source.mime);
      }
      if (req.method === 'PUT') {
        const bytes = await readBody(req, settings.maxUploadBytes);
        const saved = await storage.saveAssetSource(id, bytes);
        return sendJson(res, 200, { ok: true, id, mime: saved.mime });
      }
      if (req.method === 'DELETE') {
        return sendJson(res, 200, await storage.deleteAssetSource(id));
      }
      throw httpError(405, 'method not allowed');
    }

    if (sub === '/assets/analyze' && req.method === 'POST') {
      if (locks.analyzing) throw httpError(409, '已有一个解析任务在运行');
      const body = await readJson(req, 16 * 1024);
      const referenceImageIds = readReferenceImageIds(body);
      if (!referenceImageIds.length) throw httpError(400, '请先上传参考图');
      for (const id of referenceImageIds) {
        if (!(await storage.existingAssetSource(id))) throw httpError(404, '参考图不存在，请重新上传');
      }
      locks.analyzing = true;
      try {
        const analysis = await codex.analyzeAssetReference(referenceImageIds);
        return sendJson(res, 200, { analysis });
      } catch (error) {
        const status = typeof error?.status === 'number' ? error.status : 502;
        return sendJson(res, status, {
          error: {
            code: 'analysis-failed',
            message: error?.message || '解析失败',
            detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
          },
        });
      } finally {
        locks.analyzing = false;
      }
    }

    if (sub === '/assets/generate' && req.method === 'POST') {
      if (locks.generatingAsset) throw httpError(409, '已有一个素材生成任务在运行');
      const body = await readJson(req, 64 * 1024);
      const type = typeof body.type === 'string' ? body.type : '';
      if (!ASSET_TYPE_SET.has(type)) throw httpError(400, '未知的素材类型');
      const referenceImageIds = readReferenceImageIds(body);
      if (!referenceImageIds.length) throw httpError(400, '请先上传参考图');
      for (const id of referenceImageIds) {
        if (!(await storage.existingAssetSource(id))) throw httpError(404, '参考图不存在，请重新上传');
      }
      if (!body.asset || typeof body.asset !== 'object' || Array.isArray(body.asset)) throw httpError(400, '缺少素材资料');
      const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl : '';
      locks.generatingAsset = true;
      try {
        const entry = await codex.generateAssetEntry(type, referenceImageIds, body.asset, sourceUrl);
        return sendJson(res, 200, { entry });
      } catch (error) {
        const status = typeof error?.status === 'number' ? error.status : 502;
        return sendJson(res, status, {
          error: {
            code: 'asset-generation-failed',
            message: error?.message || '素材生成失败',
            detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
          },
        });
      } finally {
        locks.generatingAsset = false;
      }
    }

    const thumbMatch = /^\/assets\/(hair|outfit|shoe|pose)\/thumb\/([^/]+)$/.exec(sub);
    if (thumbMatch) {
      const type = thumbMatch[1];
      const id = decodeURIComponent(thumbMatch[2]);
      if (!ID_PATTERN.test(id)) throw httpError(400, '素材 ID 不合法');
      if (req.method === 'GET') {
        const media = await storage.readAssetMedia(type, id, 'thumb');
        return sendBinary(res, 200, media.bytes, media.mime, 'private, max-age=31536000, immutable');
      }
      if (req.method === 'PUT') {
        const bytes = await readBody(req, 2 * 1024 * 1024);
        const entry = await storage.saveAssetThumb(type, id, bytes);
        return sendJson(res, 200, { entry });
      }
      throw httpError(405, 'method not allowed');
    }

    const imageMatch = /^\/assets\/(hair|outfit|shoe|pose)\/image\/([^/]+)$/.exec(sub);
    if (imageMatch && req.method === 'GET') {
      const id = decodeURIComponent(imageMatch[2]);
      if (!ID_PATTERN.test(id)) throw httpError(400, '素材 ID 不合法');
      const media = await storage.readAssetMedia(imageMatch[1], id, 'image');
      return sendBinary(res, 200, media.bytes, media.mime, 'private, max-age=31536000, immutable');
    }

    const entryMatch = /^\/assets\/(hair|outfit|shoe|pose)\/([^/]+)$/.exec(sub);
    if (entryMatch) {
      const type = entryMatch[1];
      const id = decodeURIComponent(entryMatch[2]);
      if (!ID_PATTERN.test(id)) throw httpError(400, '素材 ID 不合法');
      if (req.method === 'GET') {
        const entry = await storage.findAssetEntry(type, id);
        if (!entry) throw httpError(404, '素材不存在');
        return sendJson(res, 200, { entry });
      }
      if (req.method === 'DELETE') {
        await storage.deleteAssetEntry(type, id);
        return sendJson(res, 200, { ok: true, type, id });
      }
      throw httpError(405, 'method not allowed');
    }

    throw httpError(404, 'unknown asset endpoint');
  }

  async function handleRequest(req, res, parsedUrl) {
    const pathname = parsedUrl.pathname;
    if (pathname !== apiPrefix && !pathname.startsWith(apiPrefix + '/')) {
      return false;
    }
    const sub = pathname.slice(apiPrefix.length).replace(/\/+$/, '') || '/';

    try {
      if (req.method === 'GET' && sub === '/library') {
        sendJson(res, 200, await storage.readLibrary());
        return true;
      }
      if (req.method === 'PUT' && sub === '/library') {
        const body = await readJson(req, MAX_JSON_BODY);
        const saved = await storage.saveLibrary(body);
        sendJson(res, 200, { ok: true, libraryDir: storage.libraryDir, updatedAt: saved.updatedAt });
        return true;
      }
      if (req.method === 'GET' && sub === '/info') {
        sendJson(res, 200, { libraryDir: storage.libraryDir });
        return true;
      }
      if (req.method === 'GET' && sub === '/config') {
        sendJson(res, 200, getClientConfig(settings));
        return true;
      }
      if (req.method === 'GET' && sub === '/health') {
        sendJson(res, 200, {
          ok: true,
          busy: locks.generating,
          analyzing: locks.analyzing,
          generatingAsset: locks.generatingAsset,
          completingProfile: locks.completingProfile,
          generatingReference: locks.generatingReference,
          rendering: locks.rendering,
          libraryDir: storage.libraryDir,
          assetsDir: storage.assetsDir,
          command: await codex.resolveCodexCommand(),
          version: settings.version,
          model: settings.imageModel,
          analysisModel: settings.analysisModel,
        });
        return true;
      }

      const imageMatch = /^\/image\/([^/]+)$/.exec(sub);
      if (imageMatch) {
        const imageId = decodeURIComponent(imageMatch[1]);
        if (!ID_PATTERN.test(imageId)) throw httpError(400, '图片 ID 不合法');
        if (req.method === 'GET') {
          const media = await storage.readImage(imageId);
          sendBinary(res, 200, media.bytes, media.mime, 'private, max-age=31536000, immutable');
          return true;
        }
        if (req.method === 'PUT') {
          const bytes = await readBody(req, settings.maxUploadBytes);
          const saved = await storage.saveImage(imageId, bytes);
          sendJson(res, 200, { ok: true, ...saved });
          return true;
        }
        if (req.method === 'DELETE') {
          sendJson(res, 200, await storage.deleteImage(imageId));
          return true;
        }
        sendJson(res, 405, { error: { code: 'method-not-allowed', message: 'method not allowed' } });
        return true;
      }

      if (sub === '/assets' || sub.startsWith('/assets/')) {
        await handleAssetRoute(req, res, sub);
        return true;
      }

      if (req.method === 'POST' && sub === '/profile/complete') {
        if (locks.completingProfile) {
          sendJson(res, 409, { error: { code: 'busy', message: '已有一个补全任务在运行' } });
          return true;
        }
        const body = await readJson(req, 32 * 1024);
        locks.completingProfile = true;
        try {
          const library = await storage.readLibrary().catch(() => null);
          const existingNames = (library?.characters || [])
            .map(character => character.profile?.name)
            .filter(Boolean);
          const result = await codex.completeProfile(body.profile || {}, {
            referencePrompt: body.referencePrompt,
            referenceImageIds: readReferenceImageIds(body),
            existingNames,
          });
          sendJson(res, 200, result);
        } catch (error) {
          const status = typeof error?.status === 'number' ? error.status : 502;
          sendJson(res, status, {
            error: {
              code: 'profile-complete-failed',
              message: error?.message || '基本信息补全失败',
              detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
            },
          });
        } finally {
          locks.completingProfile = false;
        }
        return true;
      }

      if (req.method === 'POST' && sub === '/reference/generate') {
        if (locks.generatingReference) {
          sendJson(res, 409, { error: { code: 'busy', message: '已有一个参考图生成任务在运行' } });
          return true;
        }
        const body = await readJson(req, 32 * 1024);
        locks.generatingReference = true;
        try {
          const result = await codex.generateReferenceImage(body.prompt);
          sendJson(res, 200, result);
        } catch (error) {
          const status = typeof error?.status === 'number' ? error.status : 502;
          sendJson(res, status, {
            error: {
              code: 'reference-generation-failed',
              message: error?.message || '参考图生成失败',
              detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
            },
          });
        } finally {
          locks.generatingReference = false;
        }
        return true;
      }

      if (req.method === 'POST' && sub === '/reference/import') {
        if (!settings.allowLocalImagePaths) {
          sendJson(res, 403, { error: { code: 'local-path-disabled', message: '当前配置禁用了本地路径导入' } });
          return true;
        }
        const body = await readJson(req, 32 * 1024);
        try {
          const result = await storage.importReferenceImage(body.path);
          sendJson(res, 200, result);
        } catch (error) {
          const status = typeof error?.status === 'number' ? error.status : 502;
          sendJson(res, status, {
            error: {
              code: 'reference-import-failed',
              message: error?.message || '参考图导入失败',
              detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
            },
          });
        }
        return true;
      }

      if (req.method === 'POST' && sub === '/generate') {
        if (locks.generating) {
          sendJson(res, 409, { error: { code: 'busy', message: '已有一个生成任务在运行' } });
          return true;
        }
        const body = await readJson(req, 64 * 1024);
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        const referenceImageIds = readReferenceImageIds(body);
        if (!prompt) {
          sendJson(res, 400, { error: { code: 'missing-prompt', message: '缺少提示词' } });
          return true;
        }
        if (prompt.length > settings.maxPromptChars) {
          sendJson(res, 413, { error: { code: 'prompt-too-long', message: '提示词不能超过 ' + settings.maxPromptChars + ' 字符' } });
          return true;
        }
        if (!referenceImageIds.length) {
          sendJson(res, 400, { error: { code: 'missing-reference', message: '请先上传参考图' } });
          return true;
        }
        for (const id of referenceImageIds) {
          if (!(await storage.existingImageFile(id))) {
            sendJson(res, 404, { error: { code: 'reference-not-found', message: '参考图不存在，请重新上传' } });
            return true;
          }
        }
        locks.generating = true;
        try {
          const image = await codex.generateWithCodex(prompt, referenceImageIds);
          sendBinary(res, 200, image.bytes, image.mime);
        } catch (error) {
          const status = typeof error?.status === 'number' ? error.status : 502;
          sendJson(res, status, {
            error: {
              code: 'generation-failed',
              message: error?.message || '图片生成失败',
              detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
            },
          });
        } finally {
          locks.generating = false;
        }
        return true;
      }

      if (req.method === 'POST' && sub === '/render') {
        if (locks.rendering) {
          sendJson(res, 409, { error: { code: 'busy', message: '已有一个角色图生成任务在运行' } });
          return true;
        }
        const body = await readJson(req, 64 * 1024);
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (!prompt) {
          sendJson(res, 400, { error: { code: 'missing-prompt', message: '缺少提示词' } });
          return true;
        }
        if (prompt.length > settings.maxPromptChars) {
          sendJson(res, 413, { error: { code: 'prompt-too-long', message: '提示词不能超过 ' + settings.maxPromptChars + ' 字符' } });
          return true;
        }
        const referenceImageId = typeof body.referenceImageId === 'string' ? body.referenceImageId : '';
        locks.rendering = true;
        try {
          const image = await codex.renderCharacterImage(prompt, referenceImageId, body.assetRefs);
          sendBinary(res, 200, image.bytes, image.mime);
        } catch (error) {
          const status = typeof error?.status === 'number' ? error.status : 502;
          sendJson(res, status, {
            error: {
              code: 'render-failed',
              message: error?.message || '角色图生成失败',
              detail: typeof error?.output === 'string' ? error.output.slice(-1200) : undefined,
            },
          });
        } finally {
          locks.rendering = false;
        }
        return true;
      }

      sendJson(res, 404, { error: { code: 'not-found', message: 'unknown endpoint' } });
      return true;
    } catch (error) {
      if (res.headersSent) {
        try { res.end(); } catch {}
        return true;
      }
      sendJson(res, typeof error?.status === 'number' ? error.status : 500, {
        error: {
          code: 'internal',
          message: error?.message || 'internal error',
        },
      });
      return true;
    }
  }

  return { handleRequest };
}
