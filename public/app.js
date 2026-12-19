import { compareSwapGeometry, faceDetectorStage, inspect, inspectReferencePhoto, inspectTargetRegion, measureView, mountReview, poseGap, prepareFaceDetector, sameViewDirection, timeoutSignal, viewGap } from './face-review.mjs';
import { drawSideProfile, editSidePoints, recognizeSidePoints, sideCoordinates, sidePointLabels, sideProfileFace } from './face-review.mjs';
import { acceptsFrontPhoto, describePhoto, drawProfile, landmarks, makeMark, projectMarks, referenceView, views } from './reference-profile.mjs';
import { pickVideoReferences } from './video-references.mjs';
import { automaticCoverage, inspectPortraitRegions, preparePortraitEdit } from './automatic-mask.mjs';
import { hairstyleGroups, hairstylePresets } from './hairstyle-catalog.mjs';

const byId = (id) => document.getElementById(id);
const cloud = Boolean(document.querySelector('meta[name="face-studio-cloud"]'));
const swapDraftEpoch = document.querySelector('meta[name="face-studio-draft-epoch"]')?.content;
const readAccount = () => fetch('/api/account/current').then((response) => {
  if (!response.ok) throw new Error('无法核对登录状态。');
  return response.json();
});
const account = cloud ? await readAccount() : null;
const returnToLogin = () => location.replace('/?session-ended');
if (cloud && (!account || account.mustChange)) {
  returnToLogin();
  throw new Error('登录已失效。');
}
const paneKey = account ? `face-studio-swap-pane:${account.id}` : 'face-studio-swap-pane';
const accountHeaders = account ? { 'X-Face-Account': account.id } : {};
let accountRefreshVersion = 0;
let shownAccountVersion = 0;

function refreshAccount() {
  const version = ++accountRefreshVersion;
  void readAccount().then((user) => {
    if (version < shownAccountVersion) return;
    shownAccountVersion = version;
    if (!user || user.id !== account.id || user.mustChange) returnToLogin();
    else renderImageCardBalance(user.imageQuota);
  }).catch(() => {});
}

if (cloud) {
  const provider = byId('provider');
  provider.querySelector('option[value="api"]')?.remove();
  byId('api-settings').remove();
  provider.querySelector('option[value="codex"]').textContent = '服务器 Codex';
  provider.value = 'codex';
  byId('codex-connection').textContent = '正在检查服务器 Codex 状态…';
  const setLogin = byId('set-login');
  if (setLogin && account.canSetCredentials) {
    setLogin.hidden = false;
    setLogin.addEventListener('click', () => location.assign('/?account-setup'));
  }
  byId('sign-out').hidden = false;
  byId('sign-out').addEventListener('click', async () => {
    const response = await fetch('/api/account/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', ...accountHeaders }, body: '{}' });
    if (response.ok) location.replace('/');
  });
  setInterval(refreshAccount, 8000);
  window.addEventListener('focus', refreshAccount);
  window.addEventListener('pageshow', refreshAccount);
}
const target = byId('original');
const result = byId('result');
const overlay = byId('overlay');
const stage = byId('stage');
const context = overlay.getContext('2d');
const references = [];
const supplemental = [];
const maxSwapReferences = 3;
const legacyPhotos = [];
const history = [];
let chosen;
let requestedView;
let targetPose;
let referenceVideo;
let matchedFrame;
let preferredReference;
let manualTargetView;
let originalCanvas;
let selection;
let anchor;
let originalName;
let generatedImage;
let restoredAttempt;
let swapDraftId;
let profileRestored = false;
let restoringWorkspace = true;
let busy = false;
let recognizingSideProfile = false;
let targetVersion = 0;
let targetMatch;
const removeVideoButton = byId('video-remove');
const promptFields = { target: byId('prompt'), reference: byId('reference-prompt') };
const finalPrompt = byId('final-prompt');
const changeHairControl = byId('swap-change-hair');
const hairDescriptionField = byId('swap-hair-description');
let swapHairAvailable;
let hairReferenceData;

function swapHairSettings() {
  return { changeHair: (changeHairControl.value === 'reference'), hairDescription: (changeHairControl.value === 'reference') ? hairDescriptionField.value.trim() : '' };
}

function swapHairServiceMessage() {
  return swapHairAvailable === undefined ? '正在检查后台版本，请稍后重试。'
    : '8766 端口仍在运行旧版工作台。双击「启动工作台.cmd」更新后台，再刷新此页。';
}

function syncSwapHairControls() {
  const checked = changeHairControl.value === 'reference';
  byId('swap-hair-options').hidden = byId('swap-hair-mode').hidden = !checked;
  changeHairControl.disabled = busy;
  hairDescriptionField.disabled = busy || !chosenReferences()[0];
}

function navigate(step, sharedProfile = false) {
  const mode = step === 'create' || step === 'styles' ? step : sharedProfile ? '' : 'swap';
  try {
    if (mode === 'swap') sessionStorage.setItem(paneKey, step === 'prompt' || step === 'review' ? step : 'target');
    else sessionStorage.setItem(paneKey, step === 'profile' ? 'shared-profile' : step);
  } catch { /* The workspace can also run without session storage. */ }
  byId('swap-flow').hidden = mode !== 'swap';
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  for (const button of document.querySelectorAll('[data-step]')) button.setAttribute('aria-pressed', String(button.dataset.step === step));
  for (const panel of document.querySelectorAll('[data-pane]')) panel.hidden = panel.dataset.pane !== step;
  if (step === 'profile') {
    byId('hair-profile-back').hidden = !sharedProfile || creativeTool !== 'hair';
    void prepareFaceDetector().catch(() => {});
  }
  if (step === 'review') {
    if (latestCompletedSwap && !generatedImage) showSavedSwapPreview(latestCompletedSwap.id);
    resumeSwapReview();
  }
}

function resumeSwapReview() {
  if (!profileRestored || !restoredAttempt || generatedImage !== restoredAttempt.image) return;
  const attempt = restoredAttempt;
  restoredAttempt = undefined;
  void reviewSwapAttempt(attempt);
}

function archive(mode, data, key = 'primary') {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(account ? `face-studio:${account.id}` : 'face-studio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('profiles');
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      reject(new Error('本地档案被其他标签页占用。'));
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) { db.close(); return; }
      const tx = db.transaction('profiles', mode === 'update' ? 'readwrite' : mode);
      const records = tx.objectStore('profiles');
      const request = mode === 'readwrite' ? records.put(data, key) : records.get(key);
      if (mode === 'update') request.onsuccess = () => {
        if (request.result) records.put(data(request.result), key);
      };
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const swapDraftKey = 'swap-draft';
let draftWrite = Promise.resolve();
let pendingDraft;
let browserDraftWrite = Promise.resolve(false);
let pendingBrowserDraft;

function storedSwapAttempt(candidate) {
  const { original, ...request } = candidate.request;
  const { video, targetPose: pose, ...review } = candidate.review;
  return { ...candidate, request, review: { ...review,
    targetPose: pose && { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll } } };
}

function snapshotSwapDraft() {
  return { epoch: swapDraftEpoch, workspaceId: swapDraftId, image: target.src, name: originalName, selection,
    targetPrompt: promptFields.target.value, finalPrompt: finalPrompt.value,
    changeHair: (changeHairControl.value === 'reference'), hairDescription: hairDescriptionField.value,
    hairReferenceData, preferredReference, manualTargetView,
    matchedFrame: matchedFrame && { ...matchedFrame, reviewFrames: [] }, updatedAt: Date.now() };
}

function saveSwapDraft() {
  if (!originalCanvas) return;
  const draft = snapshotSwapDraft();
  const candidates = history.map(storedSwapAttempt);
  const selectedCandidate = history.findLastIndex(({ image }) => image === generatedImage);
  pendingDraft = { ...draft, attempt: candidates[selectedCandidate] };
  pendingBrowserDraft = { ...draft, candidates, selectedCandidate };
  browserDraftWrite = browserDraftWrite.then(async (saved) => {
    if (!pendingBrowserDraft) return saved;
    const localDraft = pendingBrowserDraft;
    pendingBrowserDraft = undefined;
    return archive('readwrite', localDraft, swapDraftKey).then(() => true, () => false);
  });
  const browserSaved = browserDraftWrite;
  draftWrite = draftWrite.then(async () => {
    const serverDraft = pendingDraft;
    if (!serverDraft) return;
    pendingDraft = undefined;
    try {
      const response = await fetch('/api/swap-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', ...accountHeaders },
        body: JSON.stringify(serverDraft), signal: timeoutSignal(120000) });
      if (cloud && response.status === 401) return returnToLogin();
      return response.ok;
    } catch { return false; }
  });
  const serverSaved = draftWrite;
  void Promise.all([browserSaved, serverSaved]).then(([local, remote]) => {
    if (serverSaved !== draftWrite) return;
    byId('swap-draft-status').textContent = local ? '换脸草稿已保存到当前浏览器。'
      : !remote ? '换脸草稿保存失败，刷新前请保留原图和成品。'
        : candidates.length > 1 ? '浏览器未能保存全部候选，刷新前请下载需要的成片。' : '换脸草稿已保存。';
  });
  return browserSaved.then((saved) => saved || serverSaved);
}

function sameSwapWorkspace(first, second) {
  if (!second || first.image !== second.image) return false;
  return !first.workspaceId || !second.workspaceId || first.workspaceId === second.workspaceId;
}

function restoreSwapCandidates(draft, browserDraft, suppliedDraft) {
  if (!suppliedDraft) {
    const local = sameSwapWorkspace(draft, browserDraft) ? browserDraft : undefined;
    history.push(...(local?.candidates ?? []).map((candidate) => ({
      ...candidate, request: { ...candidate.request, original: draft.image },
    })));
  }
  const selected = draft.attempt ?? draft.candidates?.[draft.selectedCandidate];
  if (!selected?.image) return;
  const attempt = { ...selected, request: { ...selected.request, original: draft.image } };
  const index = history.findLastIndex((item) => attempt.jobId ? item.jobId === attempt.jobId : item.image === attempt.image);
  if (index < 0) history.push(attempt);
  else history[index] = attempt;
  return attempt;
}

async function restoreSwapDraft(suppliedDraft) {
  try {
    const [disk, browser] = suppliedDraft ? [{ value: suppliedDraft }, {}] : await Promise.allSettled([
      fetch('/api/swap-draft', { signal: timeoutSignal(20000) }).then((response) => {
        if (!response.ok) throw new Error('本机草稿读取失败');
        return response.json();
      }),
      archive('readonly', undefined, swapDraftKey),
    ]);
    const diskDraft = disk.value;
    const browserDraft = !swapDraftEpoch || browser.value?.epoch === swapDraftEpoch ? browser.value : undefined;
    const draft = !diskDraft || (browserDraft?.updatedAt ?? 0) > (diskDraft.updatedAt ?? 0) ? browserDraft : diskDraft;
    if (!draft && disk.status === 'rejected') throw disk.reason;
    if (!draft?.image) return;
    const image = new Image();
    image.src = draft.image;
    await image.decode();
    if (!suppliedDraft && originalCanvas) return;
    originalCanvas = document.createElement('canvas');
    originalCanvas.width = overlay.width = image.naturalWidth;
    originalCanvas.height = overlay.height = image.naturalHeight;
    originalCanvas.getContext('2d').drawImage(image, 0, 0);
    const currentWorkspace = { image: target.src, workspaceId: swapDraftId };
    const sameWorkspace = sameSwapWorkspace(draft, currentWorkspace);
    if (suppliedDraft && !sameWorkspace) history.length = 0;
    swapDraftId = draft.workspaceId ?? (sameWorkspace ? swapDraftId : undefined) ?? crypto.randomUUID();
    originalName = draft.name;
    target.src = draft.image;
    selection = draft.selection;
    preferredReference = draft.preferredReference;
    matchedFrame = draft.matchedFrame;
    manualTargetView = draft.manualTargetView;
    if (manualTargetView) setTargetViewControls(manualTargetView);
    if (matchedFrame) showMatch(`已恢复视频 ${matchedFrame.time.toFixed(2)} 秒的参考帧。`);
    promptFields.target.value = draft.targetPrompt || '';
    finalPrompt.value = draft.finalPrompt || '';
    changeHairControl.value = draft.changeHair === true ? 'reference' : 'original';
    hairReferenceData = draft.hairReferenceData;
    hairDescriptionField.value = hairReferenceData ? draft.hairDescription || '' : '';
    if (draft.changeHair && !hairReferenceData) finalPrompt.value = '';
    syncSwapHairControls();
    byId('image-name').textContent = `${originalName} · ${overlay.width} × ${overlay.height}`;
    show('edit');
    renderSwapReferences();
    let pane;
    try { pane = sessionStorage.getItem(paneKey); } catch { /* Fall back to the default page. */ }
    const attempt = restoreSwapCandidates(draft, browserDraft, suppliedDraft);
    if (attempt) {
      restoredAttempt = attempt;
      selectAttempt(attempt, false, false);
    }
    if (pane === 'review' && history.length) navigate('review');
    else if (pane === 'create' || pane === 'styles') navigate(pane);
    else if (pane === 'shared-profile') navigate('profile', true);
    else navigate(pane === 'prompt' ? 'prompt' : 'target');
    redraw();
    byId('swap-draft-status').textContent = '已恢复上次的换脸草稿。';
    if (draft === browserDraft) void saveSwapDraft();
    return true;
  } catch {
    if (suppliedDraft || !originalCanvas) byId('swap-draft-status').textContent = '未能恢复上次的换脸草稿。';
  }
}

function report(message, error = false) {
  if (error && /load failed|failed to fetch|networkerror/i.test(message))
    message = '连接中断，请先在页面上方查看原任务，避免重复提交。';
  const status = byId('status');
  status.textContent = message;
  status.dataset.error = error;
}

function reportAnalysis(kind, message, error = false) {
  const note = byId(`${kind}-note`);
  note.textContent = message;
  note.dataset.error = error;
}

function resetPrompt(kind) {
  finalPrompt.value = '';
  byId('compose-state').textContent = '';
  if (kind === 'target') {
    const hadMatch = Boolean(matchedFrame);
    targetPose = matchedFrame = chosen = undefined;
    preferredReference = manualTargetView = undefined;
    setTargetViewControls();
    for (const id of ['target-face-choices', 'target-frame-choices']) {
      byId(id).replaceChildren();
      byId(id).hidden = true;
    }
    showMatch('圈选目标脸后可以从视频按角度选帧。');
    renderSwapReferences();
    if (hadMatch) renderReferences();
  }
  if (promptFields[kind].value.trim()) {
    promptFields[kind].value = '';
    reportAnalysis(kind, '素材或选区已变更，请重新分析。');
  }
  if (kind === 'reference') saveSwapDraft();
}

function setBusy(value) {
  busy = value;
  updateClearSelection();
  byId('provider').disabled = value && !restoringWorkspace;
  for (const id of ['create-plan', 'create-generate', 'create-refine', 'create-style-mode', 'create-style', 'create-review', 'create-adopt-review', 'style-import', 'style-face-search']) byId(id).disabled = value;
  for (const control of byId('create-locks').querySelectorAll('input')) control.disabled = value;
  updateStyleQueue();
  for (const control of byId('create-history').querySelectorAll('button')) control.disabled = value;
  byId('portrait-edit-controls').disabled = value;
  byId('hair-edit-controls').disabled = byId('hair-profile').disabled = value;
  for (const control of document.querySelectorAll('[data-creative-tool]')) control.disabled = value;
  byId('create-light-review').disabled = value;
  byId('create-hair-review').disabled = value;
  for (const control of byId('style-cards').querySelectorAll('input,textarea,button')) control.disabled = value;
  for (const id of ['generate', 'analyze-target', 'analyze-reference', 'profile-save', 'compose', 'review-pick', 'ref-pick', 'video-pick', 'default-pick', 'extra-pick']) byId(id).disabled = value;
  syncSwapHairControls();
  byId('profile-mark').disabled = value || !displayedFace;
  byId('profile-side-points').disabled = value;
  byId('profile-side-auto').disabled = value || recognizingSideProfile;
  byId('match-video').disabled = value || !referenceVideo || !selection;
  if (removeVideoButton) removeVideoButton.disabled = value || !referenceVideo;
  const removeFrame = byId('matched-frame-remove');
  if (removeFrame) removeFrame.disabled = value;
  for (const id of ['target-direction', 'target-turn', 'target-pitch', 'suggest-target-view', 'confirm-target-view']) byId(id).disabled = value || !selection;
  for (const input of byId('profile-marks').querySelectorAll('input')) input.disabled = value;
}

function show(view) {
  byId('empty').hidden = Boolean(originalCanvas);
  byId('surface').hidden = !originalCanvas;
  target.hidden = view === 'result';
  overlay.hidden = view !== 'edit';
  result.hidden = !generatedImage;
  byId('swap-download-row').hidden = !generatedImage;
  for (const mode of ['original', 'edit']) {
    const button = byId(`${mode}-view`);
    button.setAttribute('aria-pressed', mode === view);
    button.disabled = !originalCanvas;
  }
  updateClearSelection();
  byId('save').disabled = !generatedImage;
}

function accept(file) {
  if (!file?.size) throw new Error('没有读取到图片内容，请重新选择照片。');
  if (file.size > 25 * 1024 * 1024) throw new Error('这张照片超过 25 MB，请缩小后重新导入。');
  if (/^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
    throw new Error('这是 HEIC/HEIF 照片，请先转为 JPG 或 PNG 再导入。');
  }
  const unknownType = !file.type || file.type === 'application/octet-stream';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !(unknownType && /\.(?:jpe?g|png|webp)$/i.test(file.name))) {
    throw new Error('请选用 JPG、PNG 或 WebP 图片。');
  }
  return file;
}

async function normalize(file) {
  accept(file);
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null;
  let url;
  try {
    const source = bitmap || await new Promise((resolve, reject) => {
      url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    const width = source.naturalWidth ?? source.width;
    const height = source.naturalHeight ?? source.height;
    const scale = Math.min(1, 2048 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch (cause) {
    throw new Error('浏览器未能打开照片，请重新导出为 JPG 或 PNG 后再试。', { cause });
  } finally {
    bitmap?.close();
    if (url) URL.revokeObjectURL(url);
  }
}

const targetImportBusyMessage = '工作台正在处理任务，完成后可以重新导入目标图。';
const targetEditingLocked = () => busy && !restoringWorkspace;

function reportTargetImport(message, error = false) {
  const status = byId('target-import-status');
  if (!status) return report(message, error);
  status.textContent = message;
  status.dataset.error = String(error);
}

async function loadTarget(file, onError = reportTargetImport) {
  if (!file) return;
  if (targetEditingLocked()) return onError(targetImportBusyMessage, true);
  const version = ++targetVersion;
  reportTargetImport('正在读取照片…');
  try {
    const canvas = await normalize(file);
    if (version !== targetVersion) return;
    if (targetEditingLocked()) {
      reportTargetImport('');
      return onError(targetImportBusyMessage, true);
    }
    const image = canvas.toDataURL('image/png');
    originalCanvas = canvas;
    originalName = file.name;
    swapDraftId = crypto.randomUUID();
    selection = anchor = generatedImage = undefined;
    byId('target-selection-status').textContent = '';
    restoredAttempt = undefined;
    history.length = 0;
    changeHairControl.value = 'original';
    hairDescriptionField.value = '';
    hairReferenceData = undefined;
    syncSwapHairControls();
    byId('mask-comparison').replaceChildren();
    byId('mask-comparison').hidden = true;
    faceReview.reset();
    byId('attempts').replaceChildren();
    byId('visual-check').textContent = '';
    byId('program-check').textContent = '';
    byId('review-use-proportion').hidden = true;
    resetPrompt('target');
    result.removeAttribute('src');
    target.src = image;
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    byId('image-name').textContent = `${file.name} · ${canvas.width} × ${canvas.height}`;
    byId('swap-draft-status').textContent = '正在保存目标图…';
    show('edit');
    navigate('target');
    reportTargetImport('');
    report('在原图上拖出一个椭圆，圈住要编辑的人脸。');
    void saveSwapDraft();
  } catch (error) {
    if (version === targetVersion) {
      reportTargetImport('');
      onError(error.message, true);
    }
  }
}

function drawSelection(canvas, shape = selection, lineScale = 1) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!shape) return;
  ctx.beginPath();
  ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(3, lineScale * 3);
  ctx.strokeStyle = '#ff5149';
  ctx.stroke();
}

function point(event) {
  const bounds = overlay.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(overlay.width, (event.clientX - bounds.left) * overlay.width / bounds.width)),
    y: Math.max(0, Math.min(overlay.height, (event.clientY - bounds.top) * overlay.height / bounds.height)),
  };
}

function dragShape(event) {
  const current = point(event);
  return {
    x: (anchor.x + current.x) / 2,
    y: (anchor.y + current.y) / 2,
    rx: Math.abs(current.x - anchor.x) / 2,
    ry: Math.abs(current.y - anchor.y) / 2,
  };
}

function tracePolygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
}

function redraw(shape = selection) {
  const scale = overlay.width / (overlay.clientWidth || overlay.width || 1);
  drawSelection(overlay, shape, scale);
}

function updateClearSelection() {
  byId('clear').disabled = !selection || (targetEditingLocked() && !targetMatch);
}

function cancelTargetMatch() {
  if (!targetMatch) return;
  targetMatch.abort();
  targetMatch = undefined;
  setBusy(false);
}

overlay.addEventListener('pointerdown', (event) => {
  if ((targetEditingLocked() && !targetMatch) || event.button !== 0 || anchor) return;
  const start = point(event);
  anchor = { ...start, pointer: event.pointerId };
  overlay.setPointerCapture(event.pointerId);
});
overlay.addEventListener('pointermove', (event) => {
  if (anchor?.pointer === event.pointerId) redraw(dragShape(event));
});
overlay.addEventListener('pointerup', (event) => {
  if (anchor?.pointer !== event.pointerId) return;
  const shape = dragShape(event);
  anchor = undefined;
  if (targetEditingLocked() && !targetMatch) { redraw(); return; }
  if (shape.rx >= 5 && shape.ry >= 5) {
    cancelTargetMatch();
    selection = shape;
    byId('target-selection-status').textContent = '';
    resetPrompt('target');
    saveSwapDraft();
    report('已圈选人脸。可以分析目标图，也可以直接生成换脸提示词。');
  }
  redraw();
  show('edit');
  if (selection) void matchVideo();
});
overlay.addEventListener('pointercancel', () => { anchor = undefined; redraw(); });

const profileCanvas = byId('profile-canvas');
let activeView = 'front';
let displayedFace;
let displayedSideFace;
let activePoint;
let markMode = false;
let profileRender = 0;

function profileReference(view = activeView) {
  return view === 'matched' ? matchedFrame : references.find((ref) => ref.view === view);
}

function paintProfile() {
  if (displayedSideFace) drawSideProfile(profileCanvas, displayedSideFace, byId('profile-grid').checked, activePoint);
  else if (displayedFace) drawProfile(profileCanvas, displayedFace, profileReference(), byId('profile-grid').checked, activePoint);
}

function profilePointButton(id, label, point) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = `${label} ${point.x.toFixed(3)}，${point.y.toFixed(3)}`;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    activePoint = id;
    for (const item of byId('profile-points').children) item.setAttribute('aria-pressed', String(item === button));
    paintProfile();
  });
  return button;
}

function selectProfileView(view) {
  if (view !== activeView || (!displayedFace && !displayedSideFace && byId('profile-photo-only').hidden)) return displayProfile(view);
}

function displayMarks(ref) {
  const list = byId('profile-marks');
  list.replaceChildren();
  (ref?.marks || []).forEach((mark, index) => {
    const row = document.createElement('div');
    row.className = 'mark-row';
    const position = document.createElement('span');
    position.textContent = `X ${mark.position.x.toFixed(3)}，Y ${mark.position.y.toFixed(3)}`;
    const fields = [['name', '名称'], ['size', '大小'], ['shade', '深浅'], ['tolerance', '容差 % 脸宽']];
    for (const [key, text] of fields) {
      const label = document.createElement('label'); label.textContent = text;
      const input = document.createElement('input');
      input.value = mark[key];
      input.maxLength = 30;
      if (key === 'tolerance') {
        Object.assign(input, { type: 'number', min: '0', max: '100', step: '0.1', required: true });
      }
      input.addEventListener('input', () => {
        if (busy || !input.validity.valid) return;
        mark[key] = key === 'tolerance' ? Number(input.value) : input.value;
        finalPrompt.value = '';
        saveSwapDraft();
      });
      label.append(input); row.append(label);
    }
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '移除';
    remove.addEventListener('click', () => {
      if (busy) return;
      ref.marks.splice(index, 1); displayMarks(ref); paintProfile(); finalPrompt.value = '';
      saveSwapDraft();
    });
    row.append(position, remove); list.append(row);
  });
}

function toggleMark(value) {
  markMode = value;
  byId('profile-mark').setAttribute('aria-pressed', String(value));
  profileCanvas.classList.toggle('marking', value);
}

async function displayProfile(view) {
  const version = ++profileRender;
  activeView = view;
  activePoint = displayedFace = displayedSideFace = undefined;
  toggleMark(false);
  byId('profile-mark').disabled = true;
  for (const button of byId('profile-angles').children) button.setAttribute('aria-pressed', String(button.dataset.angle === view));
  const ref = profileReference(view);
  const isMatch = view === 'matched';
  byId('profile-mark').hidden = isMatch || Boolean(ref?.photoOnly);
  byId('profile-side-points').hidden = !ref || !['left', 'right'].includes(view);
  byId('profile-side-auto').hidden = !ref?.photoOnly || ref.view === 'front' || Boolean(ref.sidePoints && ref.sidePointsSource !== 'auto');
  byId('profile-side-points').textContent = ref?.sidePointsSource === 'auto' ? '确认或校正坐标' : ref?.sidePoints ? '校正侧脸坐标' : '手动标注侧脸坐标';
  byId('profile-coordinate-note').textContent = ref?.photoOnly
    ? ref.view === 'front' ? '本张照片保留为出图与视觉复核参考。' : '侧脸坐标以鼻根为原点，鼻根至下巴的距离为 1。'
    : '两侧脸颊连线的中点为原点，脸宽为 1。X 向画面右，Y 向下。';
  const state = byId('profile-state');
  const empty = byId('profile-empty');
  const photoOnly = byId('profile-photo-only');
  photoOnly.hidden = true;
  photoOnly.removeAttribute('src');
  profileCanvas.hidden = true;
  empty.hidden = false;
  empty.textContent = ref ? '正在本机定位五官…' : `请添加${views.find(({ id }) => id === view)?.label || '同角度'}参考照。`;
  state.textContent = '';
  byId('profile-points').replaceChildren();
  displayMarks(isMatch ? null : ref);
  if (!ref) return;
  if (ref.photoOnly) {
    if (ref.sidePoints) {
      const face = await sideProfileFace(ref.data, ref.sidePoints).catch(() => null);
      if (version !== profileRender) return;
      if (face) {
        displayedSideFace = face;
        for (const [id, label] of sidePointLabels) {
          byId('profile-points').append(profilePointButton(id, label, sideCoordinates(face, id)));
        }
        state.textContent = ref.sidePointsSource === 'auto'
          ? '已自动标出侧脸坐标。核对后可点「确认或校正坐标」，用于正式验收。'
          : '已确认侧脸坐标 · 可与同方向、同角度的成品比较。';
        paintProfile(); profileCanvas.hidden = false; empty.hidden = true;
        return;
      }
      const preview = await sideProfileFace(ref.data, ref.sidePoints, true).catch(() => null);
      if (version !== profileRender) return;
      if (preview) {
        displayedSideFace = preview;
        state.textContent = '已自动识别部分轮廓点。点「确认或校正坐标」补齐后可参加验收。';
        paintProfile(); profileCanvas.hidden = false; empty.hidden = true;
        return;
      }
    }
    photoOnly.src = ref.data;
    photoOnly.hidden = false;
    empty.hidden = true;
    state.textContent = ref.detectorUnavailable ? '正脸照已保留用于出图。识别组件准备好后可重新添加同一张照片以生成五官坐标。'
      : ref.view === 'front' ? '正脸照已添加。量化验收可另用一张更平视、五官清楚的同角度参考照。'
      : ref.sidePoints ? '已自动识别部分轮廓点，可用手动标注补齐。' : '可自动识别侧脸坐标，也可手动标注。';
    return;
  }
  try {
    const face = await inspect(ref.data);
    if (version !== profileRender) return;
    if (!face) throw new Error('参考图未检出一张清晰的单人脸。');
    displayedFace = face;
    const degrees = (value) => `${value.toFixed(1)}°`;
    const source = isMatch ? `视频 ${ref.time.toFixed(2)} 秒 · ` : '';
    state.textContent = `${source}水平转头 ${degrees(face.yaw)} · 俯仰 ${degrees(face.pitch)} · 倾斜 ${degrees(face.roll)}`;
    for (const [id, label] of landmarks) {
      byId('profile-points').append(profilePointButton(id, label, ref.coordinates[id]));
    }
    paintProfile();
    profileCanvas.hidden = false;
    empty.hidden = true;
    byId('profile-mark').disabled = busy;
  } catch (error) {
    if (version === profileRender) empty.textContent = error.message;
  }
}

byId('profile-grid').addEventListener('change', paintProfile);
byId('profile-side-points').addEventListener('click', async () => {
  const ref = profileReference();
  if (busy || !ref || !['left', 'right'].includes(ref.view)) return;
  try {
    const points = await editSidePoints(ref.data, ref.sidePoints, '沿着清楚可见的侧脸轮廓标注。');
    if (!points) return;
    const face = await sideProfileFace(ref.data, points);
    if (!face || face.sideView !== ref.view) throw new Error('请核对鼻根、鼻尖和下巴。鼻尖朝向应与所选的左、右侧脸一致。');
    ref.sidePoints = points;
    ref.sidePointsSource = 'confirmed';
    ref.photoOnly = true;
    await displayProfile(ref.view);
    faceReview.refresh();
    report('侧脸坐标已添加。点「保存档案」可在下次使用。');
  } catch (error) { report(error.message, true); }
});

byId('profile-side-auto').addEventListener('click', async (event) => {
  const ref = profileReference();
  if (busy || recognizingSideProfile || !ref?.photoOnly || !['left', 'right'].includes(ref.view)) return;
  const button = event.currentTarget;
  const previousPoints = ref.sidePoints;
  const stillCurrent = () => references.includes(ref) && ref.sidePoints === previousPoints;
  const label = views.find(({ id }) => id === ref.view).label;
  recognizingSideProfile = button.disabled = true;
  updateProfileStatus(`正在识别${label}轮廓坐标。可同时继续换脸。`);
  try {
    const result = await recognizeSidePoints(ref.data, {
      direction: ref.view,
      analyze: (image, grid, direction) => analyzeSidePhoto(image, grid, direction, timeoutSignal(150_000)),
    });
    if (!stillCurrent()) return;
    if (!result || !Object.keys(result.points).length) {
      throw new Error('未找到可靠坐标，可手动标注。照片仍可用于换脸。');
    }
    ref.sidePoints = result.points;
    ref.sidePointsSource = 'auto';
    if (profileReference() === ref) await displayProfile(activeView);
    if (references.includes(ref) && ref.sidePoints === result.points) {
      updateProfileStatus(`${label}${result.complete ? '已自动标注，待确认' : '已识别部分坐标，可手动补齐'}。`, !result.complete);
    }
  } catch (error) {
    if (stillCurrent()) updateProfileStatus(error.name === 'TimeoutError'
      ? '侧脸坐标识别超时。可稍后重试，照片仍可用于换脸。' : `${label} · ${error.message}`, true);
  } finally {
    recognizingSideProfile = false;
    button.disabled = busy;
  }
});
byId('profile-mark').addEventListener('click', () => {
  if (busy || !displayedFace) return;
  toggleMark(!markMode);
  if (markMode) report('请在参考图上点击痣的位置。');
});
profileCanvas.addEventListener('click', (event) => {
  if (!markMode || !displayedFace || busy) return;
  const bounds = profileCanvas.getBoundingClientRect();
  const point = { x: (event.clientX - bounds.left) * displayedFace.image.width / bounds.width,
    y: (event.clientY - bounds.top) * displayedFace.image.height / bounds.height };
  const mark = makeMark(displayedFace, point);
  if (!mark) return report('请在人脸可见区域内标记。', true);
  const ref = profileReference();
  ref.marks.push(mark);
  toggleMark(false);
  displayMarks(ref);
  paintProfile();
  finalPrompt.value = '';
  saveSwapDraft();
  faceReview.refresh();
  report('已添加皮肤标记，可填写名称、大小、深浅和位置容差。');
});

function renderReferences() {
  renderCreativeReferences();
  const angles = byId('profile-angles'), list = byId('refs');
  angles.replaceChildren(); list.replaceChildren();
  byId('count').textContent = `${references.length} / 3`;
  const profileViews = matchedFrame ? [{ id: 'matched', label: '本次同角度帧' }, ...views] : views;
  for (const { id, label } of profileViews) {
    const tab = document.createElement('button'); tab.type = 'button';
    tab.dataset.angle = id;
    tab.textContent = label;
    tab.addEventListener('click', () => void selectProfileView(id));
    angles.append(tab);
    if (id === 'matched') {
      const remove = document.createElement('button');
      remove.id = 'matched-frame-remove';
      remove.type = 'button';
      remove.textContent = '移除同角度帧';
      remove.disabled = busy;
      remove.addEventListener('click', async () => {
        if (busy || !matchedFrame) return;
        setBusy(true);
        try {
          if (preferredReference === matchedFrame.data) preferredReference = undefined;
          matchedFrame = chosen = undefined;
          finalPrompt.value = '';
          byId('compose-state').textContent = '参考图已更新，请重新生成换脸提示词。';
          showVideoChoices([]);
          showMatch('已移除本次同角度帧。');
          renderReferences();
          renderSwapReferences();
          faceReview.refresh();
          const saved = await saveSwapDraft();
          updateProfileStatus(saved === false ? '已从当前页面移除，但草稿保存失败。' : '已移除本次同角度帧。', saved === false);
        } finally { setBusy(false); }
      });
      angles.append(remove);
      continue;
    }
    const ref = profileReference(id);
    const tile = document.createElement('div'); tile.className = 'ref';
    const preview = document.createElement('button'); preview.type = 'button'; preview.className = 'ref-preview';
    const name = document.createElement('span'); name.textContent = label;
    if (ref) {
      const image = new Image(); image.src = ref.data; image.alt = '';
      preview.title = ref.name;
      preview.append(image);
      preview.addEventListener('click', () => void selectProfileView(id));
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'ref-remove';
      remove.textContent = '×'; remove.setAttribute('aria-label', `移除${label}`);
      remove.addEventListener('click', () => {
        if (busy) return;
        references.splice(references.indexOf(ref), 1);
        referencesChanged();
      });
      tile.append(remove);
      const prefer = document.createElement('button');
      prefer.type = 'button';
      prefer.className = 'reference-prefer';
      prefer.textContent = '设为本次首选';
      prefer.addEventListener('click', () => { if (!busy) preferReference(ref); });
      tile.append(prefer);
    } else {
      preview.classList.add('ref-add'); preview.textContent = '＋';
      preview.setAttribute('aria-label', `添加${label}`);
      preview.addEventListener('click', () => { if (!busy) { requestedView = id; byId('ref-file').click(); } });
    }
    preview.append(name); tile.prepend(preview); list.append(tile);
  }
  const other = byId('legacy-list');
  other.replaceChildren();
  byId('legacy-photos').hidden = !legacyPhotos.length;
  for (const photo of legacyPhotos) {
    const tile = document.createElement('div'); tile.className = 'ref';
    const preview = document.createElement('a'); preview.className = 'legacy-photo'; preview.href = photo.data; preview.download = photo.name;
    const image = new Image(); image.src = photo.data; image.alt = '';
    const name = document.createElement('span'); name.textContent = name.title = photo.name;
    preview.append(image, name); tile.append(preview); other.append(tile);
  }
  if (activeView === 'matched' && !matchedFrame) activeView = references[0]?.view || 'front';
  void displayProfile(activeView);
}

function rankedReferences() {
  const angle = targetPose || { yaw: 0, pitch: 0, roll: 0 };
  const gap = ({ pose }) => pose ? poseGap(pose, angle) : Infinity;
  const ranked = [...references, ...supplemental].filter((photo) => photo.data !== matchedFrame?.data).sort((a, b) => gap(a) - gap(b));
  const all = matchedFrame ? [matchedFrame, ...ranked] : ranked;
  const preferred = all.find(({ data }) => data === preferredReference);
  return preferred ? [preferred, ...all.filter((item) => item !== preferred)] : all;
}

function chosenReferences() {
  const ranked = rankedReferences();
  if (chosen) return ranked.filter((item) => chosen.includes(item));
  if (matchedFrame) return ranked.filter((item) => item === matchedFrame || references.includes(item)).slice(0, maxSwapReferences);
  return references.length ? ranked.filter((item) => references.includes(item)) : ranked.slice(0, maxSwapReferences);
}

function syncSwapHairReference(reference = chosenReferences()[0]) {
  if (!(changeHairControl.value === 'reference')) return;
  byId('swap-hair-source').textContent = reference
    ? `发型来源为本次参考图首张 · ${reference.name}`
    : '请先在参考档案添加自拍，或在「换脸提示词」中勾选本次参考照。';
  byId('swap-hair-mode').textContent = reference
    ? `发型参考 · ${reference.name}。编辑区域会自动生成。`
    : '请勾选至少一张参考自拍。';
  hairDescriptionField.disabled = busy || !reference;
  if (!profileRestored || hairReferenceData === reference?.data) return;
  if (hairReferenceData) {
    hairDescriptionField.value = '';
    finalPrompt.value = '';
    reportAnalysis('target', '发型参考照已更换，可以重新分析发型。');
    byId('compose-state').textContent = '发型参考照已更换，请重新生成换脸提示词。';
  }
  hairReferenceData = reference?.data;
  saveSwapDraft();
}

function renderSwapReferences() {
  const list = byId('swap-refs');
  list.replaceChildren();
  const current = chosenReferences();
  const preferred = current.find(({ data }) => data === preferredReference);
  byId('preferred-reference').textContent = preferred ? `本次首选 · ${preferred.name}` : '';
  syncSwapHairReference(current[0]);
  for (const item of rankedReferences()) {
    const label = document.createElement('label'); label.className = 'swap-reference';
    const box = document.createElement('input'); box.type = 'checkbox'; box.checked = current.includes(item);
    const image = new Image(); image.src = item.data; image.alt = '';
    box.addEventListener('change', () => {
      if (busy) { box.checked = chosenReferences().includes(item); return; }
      const next = chosenReferences().filter((ref) => ref !== item);
      if (box.checked && next.length >= maxSwapReferences) {
        box.checked = false; report('请先取消一张，最多使用三张参考照。', true); return;
      }
      chosen = box.checked ? [...next, item] : next;
      if (!box.checked && preferredReference === item.data) preferredReference = undefined;
      renderSwapReferences();
      saveSwapDraft();
      report('');
    });
    const view = views.find(({ id }) => id === item.view);
    label.append(box, image, `${item.matched ? '同角度参考帧' : view?.label || '补充照'} · ${item.name}`);
    list.append(label);
  }
}

function preferReference(reference) {
  const others = chosenReferences().filter(({ data }) => data !== reference.data);
  preferredReference = reference.data;
  chosen = [reference, ...others].slice(0, maxSwapReferences);
  finalPrompt.value = '';
  byId('compose-state').textContent = '首选参考已更新，请重新生成换脸提示词。';
  renderSwapReferences();
  saveSwapDraft();
}

function referencesChanged() {
  byId('style-face-matches').replaceChildren();
  byId('style-face-status').textContent = '';
  chosen = undefined;
  resetPrompt('reference');
  renderReferences();
  renderSwapReferences();
  faceReview.refresh();
}

function selectedRegion() {
  const { x, y, rx, ry } = selection;
  return { x: x / originalCanvas.width, y: y / originalCanvas.height, rx: rx / originalCanvas.width, ry: ry / originalCanvas.height };
}

function showMatch(message) {
  byId('match-status').textContent = message;
  const preview = byId('match-preview');
  preview.hidden = !matchedFrame;
  byId('match-coordinates').hidden = !matchedFrame;
  if (matchedFrame) preview.src = matchedFrame.data;
  else preview.removeAttribute('src');
}

function setTargetViewControls({ direction = '', turn = 'oblique', pitch = 'level' } = {}) {
  byId('target-direction').value = direction;
  byId('target-turn').value = turn;
  byId('target-pitch').value = pitch;
  byId('target-view-note').textContent = '';
}

function showTargetFaces(choices) {
  const picker = byId('target-face-choices');
  const image = new Image();
  image.src = target.src;
  image.alt = '圈选的目标照片';
  picker.replaceChildren(image);
  for (const [index, face] of choices.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = index + 1;
    button.setAttribute('aria-label', `选择第 ${index + 1} 张目标脸`);
    button.style.left = `${100 * face.points[1].x / face.image.width}%`;
    button.style.top = `${100 * face.points[1].y / face.image.height}%`;
    button.addEventListener('click', () => {
      if (busy) return;
      const xs = face.points.map(({ x }) => x);
      const ys = face.points.map(({ y }) => y);
      const left = Math.min(...xs), right = Math.max(...xs);
      const top = Math.min(...ys), bottom = Math.max(...ys);
      selection = { x: (left + right) / 2, y: (top + bottom) / 2, rx: (right - left) * .68, ry: (bottom - top) * .68 };
        targetPose = face;
      manualTargetView = undefined;
      picker.hidden = true;
      promptFields.target.value = '';
      finalPrompt.value = '';
      redraw();
      saveSwapDraft();
      void matchVideo();
    });
    picker.append(button);
  }
  picker.hidden = false;
}

function chooseVideoFrame(frame, frames = []) {
  const archived = references.find((ref) => ref.data === frame.data);
  matchedFrame = { ...frame, ...(archived && { view: archived.view, marks: archived.marks }), reviewFrames: frames };
  showMatch(`已选视频 ${frame.time.toFixed(2)} 秒的画面。`);
  preferReference(matchedFrame);
  renderReferences();
}

function showVideoChoices(frames) {
  const picker = byId('target-frame-choices');
  picker.replaceChildren();
  for (const frame of frames) {
    const button = document.createElement('button');
    button.type = 'button';
    const image = new Image();
    image.src = frame.data;
    image.alt = '';
    const time = document.createElement('span');
    time.textContent = `使用 ${frame.time.toFixed(2)} 秒`;
    button.append(image, time);
    button.addEventListener('click', () => {
      if (!busy) chooseVideoFrame(frame, frames.filter((item) => item !== frame && sameViewDirection(item.pose, frame.pose)));
    });
    picker.append(button);
  }
  picker.hidden = !frames.length;
}

async function matchVideo() {
  if (busy || !selection) return;
  const match = targetMatch = new AbortController();
  const { signal } = match;
  setBusy(true);
  try {
    showVideoChoices([]);
    if (!targetPose && !manualTargetView) {
      const measurement = await inspectTargetRegion(originalCanvas, selectedRegion());
      signal.throwIfAborted();
      targetPose = measurement.face;
      if (measurement.choices) {
        showTargetFaces(measurement.choices);
        return showMatch('已圈选。圈内有多张候选脸，请点选目标。');
      }
      if (!targetPose) {
        byId('target-view-fallback').open = true;
        return showMatch(`已圈选。 ${measurement.reason} 可以确认大致朝向，或直接从档案照设为本次首选。`);
      }
    }
    const angleNote = manualTargetView ? '已确认大致朝向。' : `已测得转头 ${Math.round(targetPose.yaw)}°、俯仰 ${Math.round(targetPose.pitch)}°。`;
    if (!referenceVideo) return showMatch(`${angleNote} 可导入视频，也可直接指定档案照。`);
    showMatch('正在视频中寻找同角度画面…');
    const frame = await pickVideoReferences(referenceVideo, (current, count) => {
      if (!signal.aborted) showMatch(`正在检索视频 ${current} / ${count}…`);
    }, targetPose, { approximateView: manualTargetView, signal });
    signal.throwIfAborted();
    if (!frame) return showMatch(`${angleNote} 视频没有找到符合条件的清晰帧，可直接指定档案照。`);
    const { reviewFrames, ...first } = frame;
    showVideoChoices([first, ...reviewFrames]);
    if (!manualTargetView && !preferredReference) chooseVideoFrame(first, reviewFrames);
    showMatch(`${angleNote} ${manualTargetView || preferredReference !== first.data ? '请选择一张候选帧，或继续使用档案照。' : '最接近的帧已排首位，也可点选其他帧。'}`);
  } catch (error) { if (!signal.aborted) showMatch(error.message); }
  finally {
    if (targetMatch === match) {
      targetMatch = undefined;
      renderSwapReferences();
      setBusy(false);
    }
  }
}

const isCodex = () => byId('provider').value === 'codex';
const usesOfficialAPI = () => !cloud && byId('provider').value === 'api';
const compatibleForm = byId('compatible-settings');
const compatibleTest = byId('compatible-test');
const canConfigureCompatible = cloud && account?.role === 'owner';
const canConfigurePersonalAPI = cloud && account?.role === 'customer';
const compatibleSettingsProvider = canConfigurePersonalAPI ? 'personal-compatible' : 'compatible';
if (canConfigurePersonalAPI) compatibleForm.elements.enabled.closest('label').hidden = true;
let compatibleFormLoaded = false;
let loadingCompatibleForm = false;
let compatibleSettingsExist = false;
let compatibleVisionTouched = false;
let compatibleSettingsBusy = false;

function updateCompatibleVisionHint() {
  const { baseURL, vision, analysisModel } = compatibleForm.elements;
  let hostname = '';
  try { hostname = new URL(baseURL.value.trim()).hostname; }
  catch { /* The address may still be incomplete while editing. */ }
  const teamoGPT = /^api\.teamorouter\.(?:com|cn|ai|cyou)$/i.test(hostname) &&
    /^gpt-/i.test(analysisModel.value.trim());
  byId('compatible-vision-hint').hidden = !teamoGPT;
  if (teamoGPT && !compatibleSettingsExist && !compatibleVisionTouched) vision.value = 'responses';
}

function showCompatibleSettings(settings) {
  for (const field of ['baseURL', 'vision', 'analysisModel', 'imageModel']) {
    compatibleForm.elements[field].value = settings[field];
  }
  compatibleForm.elements.enabled.checked = settings.enabled;
  compatibleForm.elements.key.value = '';
  compatibleForm.elements.key.required = !settings.hasKey;
  compatibleForm.elements.key.placeholder = settings.hasKey ? '留空保留现有密钥' : '填写服务商提供的密钥';
  compatibleSettingsExist = settings.hasKey;
  compatibleVisionTouched = false;
  compatibleTest.disabled = !settings.enabled || !settings.hasKey;
  updateCompatibleVisionHint();
}

async function loadCompatibleForm() {
  if (compatibleFormLoaded || loadingCompatibleForm) return;
  loadingCompatibleForm = true;
  const status = byId('compatible-status');
  status.textContent = '正在读取设置…';
  try {
    const response = await fetch('/api/compatible-api');
    if (response.status === 401) return returnToLogin();
    const settings = await response.json();
    if (!response.ok) throw new Error(settings.error);
    showCompatibleSettings(settings);
    compatibleFormLoaded = true;
    compatibleForm.querySelector('button').disabled = false;
    status.textContent = '';
  } catch (error) { status.textContent = error.message; }
  finally { loadingCompatibleForm = false; }
}

function currentKey() { return usesOfficialAPI() ? byId('api-key').value.trim() : ''; }

function renderProvider() {
  const useCodex = isCodex();
  if (!cloud) byId('api-settings').hidden = !usesOfficialAPI();
  compatibleForm.hidden = !(canConfigureCompatible || canConfigurePersonalAPI) || byId('provider').value !== compatibleSettingsProvider;
  if (!compatibleForm.hidden) void loadCompatibleForm();
  byId('codex-connection').hidden = !useCodex;
  const quality = byId('quality');
  quality.hidden = useCodex;
  document.querySelector('label[for=quality]').hidden = useCodex;
}

function skinProfile(photos) {
  return photos.flatMap((ref) => (ref.marks || []).map((mark) => {
    const angle = views.find(({ id }) => id === ref.view).label;
    const location = landmarks.find(([id]) => id === mark.anchor)[1];
    const { x, y } = mark.offset;
    return `${angle}中的${mark.name || '痣'}，以${location}为参照，X 偏移 ${(x * 100).toFixed(1)}%、Y 偏移 ${(y * 100).toFixed(1)}% 脸宽（X 向画面右，Y 向下）。大小${mark.size || '按照片'}，深浅${mark.shade || '按照片'}。仅在对应皮肤可见时保留。`;
  })).join('\n');
}

async function send(path, data, key, provider = byId('provider').value, signal) {
  const headers = { 'Content-Type': 'application/json', ...accountHeaders };
  if (key) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify({ ...data, provider }), signal });
  if (cloud && response.status === 401) {
    returnToLogin();
    throw Object.assign(new Error('登录已失效。'), { status: 401 });
  }
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error(payload.error), { status: response.status });
  if (cloud && path === '/api/edit' && provider === 'codex') refreshAccount();
  return payload;
}

const useOutputQueue = () => cloud;
const jobName = (job) => job.kind === 'creative' ? 'AI 生图' : '换脸';
const jobPending = (job) => ['queued', 'running'].includes(job.state);

function jobMessage(job) {
  return { queued: job.ahead ? `排队中，前面还有 ${job.ahead} 单` : '排队中', running: '后台生成中，可离开页面，稍后回来查看',
    done: '已完成', failed: job.error || '生成失败' }[job.state];
}

async function getOutputJob(id = '', includeResult = false) {
  const response = await fetch(`/api/output-jobs${id ? `/${id}` : ''}${includeResult ? '?result' : ''}`, {
    signal: timeoutSignal(includeResult ? 120000 : 12000),
  });
  if (response.status === 401) {
    returnToLogin();
    throw Object.assign(new Error('登录已失效。'), { status: 401 });
  }
  if (!response.ok) {
    const message = response.status === 404 ? '找不到这项出图任务。' : '暂时无法查询出图任务。';
    throw Object.assign(new Error(message), { status: response.status });
  }
  return response.json();
}

let jobListBusy = false;
let displayedJobs;
let latestCompletedSwap;

function showSavedSwapPreview(id) {
  const resultImage = byId('result');
  let preview = byId('saved-swap-preview');
  if (!preview) {
    preview = document.createElement('img');
    preview.id = 'saved-swap-preview';
    preview.className = resultImage.className;
    preview.alt = '服务器已保存的换脸成片';
    resultImage.before(preview);
  }
  resultImage.hidden = true;
  const source = `/api/output-jobs/${id}?preview`;
  if (preview.getAttribute('src') !== source) preview.src = source;
  preview.hidden = false;
}
async function refreshOutputJobs() {
  if (!cloud || jobListBusy) return;
  jobListBusy = true;
  try {
    const jobs = await getOutputJob();
    latestCompletedSwap = jobs.find((job) => job.kind === 'swap' && job.state === 'done');
    if (latestCompletedSwap && !generatedImage && !byId('review-title').closest('[data-pane]').hidden) {
      showSavedSwapPreview(latestCompletedSwap.id);
    }
    const signature = JSON.stringify(jobs);
    if (signature === displayedJobs) return;
    displayedJobs = signature;
    refreshAccount();
    const panel = byId('output-jobs');
    panel.hidden = !jobs.length;
    panel.replaceChildren();
    const more = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '展开近 24 小时的其他任务（' + (jobs.length - 1) + '）';
    more.append(summary);
    for (const job of jobs) {
      const row = document.createElement('div');
      row.className = 'action-row';
      const label = document.createElement('span');
      const time = new Date(job.created).toLocaleTimeString('zh-CN', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
      label.textContent = time + ' · ' + jobName(job) + ' · ' + jobMessage(job);
      row.append(label);
      if (job.state === 'done') {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '查看成片';
        button.addEventListener('click', () => void openOutputResult(job.id, job.kind));
        row.append(button);
        {
          const download = document.createElement('button');
          download.type = 'button';
          download.textContent = '直接下载成片';
          download.addEventListener('click', () => downloadResult(`/api/output-jobs/${job.id}?download`, '', jobName(job) + '成片'));
          row.append(download);
        }
      }
      (job === jobs[0] ? panel : more).append(row);
    }
    if (jobs.length > 1) panel.append(more);
  } catch { /* A temporary connection issue leaves the last visible status in place. */ }
  finally { jobListBusy = false; }
}

function showCreativeVersion(version) {
  const index = versions.findIndex(({ id }) => id === version.id);
  if (index < 0) versions.push(version);
  else versions[index] = version;
  creativeResult = version;
  renderCreativeResult();
}

async function openOutputResult(id, kind) {
  if (busy) return;
  setBusy(true);
  try {
    byId('output-jobs').querySelector('[data-result-error]')?.remove();
    if (kind === 'swap') {
      const attempt = history.find(item => item.jobId === id);
      if (attempt) {
        selectAttempt(attempt);
        navigate('review');
        return;
      }
      // Preview another workspace without replacing the current draft.
      const dialog = document.createElement('dialog');
      const photo = document.createElement('img');
      photo.alt = '已保存的换脸成片';
      photo.style.cssText = 'display:block;max-width:80vw;max-height:70vh;object-fit:contain';
      photo.onerror = () => photo.alt = '成片暂时加载失败，请关闭后重试。';
      photo.src = '/api/output-jobs/' + id + '?preview';
      const download = document.createElement('button');
      download.textContent = '下载成片';
      download.onclick = () => downloadResult('/api/output-jobs/' + id + '?download', '', '换脸成片');
      const close = document.createElement('button');
      close.textContent = '关闭';
      close.onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      dialog.append(photo, download, close);
      document.body.append(dialog);
      dialog.showModal();
      return;
    }
    const { result } = await getOutputJob(id, true);
    showCreativeVersion(result.version);
    navigate('create');
  } catch (error) {
    const note = document.createElement('p');
    note.dataset.resultError = '';
    note.textContent = error instanceof TypeError || ['AbortError', 'TimeoutError'].includes(error.name)
      ? (kind === 'swap' ? '成片已保存，验收资料暂未加载。可以直接下载成片，或再点一次查看。'
        : '成片已保存，详情暂未加载。请再点一次查看。')
      : error.message;
    byId('output-jobs').append(note);
  } finally { setBusy(false); }
}

function outputConnectionInterrupted(error) {
  return error instanceof TypeError || error instanceof SyntaxError ||
    ['AbortError', 'TimeoutError'].includes(error.name) ||
    error.status === 408 || error.status === 429 || error.status >= 500;
}

async function checkOutputWithReconnect(id, progress, { includeResult = false, submitting = false } = {}) {
  const delays = includeResult ? [2000, 4000] : [2000, 4000, 8000, 10000];
  for (let attempt = 0; ; attempt++) {
    try { return await getOutputJob(id, includeResult); }
    catch (error) {
      if (!outputConnectionInterrupted(error) && !(submitting && error.status === 404)) throw error;
      const delay = delays[attempt];
      if (!delay) {
        throw new Error(submitting ? '暂时无法确认任务是否已提交。请在页面上方查看出图任务。'
          : includeResult ? '成片已保存。网络恢复后可在页面上方点击「查看成片」。'
          : '暂时无法查询进度。网络恢复后可在页面上方查看原任务。');
      }
      progress(includeResult ? '成片已完成，正在重新连接并读取成片…'
        : submitting ? '正在重新连接并确认原任务…' : '正在重新连接，恢复后继续查询原任务…');
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

const uploadPause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Keep the submitted body and provider stable across retries.
function uploadJSON(path, body, key, progress, timeout, waiting) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.timeout = timeout;
    xhr.setRequestHeader('Content-Type', 'application/json');
    for (const [name, value] of Object.entries(accountHeaders)) xhr.setRequestHeader(name, value);
    if (key) xhr.setRequestHeader('Authorization', 'Bearer ' + key);
    let sent = false;
    progress('正在上传图片 0%');
    xhr.upload.onprogress = e => {
      if (e.lengthComputable && e.total) {
        sent = e.loaded >= e.total;
        progress('正在上传图片 ' + Math.floor(100 * e.loaded / e.total) + '%');
      }
    };
    xhr.upload.onload = () => { sent = true; progress(waiting); };
    const interrupted = () => reject(Object.assign(new TypeError('网络中断或超时，请检查网络后重试。'), { sent }));
    xhr.onerror = xhr.ontimeout = xhr.onabort = interrupted;
    xhr.onload = () => {
      const status = xhr.status;
      if (status === 401) returnToLogin();
      let payload;
      try { payload = JSON.parse(xhr.responseText); } catch {}
      if (status >= 200 && status < 300) {
        if (!payload || typeof payload !== 'object') return interrupted();
        return resolve(payload);
      }
      const message = status === 401 ? '登录已失效，请重新登录。'
        : status === 413 ? '上传图片过大，请缩小后重试。'
        : payload?.error || '服务器暂时无法接收图片，请稍后重试。';
      reject(Object.assign(new Error(message), { status, sent }));
    };
    xhr.send(body);
  });
}

async function analysisPreview(source, edge) {
  if (source.length < 600000) return source;
  const canvas = await imageCanvas(source, edge);
  const encoded = canvas.toDataURL('image/png');
  canvas.width = canvas.height = 1;
  return encoded.startsWith('data:image/png;base64,') && encoded.length < source.length ? encoded : source;
}

async function uploadAnalysis(data, key, progress) {
  const preview = { ...data, provider: byId('provider').value };
  progress('正在准备分析用图片…');
  if (data.references) {
    preview.references = [];
    for (const source of data.references) preview.references.push(await analysisPreview(source, 960));
  }
  if (data.image) preview.image = await analysisPreview(data.image, 1536);
  if (data.hairReference) preview.hairReference = await analysisPreview(data.hairReference, 960);
  const body = JSON.stringify(preview);
  for (let attempt = 0; ; attempt++) {
    try { return await uploadJSON('/api/analyze', body, key, progress, 360000, '上传完成，AI 正在分析图片…'); }
    catch (error) {
      // Analysis has no job ID. Never repeat a possibly completed provider request.
      if (error.sent !== false || !outputConnectionInterrupted(error) || attempt >= 1 || error.status === 429) throw error;
      progress('上传中断，正在自动重试…');
      await uploadPause(2000);
    }
  }
}

async function submitOutput(id, data, context, key, progress) {
  const body = JSON.stringify({ id, data, context, provider: byId('provider').value });
  for (let attempt = 0; ; attempt++) {
    try {
      return await uploadJSON('/api/output-jobs', body, key, progress, 300000, '上传完成，正在确认出图任务…');
    } catch (error) {
      if ([429, 503, 507].includes(error.status) || !outputConnectionInterrupted(error)) throw error;
      progress('连接中断，正在核对原任务，请勿重复提交…');
      await uploadPause(1500);
      try { return await checkOutputWithReconnect(id, progress); }
      catch (lookup) {
        if (lookup.status !== 404) throw lookup;
        if (attempt >= 1) return checkOutputWithReconnect(id, progress, { submitting: true });
        progress('服务器尚未收到任务，正在用原编号重新上传…');
        await uploadPause(1000);
      }
    }
  }
}

async function queueOutput(data, context, key, progress) {
  const id = crypto.randomUUID();
  let job = await submitOutput(id, data, context, key, progress);
  void refreshOutputJobs();
  if (job.id !== id) throw new Error('已有一单正在排队或生成，请在页面上方查看。');
  while (jobPending(job)) {
    progress(jobMessage(job));
    await new Promise((resolve) => setTimeout(resolve, 2000));
    job = await checkOutputWithReconnect(id, progress);
  }
  void refreshOutputJobs();
  if (job.state === 'failed') throw new Error(jobMessage(job));
  return (await checkOutputWithReconnect(id, progress, { includeResult: true })).result;
}

function analyzeSidePhoto(image, grid, referenceDirection, signal) {
  return send('/api/side-landmarks', { image, grid, referenceDirection }, currentKey(), byId('provider').value, signal);
}

async function analyze(kind) {
  if (busy) return;
  const isTarget = kind === 'target';
  if (isTarget && !selection) return reportAnalysis(kind, '请先导入原图并圈选人脸。', true);
  if (isTarget) syncSwapHairReference();
  const hair = isTarget ? swapHairSettings() : {};
  if (hair.changeHair && !swapHairAvailable) return reportAnalysis(kind, swapHairServiceMessage(), true);
  if (hair.changeHair && !hairReferenceData) return reportAnalysis(kind, '请先添加并勾选一张参考自拍。', true);
  if (!isTarget && !references.length) return reportAnalysis(kind, '请先添加三视角参考照。', true);
  const key = currentKey();
  if (usesOfficialAPI() && !key && !hasEnvironmentKey) {
    byId('api-key').focus();
    return reportAnalysis(kind, '请先填入 OpenAI API 密钥。', true);
  }
  setBusy(true);
  const field = promptFields[kind];
  field.readOnly = true;
  reportAnalysis(kind, isCodex() ? 'Codex 正在分析图片…' : 'AI 正在分析图片…');
  try {
    const data = { kind, ...hair };
    if (hair.changeHair) data.hairReference = hairReferenceData;
    if (isTarget) {
      const annotated = document.createElement('canvas');
      annotated.width = originalCanvas.width;
      annotated.height = originalCanvas.height;
      drawSelection(annotated, selection, annotated.width / 550);
      const ctx = annotated.getContext('2d');
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(originalCanvas, 0, 0);
      data.image = annotated.toDataURL('image/png');
    } else {
      data.references = references.map(({ data }) => data);
    }
    const { prompt, hairDescription } = cloud
      ? await uploadAnalysis(data, key, message => reportAnalysis(kind, message))
      : await send('/api/analyze', data, key);
    field.value = prompt;
    if (hair.changeHair && !hair.hairDescription) hairDescriptionField.value = hairDescription || '';
    reportAnalysis(kind, hair.changeHair && !hairDescriptionField.value
      ? '已生成目标图条件。自拍里的发型不够清楚，可以补充可见细节。' : '已生成，可以直接修改。');
    finalPrompt.value = '';
    saveSwapDraft();
  } catch (error) {
    reportAnalysis(kind, outputConnectionInterrupted(error) && !error.status
      ? '分析连接中断，请保持页面在前台，切换稳定网络后重试。也可手动填写描述。' : error.message, true);
  } finally {
    setBusy(false);
    field.readOnly = false;
  }
}

function createFaceMask(original, shape, face) {
  const oval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  const { x, y, rx, ry } = shape;
  const normalizedRadius = (point) => ((point.x - x) / rx) ** 2 + ((point.y - y) / ry) ** 2;
  if (!face?.points || ![1, 33, 263, 105, 334, 61, 291].every((id) => normalizedRadius(face.points[id]) < .98)) {
    throw new Error('未能定位用于遮盖的五官。');
  }
  const surface = () => Object.assign(document.createElement('canvas'), { width: original.width, height: original.height });
  const coverage = surface();
  const ctx = coverage.getContext('2d');
  ctx.fillStyle = '#a4a09b';
  const center = face.points[1];
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, Math.PI * 2);
  ctx.clip();
  tracePolygon(ctx, oval.map((id) => {
    const point = face.points[id];
    return { x: point.x + .09 * (center.x - point.x), y: point.y + .09 * (center.y - point.y) };
  }));
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = Math.max(2, face.width * .025);
  ctx.fill();
  return buildMaskImages(original, coverage, false);
}

function buildMaskImages(original, coverage, includesHair) {
  const surface = () => Object.assign(document.createElement('canvas'), { width: original.width, height: original.height });
  const masked = surface();
  const paint = masked.getContext('2d');
  paint.drawImage(original, 0, 0);
  paint.drawImage(coverage, 0, 0);
  const mask = surface();
  const alpha = mask.getContext('2d');
  alpha.fillRect(0, 0, mask.width, mask.height);
  alpha.globalCompositeOperation = 'destination-out';
  alpha.drawImage(coverage, 0, 0);
  return { masked: masked.toDataURL('image/png'), mask: mask.toDataURL('image/png'), includesHair };
}

async function imageCanvas(source, maxEdge = Infinity) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function compactVisualReview(data) {
  const previews = new Map();
  async function photo(source, maxEdge = 1280) {
    if (!source) return undefined;
    if (!previews.has(source)) {
      const canvas = await imageCanvas(source, maxEdge);
      const encoded = canvas.toDataURL('image/jpeg', .86);
      previews.set(source, encoded.length <= 430_000 ? encoded : canvas.toDataURL('image/jpeg', .73));
    }
    return previews.get(source);
  }
  const original = await photo(data.original);
  const markup = data.markup && (await imageCanvas(data.markup, 1280)).toDataURL('image/png');
  const candidate = await photo(data.candidate);
  const reference = await photo(data.reference);
  const hairReference = await photo(data.hairReference);
  const neckCrops = data.neckCrops && [await photo(data.neckCrops[0], 640), await photo(data.neckCrops[1], 640)];
  const shape = data.shape && { ...data.shape, reference: await photo(data.shape.reference, 640),
    candidate: await photo(data.shape.candidate, 640) };
  return { ...data, original, markup, candidate, reference, hairReference, neckCrops, shape };
}

async function neckReviewCrops(original, result, region) {
  if (!original || !region || ![region.x, region.y, region.rx, region.ry].every(Number.isFinite)) return;
  const canvases = await Promise.all([imageCanvas(original), imageCanvas(result)]);
  const [before, after] = canvases;
  if (Math.abs(before.width * after.height / (after.width * before.height) - 1) > .03) return;
  const left = Math.max(0, region.x - region.rx * 1.2);
  const right = Math.min(1, region.x + region.rx * 1.2);
  const top = Math.max(0, region.y);
  const bottom = Math.min(1, region.y + region.ry * 1.65);
  if (right <= left || bottom <= top) return;
  return canvases.map((image) => {
    const width = (right - left) * image.width, height = (bottom - top) * image.height;
    const scale = Math.min(1, 512 / Math.max(width, height));
    const crop = Object.assign(document.createElement('canvas'), {
      width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)),
    });
    crop.getContext('2d').drawImage(image, left * image.width, top * image.height, width, height, 0, 0, crop.width, crop.height);
    return crop.toDataURL('image/png');
  });
}

function targetCondition(face) {
  if (!face) return '';
  const degree = (value) => Math.round(value);
  const expression = face.expression;
  const hints = [];
  if (Number.isFinite(expression.jawOpen)) hints.push(expression.jawOpen > .18 ? '嘴部张开' : '嘴部基本闭合');
  const smile = Math.max(expression.mouthSmileLeft, expression.mouthSmileRight);
  if (smile > .32) hints.push('保留笑意和原有嘴角表情');
  for (const side of ['Left', 'Right']) {
    if (expression[`eyeBlink${side}`] > .48) hints.push(`保持人物${side === 'Left' ? '左' : '右'}眼的闭合程度`);
  }
  if (hints.length) hints.push('按参考照还原身份，表情以这里记录的目标状态为准');
  if (face.yaw > 10) hints.unshift('鼻尖朝画面右');
  else if (face.yaw < -10) hints.unshift('鼻尖朝画面左');
  const eyes = [[33, 133, 468], [362, 263, 473]].flatMap(([left, right, iris]) => {
    const [a, b, pupil] = [left, right, iris].map((id) => face.points[id]);
    if (!pupil) return [];
    const dx = b.x - a.x, dy = b.y - a.y;
    const width = Math.hypot(dx, dy);
    if (width < face.width * .13) return [];
    const position = ((pupil.x - a.x) * dx + (pupil.y - a.y) * dy) / width ** 2;
    return position >= .05 && position <= .95 ? [position] : [];
  });
  if (eyes.length === 2 && eyes.every((position) => position < .38)) hints.push('视线略偏画面左');
  if (eyes.length === 2 && eyes.every((position) => position > .62)) hints.push('视线略偏画面右');
  return [`目标姿态估计：水平转头 ${degree(face.yaw)}°，俯仰 ${degree(face.pitch)}°，倾斜 ${degree(face.roll)}°。`,
    ...hints].join('；');
}

async function generate(optimized, previous) {
  if (busy) return;
  if (!previous && !selection) return report('请先导入原图并圈选人脸。', true);
  if (!previous) syncSwapHairReference();
  const hair = previous?.request ?? swapHairSettings();
  if (hair.changeHair && !swapHairAvailable) return report(swapHairServiceMessage(), true);
  const photos = previous?.review.references ?? chosenReferences();
  if (!photos.length) return report('请至少选择一张真实参考照。', true);
  const key = currentKey();
  if (usesOfficialAPI() && !key && !hasEnvironmentKey) return report('请先填入 OpenAI API 密钥。', true);
  setBusy(true);
  report(isCodex() ? '正在把任务交给本机 Codex…' : '正在调用图片 API…');
  try {
    const markup = document.createElement('canvas');
    markup.width = overlay.width;
    markup.height = overlay.height;
    drawSelection(markup, selection, markup.width / 550);
    const selected = photos.map(({ data }) => data);
    const marks = skinProfile(photos);
    const source = originalCanvas.toDataURL('image/png');
    const detection = !previous && !targetPose && !manualTargetView ? await inspectTargetRegion(originalCanvas, selectedRegion()).catch(() => null) : null;
    if (detection?.choices) {
      showTargetFaces(detection.choices);
      navigate('profile');
      return report('圈选附近有多个候选脸，请确认目标人物。', true);
    }
    const pose = previous?.review.targetPose ?? targetPose ?? detection?.face;
    const base = previous?.request ?? { original: source, markup: markup.toDataURL('image/png'), references: selected,
      prompt: promptFields.target.value.trim() || '保留目标照条件', referencePrompt: promptFields.reference.value.trim() || '使用参考脸档案',
      finalPrompt: [finalPrompt.value.trim() || ['把参考自拍的面部特征换到圈选人物上，保持目标照的姿态、表情、背景和光线。',
        promptFields.target.value.trim(), promptFields.reference.value.trim()].filter(Boolean).join('\n'),
        marks && `已确认的皮肤标记\n${marks}`].filter(Boolean).join('\n\n').slice(0, 6000),
      poseHint: targetCondition(pose), quality: byId('quality').value, ...hair };
    const request = optimized ? { ...base, finalPrompt: optimized } : base;
    const fixes = previous?.review.visualChecks?.filter(({ decision }) => decision === '修正');
    let mask = previous?.mask?.neckRepair ? undefined : previous?.mask;
    let neckRepair = false;
    if (optimized && optimized === previous?.review.promptDraft?.text && !previous.review.promptDraft.edited &&
        !optimized.startsWith(proportionHeading) &&
        selection && fixes?.length === 1 && fixes[0].item === '脸颈衔接' &&
        previous.review.visualChecks.some(({ item, decision }) => item === '头位与颈部对齐' && decision === '保留')) {
      const previousCanvas = await imageCanvas(previous.image).catch(() => null);
      if (previousCanvas?.width === originalCanvas.width && previousCanvas.height === originalCanvas.height) {
        const coverage = await automaticCoverage(originalCanvas, selection, false, true).catch(() => null);
        if (coverage) {
          mask = { ...buildMaskImages(previousCanvas, coverage, false), neckRepair: true };
          neckRepair = true;
        }
      }
    }
    if ((!previous || previous.mask?.neckRepair) && !neckRepair && selection) {
      report('正在自动划定编辑范围…');
      const coverage = await automaticCoverage(originalCanvas, selection, hair.changeHair).catch(() => null);
      if (coverage) mask = buildMaskImages(originalCanvas, coverage, hair.changeHair);
    }
    {
      const mode = mask ? 'masked' : 'original';
      const label = neckRepair ? '脸颈接缝修复' : mode === 'masked' ? (mask.includesHair ? '脸、头发与耳朵遮罩' : '局部遮罩') : '原图圈选';
      report(`正在生成${label}成品…`);
      const data = mode === 'masked'
        ? { ...request, original: mask.masked, markup: undefined, mask: mask.mask, hairMask: mask.includesHair, neckRepair } : request;
      const review = { region: previous?.review.region ?? selectedRegion(), references: photos, targetPose: pose,
        video: previous ? previous.review.video : referenceVideo };
      let jobId, image;
      if (useOutputQueue()) {
        const draft = isCodex() ? undefined : snapshotSwapDraft();
        const completed = await queueOutput(data, isCodex() ? {} : { draft, mode, markup: mask && request.markup,
          review: { region: review.region, references: photos.map(({ data, ...photo }) => photo),
            targetPose: pose && { yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll } } }, key, report);
        ({ image, jobId } = completed.draft?.attempt ?? completed);
      } else ({ image } = await send('/api/edit', data, key));
      const attempt = { image, jobId, provider: byId('provider').value, request, mode, mask: mode === 'masked' ? mask : undefined, label: '验收中…', review };
      history.push(attempt);
      selectAttempt(attempt, false, false);
      void saveSwapDraft();
      navigate('review');
      await reviewSwapAttempt(attempt);
      report('本次出图结束。可在验收页查看程序检查结果。');
    }
  } catch (error) {
    report(error.message, true);
  } finally {
    setBusy(false);
  }
}

const swapGeometryChecks = new WeakMap();
function measureSwapProportion(attempt) {
  if (!swapGeometryChecks.has(attempt)) {
    const check = compareSwapGeometry(attempt.request.original, attempt.image, attempt.review.region,
      attempt.mask?.neckRepair ? undefined : attempt.mask?.mask).catch(() => ({
        text: '人脸检测暂不可用。再次点击「深度复核」可重新测量。', retryable: true,
      }));
    swapGeometryChecks.set(attempt, check);
    void check.then((result) => {
      attempt.review.swapGeometry = result;
      attempt.review.programCheck = result.text;
      if (result.retryable) swapGeometryChecks.delete(attempt);
      if (history.findLast(({ image }) => image === generatedImage) === attempt) renderSwapProportion(attempt);
    });
  }
  return swapGeometryChecks.get(attempt);
}

function renderSwapProportion(attempt) {
  byId('program-check').textContent = attempt.review.programCheck || '正在等待程序检查…';
  byId('review-use-proportion').hidden = !attempt.review.swapGeometry?.adjustment;
}

const proportionHeading = '头肩比修正\n';
function withProportionGuidance(prompt, adjustment) {
  if (!adjustment) return prompt;
  const separator = prompt.indexOf('\n\n');
  const base = prompt.startsWith(proportionHeading) ? separator < 0 ? '' : prompt.slice(separator + 2) : prompt;
  const reading = adjustment === 'reduce' ? '上轮成片的面部偏宽。' : '上轮成片的面部偏窄。';
  return [proportionHeading + reading +
    '以目标原图的头部大小、脸颊轮廓、头位和下巴接颈位置为准，在原图头部范围内融合参考脸的五官。保持双肩、躯干、坐姿、透视和构图。沿用本轮发型选择。', base]
    .filter(Boolean).join('\n\n').slice(0, 6000);
}

async function reviewSwapAttempt(attempt, completedGeometry) {
  const [geometry] = await Promise.all([completedGeometry ?? faceReview.review(attempt.image, attempt.review),
    measureSwapProportion(attempt)]);
  if (generatedImage !== attempt.image) return;
  attempt.label = geometry?.needsFaceChoice ? '请选择验收人脸' : geometry?.failures?.length ? '五官测量超差'
    : attempt.review.promptDraft?.text ? '草稿待确认' : '程序检查完成';
  selectAttempt(attempt, false, false);
  await saveSwapDraft();
}

function selectAttempt(attempt, measure = true, persist = true) {
  byId('saved-swap-preview')?.remove();
  generatedImage = attempt.image;
  result.src = generatedImage;
  show('edit');
  byId('visual-check').textContent = attempt.feedback || '';
  renderSwapProportion(attempt);
  const list = byId('attempts');
  list.replaceChildren();
  history.forEach((item, index) => {
    const button = document.createElement('button'); button.type = 'button';
    button.textContent = `候选 ${index + 1} · ${item.mode === 'masked' ? (item.mask?.includesHair ? '脸、头发与耳朵遮罩' : '遮罩') : '原图'} · ${item.label}`;
    button.setAttribute('aria-pressed', String(item === attempt));
    button.addEventListener('click', () => { if (!busy) selectAttempt(item); });
    list.append(button);
  });
  const details = document.createElement('details');
  const summary = document.createElement('summary'); summary.textContent = '本轮使用的提示词';
  const prompt = document.createElement('p'); prompt.textContent = attempt.request.finalPrompt;
  details.append(summary, prompt); list.append(details);
  if (persist) void saveSwapDraft();
  if (measure) void reviewSwapAttempt(attempt);
}

byId('review-use-proportion').addEventListener('click', () => {
  const attempt = history.findLast(({ image }) => image === generatedImage);
  const adjustment = attempt?.review.swapGeometry?.adjustment;
  if (busy || !adjustment) return;
  faceReview.applyProgramDraft(attempt.image, (text) => withProportionGuidance(text || attempt.request.finalPrompt, adjustment));
});

const faceReview = mountReview({
  storageScope: account?.id,
  analyzeSide: analyzeSidePhoto,
  normalize,
  getReferences: () => [...references],
  getVideo: () => referenceVideo,
  findReviewFrames: (video, pose, progress) => pickVideoReferences(video, progress, pose, { forReview: true }),
  projectMarks,
  onFacePicked: (source, geometry) => {
    const attempt = history.findLast(({ image }) => image === source);
    if (!attempt || generatedImage !== source) return;
    void reviewSwapAttempt(attempt, geometry);
  },
  onDraftChanged: (source, draft) => {
    const attempt = history.findLast(({ image }) => image === source);
    if (!attempt || !draft) return;
    attempt.review.promptDraft = draft;
    attempt.review.visualChecks = draft.checks;
    attempt.review.unmeasurable = draft.unmeasurable;
    if (generatedImage === source) void saveSwapDraft();
  },
  draftRetry: async (review) => {
    if (busy) throw new Error('正在处理另一项任务，请稍后复核。');
    setBusy(true);
    try {
      const attempt = history.findLast(({ image }) => image === review.source);
      const proportion = attempt && await measureSwapProportion(attempt);
      const currentPrompt = attempt?.request.finalPrompt ?? finalPrompt.value;
      await providerConfig;
      const provider = byId('provider').value;
      const key = provider === 'api' ? byId('api-key').value.trim() : '';
      const angle = attempt?.review.targetPose ?? targetPose;
      const available = attempt?.review.references ?? chosenReferences();
      const reference = review.reference ?? (angle
        ? [...available].sort((a, b) => (a.pose ? poseGap(a.pose, angle) : Infinity) - (b.pose ? poseGap(b.pose, angle) : Infinity))[0]
        : available[0]);
      let original = attempt?.request.original;
      let markup = attempt?.request.markup;
      if (!original && originalCanvas && selection) {
        const canvas = document.createElement('canvas');
        canvas.width = originalCanvas.width;
        canvas.height = originalCanvas.height;
        drawSelection(canvas, selection, canvas.width / 550);
        original = originalCanvas.toDataURL('image/png');
        markup = canvas.toDataURL('image/png');
      }
      const neckCrops = await neckReviewCrops(original, review.source,
        attempt?.review.region ?? (selection ? selectedRegion() : undefined)).catch(() => undefined);
      try {
        if (provider === 'api' && !key && !hasEnvironmentKey) throw new Error('请填入 OpenAI API 密钥后重新起草。');
        const input = { draft: true, original, markup, candidate: review.source, neckCrops,
          reference: reference?.data, measurements: review.measurements, expectedMarks: review.expectedMarks, shape: review.shape,
          swapProportion: proportion?.evidence && { ...proportion.evidence, adjustment: proportion.adjustment },
          draftRequested: true,
          prompt: currentPrompt, marks: skinProfile(reference ? [reference] : []),
          changeHair: attempt?.request.changeHair, hairDescription: attempt?.request.hairDescription,
          hairReference: attempt?.request.changeHair ? attempt.request.references[0] : undefined };
        const compact = provider === 'compatible' || provider === 'personal-compatible';
        const result = await send('/api/visual-check', compact ? await compactVisualReview(input) : input, key, provider);
        if (proportion?.adjustment) {
          result.draft = withProportionGuidance(result.draft || currentPrompt, proportion.adjustment);
          result.feedback = '已将原图比例修正加入草稿。检查提示词后点击「确认并重试」。';
        }
        return result;
      } catch (error) {
        if (!proportion?.adjustment || error.message === '登录已失效。') throw error;
        return { draft: withProportionGuidance(currentPrompt, proportion.adjustment),
          checks: review.visualChecks, unmeasurable: review.unmeasurable,
          feedback: `视觉复核未完成。已根据程序测量生成头肩比修正草稿。${error.message}` };
      }
    } finally { setBusy(false); }
  },
  retry: async (note, source) => {
    if (busy) return '正在处理另一项任务，请稍后重试。';
    await generate(note, history.findLast(({ image }) => image === source));
    return byId('status').dataset.error === 'true' ? byId('status').textContent : '';
  },
});

let hasEnvironmentKey = false;
const providerSelect = byId('provider');
const codexConnection = byId('codex-connection');
let providerConfigLoaded = false;

async function loadProviderConfig() {
  try {
    const response = await fetch('/api/config', { signal: timeoutSignal(20000) });
    if (!response.ok) throw new Error('读取连接方式失败。');
    const { configured, codex, codexOwnerLogin, compatible, swapHair } = await response.json();
    hasEnvironmentKey = configured;
    swapHairAvailable = swapHair === 'reference';
    if (configured && !cloud) byId('api-key').placeholder = '已读取本地环境变量';
    if ((compatible || canConfigureCompatible) && !providerSelect.querySelector('option[value="compatible"]')) {
      providerSelect.add(new Option('兼容 API', 'compatible'));
    }
    if (canConfigurePersonalAPI && !providerSelect.querySelector('option[value="personal-compatible"]')) {
      providerSelect.add(new Option('自定义 API（自备密钥）', 'personal-compatible'));
    }
    codexConnection.textContent = {
      ready: cloud && !codexOwnerLogin ? '已连接团队 Codex。' : '已检测到 ChatGPT 登录，使用 Codex 额度。',
      'team-pending': '账户已授权，等待管理员连接团队 Codex 服务账号。',
      missing: cloud ? '服务器 Codex 暂时不可用，请联系管理员。' : '本机找不到 Codex 命令。',
      login: cloud ? (codexOwnerLogin ? '等待所有者完成服务器 Codex 登录。' : '团队 Codex 服务账号尚未连接。') : '请先在本机 Codex 中用 ChatGPT 登录。',
      unavailable: account?.imageCardEnabled ? '服务器 Codex 尚未开通，可在下方兑换卡密。' : '当前账号无法连接服务器 Codex。',
    }[codex] || '无法读取 Codex 登录状态。';
    providerConfigLoaded = true;
  } catch {
    swapHairAvailable = false;
    if (cloud) {
      codexConnection.textContent = '暂时无法确认服务器 Codex 状态。切回此页面时会重新检查。';
    } else {
      report('无法连接本地服务，请通过启动程序打开。', true);
    }
  }
  renderProvider();
}

function renderImageCardBalance(quota) {
  const badge = byId('image-card-balance');
  const text = !quota ? '暂无额度' : quota.remaining === null ? '不限额' : '剩余 ' + quota.remaining + ' 张' + (quota.reserved ? '（另预占 ' + quota.reserved + ' 张）' : '');
  if (badge.textContent !== text) badge.textContent = text;
  badge.hidden = false;
  if (!account?.imageCardEnabled) return;
  const reserve = byId('image-card-reserve');
  reserve.hidden = !quota?.banked;
  reserve.textContent = quota?.banked ? '已保留 ' + quota.banked + ' 张卡密额度，设置出图限额后会自动加入。' : '';
}

if (cloud) renderImageCardBalance(account.imageQuota);

if (account?.imageCardEnabled) {
  const form = byId('image-card-redeem');
  const status = byId('image-card-status');
  byId('image-cards').hidden = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = '正在兑换…';
    try {
      const { added, quota } = await send('/api/account/image-card', { code: form.elements.code.value }, null, '', timeoutSignal(20000));
      form.reset();
      if (!busy) providerSelect.value = 'codex';
      accountRefreshVersion++;
      renderImageCardBalance(quota);
      status.textContent = added ? '兑换成功，已增加 ' + added + ' 张出图额度。' : '这张卡密已兑换到当前账户。';
      providerConfig = providerConfig.then(loadProviderConfig);
      await providerConfig;
    } catch (error) {
      status.textContent = error.message || '兑换状态暂未确认，可用同一张卡密重试。';
    } finally { button.disabled = false; }
  });
}

let providerConfig = loadProviderConfig();
window.addEventListener('focus', () => {
  if (!providerConfigLoaded) providerConfig = providerConfig.then(() => {
    if (!providerConfigLoaded) return loadProviderConfig();
  });
});
providerSelect.addEventListener('change', renderProvider);
compatibleForm.addEventListener('input', (event) => {
  if (event.target === compatibleForm.elements.vision) compatibleVisionTouched = true;
  compatibleTest.disabled = true;
  updateCompatibleVisionHint();
});
compatibleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!(canConfigureCompatible || canConfigurePersonalAPI) || !compatibleFormLoaded || compatibleSettingsBusy) return;
  const button = event.submitter;
  const status = byId('compatible-status');
  const data = Object.fromEntries(new FormData(compatibleForm));
  compatibleSettingsBusy = true;
  button.disabled = true;
  compatibleTest.disabled = true;
  status.textContent = '正在保存…';
  try {
    const settings = await send('/api/compatible-api', { ...data, enabled: data.enabled === 'on' }, '', compatibleSettingsProvider);
    showCompatibleSettings(settings);
    status.textContent = canConfigurePersonalAPI ? '已保存，可用自己的接口分析和出图。' : settings.enabled
      ? '已启用。其他账户刷新工作台后可选择兼容 API。' : '设置已保存，兼容 API 当前未启用。';
  } catch (error) { status.textContent = error.message; }
  finally {
    button.disabled = false;
    compatibleSettingsBusy = false;
  }
});
compatibleTest.addEventListener('click', async () => {
  if (compatibleSettingsBusy || compatibleTest.disabled) return;
  const status = byId('compatible-status');
  const saveButton = compatibleForm.querySelector('button[type="submit"]');
  compatibleSettingsBusy = true;
  compatibleTest.disabled = true;
  saveButton.disabled = true;
  const fields = [...compatibleForm.elements].filter((control) =>
    (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) && !control.disabled);
  for (const control of fields) control.disabled = true;
  status.textContent = '正在用内置样图测试分析…';
  try {
    await send('/api/compatible-api/test-analysis', {}, '', compatibleSettingsProvider);
    status.textContent = '分析测试通过，已识别样图并返回结构化结果。';
  } catch (error) { status.textContent = error.message; }
  finally {
    for (const control of fields) control.disabled = false;
    saveButton.disabled = false;
    compatibleTest.disabled = false;
    compatibleSettingsBusy = false;
  }
});
renderProvider();
if (cloud) byId('default-pick').hidden = true;

for (const id of ['target-pick', 'empty']) byId(id).addEventListener('click', () => {
  if (targetEditingLocked()) return reportTargetImport(targetImportBusyMessage, true);
  byId('target-file').click();
});
byId('ref-pick').addEventListener('click', () => { requestedView = undefined; byId('ref-file').click(); });
byId('video-pick').addEventListener('click', () => byId('video-file').click());
if (removeVideoButton) {
  removeVideoButton.hidden = false;
  removeVideoButton.addEventListener('click', async () => {
    if (busy || !referenceVideo) return;
    setBusy(true);
    updateProfileStatus('正在删除视频…');
    try {
      await archive('update', ({ video, ...profile }) => profile);
      referenceVideo = undefined;
      showVideoChoices([]);
      showMatch('可使用已选参考照片，也可以导入新视频。');
      updateProfileStatus('已删除视频，已选参考照片已保留。');
    } catch {
      updateProfileStatus('无法删除保存的视频，请重试。', true);
    } finally { setBusy(false); }
  });
}
byId('to-profile').addEventListener('click', () => navigate('profile'));
byId('match-video').addEventListener('click', () => void matchVideo());
byId('suggest-target-view').addEventListener('click', async () => {
  if (busy || !selection) return;
  const note = byId('target-view-note');
  setBusy(true);
  note.textContent = '正在判断圈内人脸的朝向…';
  try {
    const { x, y, rx, ry } = selection;
    const left = Math.max(0, Math.floor(x - rx));
    const top = Math.max(0, Math.floor(y - ry));
    const width = Math.min(originalCanvas.width, Math.ceil(x + rx)) - left;
    const height = Math.min(originalCanvas.height, Math.ceil(y + ry)) - top;
    const crop = document.createElement('canvas');
    crop.width = width;
    crop.height = height;
    const ctx = crop.getContext('2d');
    ctx.beginPath();
    ctx.ellipse(x - left, y - top, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(originalCanvas, left, top, width, height, 0, 0, width, height);
    const view = await send('/api/target-view', { image: crop.toDataURL('image/png') }, currentKey());
    if (!view.direction) {
      note.textContent = 'AI 无法明确判断。可手动选朝向，或直接指定一张档案照。';
      return;
    }
    setTargetViewControls(view);
    note.textContent = '已填入 AI 估计，请核对后确认。';
  } catch (error) {
    note.textContent = `AI 判断未完成。可以手动选择朝向。${error.message ? ` ${error.message}` : ''}`;
  } finally { setBusy(false); }
});
byId('confirm-target-view').addEventListener('click', () => {
  if (busy || !selection) return;
  const direction = byId('target-direction').value;
  if (!direction) {
    byId('target-view-note').textContent = '请先选择鼻尖朝向。';
    return;
  }
  targetPose = undefined;
  manualTargetView = { direction, turn: byId('target-turn').value, pitch: byId('target-pitch').value };
  byId('target-face-choices').hidden = true;
  byId('target-view-note').textContent = '已确认朝向，可用于选帧。';
  saveSwapDraft();
  void matchVideo();
});
byId('match-coordinates').addEventListener('click', async () => {
  if (!matchedFrame) return;
  byId('profile-grid').checked = true;
  await selectProfileView('matched');
  paintProfile();
});

function updateProfileStatus(message, error = false) {
  const status = byId('video-status');
  status.dataset.error = String(error);
  status.textContent = message;
}

async function readProfilePhoto({ name, data }, requiredView, preparationError) {
  const manualSide = requiredView === 'left' || requiredView === 'right';
  const detection = preparationError ? Promise.reject(preparationError) : inspectReferencePhoto(data);
  const { face, count, reason, detectorUnavailable } = await detection.catch((error) => {
    const detectorUnavailable = error.code === 'FACE_DETECTOR_UNAVAILABLE';
    if (!manualSide && !(requiredView === 'front' && detectorUnavailable)) throw error;
    return { reason: error.message, detectorUnavailable };
  });
  if (requiredView === 'front' && detectorUnavailable) {
    return { name, data, view: 'front', photoOnly: true, detectorUnavailable: true, marks: [] };
  }
  const view = referenceView(face);
  if (view !== 'front' && ((requiredView === 'front' && (acceptsFrontPhoto(face) || (!face && count === 1))) ||
      (!requiredView && !view && acceptsFrontPhoto(face)))) {
    const pose = face && { yaw: face.yaw, pitch: face.pitch, roll: face.roll };
    return { name, data, view: 'front', photoOnly: true, pose, marks: [] };
  }
  if (manualSide && view !== requiredView) return { name, data, view: requiredView, photoOnly: true, marks: [] };
  if (!face) throw new Error(reason);
  if (!view) {
    const pose = [face.yaw, face.pitch, face.roll].map((angle) => `${Math.abs(angle).toFixed(0)}°`).join('、');
    throw new Error(`检测到单张人脸，转头、俯仰和倾斜分别为 ${pose}。请使用接近平视、脸部完整的照片；侧脸也可点左、右侧脸槽添加。`);
  }
  if (requiredView && view !== requiredView) {
    throw new Error(`检测为${views.find(({ id }) => id === view).label}，请选择对应角度的照片。`);
  }
  return { name, data, view, ...describePhoto(face), marks: [] };
}

function putReference(ref) {
  const index = references.findIndex(({ view }) => view === ref.view);
  if (index === -1) references.push(ref);
  else references.splice(index, 1, ref);
}

function formatAngles(photos) {
  return views.filter(({ id }) => photos.some(({ view }) => id === view)).map(({ label }) => label).join('、');
}

byId('default-pick').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    const response = await fetch('/api/default-reference');
    if (!response.ok) throw new Error('本地默认自拍不可用，请手动添加照片。');
    const name = '默认自拍.png';
    const data = (await normalize(new File([await response.blob()], name, { type: 'image/png' }))).toDataURL('image/png');
    const ref = await readProfilePhoto({ name, data });
    putReference(ref); activeView = ref.view; referencesChanged();
    updateProfileStatus(`已添加默认自拍 · ${formatAngles([ref])}。`);
  } catch (error) { updateProfileStatus(error.message, true); }
  finally { setBusy(false); }
});

byId('video-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || busy) return;
  referenceVideo = file;
  if (preferredReference === matchedFrame?.data) preferredReference = undefined;
  matchedFrame = chosen = undefined;
  finalPrompt.value = '';
  saveSwapDraft();
  showMatch('参考视频已加载。');
  renderSwapReferences();
  renderReferences();
  setBusy(true);
  updateProfileStatus('正在本机读取视频…');
  try {
    const selected = await pickVideoReferences(file, (current, count) => {
      updateProfileStatus(`正在筛选人脸画面 ${current} / ${count}…`);
    });
    for (const ref of selected) {
      const existing = references.find(({ view }) => view === ref.view);
      if (!existing || Number.isFinite(existing.time)) putReference(ref);
    }
    activeView = selected[0].view;
    referencesChanged();
    const missing = views.filter(({ id }) => !selected.some(({ view }) => id === view)).map(({ label }) => label);
    updateProfileStatus(`视频找到${formatAngles(selected)}，已保留手动上传的照片。${missing.length ? `视频缺少合格的${missing.join('、')}，可手动补齐。` : ''}`);
  } catch (error) { updateProfileStatus(error.message, true); }
  finally { setBusy(false); if (selection) void matchVideo(); }
});
byId('target-file').addEventListener('change', (event) => {
  loadTarget(event.target.files[0]);
  event.target.value = '';
});
const importPreview = document.createElement('div');
importPreview.hidden = true;
const importPreviewImage = document.createElement('img');
importPreviewImage.width = 110;
importPreviewImage.alt = '本次导入的参考照';
const retryImport = document.createElement('button');
retryImport.type = 'button';
retryImport.textContent = '重试五官识别';
retryImport.hidden = true;
importPreview.append(importPreviewImage, retryImport);
byId('video-status').after(importPreview);

let pendingImport;
retryImport.addEventListener('click', () => {
  if (!busy && pendingImport) void importReferencePhotos(...pendingImport);
});

byId('ref-file').addEventListener('change', (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  const requiredView = requestedView;
  requestedView = undefined;
  if (files.length && !busy) void importReferencePhotos(files, requiredView);
});

async function importReferencePhotos(files, requiredView) {
  setBusy(true);
  retryImport.hidden = true;
  importPreview.hidden = true;
  pendingImport = undefined;
  updateProfileStatus('正在读取参考照…');
  const accepted = [];
  const errors = [];
  let preparation;
  let progress;
  let preparationError;
  try {
    for (const file of requiredView ? files.slice(0, 1) : files) {
      try {
        const data = (await normalize(file)).toDataURL('image/png');
        importPreviewImage.src = data;
        importPreview.hidden = false;
        if (!preparation) {
          preparation = prepareFaceDetector().then(() => undefined, (error) => error);
          const showStage = () => updateProfileStatus(faceDetectorStage() + '…');
          showStage();
          progress = setInterval(showStage, 250);
        }
        preparationError = await preparation;
        clearInterval(progress);
        if (preparationError) pendingImport = [files, requiredView];
        else updateProfileStatus('正在本机定位五官…');
        const ref = await readProfilePhoto({ name: file.name, data }, requiredView, preparationError);
        if (accepted.some(({ view }) => view === ref.view)) {
          errors.push(`${file.name} 的角度在本批已经添加。`);
          continue;
        }
        accepted.push(ref);
        putReference(ref);
      } catch (error) { errors.push(`${file.name} · ${error.message}`); }
    }
    if (accepted.length) {
      activeView = accepted[0].view;
      referencesChanged();
    }
    const manual = accepted.filter(({ photoOnly, detectorUnavailable }) => photoOnly && !detectorUnavailable);
    const deferred = accepted.some(({ detectorUnavailable }) => detectorUnavailable);
    updateProfileStatus([accepted.length && `已添加${formatAngles(accepted)}。`,
      deferred && '识别组件暂不可用，已保留正脸原照用于出图，五官坐标仍待检测。',
      preparationError && !errors.length && preparationError.message,
      manual.length && `${formatAngles(manual)}已作为出图参考，坐标待复核。`, ...errors].filter(Boolean).join(' '), Boolean(errors.length));
  } finally {
    clearInterval(progress);
    retryImport.hidden = !pendingImport;
    importPreview.hidden = !pendingImport;
    if (!pendingImport) importPreviewImage.removeAttribute('src');
    setBusy(false);
  }
}
stage.addEventListener('dragover', (event) => { event.preventDefault(); stage.classList.add('drag'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
stage.addEventListener('drop', (event) => {
  event.preventDefault();
  stage.classList.remove('drag');
  loadTarget(event.dataTransfer.files[0]);
});
for (const mode of ['original', 'edit']) byId(`${mode}-view`).addEventListener('click', () => {
  show(mode);
});
byId('clear').addEventListener('click', () => {
  if (!selection || (targetEditingLocked() && !targetMatch)) return;
  cancelTargetMatch();
  selection = anchor = undefined;
  resetPrompt('target');
  saveSwapDraft();
  redraw();
  show('edit');
  report('');
  byId('target-selection-status').textContent = '已清除选区，可以重新圈选。';
});
byId('generate').addEventListener('click', () => generate());
function swapHairChanged() {
  syncSwapHairControls();
  redraw();
  syncSwapHairReference();
  finalPrompt.value = '';
  byId('compose-state').textContent = '发型要求已更新，请重新生成换脸提示词。';
  saveSwapDraft();
}
changeHairControl.addEventListener('change', swapHairChanged);
hairDescriptionField.addEventListener('input', swapHairChanged);
for (const kind of ['target', 'reference']) {
  byId(`analyze-${kind}`).addEventListener('click', () => analyze(kind));
  promptFields[kind].addEventListener('input', () => { finalPrompt.value = ''; reportAnalysis(kind, ''); saveSwapDraft(); });
}
finalPrompt.addEventListener('input', saveSwapDraft);
function downloadResult(source, name, fallbackName) {
  if (!source) return;
  const safeName = (name || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 100);
  const link = document.createElement('a');
  link.href = source;
  link.download = `${safeName || fallbackName}.png`;
  document.body.append(link);
  link.click();
  link.remove();
}

byId('swap-download').addEventListener('click', () => {
  const name = originalName?.replace(/\.[^.]+$/, '');
  const candidate = history.findLastIndex(({ image }) => image === generatedImage) + 1;
  downloadResult(generatedImage, name && `${name}-换脸${candidate || ''}`, '换脸成片');
});
byId('save').addEventListener('click', async () => {
  const button = byId('save');
  button.disabled = true;
  try {
    const { filename } = await send('/api/save', { image: generatedImage, source: originalName });
    report(`已保存到换脸结果文件夹 · ${filename}`);
  } catch (error) {
    report(error.message, true);
  } finally {
    button.disabled = !generatedImage;
  }
});

for (const control of document.querySelectorAll('[data-step]')) control.addEventListener('click', () => {
  if (control.dataset.step === 'prompt') renderSwapReferences();
  navigate(control.dataset.step);
});
function saveProfile() {
  return archive('readwrite', { version: 2, photos: references, legacyPhotos, description: promptFields.reference.value,
    video: byId('keep-video').checked ? referenceVideo : undefined });
}

byId('profile-save').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    await saveProfile();
    report(`参考档案已保存到本机浏览器 · ${references.length} / 3 张。`);
  } catch (error) { report(error.message, true); }
  finally { setBusy(false); }
});

byId('compose').addEventListener('click', async () => {
  const note = byId('compose-state');
  if (busy) return;
  if ((changeHairControl.value === 'reference') && !chosenReferences()[0]) {
    note.textContent = '请先勾选一张参考自拍来提供发型。';
    return;
  }
  if (!selection || !(matchedFrame || references.length || supplemental.length)) {
    note.textContent = '请先添加参考照，并在目标图圈出人脸。';
    return;
  }
  setBusy(true);
  try {
    if (!manualTargetView) targetPose ??= await inspectTargetRegion(originalCanvas, selectedRegion()).then(({ face }) => face).catch(() => null);
    renderSwapReferences();
    const { changeHair, hairDescription } = swapHairSettings();
    const targetDescription = promptFields.target.value.trim();
    const referenceDescription = promptFields.reference.value.trim();
    finalPrompt.value = [
      '替换圈选脸部。以本次参考自拍还原五官位置、比例和可见的皮肤特征，保持目标照的头部角度、视线、表情、光线与背景。',
      ['目标图条件', targetDescription, changeHair ? '发型以本次第一张参考自拍为准。' : '保留目标原图的发型、发色和原有发丝遮挡。',
        changeHair && hairDescription && `参考发型描述：${hairDescription}`].filter(Boolean).join('\n'),
      referenceDescription && `参考脸描述\n${referenceDescription}`,
    ].filter(Boolean).join('\n\n').slice(0, 6000);
    saveSwapDraft();
    note.textContent = preferredReference ? '已使用你确认的首选参考。可调整勾选和提示词。'
      : targetPose ? '已按与目标角度的接近程度排列参考照。可调整勾选并编辑提示词。'
      : '请确认本次参考照，也可以从档案照里指定首选。';
  } finally { setBusy(false); }
});
byId('extra-pick').addEventListener('click', () => byId('extra-file').click());
byId('extra-file').addEventListener('change', async (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length || busy) return;
  setBusy(true);
  try {
    for (const file of files.slice(0, 6 - supplemental.length)) {
      try {
        const data = (await normalize(file)).toDataURL('image/png');
        const face = await inspect(data);
        if (!face) throw new Error('补充照需有一张清晰的单人脸。');
        supplemental.push({ name: file.name, data, ...describePhoto(face) });
      } catch (error) { report(error.message, true); }
    }
    renderSwapReferences();
  } finally { setBusy(false); }
});

async function restoreProfile() {
  try {
    const saved = await archive('readonly');
    if (!saved) return;
    if (saved.version === 2) {
      references.push(...saved.photos);
      legacyPhotos.push(...saved.legacyPhotos);
      referenceVideo = saved.video instanceof Blob ? saved.video : undefined;
      if (referenceVideo) showMatch('已恢复档案中的本地视频。圈选目标脸后可自动找帧。');
    } else {
      for (const photo of saved.photos || []) {
        const ref = await readProfilePhoto(photo).catch(() => null);
        if (ref && !references.some(({ view }) => view === ref.view)) references.push(ref);
        else legacyPhotos.push({ name: photo.name, data: photo.data });
      }
    }
    promptFields.reference.value = saved.description || '';
    if (saved.version !== 2) {
      await saveProfile();
      report('已迁移旧档案的照片与参考脸描述。旧标记请在新档案里重新确认。');
    }
    if (!references.some(({ view }) => view === activeView) && references.length) activeView = references[0].view;
  } catch (error) { report(`档案读取失败。${error.message}`, true); }
  finally {
    renderReferences(); renderSwapReferences();
  }
}
let styleCards = [];
let creativePlan;
let matchedStyle = '';
let creativeResult;
let reviewSuggestion = '';
let suggestedReference = '';
let revisionReference = '';
let versions = [];
const styleOutlines = new Map();

function outlineRatios(face) {
  const point = (id) => face.points[id];
  const edge = (a, b) => Math.hypot(point(a).x - point(b).x, point(a).y - point(b).y);
  const jaw = edge(172, 397);
  const requiredPoints = [168, 152, 234, 454, 172, 397, 176, 400];
  const inside = requiredPoints.every((id) => {
    const { x, y } = point(id);
    return x > 1 && y > 1 && x < face.image.width - 1 && y < face.image.height - 1;
  });
  if (face.width < 65 || !inside || jaw < face.width * .35 || Math.abs(face.yaw) > 45) return null;
  return { yaw: face.yaw, pitch: face.pitch,
    ratios: [100 * edge(168, 152) / face.width, 100 * jaw / face.width, 100 * edge(176, 400) / jaw] };
}

async function readOutline(source) {
  const detected = await inspect(source).catch((error) => {
    if (error.name === 'EncodingError') return null;
    throw error;
  });
  return detected ? outlineRatios(await measureView(detected)) : null;
}

async function rankStylesByFace(cards, status) {
  const models = (await Promise.all(references.filter((photo) => !photo.photoOnly).map(async (photo) => {
    const outline = await readOutline(photo.data);
    return outline && { ...outline, view: photo.view };
  }))).filter(Boolean);
  if (!models.length) throw new Error('参考脸档案缺少可比较的自拍，请添加一张光线清楚、脸部完整的正脸或斜侧照。');
  const matches = [];
  for (const [index, card] of cards.entries()) {
    status.textContent = `正在比对脸型 ${index + 1} / ${cards.length} · ${card.title}`;
    if (!styleOutlines.has(card.image)) styleOutlines.set(card.image, await readOutline(card.image));
    const outline = styleOutlines.get(card.image);
    if (!outline) continue;
    const nearest = models.filter((photo) => sameViewDirection(photo, outline))
      .sort((a, b) => viewGap(a, outline) - viewGap(b, outline))[0];
    if (!nearest) continue;
    const [height, jaw, chin] = outline.ratios.map((value, index) => Math.abs(value - nearest.ratios[index]));
    const score = (height + jaw + chin) / 3;
    matches.push({ card, score, view: nearest.view, differences: [height, jaw, chin] });
  }
  return matches.sort((a, b) => a.score - b.score);
}

function outlineSummary(match) {
  const angle = views.find(({ id }) => id === match.view)?.label || '相近角度';
  const [height, jaw, chin] = match.differences.map((value) => value.toFixed(1));
  return `对照${angle}自拍 · 中下脸高宽比差 ${height}、下颌相对宽度差 ${jaw}、下巴相对宽度差 ${chin} 个百分点`;
}

function styleTargetButton(card, label, statusId) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  const status = byId(statusId);
  const showStatus = (message, error = false) => {
    status.textContent = message;
    status.dataset.error = String(error);
  };
  button.addEventListener('click', async () => {
    if (busy) return;
    button.disabled = true;
    showStatus('正在读取风格图…');
    try {
      const response = await fetch(card.image);
      if (!response.ok) throw new Error('无法读取这张风格图。');
      const blob = await response.blob();
      showStatus('');
      await loadTarget(new File([blob], card.title, { type: blob.type }), showStatus);
    } catch (error) {
      showStatus(error.message, true);
    } finally {
      button.disabled = busy;
    }
  });
  return button;
}

function showStyleFaceMatches(matches) {
  const list = byId('style-face-matches');
  list.replaceChildren();
  for (const [index, match] of matches.slice(0, 8).entries()) {
    const { card } = match;
    const item = document.createElement('article');
    const photo = new Image(); photo.src = card.image; photo.alt = card.title;
    const title = document.createElement('strong'); title.textContent = `${index + 1}. ${card.title}`;
    const info = document.createElement('p'); info.textContent = outlineSummary(match);
    const use = styleTargetButton(card, '用作目标图', 'style-face-status');
    item.append(photo, title, info, use); list.append(item);
  }
}

function creativeReferences() {
  const yaw = views.find(({ id }) => id === byId('create-angle').value).yaw;
  const gap = (photo) => Math.abs((photo.pose?.yaw ?? views.find(({ id }) => id === photo.view)?.yaw ?? 0) - yaw);
  return [...references].sort((a, b) => gap(a) - gap(b)).slice(0, 3);
}

function renderCreativeReferences() {
  const photos = creativeReferences();
  renderHairSelfies();
  byId('create-ref-note').textContent = photos.length
    ? `已加载 ${photos.length} 张自拍，AI 会参考它们建议拍摄角度和光线。出图时优先使用最接近方案角度的自拍。`
    : '想让 AI 根据脸型建议拍法，请先在参考脸档案添加自拍。';
  byId('create-refs').replaceChildren(...photos.map((photo) => {
    const tile = document.createElement('div'); tile.className = 'ref';
    const image = new Image(); image.src = photo.data; image.alt = photo.name;
    const caption = document.createElement('span'); caption.textContent = views.find(({ id }) => id === photo.view)?.label || photo.name;
    tile.append(image, caption);
    return tile;
  }));
}

function renderStyleChoices() {
  const select = byId('create-style');
  const previous = select.value;
  select.replaceChildren(new Option('自动匹配', ''), ...styleCards.filter((card) => card.prompt.trim()).map((card) => new Option(card.title, card.id)));
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
  const card = styleCards.find(({ id }) => id === (select.value || matchedStyle));
  byId('create-style-note').textContent = card ? `${card.title} · ${card.tags || '自定义拍法'}` : '有合适的卡片时，拍摄方案会显示匹配结果。';
  const preview = byId('create-style-preview');
  preview.hidden = !card;
  if (card) preview.src = card.image;
  else preview.removeAttribute('src');
}

function styleSave(card) {
  return send('/api/style-library', card);
}

function pendingStyles() {
  return styleCards.filter((card) => !card.prompt.trim());
}

function updateStyleQueue() {
  const count = pendingStyles().length;
  byId('style-analyze-all').disabled = busy || count === 0;
  byId('style-pending').textContent = styleCards.length ? `${count} 张待分析 · ${styleCards.length} 张照片` : '';
}

async function creativeTask(where, message, action, useAI = true, button) {
  if (busy) return;
  const status = byId(`${where}-status`);
  const key = currentKey();
  status.dataset.error = 'false';
  if (useAI && usesOfficialAPI() && !key && !hasEnvironmentKey) {
    status.textContent = '请先填入 OpenAI API 密钥。';
    status.dataset.error = 'true';
    return;
  }
  status.textContent = message;
  status.dataset.error = 'false';
  setBusy(true);
  const originalLabel = button?.textContent;
  if (button) button.textContent = '修改中…';
  try { status.textContent = await action(key); }
  catch (error) { status.textContent = error.message; status.dataset.error = 'true'; }
  finally {
    if (button) button.textContent = originalLabel;
    setBusy(false);
  }
}

async function styleImage(file) {
  const source = await normalize(file);
  const scale = Math.min(1, 768 / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function loadStylePhoto(card) {
  const response = await fetch(card.image);
  if (!response.ok) throw new Error('无法读取保存的风格照片。');
  const file = new File([await response.blob()], '风格照片', { type: response.headers.get('content-type') });
  return styleImage(file);
}

async function analyzeStyleCard(card, key) {
  const result = await send('/api/creative-plan', { kind: 'style', image: await loadStylePhoto(card) }, key);
  if (!result.prompt?.trim()) throw new Error('AI 没有返回拍法，请重试。');
  Object.assign(card, await styleSave({ id: card.id, ...result }));
}

async function compositionReference(source) {
  const face = await inspect(source).catch(() => null);
  if (!face) return { image: source, masked: false };
  const canvas = document.createElement('canvas');
  canvas.width = face.image.width;
  canvas.height = face.image.height;
  canvas.getContext('2d').drawImage(face.image, 0, 0);
  const [left, right, top, bottom] = [234, 454, 10, 152].map((id) => face.points[id]);
  const shape = {
    x: (left.x + right.x) / 2, y: (top.y + bottom.y) / 2,
    rx: Math.max(face.width, right.x - left.x), ry: Math.max(face.width, bottom.y - top.y),
  };
  try { return { image: createFaceMask(canvas, shape, face).masked, masked: true }; }
  catch { return { image: source, masked: false }; }
}

function readOriginalStyleImage(file) {
  accept(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('无法读取照片原文件。'));
    reader.readAsDataURL(file);
  });
}

function renderStyles() {
  const library = byId('style-cards');
  library.replaceChildren();
  renderStyleChoices();
  updateStyleQueue();
  for (const card of styleCards) {
    const holder = document.createElement('article'); holder.className = 'style-card';
    const image = new Image(); image.loading = 'lazy'; image.src = card.image; image.alt = card.title;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ref-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `从风格库移除 ${card.title}`);
    remove.addEventListener('click', () => creativeTask('style', '正在移除风格卡…', async () => {
      await send('/api/style-library/remove', { id: card.id });
      styleCards = styleCards.filter(({ id }) => id !== card.id);
      styleOutlines.delete(card.image);
      if (matchedStyle === card.id) matchedStyle = '';
      byId('style-face-matches').replaceChildren();
      byId('style-face-status').textContent = '';
      renderStyles();
      return `已从风格库移除「${card.title}」。`;
    }, false));
    const title = document.createElement('h3'); title.textContent = card.title;
    const details = document.createElement('details');
    const summary = document.createElement('summary'); summary.textContent = '编辑风格卡';
    details.append(summary);
    for (const [field, name, max] of [['title', '名称', 80], ['tags', '标签', 280], ['prompt', '拍法与保留项', 3000], ['notes', '我喜欢的地方', 600]]) {
      const label = document.createElement('label'); label.textContent = name;
      const input = document.createElement(field === 'title' || field === 'tags' ? 'input' : 'textarea');
      input.value = card[field] || ''; input.maxLength = max;
      input.addEventListener('change', async () => {
        try {
          const value = input.value.trim();
          await styleSave({ id: card.id, [field]: value });
          card[field] = value;
          title.textContent = card.title; renderStyleChoices(); updateStyleQueue();
          byId('style-status').textContent = '已保存风格卡。';
        } catch (error) { byId('style-status').textContent = error.message; }
      });
      label.append(input); details.append(label);
    }
    if (card.usedPrompt) {
      const label = document.createElement('label'); label.textContent = '收藏时使用的完整提示词';
      const input = document.createElement('textarea'); input.readOnly = true; input.value = card.usedPrompt;
      label.append(input); details.append(label);
    }
    const analyze = document.createElement('button'); analyze.type = 'button'; analyze.textContent = '分析风格';
    const use = document.createElement('button'); use.type = 'button'; use.textContent = '用这张卡拍摄';
    analyze.addEventListener('click', () => creativeTask('style', '正在分析风格…', async (key) => {
      await analyzeStyleCard(card, key);
      renderStyles();
      return '已分析并保存。可以展开编辑。';
    }));
    use.addEventListener('click', () => {
      if (!card.prompt.trim()) { byId('style-status').textContent = '请先分析风格，或手动填写拍法。'; return; }
      byId('create-style').value = card.id; renderStyleChoices(); navigate('create'); byId('create-idea').focus();
    });
    const targetButton = styleTargetButton(card, '用作换脸目标图', 'style-status');
    const actions = document.createElement('div'); actions.className = 'action-row'; actions.append(analyze, use, targetButton);
    holder.append(image, remove, title, actions, details); library.append(holder);
  }
}

async function makeCreativePlan(key) {
  const idea = byId('create-idea').value.trim();
  const style = byId('create-style').value;
  if (!idea) throw new Error('先说一句你想拍什么。');
  const phrases = new Set(Array.from(idea, (_, index) => idea.slice(index, index + 2).toLowerCase()).filter((phrase) => phrase.trim().length === 2));
  const score = ({ title, tags, prompt, notes }) => {
    const text = `${title} ${tags} ${prompt} ${notes || ''}`.toLowerCase();
    return [...phrases].filter((phrase) => text.includes(phrase)).length;
  };
  const catalog = styleCards.filter((card) => card.prompt.trim() && (!style || card.id === style));
  const faceStyleQuestion = /脸型|面部轮廓|根据.{0,5}长相|五官.{0,8}适合/.test(idea);
  const rank = faceStyleQuestion && references.length && catalog.length
    ? await rankStylesByFace(catalog, byId('create-status')).catch(() => []) : [];
  const matches = new Map(rank.map((match) => [match.card.id, match]));
  const distance = (card) => matches.get(card.id)?.score ?? 1000;
  const cards = catalog.sort((a, b) => distance(a) - distance(b) || score(b) - score(a)).slice(0, 40)
    .map(({ id, title, tags, prompt, notes, angle }) => {
      const match = matches.get(id);
      return { id, title, tags, prompt: prompt.slice(0, 380), notes: notes?.slice(0, 90), angle,
        outline: match ? outlineSummary(match) : undefined, referenceView: match?.view };
    });
  byId('create-status').textContent = '正在生成拍摄方案…';
  const photos = [...references];
  const mode = byId('create-style-mode').value;
  const request = { kind: 'plan', idea, cards, faceStyleQuestion, styleMode: mode,
    profile: photos.map(({ view, data }) => ({ view, image: data })), referenceDescription: promptFields.reference.value.trim() };
  const chosenCard = styleCards.find(({ id }) => id === style);
  let stylePhoto = chosenCard ? await loadStylePhoto(chosenCard) : undefined;
  let plan = await send('/api/creative-plan', { ...request, stylePhoto }, key);
  const selectedStyle = style || plan.styleId;
  const selectedCard = styleCards.find(({ id }) => id === selectedStyle);
  if (selectedCard && !stylePhoto) {
    byId('create-status').textContent = '正在根据风格原图校准机位、动作和光线…';
    stylePhoto = await loadStylePhoto(selectedCard);
    const selectedDetails = cards.find(({ id }) => id === selectedStyle);
    plan = await send('/api/creative-plan', { ...request, cards: selectedDetails ? [selectedDetails] : [], stylePhoto }, key);
  }
  const features = plan.features || [];
  if (stylePhoto && !features.some(({ key }) => key === 'hair')) {
    features.push({ key: 'hair', name: '保留参考图发型', detail: '按原图保留可见的分缝、刘海、轮廓和发色' });
  }
  creativePlan = { idea, style, photos, stylePhoto, mode, features, summary: plan.summary, prompt: plan.prompt, angle: plan.angle };
  matchedStyle = selectedStyle;
  byId('create-summary').value = plan.summary;
  byId('create-prompt').value = plan.prompt;
  byId('create-angle').value = plan.angle;
  byId('create-brief').hidden = false;
  renderCreativeReferences(); renderStyleChoices(); renderCreativeLocks();
}

function renderCreativeLocks() {
  const features = creativePlan?.features ?? [];
  const mode = byId('create-style-mode').value;
  const list = byId('create-locks');
  list.replaceChildren();
  byId('create-lock-panel').hidden = !features.length;
  for (const { key, name, detail } of features) {
    const label = document.createElement('label');
    const box = document.createElement('input'); box.type = 'checkbox'; box.value = key; box.disabled = busy;
    box.checked = mode === 'recreate' || key === 'light' || key === 'mood';
    label.append(box, `${name} · ${detail}`); list.append(label);
  }
}

async function versionImage(source) {
  if (source.startsWith('data:')) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error('无法读取这个版本的图片。');
  return readOriginalStyleImage(await response.blob());
}

function renderCreativeHistory() {
  const list = byId('create-history');
  list.replaceChildren();
  const counters = new Map();
  const indexed = versions.map((version) => {
    const number = (counters.get(version.series) || 0) + 1;
    counters.set(version.series, number);
    return { version, number };
  });
  for (const { version, number } of indexed.reverse()) {
    const button = document.createElement('button');
    button.type = 'button'; button.disabled = busy;
    button.setAttribute('aria-pressed', String(creativeResult?.id === version.id));
    const preview = new Image(); preview.src = version.image; preview.alt = ''; preview.loading = 'lazy';
    button.append(preview, `V${number} · ${version.title || 'AI 生图'}`);
    button.title = '以此版本继续改';
    button.addEventListener('click', () => {
      if (busy) return;
      creativeResult = version;
      byId('create-revision').value = '';
      byId('create-status').textContent = `已选择 V${number}，可以从这版继续修改。`;
      renderCreativeResult();
    });
    list.append(button);
  }
  byId('create-history-panel').hidden = versions.length === 0;
}

function markReferenceEdit(value) {
  revisionReference = value;
  const note = byId('create-light-note');
  note.hidden = !value;
  note.textContent = value === 'hair' ? '本轮会提交完整风格图参照发型，包括刘海。'
    : value === 'light' ? '本轮会额外提交风格图作为灯光参考。' : '';
}

function renderCreativeResult() {
  byId('create-save-status').textContent = '';
  byId('create-favorite-status').textContent = '';
  byId('create-open-library').hidden = true;
  byId('create-refine-status').textContent = '';
  const { image, editKind, editBase, locks, backgroundFusion } = creativeResult;
  const stylePhoto = editKind ? undefined : creativeResult.stylePhoto;
  const parent = versions.find(({ id }) => creativeResult.parentId === id);
  const before = parent?.image || editBase;
  const compare = Boolean(stylePhoto || before);
  byId('create-image').src = image;
  byId('create-image').hidden = compare;
  byId('create-compare').hidden = !compare;
  byId('create-reference-preview').hidden = !stylePhoto;
  if (stylePhoto) byId('create-compare-reference').src = stylePhoto;
  if (compare) byId('create-compare-result').src = image;
  byId('create-parent-preview').hidden = !before;
  byId('create-compare').classList.toggle('with-parent', Boolean(stylePhoto && before));
  if (before) byId('create-compare-parent').src = before;
  const fusionNote = byId('create-background-fusion');
  fusionNote.textContent = {
    applied: '已按新背景调整人物光影和边缘过渡。',
    fallback: '本次未完成额外的光影融合，已保留基础合成。',
  }[backgroundFusion] || '';
  fusionNote.hidden = !fusionNote.textContent;
  byId('create-edit-prompt-panel').hidden = !editKind;
  byId('create-edit-prompt').textContent = editKind ? creativeResult.prompt : '';
  byId('create-text-refinement').hidden = Boolean(editKind);
  byId('create-favorite').hidden = Boolean(editKind);
  byId('portrait-use-current').disabled = false;
  byId('create-review-panel').hidden = !stylePhoto;
  byId('create-review').hidden = !Object.keys(locks).length;
  byId('create-review-findings').replaceChildren();
  byId('create-review-suggestion').hidden = byId('create-adopt-review').hidden = true;
  reviewSuggestion = '';
  suggestedReference = '';
  markReferenceEdit('');
  byId('create-result').hidden = false;
  renderCreativeHistory();
}

function generateCreative(revise = false) {
  const where = revise ? 'create-refine' : 'create';
  const revisionField = byId('create-revision');
  return creativeTask(where, revise ? '正在准备修改…' : '正在准备出图…', async (key) => {
    const revisionInput = revisionField.value;
    const revision = revisionInput.trim();
    if (revise && (!creativeResult || !revision)) throw new Error('请写下要修改的内容。');
    const idea = byId('create-idea').value.trim();
    const style = byId('create-style').value;
    const mode = byId('create-style-mode').value;
    if (!revise && (creativePlan?.idea !== idea || creativePlan?.style !== style || creativePlan?.mode !== mode ||
        creativePlan.photos.length !== references.length || references.some((photo, index) => photo !== creativePlan.photos[index]))) {
      await makeCreativePlan(key);
    }
    const photos = revise && creativeResult.photos ? creativeResult.photos : creativeReferences();
    if (!photos.length) throw new Error('请先在参考脸档案添加自拍。');
    const stylePhoto = revise ? creativeResult.stylePhoto : creativePlan.stylePhoto;
    const lighting = revise && revisionReference === 'light' && Boolean(stylePhoto);
    const hairstyle = revise && revisionReference === 'hair' && Boolean(stylePhoto);
    const selected = new Set([...byId('create-locks').querySelectorAll('input:checked')].map(({ value }) => value));
    const locks = revise ? creativeResult.locks : Object.fromEntries(creativePlan.features.filter(({ key }) => selected.has(key))
      .map(({ key, detail }) => [key, detail]));
    const guide = (!revise || lighting || hairstyle) && stylePhoto ? await versionImage(stylePhoto) : '';
    // An oval face mask can cover fringe strands that cross the forehead or brows.
    const keepFullHair = hairstyle || (!revise && Boolean(locks.hair));
    const composition = guide ? (keepFullHair ? { image: guide, masked: false } : await compositionReference(guide)) : null;
    const summary = byId('create-summary').value.trim();
    const editedPrompt = byId('create-prompt').value.trim();
    const changed = !revise && (summary !== creativePlan.summary || editedPrompt !== creativePlan.prompt);
    const stylePrompt = revise
      ? `${creativeResult.stylePrompt.slice(0, 2000)}\n本次修改：${revision}`
      : [`用户要求：${idea}`, editedPrompt, `${changed ? '如有冲突，以用户手改的拍摄方案为准。' : '拍摄摘要'}\n${summary}`].join('\n\n');
    const description = revise
      ? `请继续编辑这张成片。用户修改要求：${revision}。原拍摄要求：${creativeResult.prompt.slice(0, 3000)}`
      : [stylePrompt, skinProfile(photos), promptFields.reference.value.trim()].filter(Boolean).join('\n\n');
    const prompt = description.slice(0, 6000);
    const angle = revise ? creativeResult.angle : byId('create-angle').value;
    const status = byId(`${where}-status`);
    const request = { create: true, baseImage: revise ? await versionImage(creativeResult.image) : undefined,
      styleImage: composition?.image, lighting, hairstyle, styleMode: mode, styleLocks: locks, styleFaceMasked: composition?.masked, styleTextEdited: changed,
      references: photos.map(({ data }) => data), prompt: idea.slice(0, 2000) || '按修改要求调整照片', referencePrompt: '使用参考档案',
      finalPrompt: prompt, poseHint: lighting || hairstyle ? '保持底图头部姿态和视线。' : composition && angle === creativePlan.angle ? '人物头部动作以风格参考图及用户明确要求为准。'
        : `面部角度：${views.find(({ id }) => id === angle)?.label || '当前底图'}。编辑时按用户明确要求保留或调整既有角度。`,
      quality: 'medium' };
    const snapshot = { prompt, stylePrompt, angle, revision, locks, parentId: revise ? creativeResult.id : undefined,
      stylePhoto: revise ? undefined : stylePhoto, title: revise ? creativeResult.title : idea.slice(0, 80),
      styleId: revise ? creativeResult.styleId : matchedStyle };
    let saved;
    status.textContent = '正在提交…';
    if (useOutputQueue()) {
      ({ version: saved } = await queueOutput(request, snapshot, key, (message) => { status.textContent = message; }));
    } else {
      status.textContent = '生成中…';
      const { image } = await send('/api/edit', request, key);
      saved = await send('/api/creative-history', { ...snapshot, image }).catch((error) => {
        throw new Error(`图片已生成，但版本写入失败。之前的版本仍可用。${error.message}`);
      });
    }
    showCreativeVersion({ ...saved, photos });
    if (!revise || revisionField.value === revisionInput) revisionField.value = '';
    if (revise) {
      const number = versions.slice(0, versions.findIndex(({ id }) => id === saved.id) + 1).filter(({ series }) => series === saved.series).length;
      return `已生成 V${number}，修改前的成片保留在版本历史。`;
    }
    return composition ? `已参考风格图${keepFullHair ? '的发型' : lighting ? '的光影' : '的拍法'}生成。${composition.masked || keepFullHair ? '' : '参考图未能定位单张脸，已按独立风格素材提交。'}可保存或继续修改。`
      : '成品已生成，可以保存、收藏这次拍法或继续修改。';
  }, true, revise ? byId('create-refine') : undefined);
}

const portraitTools = { background: '换背景', outfit: '换衣服' };
const portraitReferences = {};
let creativeTool = 'create';
let hairAngle = 'front';
let hairReference;
let customHairReference;
let hairCategory = 'featured';
const hairPageSize = 12;
let hairLimit = hairPageSize;
let hairUploadVersion = 0;
let hairUploadPending = false;
let portraitSource;
let portraitPlan;
let portraitPreviewFrame;
let portraitPreviewVersion = 0;
let portraitSourceLoad = 0;
let portraitReferenceLoad = 0;

function updateHairReady() {
  const missing = views.filter(({ id }) => !profileReference(id)).map(({ label }) => label);
  byId('hair-generate').disabled = missing.length > 0 || !hairReference || hairUploadPending;
  byId('hair-ready').textContent = missing.length ? '还缺' + missing.join('、') + '自拍。'
    : hairReference ? '已选：' + hairReference.name + '。生成一张所选角度的成片。' : '请选择发型，或上传参考图。';
}

function renderHairSelfies() {
  byId('hair-selfies').replaceChildren(...views.map(({ id, label }) => {
    const photo = profileReference(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = !photo;
    button.setAttribute('aria-pressed', String(id === hairAngle));
    button.setAttribute('aria-label', photo ? '使用' + label + '自拍作为底图' : '缺少' + label + '自拍');
    const thumb = document.createElement(photo ? 'img' : 'span');
    if (photo) { thumb.src = photo.data; thumb.alt = ''; }
    else { thumb.className = 'hair-empty'; thumb.textContent = '未添加'; }
    const caption = document.createElement('strong');
    caption.textContent = label;
    button.append(thumb, caption);
    button.addEventListener('click', () => {
      hairAngle = id;
      for (const other of byId('hair-selfies').children) other.setAttribute('aria-pressed', String(other === button));
    });
    return button;
  }));
  updateHairReady();
}

function selectHairReference(reference) {
  hairReference = reference;
  for (const button of byId('hair-presets').children) {
    button.setAttribute('aria-pressed', String(button.dataset.hairPreset === reference?.id));
  }
  byId('hair-custom-preview').setAttribute('aria-pressed', String(reference?.id === 'custom'));
  updateHairReady();
}

function renderHairPresets() {
  const terms = byId('hair-search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = hairstylePresets.filter((preset) => {
    if (hairCategory === 'featured' && !preset.featured) return false;
    if (hairCategory !== 'all' && hairCategory !== 'featured' && preset.group !== hairCategory) return false;
    const searchable = [preset.name, preset.aliases, preset.description].join(' ').toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  byId('hair-presets').replaceChildren(...matches.slice(0, hairLimit).map((preset) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.hairPreset = preset.id;
    button.setAttribute('aria-pressed', String(hairReference?.id === preset.id));
    const image = new Image();
    image.loading = 'lazy';
    image.alt = '';
    image.src = preset.image;
    const name = document.createElement('strong');
    name.textContent = preset.name;
    const detail = document.createElement('span');
    detail.className = 'hair-feature';
    detail.textContent = preset.description;
    button.append(image, name, detail);
    button.addEventListener('click', () => selectHairReference(preset));
    return button;
  }));
  for (const button of byId('hair-filters').children) {
    button.setAttribute('aria-pressed', String(button.dataset.hairCategory === hairCategory));
  }
  byId('hair-match-count').textContent = matches.length ? '共 ' + matches.length + ' 款发型。' : '没有匹配的发型，可以换个关键词或上传参考图。';
  byId('hair-more').hidden = matches.length <= hairLimit;
}

for (const { id, label } of [{ id: 'featured', label: '常用' }, { id: 'all', label: '全部' }, ...hairstyleGroups]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.hairCategory = id;
  button.textContent = label;
  button.addEventListener('click', () => {
    hairCategory = id;
    hairLimit = hairPageSize;
    renderHairPresets();
  });
  byId('hair-filters').append(button);
}
byId('hair-search').addEventListener('input', ({ currentTarget }) => {
  if (currentTarget.value.trim() && hairCategory === 'featured') hairCategory = 'all';
  hairLimit = hairPageSize;
  renderHairPresets();
});
byId('hair-more').addEventListener('click', () => {
  hairLimit += hairPageSize;
  renderHairPresets();
});

const customHairInput = byId('hair-custom-file');
const customHairPicker = byId('hair-custom-pick');
const customHairPreview = byId('hair-custom-preview');
const customHairImage = customHairPreview.querySelector('img');
const customHairRemove = byId('hair-custom-remove');
const customHairStatus = byId('hair-custom-status');
customHairPicker.addEventListener('click', () => customHairInput.click());
customHairPreview.addEventListener('click', () => selectHairReference(customHairReference));
customHairInput.addEventListener('change', async () => {
  const file = customHairInput.files[0];
  customHairInput.value = '';
  if (!file || busy) return;
  const version = ++hairUploadVersion;
  hairUploadPending = true;
  updateHairReady();
  customHairStatus.dataset.error = 'false';
  customHairStatus.textContent = '正在读取参考图…';
  try {
    const image = (await normalize(file)).toDataURL('image/png');
    if (version !== hairUploadVersion) return;
    customHairReference = { id: 'custom', name: '自定义参考', image };
    customHairImage.src = image;
    customHairPreview.hidden = customHairRemove.hidden = false;
    customHairPicker.textContent = '替换参考图';
    selectHairReference(customHairReference);
    customHairStatus.textContent = '参考图已上传。';
  } catch (error) {
    if (version !== hairUploadVersion) return;
    customHairStatus.dataset.error = 'true';
    customHairStatus.textContent = error.message;
  } finally {
    if (version === hairUploadVersion) {
      hairUploadPending = false;
      updateHairReady();
    }
  }
});
customHairRemove.addEventListener('click', () => {
  hairUploadVersion++;
  hairUploadPending = false;
  if (hairReference?.id === 'custom') selectHairReference(undefined);
  else updateHairReady();
  customHairReference = undefined;
  customHairImage.removeAttribute('src');
  customHairPreview.hidden = customHairRemove.hidden = true;
  customHairPicker.textContent = '上传参考图';
  customHairStatus.textContent = '';
});

byId('hair-profile').addEventListener('click', () => navigate('profile', true));
byId('hair-profile-back').addEventListener('click', () => navigate('create'));
byId('hair-generate').addEventListener('click', () => void creativeTask('hair', '正在读取发型参考…', async (key) => {
  const base = profileReference(hairAngle);
  const others = views.filter(({ id }) => id !== hairAngle).map(({ id }) => profileReference(id));
  if (!base || others.some((photo) => !photo)) throw new Error('请先补齐三个角度的自拍。');
  if (!hairReference) throw new Error('请先选择发型，或上传参考图。');
  const { id, name, description } = hairReference;
  const custom = id === 'custom';
  let styleImage = hairReference.image;
  if (!custom) {
    const response = await fetch(styleImage);
    if (!response.ok) throw new Error('发型参考图暂时无法加载，请稍后重试。');
    styleImage = (await normalize(await response.blob())).toDataURL('image/png');
  }
  const prompt = custom ? '按照上传的参考照片更换发型，保留底图原有发色。'
    : '将底图发型改成「' + name + '」。' + description + '发型以最后一张参考为准，保留底图原有发色。';
  const request = { create: true, editKind: 'hair', baseImage: base.data, styleImage,
    references: others.map(({ data }) => data), quality: 'medium', prompt,
    referencePrompt: '中间两张自拍作为同一个人的侧面与五官参考', finalPrompt: prompt };
  const snapshot = { editKind: 'hair', title: '换发型 · ' + name, angle: hairAngle,
    prompt, stylePrompt: prompt, editBase: base.data };
  const status = byId('hair-status');
  let saved;
  if (useOutputQueue()) {
    ({ version: saved } = await queueOutput(request, snapshot, key, (message) => { status.textContent = message; }));
  } else {
    status.textContent = '正在生成换发型成片…';
    const output = await send('/api/edit', request, key);
    saved = await send('/api/creative-history', { ...snapshot, ...output });
  }
  showCreativeVersion(saved);
  byId('create-result').scrollIntoView({ block: 'nearest' });
  return '换发型完成，成片已保存到版本历史。';
}, true, byId('hair-generate')));

function clearPortraitPlan() {
  const editor = byId('portrait-description');
  if (portraitPlan) editor.value = portraitPlan.description;
  portraitPlan = undefined;
  byId('portrait-description-label').textContent = '想怎么改';
  editor.maxLength = 1200;
  editor.rows = 3;
  byId('portrait-status').textContent = '';
}

function updatePortraitControls() {
  const editing = creativeTool !== 'create';
  const hair = creativeTool === 'hair';
  const background = creativeTool === 'background';
  const reference = portraitReferences[creativeTool];
  const full = byId('portrait-part').value === 'full';
  byId('create-compose').hidden = byId('create-reference-panel').hidden = editing;
  byId('hair-edit').hidden = !hair;
  byId('portrait-edit').hidden = !editing || hair;
  byId('portrait-reference-preview').hidden = byId('portrait-remove-reference').hidden = !reference;
  if (reference) byId('portrait-reference-preview').src = reference.data;
  else byId('portrait-reference-preview').removeAttribute('src');
  byId('portrait-edit-title').textContent = portraitTools[creativeTool] || '';
  byId('portrait-reference-label').textContent = background ? '实景背景图' : '服装参考图';
  byId('portrait-description').placeholder = background ? '例如：酒店落地窗边，窗外是夜景' : '例如：深蓝单排扣西装，白色衬衫';
  byId('portrait-garment-options').hidden = background;
  byId('portrait-lighting-options').hidden = !background;
  byId('portrait-waist').hidden = byId('portrait-waist-label').hidden = full;
  byId('portrait-position').hidden = !background || !reference || !portraitSource;
}

async function renderPortraitPreview() {
  const version = ++portraitPreviewVersion;
  const source = portraitSource;
  const target = byId('portrait-preview');
  const note = byId('portrait-preview-note');
  if (!source || !Object.hasOwn(portraitTools, creativeTool)) {
    target.hidden = note.hidden = true;
    return;
  }
  const kind = creativeTool;
  const reference = portraitReferences[kind];
  try {
    if (!source.regions) {
      note.hidden = false;
      note.textContent = '正在识别照片里的编辑范围…';
      source.regions = inspectPortraitRegions(source.canvas).catch((error) => {
        source.regions = undefined;
        throw error;
      });
    }
    const regions = await source.regions;
    if (version !== portraitPreviewVersion) return;
    const prepared = preparePortraitEdit(source.canvas, regions, {
      kind, reference: reference?.canvas, garmentPart: byId('portrait-part').value,
      waist: Number(byId('portrait-waist').value) / 100,
      x: Number(byId('portrait-x').value) / 100, y: Number(byId('portrait-y').value) / 100,
      zoom: Number(byId('portrait-zoom').value) / 100,
    });
    // The source canvas may also be needed after switching tools.
    if (prepared.preview === source.canvas) prepared.preview.setAttribute('aria-label', '人物底图');
    else prepared.preview.setAttribute('aria-label', '本次修改预览');
    target.replaceChildren(prepared.preview);
    target.hidden = note.hidden = false;
    note.textContent = kind === 'outfit' ? '绿色是本次换衣区域。'
      : reference ? '构图预览。生成时会整理整张背景，并匹配人物光影。' : '生成新背景后，会按场景调整人物光影。';
    return prepared;
  } catch (error) {
    if (version !== portraitPreviewVersion) return;
    target.hidden = true;
    note.hidden = false;
    note.textContent = error.message || '暂时无法识别编辑范围。';
  }
}

function updatePortraitPreview(resetPlan = true) {
  if (resetPlan) clearPortraitPlan();
  portraitPreviewVersion++;
  cancelAnimationFrame(portraitPreviewFrame);
  portraitPreviewFrame = requestAnimationFrame(() => void renderPortraitPreview());
}

function openCreativeTool(tool) {
  if (busy || creativeTool === tool) return;
  creativeTool = tool;
  clearPortraitPlan();
  byId('portrait-reference').value = '';
  byId('portrait-description').value = '';
  for (const button of document.querySelectorAll('[data-creative-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.creativeTool === tool));
  }
  updatePortraitControls();
  if (tool === 'hair') {
    renderHairSelfies();
    renderHairPresets();
  }
  updatePortraitPreview();
}

function setPortraitSource(canvas, name, parentId) {
  portraitSource = { canvas, parentId };
  byId('portrait-base-name').textContent = name;
  byId('portrait-x').value = byId('portrait-y').value = '0';
  byId('portrait-zoom').value = '100';
  updatePortraitControls();
  updatePortraitPreview();
}

for (const button of document.querySelectorAll('[data-creative-tool]')) {
  button.addEventListener('click', () => openCreativeTool(button.dataset.creativeTool));
}
byId('portrait-base').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file || busy) return;
  const load = ++portraitSourceLoad;
  try {
    const canvas = await normalize(file);
    if (load === portraitSourceLoad && !busy) setPortraitSource(canvas, file.name);
  } catch (error) {
    if (load === portraitSourceLoad) byId('portrait-status').textContent = error.message;
  }
});
byId('portrait-use-current').addEventListener('click', async () => {
  if (!creativeResult || busy) return;
  const version = creativeResult;
  const load = ++portraitSourceLoad;
  try {
    const canvas = await imageCanvas(version.image);
    if (load === portraitSourceLoad && !busy) {
      byId('portrait-base').value = '';
      setPortraitSource(canvas, version.title || '当前成片', version.id);
    }
  } catch (error) {
    if (load === portraitSourceLoad) byId('portrait-status').textContent = '无法读取当前成片，请重新选择图片。';
  }
});
byId('portrait-reference').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file || busy) return;
  const tool = creativeTool;
  const load = ++portraitReferenceLoad;
  try {
    const canvas = await normalize(file);
    if (load !== portraitReferenceLoad || tool !== creativeTool || busy) return;
    portraitReferences[tool] = { canvas, data: canvas.toDataURL('image/png') };
    updatePortraitControls();
    updatePortraitPreview();
  } catch (error) {
    if (load === portraitReferenceLoad && tool === creativeTool) byId('portrait-status').textContent = error.message;
  }
});
byId('portrait-remove-reference').addEventListener('click', () => {
  portraitReferenceLoad++;
  byId('portrait-reference').value = '';
  delete portraitReferences[creativeTool];
  updatePortraitControls();
  updatePortraitPreview();
});
byId('portrait-description').addEventListener('input', () => {
  byId('portrait-status').textContent = '';
});
byId('portrait-part').addEventListener('change', () => {
  updatePortraitControls();
  updatePortraitPreview();
});
for (const id of ['portrait-waist', 'portrait-x', 'portrait-y', 'portrait-zoom']) {
  byId(id).addEventListener('input', () => updatePortraitPreview(false));
}

function runPortraitEdit(generate) {
  return creativeTask('portrait', '正在准备素材…', async (key) => {
    if (!portraitSource) throw new Error('请先上传单人照片，或使用当前成片。');
    const editor = byId('portrait-description');
    const description = portraitPlan?.description ?? editor.value.trim();
    const editReference = portraitReferences[creativeTool]?.data;
    if (!description && !editReference) throw new Error('请上传参考图，或描述想要的效果。');
    cancelAnimationFrame(portraitPreviewFrame);
    const prepared = await renderPortraitPreview();
    if (!prepared) throw new Error(byId('portrait-preview-note').textContent || '请先确认照片的编辑范围。');
    const status = byId('portrait-status');
    const data = { editKind: creativeTool, garmentPart: byId('portrait-part').value, description, editReference,
      baseImage: prepared.base.toDataURL('image/png') };
    if (!portraitPlan || !generate) {
      status.textContent = 'Codex 正在整理本轮提示词…';
      const plan = await send('/api/creative-edit-plan', data, undefined, 'codex');
      portraitPlan = { ...plan, description };
      byId('portrait-description-label').textContent = '本次提示词（可修改）';
      editor.maxLength = 6000;
      editor.rows = 8;
      editor.value = plan.prompt;
    }
    const prompt = editor.value.trim();
    if (portraitPlan.clarification && prompt === portraitPlan.prompt.trim()) {
      throw new Error(`请在提示词中补充说明。 ${portraitPlan.clarification}`);
    }
    if (!generate) return '提示词已填入上方文本框，可以直接修改。';
    if (!prompt) throw new Error('请填写本次提示词。');
    const title = portraitTools[creativeTool];
    const request = { ...data, create: true, editMask: prepared.mask.toDataURL('image/png'), quality: 'medium',
      prompt: description || title, referencePrompt: '以人物底图为依据', finalPrompt: prompt };
    if (prepared.subject) {
      request.baseImage = prepared.subject.toDataURL('image/png');
      request.editLayout = prepared.layout.toDataURL('image/png');
      request.backgroundFusion = byId('portrait-lighting').checked;
      if (prepared.scene) request.editReference = prepared.scene.toDataURL('image/png');
    }
    const snapshot = { editKind: creativeTool, title, prompt, stylePrompt: prompt,
      revision: description, parentId: portraitSource.parentId };
    if (!snapshot.parentId) snapshot.editBase = portraitSource.canvas.toDataURL('image/png');
    let saved;
    if (useOutputQueue()) {
      ({ version: saved } = await queueOutput(request, snapshot, key, (message) => {
        status.textContent = request.backgroundFusion && message === '生成中…' ? '正在换背景并融合人物光影…' : message;
      }));
    } else {
      status.textContent = request.backgroundFusion ? '正在换背景并融合人物光影…' : '正在编辑照片…';
      const output = await send('/api/edit', request, key);
      saved = await send('/api/creative-history', { ...snapshot, ...output });
    }
    showCreativeVersion(saved);
    byId('create-result').scrollIntoView({ block: 'nearest' });
    return saved.backgroundFusion === 'fallback' ? '光影融合未完成，基础合成已保存到版本历史。'
      : `${title}完成，成片已保存到版本历史。`;
  }, generate, generate ? byId('portrait-generate') : byId('portrait-plan'));
}

byId('portrait-plan').addEventListener('click', () => void runPortraitEdit(false));
byId('portrait-generate').addEventListener('click', () => void runPortraitEdit(true));

for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => navigate(button.dataset.mode === 'swap' ? 'target' : button.dataset.mode));
for (const id of ['open-profile', 'create-profile']) byId(id).addEventListener('click', () => navigate('profile', true));
byId('create-angle').addEventListener('change', renderCreativeReferences);
byId('create-style').addEventListener('change', renderStyleChoices);
byId('create-style-mode').addEventListener('change', renderCreativeLocks);
byId('style-face-search').addEventListener('click', () => creativeTask('style-face', '正在读取人脸档案…', async () => {
  if (!references.length) throw new Error('请先在顶部「参考脸档案」添加自拍。');
  if (!styleCards.length) throw new Error('请先在风格库导入照片。');
  const matches = await rankStylesByFace(styleCards, byId('style-face-status'));
  showStyleFaceMatches(matches);
  return matches.length
    ? `找到 ${matches.length} 张可比较的照片，按轮廓接近程度排序。${matches.length > 8 ? '显示前 8 张。' : ''}`
    : '目前没有可用的同角度照片。可以补一张相近角度的自拍，或者导入人物脸部更清楚的风格图。';
}, false));
byId('create-plan').addEventListener('click', () => creativeTask('create', '正在匹配风格并生成方案…', async (key) => {
  await makeCreativePlan(key); return '拍摄方案已生成，可以编辑后出图。';
}));
byId('create-generate').addEventListener('click', () => void generateCreative());
byId('create-refine').addEventListener('click', () => void generateCreative(true));
function reviewCreative(focus = '') {
  const message = { light: '正在对照人物的光影…', hair: '正在对照参考图的发型…' };
  return creativeTask('create', message[focus] || '正在对照风格图复核…', async (key) => {
  const { stylePhoto, image, locks, revision: recentEdit } = creativeResult;
  const output = await send('/api/creative-plan', { kind: focus ? `${focus}-review` : 'review',
    stylePhoto: await versionImage(stylePhoto), result: await versionImage(image), locks, recentEdit }, key);
  const list = byId('create-review-findings');
  list.replaceChildren();
  for (const { name, issue } of output.findings) {
    const item = document.createElement('li'); item.textContent = `${name} · ${issue}`; list.append(item);
  }
  reviewSuggestion = output.revision;
  suggestedReference = focus;
  const revision = byId('create-revision');
  const suggestion = byId('create-review-suggestion');
  if (!revision.value.trim()) {
    revision.value = reviewSuggestion;
    markReferenceEdit(reviewSuggestion ? focus : '');
  }
  const pending = Boolean(reviewSuggestion && revision.value !== reviewSuggestion);
  suggestion.textContent = reviewSuggestion;
  suggestion.hidden = byId('create-adopt-review').hidden = !pending;
  return reviewSuggestion ? '已生成修正建议，编辑后点击「按要求修改」。' : '本轮没有发现明确偏离所选拍法的地方。';
  });
}
byId('create-review').addEventListener('click', () => void reviewCreative());
byId('create-light-review').addEventListener('click', () => void reviewCreative('light'));
byId('create-hair-review').addEventListener('click', () => void reviewCreative('hair'));
byId('create-adopt-review').addEventListener('click', () => {
  byId('create-revision').value = reviewSuggestion;
  markReferenceEdit(suggestedReference);
  byId('create-review-suggestion').hidden = byId('create-adopt-review').hidden = true;
});
byId('create-download').addEventListener('click', () => {
  downloadResult(creativeResult?.image, creativeResult?.title, 'AI 生图成片');
});
async function creativeResultAction(name, pending, action) {
  const button = byId(`create-${name}`);
  if (button.disabled || !creativeResult) return;
  const version = creativeResult;
  const status = byId(`create-${name}-status`);
  const label = button.textContent;
  button.disabled = true;
  button.textContent = status.textContent = pending;
  status.dataset.error = 'false';
  try {
    const message = await action(version);
    if (creativeResult?.id === version.id) status.textContent = message;
  } catch (error) {
    if (creativeResult?.id === version.id) {
      status.textContent = error.message || '操作失败，请重试。';
      status.dataset.error = 'true';
    }
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
}

byId('create-save').addEventListener('click', () => creativeResultAction('save', '保存中…', async (version) => {
  const { filename } = await send('/api/save', { create: true, image: await versionImage(version.image), source: version.title });
  return `已另存到工作台 · ${filename}`;
}));
byId('create-favorite').addEventListener('click', () => creativeResultAction('favorite', '收藏中…', async (version) => {
  const card = await send('/api/creative-history/favorite', { id: version.id });
  if (!styleCards.some(({ id }) => id === card.id)) styleCards.unshift(card);
  renderStyles();
  if (creativeResult?.id === version.id) byId('create-open-library').hidden = false;
  return '已收藏到风格库。';
}));
byId('create-open-library').addEventListener('click', () => { navigate('styles'); byId('style-cards').scrollIntoView({ block: 'nearest' }); });
byId('style-import').addEventListener('click', () => byId('style-file').click());
byId('style-analyze-all').addEventListener('click', () => {
  const queue = pendingStyles();
  if (!queue.length) return;
  void creativeTask('style', '正在准备分析…', async (key) => {
    let completed = 0;
    const failures = [];
    for (const [index, card] of queue.entries()) {
      byId('style-status').textContent = `正在分析 ${index + 1} / ${queue.length} · ${card.title}`;
      try {
        await analyzeStyleCard(card, key);
        completed++;
        updateStyleQueue();
      } catch (error) {
        failures.push(`${card.title}：${error.message}`);
      }
    }
    renderStyles();
    return [`已分析并保存 ${completed} / ${queue.length} 张。`, ...failures].join('\n');
  });
});
byId('style-file').addEventListener('change', (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) return;
  void creativeTask('style', '正在导入风格图…', async () => {
    let imported = 0;
    const errors = [];
    for (const [index, file] of files.entries()) {
      byId('style-status').textContent = `正在保存 ${index + 1} / ${files.length} · ${file.name}`;
      try {
        const card = await styleSave({ id: crypto.randomUUID(), image: await readOriginalStyleImage(file), title: file.name.slice(0, 80) });
        styleCards.unshift(card);
        imported++;
      } catch (error) { errors.push(`${file.name} ${error.message}`); }
    }
    renderStyles();
    return [`已保存 ${imported} / ${files.length} 张风格图。`, ...errors].join(' ');
  }, false);
});
async function restoreCreativeWorkspace() {
  const signal = timeoutSignal(20000);
  try {
    const response = await fetch('/api/creative-history', { signal });
    if (!response.ok) throw new Error('版本目录不可访问。');
    versions = await response.json();
    creativeResult = versions.at(-1);
    if (creativeResult) renderCreativeResult();
  } catch (error) { byId('create-status').textContent = `版本读取失败。${error.message}`; }
  try {
    const response = await fetch('/api/style-library', { signal });
    if (!response.ok) throw new Error('风格库文件夹不可访问。');
    styleCards = await response.json();
    const oldCards = await archive('readonly', undefined, 'style-library') || [];
    const existing = new Set(styleCards.map(({ id }) => id));
    let migrated = 0;
    let failed = 0;
    for (const card of oldCards) {
      if (existing.has(card.id)) continue;
      try {
        if (signal.aborted) { failed++; continue; }
        const saved = await send('/api/style-library', { ...card, importOnly: true }, undefined, byId('provider').value, signal);
        if (saved.removed) continue;
        styleCards.unshift(saved);
        migrated++;
      }
      catch { failed++; }
    }
    if (migrated || failed) byId('style-status').textContent = `已迁移 ${migrated} 张旧风格卡到磁盘。${failed ? `还有 ${failed} 张保留在浏览器，下次打开会重试。` : ''}`;
  }
  catch (error) { byId('style-status').textContent = `风格库读取失败。${error.message}`; }
  renderStyles();
}

async function restoreWorkspace() {
  setBusy(true);
  try {
    await restoreSwapDraft();
    await restoreCreativeWorkspace();
    await restoreProfile();
  } finally {
    restoringWorkspace = false;
    setBusy(false);
  }
  profileRestored = true;
  syncSwapHairReference();
  if (!byId('review-title').closest('[data-pane]').hidden) resumeSwapReview();
}
void restoreWorkspace();
if (cloud) {
  void refreshOutputJobs();
  window.addEventListener('online', refreshOutputJobs);
  window.addEventListener('pageshow', refreshOutputJobs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshOutputJobs(); });
  setInterval(refreshOutputJobs, 3000);
}
show('edit');
