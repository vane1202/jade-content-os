import { createAdStudioRouter } from './router.js';
import { createAdStudioStorage, DEFAULT_AD_STUDIO_CONFIG } from './storage.js';

export function isLocalNodeRuntime() {
  return typeof process !== 'undefined' && Boolean(process.versions?.node);
}

export function createAdStudio({
  root = process.cwd(),
  localDataDir = null,
  characterLab = null,
  getWorkspaceData = null,
  apiPrefix = '/api/ad-studio',
  deps = {},
} = {}) {
  if (!isLocalNodeRuntime()) {
    throw new Error('海外广告工作台仅可在本地 Node 运行时中使用');
  }
  const storage = createAdStudioStorage({ root, localDataDir });
  const router = createAdStudioRouter({ root, storage, characterLab, apiPrefix, deps });

  return {
    storage,
    characterLab,
    getWorkspaceData,
    handleRequest: router.handleRequest,
  };
}

export { DEFAULT_AD_STUDIO_CONFIG };
