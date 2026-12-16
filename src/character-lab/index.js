import { createCharacterLabCodex } from './codex.js';
import { createCharacterLabRouter } from './router.js';
import { DEFAULTS, getClientConfig, resolveSettings } from './settings.js';
import { createCharacterLabStorage } from './storage.js';

export function isLocalNodeRuntime() {
  return typeof process !== 'undefined' && Boolean(process.versions?.node);
}

export function createCharacterLab({ config, env, configFilePath, deps, apiPrefix } = {}) {
  if (!isLocalNodeRuntime()) {
    throw new Error('角色工坊仅可在本地 Node 运行时中使用');
  }
  const settings = resolveSettings(config, env, configFilePath);
  const storage = createCharacterLabStorage(settings);
  const codex = createCharacterLabCodex(settings, storage, deps);
  const router = createCharacterLabRouter({ settings, storage, codex, apiPrefix });

  return {
    settings,
    clientConfig: () => getClientConfig(settings),
    storage,
    codex,
    handleRequest: router.handleRequest,
  };
}

export { DEFAULTS, resolveSettings };
