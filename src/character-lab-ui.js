var characterLabList = [], characterLabEngines = [], characterLabLoaded = false, characterLabLoading = false, characterLabSelectedId = '', characterLabStep = 2, characterLabRoleFilter = 'all', characterLabCompleting = false, characterLabSaveState = '已同步';
const characterLabJobs = new Map(), characterLabPolling = new Set(), characterLabPrompts = new Map();
let characterLabSelectedEngine = 'codex', characterLabSaveTimer = null;
try {
  const remembered = localStorage.getItem('jade-char-engine');
  if (['codex', 'dreamina', 'manual'].includes(remembered)) characterLabSelectedEngine = remembered;
} catch {}

const charRoleLabels = {
  story_character: '翡翠故事角色（AI虚构）',
  virtual_persona: '账号虚拟人设（AI视觉）'
};
const charTemplateLabels = {
  jade: '翡翠出镜版',
  general: '通用人物版'
};

function charEsc(s) {
  return typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function charFormatTime(iso) {
  if (!iso) return '刚刚';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return String(iso);
  return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function charMediaUrl(charId, file) {
  return file ? `/api/characters/${encodeURIComponent(charId)}/media/${encodeURIComponent(file)}` : '';
}
function charActiveCard(c) {
  if (!c?.cards?.length) return null;
  return c.cards.find(x => x.id === c.activeCardId) || c.cards[0];
}
function charIsLocalOrigin() {
  return typeof location !== 'undefined' && location.origin === 'http://127.0.0.1:4318';
}

async function loadCharacterLab(force = false) {
  if (!charIsLocalOrigin() || characterLabLoading) return;
  if (characterLabLoaded && !force) return;
  characterLabLoading = true;
  try {
    const r = await api('characters');
    characterLabList = Array.isArray(r.characters) ? r.characters : [];
    characterLabEngines = Array.isArray(r.engines) ? r.engines : [];
    if (!characterLabEngines.some(e => e.id === characterLabSelectedEngine && e.available)) {
      characterLabSelectedEngine = characterLabEngines.find(e => e.available)?.id || 'manual';
    }
    characterLabLoaded = true;
    if (characterLabSelectedId && !characterLabPrompts.has(characterLabSelectedId)) {
      const detail = await api('characters/' + encodeURIComponent(characterLabSelectedId));
      if (detail.cardPrompt) characterLabPrompts.set(characterLabSelectedId, detail.cardPrompt);
      if (detail.latestJob) {
        characterLabJobs.set(characterLabSelectedId, detail.latestJob);
        if (detail.latestJob.status === 'running') pollCharacterJob(characterLabSelectedId, detail.latestJob.id);
      }
    }
  } catch (e) {
    if (typeof toast === 'function') toast('角色工坊读取未完成：' + e.message);
  } finally {
    characterLabLoading = false;
    if (typeof syncNavState === 'function') syncNavState();
    if (typeof view !== 'undefined' && view === 'characters' && typeof renderView === 'function') renderView();
  }
}

async function loadCharacterDetail(id) {
  if (!charIsLocalOrigin() || !id) return;
  try {
    const r = await api('characters/' + encodeURIComponent(id));
    if (r.character) {
      const idx = characterLabList.findIndex(x => x.id === r.character.id);
      if (idx >= 0) characterLabList[idx] = r.character;
      else characterLabList.unshift(r.character);
    }
    if (r.cardPrompt) characterLabPrompts.set(id, r.cardPrompt);
    if (r.latestJob) {
      characterLabJobs.set(id, r.latestJob);
      if (r.latestJob.status === 'running') pollCharacterJob(id, r.latestJob.id);
    }
    if (typeof view !== 'undefined' && view === 'characters' && characterLabSelectedId === id && typeof renderView === 'function') {
      renderView();
    }
  } catch (e) {
    if (typeof toast === 'function') toast(e.message);
  }
}

async function pollCharacterJob(charId, jobId) {
  if (characterLabPolling.has(jobId)) return;
  characterLabPolling.add(jobId);
  try {
    while (true) {
      const j = await api('character-jobs/' + encodeURIComponent(jobId));
      characterLabJobs.set(charId, j);
      if (j.status !== 'running') {
        await loadCharacterDetail(charId);
        if (typeof syncNavState === 'function') syncNavState();
        if (typeof toast === 'function') {
          toast(j.status === 'ready' ? '角色卡已生成完成' : (j.error || '角色卡生成未完成'));
        }
        break;
      }
      const el = document.querySelector('[data-char-job-status]');
      if (el) {
        const sec = Math.max(0, Math.floor((Date.now() - Date.parse(j.createdAt || Date.now())) / 1000));
        el.textContent = `正在生成角色卡（${j.engine === 'dreamina' ? '即梦 CLI' : '本地 Codex'}）· 已等待 ${sec} 秒`;
      }
      await new Promise(r => setTimeout(r, 2500));
    }
  } catch (e) {
    if (typeof toast === 'function') toast(e.message);
  } finally {
    characterLabPolling.delete(jobId);
  }
}

function characterLabPage() {
  if (!charIsLocalOrigin()) {
    return `<section class="page char-lab-page"><header class="page-title"><div><div class="eyebrow">CHARACTER LAB</div><h1>角色工坊</h1><p>生成与管理 AI 虚构故事角色、账号虚拟人设多视图设定卡。</p></div></header><div class="note amber">角色工坊的图片存储与本地 Codex 生图服务仅在本地桌面工作台（http://127.0.0.1:4318）启用。</div></section>`;
  }
  if (!characterLabLoaded && !characterLabLoading) {
    queueMicrotask(() => loadCharacterLab());
  }
  if (characterLabSelectedId) {
    const c = characterLabList.find(x => x.id === characterLabSelectedId);
    if (c) {
      if (!characterLabPrompts.has(c.id)) queueMicrotask(() => loadCharacterDetail(c.id));
      return characterLabDetailHtml(c);
    }
  }
  return characterLabListHtml();
}

function characterLabListHtml() {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const items = characterLabList.filter(c =>
    (characterLabRoleFilter === 'all' || c.roleType === characterLabRoleFilter) &&
    (!q || JSON.stringify(c).toLowerCase().includes(q))
  );
  const pills = [['all', '全部角色'], ['story_character', '翡翠故事角色'], ['virtual_persona', '账号虚拟人设']];
  return `<section class="page char-lab-page">
    <header class="page-title">
      <div>
        <div class="eyebrow">CHARACTER LAB</div>
        <h1>角色工坊</h1>
        <p>两步生成可复用的角色多视图设定卡，保持 AI 故事与虚拟人设跨镜头形象一致。</p>
      </div>
      <div class="actions">
        <button type="button" class="primary" data-char-create>＋ 新建角色</button>
      </div>
    </header>
    <div class="note amber char-compliance-banner"><strong>合规边界</strong>：本工坊仅用于 <b>AI 虚构故事角色</b> 与 <b>账号虚拟视觉人设</b>；真实拍摄出镜人物（小雪 / 文强）由实拍策略单独管理，不纳入此处，故事成片仍须标注“虚构故事／情景演绎”。</div>
    <div class="char-list-toolbar">
      <div class="filters" role="group" aria-label="角色定位筛选">${pills.map(([k, l]) => `<button type="button" data-char-role-filter="${k}" class="${characterLabRoleFilter === k ? 'selected' : ''}">${l}</button>`).join('')}</div>
      <span class="caption mono">共 ${items.length} 位角色 · 双模板（翡翠出镜版 / 通用人物版）</span>
    </div>
    ${characterLabLoading && !characterLabLoaded
      ? '<div class="loading">正在载入角色工坊…</div>'
      : items.length
        ? `<div class="char-card-grid">${items.map(characterLabCardItemHtml).join('')}</div>`
        : `<div class="empty char-empty"><strong>${characterLabList.length ? '没有符合当前筛选的角色' : '还没有创建 AI 角色设定卡'}</strong><p>上传一张参考图（可选），点击“Codex 补全”自动完善信息，再用本地 Codex 或即梦生成 16:9 角色总卡。</p><button type="button" class="primary" data-char-create>＋ 创建第一个角色</button></div>`}
  </section>`;
}

function characterLabCardItemHtml(c) {
  const card = charActiveCard(c);
  const thumb = card ? charMediaUrl(c.id, card.file) : c.referenceImage ? charMediaUrl(c.id, c.referenceImage.file) : '';
  const p = c.profile || {};
  const meta = [p.gender, p.age ? p.age + '岁' : '', p.region, p.occupation].filter(Boolean).join(' · ') || '待补全基本信息';
  return `<article class="char-grid-card" data-char-open="${charEsc(c.id)}">
    <div class="char-grid-thumb ${thumb ? '' : 'is-empty'}">
      ${thumb ? `<img src="${charEsc(thumb)}" alt="${charEsc(c.name)}" loading="lazy">` : '<span aria-hidden="true">◈</span>'}
      <span class="badge ${c.roleType === 'virtual_persona' ? 'blue' : 'amber'}">${c.roleType === 'virtual_persona' ? '虚拟人设' : 'AI故事角色'}</span>
    </div>
    <div class="char-grid-body">
      <div class="char-grid-head">
        <h3><button type="button" class="char-card-open-btn" data-char-open="${charEsc(c.id)}">${charEsc(c.name || '未命名角色')}</button></h3>
        <span class="badge gray">${charEsc(charTemplateLabels[c.template] || '翡翠出镜版')}</span>
      </div>
      <p class="char-grid-meta">${charEsc(meta)}</p>
      <div class="char-grid-foot">
        <span class="mono">${c.cards?.length ? `${c.cards.length} 版角色卡` : c.referenceImage ? '已传参考图' : '草稿'} · ${charFormatTime(c.updatedAt)}</span>
        ${c.linkedReferenceId ? '<span class="badge green">已入素材库</span>' : ''}
      </div>
    </div>
  </article>`;
}

function characterLabDetailHtml(c) {
  const p = c.profile || {};
  const activeCard = charActiveCard(c);
  const cardUrl = activeCard ? charMediaUrl(c.id, activeCard.file) : '';
  const refUrl = c.referenceImage ? charMediaUrl(c.id, c.referenceImage.file) : '';
  const job = characterLabJobs.get(c.id);
  const generating = job?.status === 'running';
  const elapsed = job?.createdAt ? Math.max(0, Math.floor((Date.now() - Date.parse(job.createdAt)) / 1000)) : 0;
  const promptText = characterLabPrompts.get(c.id) || activeCard?.prompt || '完善信息或点击生成后显示完整角色卡提示词';
  const engineOpts = (characterLabEngines.length ? characterLabEngines : [
    { id: 'codex', label: '本地 Codex（免费订阅生图）', available: true },
    { id: 'dreamina', label: '本机即梦 CLI（dreamina）', available: false },
    { id: 'manual', label: '网页手动生成与回填', available: true }
  ]);
  const selectedEngine = characterLabSelectedEngine;

  return `<section class="page char-lab-detail">
    <div class="char-topbar-back">
      <button type="button" class="quiet" data-char-back>← 角色列表</button>
      <div class="actions">
        <span class="caption mono" data-char-save-indicator>${charEsc(characterLabSaveState)}</span>
        <button type="button" data-char-sync ${activeCard ? '' : 'disabled title="生成或上传角色卡后可同步"'}>${c.linkedReferenceId ? '更新素材库记录' : '同步到素材库'}</button>
        <button type="button" class="danger quiet" data-char-delete="${charEsc(c.id)}">删除角色</button>
      </div>
    </div>

    <header class="char-detail-heading">
      <div>
        <h1 data-char-title-display>${charEsc(c.name || '未命名角色')}</h1>
        <p class="char-detail-sub"><span class="mono">角色卡 · ${charFormatTime(c.updatedAt)}</span><span class="badge ${c.roleType === 'virtual_persona' ? 'blue' : 'amber'}">${charEsc(charRoleLabels[c.roleType] || '翡翠故事角色（AI虚构）')}</span>${c.linkedReferenceId ? '<span class="badge green">已同步素材准备</span>' : ''}</p>
      </div>
    </header>

    <div class="char-steps-bar">
      <button type="button" class="char-step-pill ${characterLabStep === 1 ? 'is-active' : ''}" data-char-step="1"><b class="mono">01</b> 参考图</button>
      <button type="button" class="char-step-pill ${characterLabStep === 2 ? 'is-active' : ''}" data-char-step="2"><b class="mono">02</b> 基本信息</button>
    </div>

    <div class="char-action-strip">
      <span class="char-strip-status" data-char-job-status role="status">
        ${generating
          ? `正在生成角色卡（${job.engine === 'dreamina' ? '即梦 CLI' : '本地 Codex'}）· 已等待 ${elapsed} 秒`
          : job?.status === 'failed'
            ? charEsc(job.error || '上次生成未完成')
            : '检查资料后生成角色卡（默认本地 Codex 免费订阅生图）'}
      </span>
      <div class="actions char-strip-controls">
        <label class="char-inline-select"><span>模板</span>
          <select data-char-template aria-label="角色卡模板">
            <option value="jade" ${c.template !== 'general' ? 'selected' : ''}>翡翠出镜版</option>
            <option value="general" ${c.template === 'general' ? 'selected' : ''}>通用人物版</option>
          </select>
        </label>
        <label class="char-inline-select"><span>引擎</span>
          <select data-char-engine aria-label="生图引擎">
            ${engineOpts.map(e => `<option value="${charEsc(e.id)}" ${e.id === selectedEngine ? 'selected' : ''} ${e.available ? '' : 'disabled'}>${charEsc(e.label)}${e.available ? '' : '（未安装）'}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="quiet" data-char-step="1">← 上一步：参考图</button>
        <button type="button" class="primary" data-char-generate ${generating ? 'disabled' : ''}>${generating ? '生成中…' : selectedEngine === 'manual' ? '复制角色卡提示词' : '生成角色卡 →'}</button>
      </div>
    </div>

    <div class="char-workspace-grid">
      <div class="char-left-col">
        <section class="panel char-ref-card ${characterLabStep === 1 ? 'is-focused-step' : ''}">
          <div class="char-card-head">
            <div>
              <h2>参考图</h2>
              <p>本地上传；换参考图会影响下一次生成。</p>
            </div>
            <button type="button" class="button-small" data-char-upload-ref>${refUrl ? '更换' : '上传参考图'}</button>
            <input type="file" accept="image/png,image/jpeg,image/webp" data-char-ref-input hidden>
          </div>
          <div class="char-ref-preview">
            ${refUrl
              ? `<img src="${charEsc(refUrl)}" alt="参考图预览"><div><strong>已设置</strong><small>本地上传 · Codex 将识别此图人物特征</small></div>`
              : `<button type="button" class="char-ref-drop" data-char-upload-ref><span>＋ 点击上传本地参考图</span><small>支持 PNG / JPG / WebP（可选，也可纯文字生成）</small></button>`}
          </div>
          <div class="field" style="margin-top:12px">
            <label for="char-step1-prompt">外貌 / 风格提示词（供 Codex 补全与生图参考）</label>
            <textarea id="char-step1-prompt" rows="2" data-char-step1-prompt placeholder="例如：26岁温婉女生，微卷及肩发，素净棉麻上衣，柔和自然光">${charEsc(c.step1Prompt || '')}</textarea>
          </div>
        </section>

        <section class="panel char-profile-card ${characterLabStep === 2 ? 'is-focused-step' : ''}">
          <div class="char-card-head">
            <div>
              <h2>基本信息</h2>
              <p>Codex 会参考第一步提示词和参考图补全空字段；姓名按地区生成。</p>
            </div>
          </div>
          <div class="char-codex-bar">
            <button type="button" data-char-codex-complete ${characterLabCompleting ? 'disabled' : ''}>${characterLabCompleting ? 'Codex 补全中…' : 'Codex 补全'}</button>
            <span class="caption">${characterLabCompleting ? '正在读取参考图与提示词…' : '补全只填空字段，不会覆盖已填内容'}</span>
          </div>
          <div class="char-profile-grid">
            <div class="field"><label for="char-f-name">姓名</label><input id="char-f-name" data-char-field="name" value="${charEsc(p.name || '')}" placeholder="留空由 Codex 按地区生成"></div>
            <div class="field"><label for="char-f-gender">性别</label><input id="char-f-gender" data-char-field="gender" value="${charEsc(p.gender || '')}" placeholder="女 / 男"></div>
            <div class="field"><label for="char-f-age">年龄</label><input id="char-f-age" data-char-field="age" value="${charEsc(p.age || '')}" placeholder="例如：26 岁"></div>
            <div class="field"><label for="char-f-region">地区</label><input id="char-f-region" data-char-field="region" value="${charEsc(p.region || '')}" placeholder="台湾台北 / 新加坡 / 马来西亚"></div>
            <div class="field"><label for="char-f-height">身高</label><input id="char-f-height" data-char-field="height" value="${charEsc(p.height || '')}" placeholder="例如：165"></div>
            <div class="field"><label for="char-f-occupation">职业</label><input id="char-f-occupation" data-char-field="occupation" value="${charEsc(p.occupation || '')}" placeholder="例如：花艺师 / 室内设计师"></div>
            <div class="field"><label for="char-f-interests">爱好</label><input id="char-f-interests" data-char-field="interests" value="${charEsc(p.interests || '')}" placeholder="茶道、手账、古风穿搭"></div>
            <div class="field"><label for="char-f-personality">性格</label><input id="char-f-personality" data-char-field="personality" value="${charEsc(p.personality || '')}" placeholder="温柔细致、念旧惜物"></div>
          </div>
          <details class="char-jade-extra">
            <summary>翡翠短视频专属字段（角色定位、穿搭与佩戴区）</summary>
            <div class="char-profile-grid" style="margin-top:10px">
              <div class="field">
                <label for="char-role-type">角色定位</label>
                <select id="char-role-type" data-char-role-type>
                  <option value="story_character" ${c.roleType !== 'virtual_persona' ? 'selected' : ''}>翡翠故事角色（AI虚构）</option>
                  <option value="virtual_persona" ${c.roleType === 'virtual_persona' ? 'selected' : ''}>账号虚拟人设（AI视觉）</option>
                </select>
              </div>
              <div class="field"><label for="char-f-jade">常配翡翠品类</label><input id="char-f-jade" data-char-field="jadeFocus" value="${charEsc(p.jadeFocus || '')}" placeholder="平安扣吊坠 / 细条春带彩手镯"></div>
              <div class="field"><label for="char-f-outfit">日常着装与色系</label><input id="char-f-outfit" data-char-field="outfitStyle" value="${charEsc(p.outfitStyle || '')}" placeholder="素净米白棉麻针织衫，领口简洁"></div>
              <div class="field"><label for="char-f-voice">声音 / 旁白备注</label><input id="char-f-voice" data-char-field="voiceNotes" value="${charEsc(p.voiceNotes || '')}" placeholder="温柔台湾国语，配音待定"></div>
            </div>
          </details>
          <div class="field" style="margin-top:12px">
            <label for="char-f-extra">补充要求</label>
            <textarea id="char-f-extra" rows="3" data-char-field="extraRequirements" placeholder="例如：保留参考图的短发；手腕干净方便佩戴翡翠手镯；不要多余金属配饰。">${charEsc(p.extraRequirements || '')}</textarea>
          </div>
          <p class="caption" style="margin-top:8px">补全只填空字段，不会覆盖已填内容。</p>
        </section>
      </div>

      <section class="panel char-sheet-panel" aria-label="角色卡预览与版本">
        <div class="char-sheet-head">
          <div>
            <h2>角色卡</h2>
            <p class="caption mono">${activeCard ? `${charEsc(c.name)} · v${activeCard.version} · ${charEsc(charTemplateLabels[activeCard.template] || '翡翠出镜版')} · ${charFormatTime(activeCard.createdAt)}` : '待生成或上传角色总卡'}</p>
          </div>
          <div class="actions char-sheet-actions">
            ${c.cards?.length > 1 ? `<select data-char-card-select aria-label="选择角色卡版本">${c.cards.map(card => `<option value="${charEsc(card.id)}" ${card.id === activeCard?.id ? 'selected' : ''}>v${card.version} · ${charEsc(card.engine === 'dreamina' ? '即梦' : card.engine === 'manual' ? '手动' : 'Codex')} · ${charEsc(charTemplateLabels[card.template] || '')}</option>`).join('')}</select>` : ''}
            <button type="button" class="dark button-small" data-char-generate ${generating ? 'disabled' : ''}>${generating ? '生成中…' : '生成角色卡'}</button>
            <button type="button" class="button-small" data-char-copy-prompt title="复制结构化角色卡提示词">复制提示词</button>
            ${cardUrl ? `<a class="button-link button-small" href="${charEsc(cardUrl)}" download="${charEsc((c.name || 'character') + '-v' + activeCard.version + '.png')}">下载 PNG</a>` : ''}
            <button type="button" class="quiet button-small" data-char-upload-card title="手动上传本地生成好的角色卡图片">上传回填</button>
            <input type="file" accept="image/png,image/jpeg,image/webp" data-char-card-input hidden>
          </div>
        </div>

        <div class="char-sheet-stage" data-slot="char-card-stage">
          ${characterLabStageHtml(c, activeCard, cardUrl, job)}
        </div>

        <details class="char-prompt-details">
          <summary>查看完整角色卡提示词（${charEsc(charTemplateLabels[c.template] || '翡翠出镜版')} · 可复制至网页端手动生成）</summary>
          <pre class="char-prompt-pre" data-slot="char-card-prompt">${charEsc(promptText)}</pre>
        </details>

        <p class="caption char-sheet-foot">通常需要 30–90 秒；生成时支持切换到其他页面，后台完成后自动保存为新版本。仅用于 AI 虚构故事与虚拟视觉锚点。</p>
      </section>
    </div>
  </section>`;
}

function characterLabStageHtml(c, activeCard, cardUrl, job) {
  if (job?.status === 'running') {
    const sec = Math.max(0, Math.floor((Date.now() - Date.parse(job.createdAt || Date.now())) / 1000));
    return `<div class="char-sheet-generating" role="status"><div class="char-spinner" aria-hidden="true"></div><strong>正在生成 16:9 角色设定总卡…</strong><p class="mono">引擎：${job.engine === 'dreamina' ? '即梦 CLI' : '本地 Codex（image_generation）'} · 模板：${charEsc(charTemplateLabels[job.template] || '翡翠出镜版')} · 已等待 ${sec} 秒</p><p class="caption">已有参考图与历史版本已保留，可继续编辑或切换页面。</p></div>`;
  }
  if (cardUrl) {
    return `<div class="char-sheet-image-wrap"><button type="button" class="char-zoom-trigger" data-char-zoom="${charEsc(cardUrl)}" aria-label="放大查看 ${charEsc(c.name)} 角色设定卡" title="点击放大查看"><img src="${charEsc(cardUrl)}" alt="${charEsc(c.name)} 角色设定卡"></button></div>`;
  }
  const isJade = c.template !== 'general';
  return `<div class="char-blueprint-preview">
    <div class="char-bp-banner"><span>CUIZUO CHARACTER LAB</span><strong>${charEsc(c.name || 'INITIAL CHARACTER CARD')}</strong><span class="mono">${charEsc(charTemplateLabels[c.template] || '翡翠出镜版')}</span></div>
    <div class="char-bp-grid">
      <div class="char-bp-cell char-bp-tall"><b>FULL BODY HERO</b><small>全身基准 + 身高标尺 (${charEsc(c.profile?.height || '165')} cm)</small></div>
      <div class="char-bp-cell"><b>FULL BODY VIEWS</b><small>正 / 侧 / 背 三视图</small></div>
      <div class="char-bp-cell"><b>HEAD VIEWS</b><small>正面 / 45° / 正侧</small></div>
      <div class="char-bp-cell"><b>BODY PROPORTIONS</b><small>比例与日常着装轮廓</small></div>
      <div class="char-bp-cell"><b>DETAILS（${isJade ? '翡翠出镜版' : '通用人物版'}）</b><small>${isJade ? '眼部妆容 · 颈部锁骨吊坠区 · 双手手腕手镯区 · 面料肤质' : '眼部 · 颈肩 · 服饰正侧背 · 手部 · 肤质纹理'}</small></div>
      <div class="char-bp-cell char-bp-wide"><b>EXPRESSIONS (6)</b><small>${isJade ? '平静 · 好奇 · 犹豫 · 惊喜 · 坚定 · 温暖放松' : '平静 · 好奇 · 紧张 · 惊讶 · 坚定 · 放松'}</small></div>
    </div>
    <p class="caption" style="margin-top:12px">点击右上角 <strong>「生成角色卡」</strong>（调用本机 Codex 订阅或即梦），或使用 <strong>「复制提示词 + 上传回填」</strong> 导入生成图。</p>
  </div>`;
}

function charScheduleUpdate(charId) {
  const c = characterLabList.find(x => x.id === charId);
  if (!c) return;
  characterLabSaveState = '有未保存修改…';
  const ind = document.querySelector('[data-char-save-indicator]');
  if (ind) ind.textContent = characterLabSaveState;
  clearTimeout(characterLabSaveTimer);
  characterLabSaveTimer = setTimeout(async () => {
    try {
      const r = await api('characters/' + encodeURIComponent(charId), 'PUT', {
        name: c.profile?.name || c.name,
        roleType: c.roleType,
        template: c.template,
        step1Prompt: c.step1Prompt,
        profile: c.profile
      });
      if (r.character) {
        const idx = characterLabList.findIndex(x => x.id === r.character.id);
        if (idx >= 0) characterLabList[idx] = r.character;
      }
      if (r.cardPrompt) {
        characterLabPrompts.set(charId, r.cardPrompt);
        const pre = document.querySelector('[data-slot="char-card-prompt"]');
        if (pre) pre.textContent = r.cardPrompt;
      }
      characterLabSaveState = '已保存';
      const ind2 = document.querySelector('[data-char-save-indicator]');
      if (ind2) ind2.textContent = '已保存';
    } catch (e) {
      characterLabSaveState = '保存未完成';
      if (typeof toast === 'function') toast(e.message);
    }
  }, 350);
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(Error('读取本地图片失败'));
    reader.readAsDataURL(file);
  });
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-char-create],[data-char-open],[data-char-back],[data-char-step],[data-char-role-filter],[data-char-upload-ref],[data-char-upload-card],[data-char-codex-complete],[data-char-generate],[data-char-copy-prompt],[data-char-sync],[data-char-delete],[data-char-zoom]');
  if (!b) return;
  try {
    if (b.hasAttribute('data-char-create')) {
      const r = await api('characters', 'POST', { name: '未命名角色', roleType: characterLabRoleFilter === 'virtual_persona' ? 'virtual_persona' : 'story_character', template: 'jade' });
      characterLabList.unshift(r.character);
      characterLabSelectedId = r.character.id;
      characterLabStep = 1;
      await loadCharacterDetail(r.character.id);
      if (typeof syncHashFromState === 'function') syncHashFromState();
      if (typeof render === 'function') render();
      return;
    }
    if (b.dataset.charOpen) {
      characterLabSelectedId = b.dataset.charOpen;
      characterLabStep = 2;
      await loadCharacterDetail(characterLabSelectedId);
      if (typeof syncHashFromState === 'function') syncHashFromState();
      if (typeof render === 'function') render();
      return;
    }
    if (b.hasAttribute('data-char-back')) {
      characterLabSelectedId = '';
      if (typeof syncHashFromState === 'function') syncHashFromState();
      if (typeof render === 'function') render();
      return;
    }
    if (b.dataset.charStep) {
      characterLabStep = Number(b.dataset.charStep) === 1 ? 1 : 2;
      if (typeof renderView === 'function') renderView();
      return;
    }
    if (b.dataset.charRoleFilter) {
      characterLabRoleFilter = b.dataset.charRoleFilter;
      if (typeof renderView === 'function') renderView();
      return;
    }
    if (b.hasAttribute('data-char-upload-ref')) {
      document.querySelector('[data-char-ref-input]')?.click();
      return;
    }
    if (b.hasAttribute('data-char-upload-card')) {
      document.querySelector('[data-char-card-input]')?.click();
      return;
    }
    if (b.dataset.charZoom && typeof modal === 'function') {
      modal(`<h2>角色设定卡高清预览</h2><div class="char-zoom-wrap"><img src="${charEsc(b.dataset.charZoom)}" alt="角色设定卡高清图"></div><div class="modal-footer"><a class="button-link" href="${charEsc(b.dataset.charZoom)}" download="character-card.png">下载 PNG</a><button type="button" data-action="close-modal">关闭</button></div>`);
      return;
    }
    const c = characterLabList.find(x => x.id === characterLabSelectedId);
    if (b.hasAttribute('data-char-copy-prompt')) {
      if (!c) return;
      const text = characterLabPrompts.get(c.id) || '';
      if (!text) return toast('请先稍候或更新资料以生成提示词');
      try { await navigator.clipboard.writeText(text); } catch {}
      clearTimeout(b._copyTimer);
      b.classList.add('is-copied');
      b.textContent = '✓ 已复制';
      b._copyTimer = setTimeout(() => { if (b.isConnected) { b.classList.remove('is-copied'); b.textContent = '复制提示词'; } }, 2000);
      toast('角色卡结构化提示词已复制');
      return;
    }
    if (b.hasAttribute('data-char-codex-complete')) {
      if (!c || characterLabCompleting) return;
      characterLabCompleting = true;
      if (typeof renderView === 'function') renderView();
      try {
        const r = await api('characters/' + encodeURIComponent(c.id) + '/codex-complete', 'POST', {});
        const idx = characterLabList.findIndex(x => x.id === c.id);
        if (idx >= 0 && r.character) characterLabList[idx] = r.character;
        if (r.cardPrompt) characterLabPrompts.set(c.id, r.cardPrompt);
        toast(r.filledKeys?.length ? `Codex 已补全 ${r.filledKeys.length} 个空白字段` : '当前字段均已填写，未覆盖原有内容');
      } finally {
        characterLabCompleting = false;
        if (typeof renderView === 'function') renderView();
      }
      return;
    }
    if (b.hasAttribute('data-char-generate')) {
      if (!c) return;
      if (characterLabSelectedEngine === 'manual') {
        const text = characterLabPrompts.get(c.id) || '';
        try { await navigator.clipboard.writeText(text); } catch {}
        toast('已复制角色卡提示词；生成后请点击“上传回填”保存版本');
        return;
      }
      const r = await api('characters/' + encodeURIComponent(c.id) + '/generate-card', 'POST', {
        engine: characterLabSelectedEngine,
        template: c.template
      });
      if (r.job) {
        characterLabJobs.set(c.id, r.job);
        pollCharacterJob(c.id, r.job.id);
        if (typeof renderView === 'function') renderView();
        toast('角色卡生成任务已提交，请保持本机服务开启');
      }
      return;
    }
    if (b.hasAttribute('data-char-sync')) {
      if (!c) return;
      const r = await api('characters/' + encodeURIComponent(c.id) + '/sync-reference', 'POST', {});
      const idx = characterLabList.findIndex(x => x.id === c.id);
      if (idx >= 0 && r.character) characterLabList[idx] = r.character;
      if (r.reference && typeof rows !== 'undefined') {
        const ri = rows.findIndex(x => x.id === r.reference.id);
        if (ri >= 0) rows[ri] = r.reference; else rows.unshift(r.reference);
      }
      if (typeof syncNavState === 'function') syncNavState();
      if (typeof renderView === 'function') renderView();
      toast('已同步至“素材准备”，可直接关联到翡翠故事选题');
      return;
    }
    if (b.dataset.charDelete) {
      const targetId = b.dataset.charDelete;
      const ok = typeof confirmDialog === 'function'
        ? await confirmDialog({ title: '删除角色设定？', body: '将删除这个角色及其上传的参考图、角色卡历史；已同步到素材库的文字记录不会强制删除。', confirmLabel: '删除角色' })
        : (typeof confirm === 'function' ? confirm('确认删除这个角色及其上传的参考图、角色卡历史？已同步到素材库的文字记录不会强制删除。') : true);
      if (!ok) return;
      await fetch('/api/characters/' + encodeURIComponent(targetId), { method: 'DELETE' });
      characterLabList = characterLabList.filter(x => x.id !== targetId);
      if (characterLabSelectedId === targetId) characterLabSelectedId = '';
      if (typeof syncNavState === 'function') syncNavState();
      if (typeof syncHashFromState === 'function') syncHashFromState();
      if (typeof render === 'function') render();
      toast('角色已删除');
    }
  } catch (err) {
    if (typeof toast === 'function') toast(err.message);
  }
});

document.addEventListener('input', e => {
  const el = e.target;
  if (!el.closest?.('.char-lab-detail')) return;
  const c = characterLabList.find(x => x.id === characterLabSelectedId);
  if (!c) return;
  if (el.hasAttribute('data-char-step1-prompt')) {
    c.step1Prompt = el.value;
    charScheduleUpdate(c.id);
  } else if (el.dataset.charField) {
    c.profile ??= {};
    c.profile[el.dataset.charField] = el.value;
    if (el.dataset.charField === 'name') {
      c.name = el.value.trim() || '未命名角色';
      const titleEl = document.querySelector('[data-char-title-display]');
      if (titleEl) titleEl.textContent = c.name;
    }
    charScheduleUpdate(c.id);
  }
});

document.addEventListener('change', async e => {
  const el = e.target;
  const c = characterLabList.find(x => x.id === characterLabSelectedId);
  try {
    if (el.hasAttribute('data-char-ref-input') && el.files?.[0] && c) {
      const file = el.files[0];
      const dataBase64 = await readFileAsBase64(file);
      const r = await api('characters/' + encodeURIComponent(c.id) + '/reference', 'POST', {
        filename: file.name, mimeType: file.type || 'image/png', dataBase64
      });
      const idx = characterLabList.findIndex(x => x.id === c.id);
      if (idx >= 0 && r.character) characterLabList[idx] = r.character;
      if (r.cardPrompt) characterLabPrompts.set(c.id, r.cardPrompt);
      if (typeof renderView === 'function') renderView();
      toast('参考图已上传，可点击“Codex 补全”或直接生成角色卡');
      return;
    }
    if (el.hasAttribute('data-char-card-input') && el.files?.[0] && c) {
      const file = el.files[0];
      const dataBase64 = await readFileAsBase64(file);
      const r = await api('characters/' + encodeURIComponent(c.id) + '/card-upload', 'POST', {
        filename: file.name, mimeType: file.type || 'image/png', dataBase64, template: c.template, engine: 'manual'
      });
      const idx = characterLabList.findIndex(x => x.id === c.id);
      if (idx >= 0 && r.character) characterLabList[idx] = r.character;
      if (typeof renderView === 'function') renderView();
      toast('已回填角色卡并保存为新版本');
      return;
    }
    if (!c) return;
    if (el.hasAttribute('data-char-engine')) {
      characterLabSelectedEngine = el.value;
      try { localStorage.setItem('jade-char-engine', characterLabSelectedEngine); } catch {}
      if (typeof renderView === 'function') renderView();
      return;
    }
    if (el.hasAttribute('data-char-template')) {
      c.template = el.value === 'general' ? 'general' : 'jade';
      const r = await api('characters/' + encodeURIComponent(c.id), 'PUT', { template: c.template });
      const idx = characterLabList.findIndex(x => x.id === c.id);
      if (idx >= 0 && r.character) characterLabList[idx] = r.character;
      if (r.cardPrompt) characterLabPrompts.set(c.id, r.cardPrompt);
      if (typeof renderView === 'function') renderView();
      return;
    }
    if (el.hasAttribute('data-char-role-type')) {
      c.roleType = el.value === 'virtual_persona' ? 'virtual_persona' : 'story_character';
      charScheduleUpdate(c.id);
      return;
    }
    if (el.hasAttribute('data-char-card-select')) {
      const r = await api('characters/' + encodeURIComponent(c.id), 'PUT', { activeCardId: el.value });
      const idx = characterLabList.findIndex(x => x.id === c.id);
      if (idx >= 0 && r.character) characterLabList[idx] = r.character;
      if (typeof renderView === 'function') renderView();
    }
  } catch (err) {
    if (typeof toast === 'function') toast(err.message);
  }
});

if (typeof window !== 'undefined' && typeof MutationObserver !== 'undefined') {
  queueMicrotask(() => {
    if (!characterLabLoaded && charIsLocalOrigin()) loadCharacterLab();
  });
}
