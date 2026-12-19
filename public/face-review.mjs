export function timeoutSignal(milliseconds) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(milliseconds);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('The operation timed out.', 'TimeoutError')), milliseconds);
  return controller.signal;
}

const measures = [
  { label: '内眼角间距', points: [133, 362], excess: '眼距偏宽', short: '眼距偏窄' },
  { label: '鼻翼宽', points: [98, 327], excess: '鼻翼偏宽', short: '鼻翼偏窄' },
  { label: '下颌宽', points: [172, 397], excess: '下颌偏宽', short: '下颌偏窄' },
  { label: '下唇至下巴', points: [17, 152], excess: '下巴偏长', short: '下巴偏短' },
  { label: '鼻底高度', points: [2, 234, 454], axis: 'y', excess: '抬高鼻底', short: '降低鼻底' },
  { label: '嘴部高度', points: [13, 234, 454], axis: 'y', excess: '抬高嘴部', short: '降低嘴部' },
  { label: '鼻尖左右位置', points: [1, 234, 454], axis: 'x', excess: '鼻尖向本人右侧微移', short: '鼻尖向本人左侧微移' },
  { label: '右侧眉眼间距', points: [105, 159], excess: '缩短右侧眉眼间距', short: '增加右侧眉眼间距' },
  { label: '左侧眉眼间距', points: [334, 386], excess: '缩短左侧眉眼间距', short: '增加左侧眉眼间距' },
  { label: '右眼眼裂宽', points: [33, 133], excess: '收窄右眼横向长度', short: '增加右眼横向长度' },
  { label: '左眼眼裂宽', points: [362, 263], excess: '收窄左眼横向长度', short: '增加左眼横向长度' },
  { label: '嘴宽', points: [61, 291], excess: '收窄嘴角跨度', short: '增加嘴角跨度' },
  { label: '中脸／下脸长度比', points: [168, 2, 2, 152], kind: 'ratio', formula: '鼻梁上端至鼻底 ÷ 鼻底至下巴' },
  { label: '下巴宽度', points: [176, 400], formula: '下巴两侧取点的间距 ÷ 脸宽' },
  { label: '下巴横向偏移', points: [152, 234, 454], axis: 'x', formula: '下巴相对两侧脸颊中点的横向偏移 ÷ 脸宽' },
  { label: '右眼眼尾倾角', points: [133, 33], kind: 'angle', side: 'Right', formula: '右眼内角到外角相对脸颊横轴的上扬角' },
  { label: '左眼眼尾倾角', points: [362, 263], kind: 'angle', side: 'Left', formula: '左眼内角到外角相对脸颊横轴的上扬角' },
  { label: '右眉眉峰横向位置', points: [105, 234, 454], axis: 'x', expression: ['browOuterUpRight', 'browDownRight'], formula: '右眉峰相对脸颊中点的横向偏移 ÷ 脸宽' },
  { label: '左眉眉峰横向位置', points: [334, 234, 454], axis: 'x', expression: ['browOuterUpLeft', 'browDownLeft'], formula: '左眉峰相对脸颊中点的横向偏移 ÷ 脸宽' },
  { label: '右眼眼裂高度', points: [159, 145], side: 'Right', expression: ['eyeBlinkRight', 'eyeSquintRight', 'eyeWideRight'], formula: '右眼上下睑间距 ÷ 脸宽' },
  { label: '左眼眼裂高度', points: [386, 374], side: 'Left', expression: ['eyeBlinkLeft', 'eyeSquintLeft', 'eyeWideLeft'], formula: '左眼上下睑间距 ÷ 脸宽' },
  { label: '鼻梁长度', points: [168, 1], oblique: true, formula: '鼻梁上端至鼻尖的画面距离 ÷ 脸宽' },
  { label: '人中长度', points: [2, 0], oblique: true, expression: ['jawOpen', 'mouthPucker', 'mouthSmileLeft', 'mouthSmileRight'], formula: '鼻底至上唇上缘的画面距离 ÷ 脸宽' },
  { label: '上唇／下唇厚度比', points: [0, 13, 14, 17], kind: 'ratio', expression: ['jawOpen', 'mouthPucker', 'mouthSmileLeft', 'mouthSmileRight', 'mouthPressLeft', 'mouthPressRight'], formula: '上唇红唇厚度 ÷ 下唇红唇厚度' },
  { label: '嘴角倾斜', points: [61, 291], kind: 'angle', expression: ['jawOpen', 'mouthSmileLeft', 'mouthSmileRight', 'mouthPucker'], formula: '嘴角连线相对脸颊横轴的倾斜角' },
];

// 侧脸专用测量项
const sideProfileMeasures = [
  // 距离测量
  { label: '鼻梁长度', points: [168, 1], oblique: true, formula: '鼻梁上端至鼻尖的画面距离 ÷ 脸宽', excess: '鼻梁偏长', short: '鼻梁偏短' },
  { label: '鼻底到下巴', points: [2, 152], oblique: true, formula: '鼻底至下巴的竖直距离 ÷ 脸宽', excess: '下巴偏长', short: '下巴偏短' },
  { label: '下唇至下巴', points: [17, 152], excess: '下巴偏长', short: '下巴偏短' },
  { label: '人中长度', points: [2, 0], oblique: true, expression: ['jawOpen', 'mouthPucker', 'mouthSmileLeft', 'mouthSmileRight'], formula: '鼻底至上唇上缘的画面距离 ÷ 脸宽', excess: '人中偏长', short: '人中偏短' },
  
  // 比例测量
  { label: '中脸／下脸长度比', points: [168, 2, 2, 152], kind: 'ratio', formula: '鼻梁上端至鼻底 ÷ 鼻底至下巴' },
  { label: '上唇／下唇厚度比', points: [0, 13, 14, 17], kind: 'ratio', expression: ['jawOpen', 'mouthPucker', 'mouthSmileLeft', 'mouthSmileRight', 'mouthPressLeft', 'mouthPressRight'], formula: '上唇红唇厚度 ÷ 下唇红唇厚度' },
  
  // 阶段一：核心角度测量
  { label: '鼻唇角', points: [2, 1, 0], kind: 'angle', formula: '鼻底 → 鼻尖 → 上唇上缘的夹角（理想 90-105°）', excess: '鼻唇角偏大', short: '鼻唇角偏小' },
  { label: '额鼻角', points: [10, 168, 1], kind: 'angle', formula: '额部 → 鼻根 → 鼻尖的夹角（理想 115-135°）', excess: '额鼻角偏大', short: '额鼻角偏小' },
  { label: '面部凸度角', points: [10, 2, 152], kind: 'angle', formula: '额部 → 鼻底 → 下巴的夹角（理想 165-175°）', excess: '面部偏凸', short: '面部偏凹' },
  
  // 阶段二：补充角度与投影
  { label: '颏唇角', points: [17, 152, 2], kind: 'angle', sideAngle: true, formula: '下唇下缘 → 下巴 → 鼻底的夹角（理想 120-140°）', excess: '颏唇角偏大', short: '颏唇角偏小' },
  { label: '下巴突度', points: [152, 2], kind: 'projection', axis: 'x', formula: '下巴相对鼻底的前后突出度 ÷ 脸宽', excess: '下巴过突', short: '下巴后缩' },
];
const faceWidth = [234, 454];
export const sidePointLabels = [
  [10, '额头轮廓'], [168, '鼻根'], [1, '鼻尖'], [2, '鼻底'], [0, '上唇上缘'],
  [13, '上唇内缘'], [14, '下唇内缘'], [17, '下唇下缘'], [152, '下巴最低点'],
];
const shapeChecks = [
  { item: '下颌轮廓', points: [172, 397, 176, 400, 152], minWidth: 65 },
  { item: '下巴形状', points: [176, 148, 152, 377, 400], minWidth: 65 },
  { item: '鼻头形状', points: [1, 2, 98, 327], minWidth: 100 },
];
let detector;
let detectorStage = '准备人脸识别组件';

export function faceDetectorStage() {
  return detectorStage;
}

async function fetchDetectorAsset(path, label, contentType, signal) {
  const response = await fetch(path, { signal }).catch((cause) => {
    signal.throwIfAborted();
    throw new Error(`${label}下载中断，请检查网络后重试。`, { cause });
  });
  if (!response.ok || !contentType.test(response.headers.get('Content-Type') || '')) {
    void response.body?.cancel().catch(() => {});
    if (!response.ok) throw new Error(`${label}下载失败（HTTP ${response.status}），请稍后重试。`);
    throw new Error(`${label}的文件格式异常，请刷新工作台后重试。`);
  }
  return response;
}

async function checkDetectorAsset(path, label, contentType, signal) {
  const response = await fetchDetectorAsset(path, label, contentType, signal);
  void response.body?.cancel().catch(() => {});
}

async function loadDetector() {
  const controller = new AbortController();
  const { signal } = controller;
  const visionAssets = '/vision/v1';
  const bundlePath = visionAssets + '/vision_bundle.mjs';
  const scriptType = /^(?:text|application)\/javascript\b/i;
  detectorStage = '下载人脸识别组件';
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      const error = new Error(`${detectorStage}超时（120 秒），请检查网络后重试。`);
      reject(error);
      controller.abort(error);
    }, 120_000);
  });
  const initialize = async () => {
    const bundle = import(bundlePath).catch(async (cause) => {
      await checkDetectorAsset(bundlePath, '人脸检测组件', scriptType, signal);
      throw new Error('浏览器无法加载人脸检测组件，请刷新工作台或更新浏览器后重试。', { cause });
    });
    if (typeof WebAssembly !== 'object') {
      await bundle.catch(() => {});
      throw new Error('浏览器无法使用人脸检测所需的 WebAssembly，请更新浏览器或换用 Chrome、Edge。');
    }
    const model = fetchDetectorAsset(visionAssets + '/face_landmarker.task', '人脸模型文件', /^application\/octet-stream\b/i, signal)
      .then((response) => response.arrayBuffer().catch((cause) => {
        signal.throwIfAborted();
        throw new Error('人脸模型文件下载中断，请检查网络后重试。', { cause });
      }));
    const [{ FaceLandmarker, FilesetResolver }, bytes] = await Promise.all([bundle, model]);
    signal.throwIfAborted();
    const vision = await FilesetResolver.forVisionTasks(visionAssets + '/wasm');
    if (!bytes.byteLength) throw new Error('人脸模型文件为空，请刷新工作台后重试。');

    detectorStage = '加载人脸识别运行文件';
    const engine = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetBuffer: new Uint8Array(bytes), delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 5,
      outputFacialTransformationMatrixes: true,
      outputFaceBlendshapes: true,
    }).catch(async (cause) => {
      signal.throwIfAborted();
      if (isWebGLError(cause)) throw webGLError(cause);
      await Promise.all([
        checkDetectorAsset(vision.wasmLoaderPath, '人脸检测运行组件', scriptType, signal),
        checkDetectorAsset(vision.wasmBinaryPath, '人脸检测运行文件', /^application\/wasm\b/i, signal),
      ]);
      throw new Error('浏览器未能启动人脸检测，请刷新工作台或换用 Chrome、Edge 后重试。', { cause });
    });
    if (signal.aborted) {
      try { engine.close(); } catch { /* The timed-out engine is no longer used. */ }
      signal.throwIfAborted();
    }
    detectorStage = '正在本机定位五官';
    return engine;
  };
  try { return await Promise.race([initialize(), deadline]); }
  finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function openImage(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
}

let poseDetector;

async function loadPoseDetector() {
  const signal = timeoutSignal(25000);
  const assets = '/vision/v1';
  const [bundle, response] = await Promise.all([
    import(assets + '/vision_bundle.mjs'),
    fetchDetectorAsset(assets + '/pose_landmarker_lite.task', '肩点检测模型', /^application\/octet-stream\b/i, signal),
  ]);
  const bytes = await response.arrayBuffer();
  const vision = await bundle.FilesetResolver.forVisionTasks(assets + '/wasm');
  return bundle.PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer: new Uint8Array(bytes), delegate: 'CPU' },
    runningMode: 'IMAGE', numPoses: 4,
  });
}

function shoulderSpan(poses, face, image) {
  const nose = face.points[1];
  const matches = poses.filter(([point]) => point &&
    Math.hypot(point.x * image.width - nose.x, point.y * image.height - nose.y) < face.width * .35);
  if (matches.length !== 1) return;
  const [left, right] = matches[0].slice(11, 13);
  const visible = (point) => point && point.visibility >= .7 &&
    point.x > .02 && point.x < .98 && point.y > .02 && point.y < .98;
  if (!visible(left) || !visible(right)) return;
  const span = Math.hypot((left.x - right.x) * image.width, (left.y - right.y) * image.height);
  return span >= face.width ? span : undefined;
}

function outsideChanges(before, after, region, maskImage) {
  const width = 256;
  const height = Math.min(256, Math.max(1, Math.round(width * before.height / before.width)));
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  const context = surface.getContext('2d', { willReadFrequently: true });
  const pixels = (image) => {
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  };
  const a = pixels(before), b = pixels(after), mask = maskImage && pixels(maskImage);
  let compared = 0, changed = 0;
  const counts = [0, 0, 0, 0], changes = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (mask ? mask[i + 3] < 250 : Math.hypot((x / width - region.x) / region.rx, (y / height - region.y) / region.ry) < 1.65) continue;
      if (a[i + 3] < 250 || b[i + 3] < 250) continue;
      const quadrant = (y >= height / 2 ? 2 : 0) + (x >= width / 2 ? 1 : 0);
      compared++;
      counts[quadrant]++;
      if ((Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3 <= 24) continue;
      changed++;
      changes[quadrant]++;
    }
  }
  if (compared < width * height * .15) return '编辑范围外可比较区域不足。';
  const names = ['左上', '右上', '左下', '右下'];
  const notable = names.filter((_, index) => counts[index] >= compared * .1 && changes[index] / counts[index] >= .08);
  return `编辑范围外明显像素变化约 ${(changed / compared * 100).toFixed(1)}%${notable.length ? `，较集中在${notable.join('、')}` : ''}。`;
}

export async function compareSwapGeometry(original, candidate, region, maskSource) {
  if (!original || !region || ![region.x, region.y, region.rx, region.ry].every(Number.isFinite) || region.rx <= 0 || region.ry <= 0) {
    return { text: '缺少目标原图或圈选，无法运行原图对照。' };
  }
  const [before, after, mask] = await Promise.all([openImage(original), openImage(candidate),
    maskSource && openImage(maskSource).catch(() => null)]);
  if (Math.abs(before.width / before.height / (after.width / after.height) - 1) > .02) {
    return { text: '成片与目标原图画幅不同，无法可靠对照。' };
  }
  const outside = outsideChanges(before, after, region, mask);
  const [a, b] = await Promise.all([inspectRegion(before, region), inspectRegion(after, region)]);
  if (!a || !b) return { text: `头肩比无法可靠测量。未能确认圈选人物。 ${outside}` };
  const turn = Math.abs(a.yaw - b.yaw);
  const pitch = Math.abs(a.pitch - b.pitch);
  const tilt = Math.abs(a.roll - b.roll);
  const poseReasons = [];
  if (Math.abs(a.yaw) > 35 || Math.abs(b.yaw) > 35) poseReasons.push('侧转超过 35°');
  if (turn > 8) poseReasons.push(`左右转头差 ${turn.toFixed(1)}°`);
  if (pitch > 8) poseReasons.push(`抬低头差 ${pitch.toFixed(1)}°`);
  if (tilt > 8) poseReasons.push(`歪头差 ${tilt.toFixed(1)}°`);
  const size = (b.width / after.width / (a.width / before.width) - 1) * 100;
  const offset = Math.hypot(a.points[1].x / before.width - b.points[1].x / after.width,
    a.points[1].y / before.height - b.points[1].y / after.height) * 100;
  const head = `面部宽度偏差 ${size.toFixed(1)}%，鼻尖位置移动约画幅 ${offset.toFixed(1)}%。`;
  poseDetector ??= loadPoseDetector().catch((error) => { poseDetector = undefined; throw error; });
  try {
    const engine = await poseDetector;
    const originalShoulders = shoulderSpan(engine.detect(before).landmarks, a, before);
    const resultShoulders = shoulderSpan(engine.detect(after).landmarks, b, after);
    if (!originalShoulders || !resultShoulders) {
      const imageLabel = !originalShoulders && !resultShoulders ? '原图和成片'
        : !originalShoulders ? '原图' : '成片';
      return { text: `${imageLabel}的双肩取点不可靠，无法计算头肩比。 ${head} ${outside}` };
    }
    const originalRatio = a.width / originalShoulders, resultRatio = b.width / resultShoulders;
    const drift = (resultRatio / originalRatio - 1) * 100;
    const shoulderChange = (resultShoulders / after.width / (originalShoulders / before.width) - 1) * 100;
    const measurements = `面部宽度与肩点间距，原图 1:${(1 / originalRatio).toFixed(2)}，成片 1:${(1 / resultRatio).toFixed(2)}。`;
    const reading = `${measurements} 头肩比偏差 ${drift.toFixed(1)}%，肩点间距偏差 ${shoulderChange.toFixed(1)}%。`;
    const evidence = { originalRatio, resultRatio, ratioChange: drift, faceWidthChange: size, shoulderChange, poseReasons };
    const report = (note, adjustment) => ({ text: `${reading} ${note} ${head} ${outside}`, evidence, adjustment });
    if (poseReasons.length) {
      return report(`${poseReasons.join('、')}，比例读数仅供参考。先核对头部姿态。`);
    }
    if (Math.min(a.width, b.width) < 45) return report('画面中的脸较小，读数仅供参考。');
    const tolerance = 5;
    if (Math.abs(shoulderChange) > tolerance) return report('两图肩点间距变化较大，请先核对肩线、坐姿或构图。');
    if (Math.abs(drift) <= tolerance) return report('头肩比接近原图。');
    if (Math.abs(size) <= tolerance || Math.sign(size) !== Math.sign(drift)) {
      return report('面部宽度未印证比例偏差，建议对照原图头部轮廓确认。');
    }
    return drift > 0 ? report('成片面部相对原图偏宽，可按原图校正。', 'reduce')
      : report('成片面部相对原图偏窄，可按原图校正。', 'enlarge');
  } catch {
    return { text: `肩点检测暂不可用。再次点击「深度复核」可重新测量。 ${head} ${outside}`, retryable: true };
  }
}

export async function inspect(source, region) {
  const image = await openImage(source);
  return region ? inspectRegion(image, region) : inspectFrame(image);
}

export async function inspectReferencePhoto(source) {
  const image = await openImage(source).catch((error) => {
    throw new Error('浏览器未能打开照片，请重新导出为 JPG 或 PNG 后再试。', { cause: error });
  });
  const { faces, count, reason } = await detectFaces(image);
  if (count > 1) return { count, reason: `检测到 ${count} 张人脸，请裁成单人照后再导入。` };
  if (!count) return { count, reason: '照片已打开，但未检测到人脸。请检查脸部是否太小、太暗或有遮挡。' };
  return faces.length ? { count, face: faces[0] } : { count, reason: `检测到人脸，但无法测量。${reason}。` };
}

export async function sideProfileFace(source, sidePoints, allowPartial = false) {
  const image = await openImage(source);
  const points = [];
  for (const [id] of sidePointLabels) {
    const point = sidePoints?.[id];
    if (!point || ![point.x, point.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
      if (!allowPartial) return null;
      continue;
    }
    points[id] = { x: point.x * image.width, y: point.y * image.height };
  }
  if (allowPartial) return { image, points };
  const width = distance(points, [168, 152]);
  const dx = points[1].x - points[168].x;
  if (width < 30 || points[152].y <= points[168].y || Math.abs(dx) < width * .025) return null;
  return { image, points, width, sideView: dx < 0 ? 'left' : 'right' };
}

export async function recognizeSidePoints(source, { region, direction, analyze } = {}) {
  const image = await openImage(source);
  const left = region ? Math.max(0, Math.floor((region.x - 1.5 * region.rx) * image.width)) : 0;
  const top = region ? Math.max(0, Math.floor((region.y - 1.5 * region.ry) * image.height)) : 0;
  const right = region ? Math.min(image.width, Math.ceil((region.x + 1.5 * region.rx) * image.width)) : image.width;
  const bottom = region ? Math.min(image.height, Math.ceil((region.y + 1.5 * region.ry) * image.height)) : image.height;
  const width = right - left, height = bottom - top;
  if (width < 30 || height < 30) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1400 / Math.max(width, height));
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  const clean = canvas.toDataURL('image/png');
  ctx.font = '13px sans-serif'; ctx.strokeStyle = '#15f5ff'; ctx.fillStyle = '#15f5ff';
  ctx.shadowColor = '#000'; ctx.shadowBlur = 3;
  for (let i = 1; i < 20; i++) {
    const x = i * canvas.width / 20, y = i * canvas.height / 20;
    ctx.globalAlpha = i % 2 ? .3 : .7;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    if (i % 2 === 0) {
      ctx.globalAlpha = 1;
      ctx.fillText(String(i * 50), x + 2, 15); ctx.fillText(String(i * 50), 3, y - 2);
    }
  }
  const result = await analyze(clean, canvas.toDataURL('image/png'), direction);
  if (direction && result?.direction && result.direction !== direction) {
    throw new Error('检测到的鼻尖朝向和所选档案槽不一致，请核对左右或手动标注。');
  }
  if (!result?.direction) return null;
  const points = Object.fromEntries(Object.entries(result.points).map(([id, point]) => [id, {
    x: (left + width * point.x) / image.width, y: (top + height * point.y) / image.height,
  }]));
  const face = await sideProfileFace(source, points);
  return { points, complete: face?.sideView === result.direction };
}

export function sideCoordinates(face, id) {
  const root = face.points[168], chin = face.points[152], point = face.points[id];
  const ux = (chin.y - root.y) / face.width, uy = -(chin.x - root.x) / face.width;
  const dx = (point.x - root.x) / face.width, dy = (point.y - root.y) / face.width;
  return { x: dx * ux + dy * uy, y: dy * ux - dx * uy };
}

export function drawSideProfile(canvas, face, showPoints = true, active) {
  const scale = Math.min(1, 900 / Math.max(face.image.width, face.image.height));
  const width = Math.round(face.image.width * scale), height = Math.round(face.image.height * scale);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(face.image, 0, 0, canvas.width, canvas.height);
  if (!showPoints) return;
  for (const [index, [id]] of sidePointLabels.entries()) {
    const point = face.points[id];
    if (!point) continue;
    ctx.fillStyle = id === active ? '#ffad69' : '#b9edaf';
    ctx.beginPath(); ctx.arc(point.x * scale, point.y * scale, 4, 0, Math.PI * 2); ctx.fill();
    ctx.font = '14px sans-serif'; ctx.fillText(String(index + 1), point.x * scale + 6, point.y * scale - 5);
  }
}

export async function editSidePoints(source, previous, note, requireConfirmation = false) {
  const image = await openImage(source);
  const dialog = document.getElementById('side-editor');
  if (dialog.open) return;
  const canvas = document.getElementById('side-editor-canvas');
  const progress = document.getElementById('side-editor-status');
  const steps = document.getElementById('side-editor-points');
  const accept = document.getElementById('side-editor-save');
  const confirm = document.getElementById('side-editor-confirm');
  document.getElementById('side-editor-confirm-label').hidden = !requireConfirmation;
  confirm.checked = false;
  const points = { ...previous };
  let index = 0;
  function render() {
    const preview = [];
    for (const [id] of sidePointLabels) {
      if (points[id]) preview[id] = { x: points[id].x * image.width, y: points[id].y * image.height };
    }
    const [active, title] = sidePointLabels[index];
    drawSideProfile(canvas, { image, points: preview }, true, active);
    progress.textContent = `${note} 当前点选「${title}」。可点击任一点名重新定位。`;
    for (const button of steps.children) button.setAttribute('aria-pressed', String(Number(button.dataset.point) === active));
    accept.disabled = !sidePointLabels.every(([id]) => points[id]) || (requireConfirmation && !confirm.checked);
  }
  steps.replaceChildren(...sidePointLabels.map(([id, label], position) => {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.point = id; button.textContent = `${position + 1}. ${label}`;
    button.onclick = () => { index = position; render(); };
    return button;
  }));
  return new Promise((resolve) => {
    let result;
    canvas.onclick = (event) => {
      const bounds = canvas.getBoundingClientRect();
      points[sidePointLabels[index][0]] = { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };
      if (index < sidePointLabels.length - 1) index++;
      render();
    };
    accept.onclick = () => { result = points; dialog.close(); };
    confirm.onchange = render;
    document.getElementById('side-editor-close').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { canvas.onclick = null; resolve(result); }, { once: true });
    render();
    dialog.showModal();
  });
}

export async function inspectRegion(image, { x, y, rx, ry }) {
  const region = { x, y, rx, ry };
  const result = await detectCrop(image, region, 1.4);
  if (result.count !== 1) return null;
  return result.faces.find((face) => withinRegion(face, region)) ?? null;
}

export async function inspectTargetRegion(image, region) {
  const passes = [];
  for (const padding of [1.12, 1.55, 2.4]) {
    const { faces } = await detectCrop(image, region, padding);
    passes.push(faces.filter((face) => withinRegion(face, region, 1.12)));
    if (passes.at(-1).length > 1) return { choices: passes.at(-1) };
  }
  const [face, ...others] = passes.flat();
  if (!face) return { reason: '圈选内未取得可靠的五官关键点。' };
  const nose = face.points[1];
  const sameFace = (other) => Math.hypot(nose.x - other.points[1].x, nose.y - other.points[1].y) < Math.min(face.width, other.width) * .28;
  if (others.some((other) => !sameFace(other))) return { choices: [face, ...others.filter((other) => !sameFace(other))] };
  if (!others.length || others.some((other) => !sameViewDirection(face, other))) {
    return { reason: '头部角度在不同检测范围下未能稳定确认。' };
  }
  return { face };
}

function withinRegion(face, { x, y, rx, ry }, radius = 1) {
  const nose = face.points[1];
  return Math.hypot((nose.x / face.image.width - x) / rx, (nose.y / face.image.height - y) / ry) <= radius;
}

async function detectCrop(image, { x, y, rx, ry }, padding) {
  const left = Math.max(0, Math.floor((x - padding * rx) * image.width));
  const top = Math.max(0, Math.floor((y - padding * ry) * image.height));
  const width = Math.min(image.width, Math.ceil((x + padding * rx) * image.width)) - left;
  const height = Math.min(image.height, Math.ceil((y + padding * ry) * image.height)) - top;
  const crop = document.createElement('canvas');
  const scale = Math.min(1, 900 / Math.max(width, height));
  crop.width = Math.max(1, Math.round(width * scale));
  crop.height = Math.max(1, Math.round(height * scale));
  crop.getContext('2d').drawImage(image, left, top, width, height, 0, 0, crop.width, crop.height);
  const result = await detectFaces(crop);
  result.faces = result.faces.map((face) => {
    const points = face.points.map((p) => ({ x: left + p.x * width / crop.width, y: top + p.y * height / crop.height }));
    return { ...face, image, points, width: distance(points, faceWidth) };
  });
  return result;
}

export async function inspectFrame(image) {
  const result = await detectFaces(image);
  return result.count === 1 ? result.faces[0] ?? null : null;
}

function isWebGLError(error) {
  return /\b(?:GLctx|activeTexture)\b|webgl|context lost/i.test(error?.message || String(error));
}

function webGLError(cause) {
  return new Error('浏览器图形环境（WebGL）不可用或已中断，无法自动识别五官。请刷新后重试，或换电脑浏览器打开。', { cause });
}

async function getFaceDetector() {
  detector ??= loadDetector().catch((cause) => {
    detector = undefined;
    throw Object.assign(new Error(cause.message, { cause }), { code: 'FACE_DETECTOR_UNAVAILABLE' });
  });
  return detector;
}

export async function prepareFaceDetector() {
  await getFaceDetector();
}

async function detectFaces(image) {
  const engine = await getFaceDetector();
  let result;
  try {
    result = engine.detect(image);
  } catch (error) {
    if (isWebGLError(error)) {
      detector = undefined;
      try { engine.close(); } catch { /* A failed WebGL context may also prevent cleanup. */ }
      throw webGLError(error);
    }
    throw new Error('人脸识别组件运行失败，请刷新工作台后重试。', { cause: error });
  }
  const faces = [];
  const issues = new Set();
  for (const [index, landmarks] of result.faceLandmarks.entries()) {
    const face = measurableFace(image, landmarks, result.facialTransformationMatrixes?.[index]?.data, result.faceBlendshapes?.[index]?.categories);
    if (typeof face === 'string') issues.add(face);
    else faces.push(face);
  }
  return { faces, count: result.faceLandmarks.length, reason: [...issues].join('，') || (faces.length ? '' : '没有检测到人脸') };
}

function measurableFace(image, landmarks, matrix, categories = []) {
  const points = landmarks.map(({ x, y }) => ({ x: x * image.width, y: y * image.height }));
  const width = distance(points, faceWidth);
  if (width < 45) return '检出的人脸宽度不足 45 像素';
  if (!matrix) return '检出人脸，但未能计算头部角度';
  // Normalize the rotation columns of MediaPipe's column-major pose matrix.
  const sx = Math.hypot(matrix[0], matrix[1], matrix[2]);
  const sy = Math.hypot(matrix[4], matrix[5], matrix[6]);
  const sz = Math.hypot(matrix[8], matrix[9], matrix[10]);
  if (!sx || !sy || !sz) return '检出人脸，但未能计算头部角度';
  const sine = Math.max(-1, Math.min(1, matrix[9] / sz));
  const regular = Math.abs(sine) < .9999999;
  const degrees = 180 / Math.PI;
  return {
    image, points, width,
    expression: Object.fromEntries(categories.map(({ categoryName, score }) => [categoryName, score])),
    yaw: degrees * (regular ? Math.atan2(matrix[8], matrix[10]) : Math.atan2(-matrix[2], matrix[0])),
    pitch: -degrees * Math.asin(sine),
    roll: regular ? degrees * Math.atan2(matrix[1] / sx, matrix[5] / sy) : 0,
  };
}

async function inspectReviewFace(source, region, retryStatus) {
  const image = await openImage(source).catch(() => { throw new Error('成品图片读取失败，请重新导入。'); });
  const wholeImage = () => detectFaces(image);
  if (!region) {
    const result = await wholeImage();
    if (result.faces.length && result.count > 1) return { choices: result.faces, reason: '成品检出多张人脸' };
    return { face: result.faces[0], reason: result.reason };
  }
  const initial = await detectCrop(image, region, 1.4);
  const inSelection = initial.faces.filter((face) => withinRegion(face, region));
  if (initial.count === 1 && inSelection.length === 1) return { face: inSelection[0] };
  const reason = initial.count > 1 ? '圈选附近检出多张人脸'
    : initial.faces.length ? '检出的人脸偏离原圈选' : `原圈选内${initial.reason}`;
  retryStatus(reason);

  const expanded = await detectCrop(image, region, 2.4);
  if (expanded.faces.length && (initial.count > 1 || expanded.count > 1)) {
    return { choices: expanded.faces.length >= initial.faces.length ? expanded.faces : initial.faces, reason };
  }
  const nearby = expanded.faces.find((face) => withinRegion(face, region, 1.8));
  if (nearby) return { face: nearby, note: `${reason}，扩大范围后已找到人脸。` };

  const full = await wholeImage();
  const cropCandidates = expanded.faces.length >= initial.faces.length ? expanded.faces : initial.faces;
  const candidates = full.faces.length >= cropCandidates.length ? full.faces : cropCandidates;
  if (candidates.length === 1 && full.count === 1 && initial.count <= 1 && expanded.count <= 1 &&
      withinRegion(candidates[0], region, 1.8)) return { face: candidates[0], note: `${reason}，已从整张成品重新定位人脸。` };
  if (candidates.length) return { choices: candidates, reason: `${reason}，扩大范围后找到 ${candidates.length} 张可测量的人脸` };
  return { reason: `${reason}；扩大范围后仍无法定位可测量的人脸（整图：${full.reason}）` };
}

export function isFrontal(face) {
  if (Math.abs(face.yaw) > 12 || Math.abs(face.pitch) > 12 || Math.abs(face.roll) > 10 || Math.hypot(face.yaw, face.pitch) > 14) return false;
  const margin = face.width * .004;
  return [10, 152, 234, 454, 33, 263].every((index) => {
    const { x, y } = face.points[index];
    return x >= margin && x <= face.image.width - margin && y >= margin && y <= face.image.height - margin;
  });
}

function distance(points, [left, right]) {
  return Math.hypot(points[left].x - points[right].x, points[left].y - points[right].y);
}

function unit(metric, difference = false) {
  if (metric.kind === 'angle') return '°';
  if (metric.kind === 'projection') return difference ? ' 个百分点' : '%';
  return difference ? ' 个百分点' : '%';
}

function value(face, metric) {
  const [a, b, c, d] = metric.points;
  if (metric.kind === 'ratio') {
    const denominator = distance(face.points, [c, d]);
    return denominator >= Math.max(1, face.width * .015) ? 100 * distance(face.points, [a, b]) / denominator : NaN;
  }
  if (metric.kind === 'angle') {
    // 侧脸角度：直接用三点计算夹角
    if (metric.sideAngle || metric.points.length === 3) {
      const [p1, p2, p3] = metric.points.map((id) => face.points[id]);
      const v1x = p1.x - p2.x, v1y = p1.y - p2.y;
      const v2x = p3.x - p2.x, v2y = p3.y - p2.y;
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      if (len1 < face.width * .01 || len2 < face.width * .01) return NaN;
      const cosAngle = (v1x * v2x + v1y * v2y) / (len1 * len2);
      return Math.acos(Math.max(-1, Math.min(1, cosAngle))) * 180 / Math.PI;
    }
    // 正脸角度：相对脸颊横轴
    const [start, end, left, right] = [a, b, ...faceWidth].map((id) => face.points[id]);
    const x = end.x - start.x, y = end.y - start.y;
    const ux = right.x - left.x, uy = right.y - left.y;
    if (Math.hypot(x, y) < face.width * .025) return NaN;
    const vertical = y * ux - x * uy;
    return Math.atan2(metric.side ? -vertical : vertical, Math.abs(x * ux + y * uy)) * 180 / Math.PI;
  }
  if (metric.kind === 'projection') {
    if (face.sideView) return 100 * Math.abs(sideCoordinates(face, a).x - sideCoordinates(face, b).x);
    // 下巴突度：测量水平投影距离
    const [p1, p2] = metric.points.map((id) => face.points[id]);
    const horizontalDist = Math.abs(p1.x - p2.x);
    return 100 * horizontalDist / face.width;
  }
  if (!metric.axis) return 100 * distance(face.points, metric.points) / face.width;
  const [tip, left, right] = metric.points.map((id) => face.points[id]);
  const dx = right.x - left.x, dy = right.y - left.y;
  const x = tip.x - (left.x + right.x) / 2, y = tip.y - (left.y + right.y) / 2;
  return 100 * (metric.axis === 'x' ? x * dx + y * dy : y * dx - x * dy) / face.width ** 2;
}

export const viewGap = (a, b) => Math.hypot(a.yaw - b.yaw, a.pitch - b.pitch);
const tiltGap = (a, b) => Math.abs((((a.roll - b.roll) % 360 + 540) % 360) - 180);
export const poseGap = (a, b) => Math.hypot(viewGap(a, b), tiltGap(a, b) * .25);
export const sameViewDirection = (a, b) => Math.abs(a.yaw - b.yaw) <= 12 && Math.abs(a.pitch - b.pitch) <= 12;

function leveledFaceCrop(face, poseSize) {
  const [leftEye, rightEye, chin, brow] = [33, 263, 152, 168].map((id) => face.points[id]);
  const level = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
  const mid = { x: (chin.x + brow.x) * .5, y: (chin.y + brow.y) * .5 };
  const crop = document.createElement('canvas');
  const span = Math.max(face.width * 1.65, distance(face.points, [10, 152]) * 1.5);
  crop.width = crop.height = poseSize || Math.min(600, Math.floor(span));
  const scale = crop.width / span;
  const painter = crop.getContext('2d');
  painter.fillStyle = '#808080';
  painter.fillRect(0, 0, crop.width, crop.height);
  painter.translate(crop.width / 2, crop.height / 2);
  painter.scale(scale, scale);
  painter.rotate(-level);
  painter.drawImage(face.image, -mid.x, -mid.y);
  return crop;
}

export async function measureView(face) {
  // Estimate the viewing direction in a common crop while keeping the original image and points for measurements.
  const normalized = await inspectFrame(leveledFaceCrop(face, 512)).catch(() => null);
  return normalized ? { ...face, yaw: normalized.yaw, pitch: normalized.pitch } : face;
}

function frontalRange(reference, candidate) {
  return Math.abs(reference.yaw - candidate.yaw) <= 18 && Math.abs(reference.pitch - candidate.pitch) <= 12 &&
    [reference, candidate].every((face) => {
      if (Math.abs(face.yaw) > 13 || !inFrame(face, [33, 133, 362, 263])) return false;
      const left = distance(face.points, [33, 133]);
      const right = distance(face.points, [362, 263]);
      return Math.min(left, right) >= .72 * Math.max(left, right);
    });
}

function canCompare(reference, candidate) {
  const yaw = Math.max(Math.abs(reference.yaw), Math.abs(candidate.yaw));
  return frontalRange(reference, candidate) ||
    (yaw <= 65 && sameViewDirection(reference, candidate) && (yaw <= 45 || viewGap(reference, candidate) <= 8));
}

function inFrame(face, indices) {
  return indices.every((index) => {
    const { x, y } = face.points[index];
    const margin = face.width * .004;
    return x > margin && y > margin && x < face.image.width - margin && y < face.image.height - margin;
  });
}

function measurementIssue(reference, candidate, metric, allowNearby = false) {
  const faces = [reference, candidate];
  const sensitive = angleSensitive(metric);
  const yawGap = Math.abs(reference.yaw - candidate.yaw), pitchGap = Math.abs(reference.pitch - candidate.pitch);
  if (!allowNearby && sensitive && (yawGap > 4 || pitchGap > 5)) return '该位置或轮廓对角度敏感，需要更接近的参考帧';
  if (!faces.every((face) => inFrame(face, [...metric.points, ...faceWidth]))) return '测量端点靠近或超出画面边缘';
  if (metric.expression?.some((key) => !faces.every((face) => Number.isFinite(face.expression[key])))) return '表情信号不足';
  if (metric.expression?.some((key) => Math.abs(reference.expression[key] - candidate.expression[key]) > .22 ||
      (key.startsWith('eyeBlink') && faces.some((face) => face.expression[key] > .3)))) return '表情或睁眼程度差异较大';
  const yaw = Math.max(...faces.map((face) => Math.abs(face.yaw)));
  if (metric.side && yaw > 30) {
    const eye = metric.side === 'Right' ? [33, 133] : [362, 263];
    const other = metric.side === 'Right' ? [362, 263] : [33, 133];
    if (faces.some((face) => distance(face.points, eye) < .68 * distance(face.points, other))) return '远侧眼投影缩短，端点待确认';
    return '';
  }
  if (yaw <= 45 || metric.oblique) return '';
  if (metric.label === '嘴宽' && faces.every((face) => {
    const left = distance(face.points, [61, 13]), right = distance(face.points, [13, 291]);
    return Math.min(left, right) > .3 * Math.max(left, right);
  })) return '';
  return ['下唇至下巴', '鼻底高度', '嘴部高度'].includes(metric.label) ? '' : '侧脸透视影响该组取点';
}

function angleSensitive(metric) {
  return Boolean(metric.axis === 'x' || metric.kind === 'angle' || metric.side ||
    /下颌|下巴宽度|眼裂宽|眉眼间距|内眼角间距/.test(metric.label));
}

function draw(canvas, face, active, marks = []) {
  const scale = Math.min(1, 720 / Math.max(face.image.width, face.image.height));
  canvas.width = Math.round(face.image.width * scale);
  canvas.height = Math.round(face.image.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(face.image, 0, 0, canvas.width, canvas.height);
  const baseline = (face.sideView ? [168, 152] : faceWidth).map((id) => face.points[id]);
  const lines = [baseline];
  if (active) {
    const [start, end, edge] = active.points.map((id) => face.points[id]);
    if (active.kind === 'projection') {
      if (face.sideView) {
        const [root, chin] = baseline;
        const x = (chin.y - root.y) / face.width, y = -(chin.x - root.x) / face.width;
        const amount = (end.x - start.x) * x + (end.y - start.y) * y;
        lines.push([start, { x: start.x + x * amount, y: start.y + y * amount }]);
      } else lines.push([start, { x: end.x, y: start.y }]);
    } else if (active.axis) {
      const middle = { x: (end.x + edge.x) / 2, y: (end.y + edge.y) / 2 };
      const ux = (edge.x - end.x) / face.width, uy = (edge.y - end.y) / face.width;
      const x = active.axis === 'x' ? ux : -uy, y = active.axis === 'x' ? uy : ux;
      const amount = (start.x - middle.x) * x + (start.y - middle.y) * y;
      lines.push([middle, { x: middle.x + x * amount, y: middle.y + y * amount }]);
    } else {
      lines.push([start, end]);
      if (active.kind === 'ratio') lines.push([edge, face.points[active.points[3]]]);
      if (active.kind === 'angle' && edge) lines.push([end, edge]);
    }
  }
  for (const [index, endpoints] of lines.entries()) {
    const dots = endpoints.map(({ x, y }) => ({ x: x * scale, y: y * scale }));
    ctx.strokeStyle = ctx.fillStyle = index ? '#ffad69' : '#b9edaf';
    ctx.lineWidth = Math.max(2, canvas.width / 225);
    ctx.beginPath();
    ctx.moveTo(dots[0].x, dots[0].y);
    ctx.lineTo(dots[1].x, dots[1].y);
    ctx.stroke();
    for (const dot of dots) {
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, ctx.lineWidth * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#ffad69';
  ctx.lineWidth = Math.max(2, canvas.width / 250);
  for (const { x, y } of marks) {
    ctx.beginPath();
    ctx.arc(x * scale, y * scale, ctx.lineWidth * 3, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function mountReview({ normalize, getReferences, getVideo, findReviewFrames, retry, draftRetry, analyzeSide, onFacePicked, onDraftChanged, storageScope, projectMarks = () => [] }) {
  const get = (id) => document.getElementById(`review-${id}`);
  const file = get('file');
  const content = get('content');
  const rows = get('rows');
  const correction = get('correction');
  const button = get('retry');
  const draftButton = get('draft');
  const drafts = new Map();
  const pickedFaces = new Map();
  const facePicker = get('face-picker');
  const annotatedCandidates = new Map();
  const attemptedSideDetection = new Set();
  const videoReviews = new WeakMap();
  let drafting = false;
  let measuring = false;
  let evidence = {};
  let current;
  let revision = 0;
  let ratings = [];
  let tolerances = {};
  const toleranceKey = storageScope ? `face-studio-tolerances:${storageScope}` : 'face-studio-tolerances';
  try { tolerances = JSON.parse(localStorage.getItem(toleranceKey) || '{}') ?? {}; } catch { /* Storage can be unavailable. */ }
  const toleranceVersion = () => JSON.stringify(Object.entries(tolerances).sort());
  const limits = new Map();
  const tolerance = (metric) => {
    const limit = limits.get(metric.label);
    return limit.value !== '' && limit.validity.valid ? Number(limit.value) : null;
  };
  const issue = (item) => {
    if (item.issue) return item.issue;
    const hiddenPoints = drafts.get(current?.source)?.unmeasurable ?? current?.unmeasurable;
    if (hiddenPoints?.includes(item.metric.label)) return '视觉复核无法确认测量端点';
    const limit = tolerance(item.metric);
    if (limit === null) return '';
    if (item.spread > limit + 1e-9) return '参考读数不稳定';
    if (item.angleSpread > limit + 1e-9) return '对角度敏感，附近角度的参考读数波动超过容差';
    return '';
  };
  const verdict = (item) => {
    if (issue(item)) return '待复核';
    const limit = tolerance(item.metric);
    if (limit === null) return '待设置';
    return Math.abs(item.delta) > limit + 1e-9 ? '超差' : '在容差内';
  };
  let selectedMeasurement;
  const updateRatings = () => {
    for (const item of ratings) {
      const state = verdict(item);
      const reason = issue(item);
      item.cell.textContent = state === '超差' ? '不合格（超差）' : state;
      item.cell.dataset.verdict = state;
      item.deviationCell.textContent = Number.isFinite(item.delta) ? item.diff : '—';
      if (reason) {
        const note = document.createElement('small');
        note.className = 'review-cell-note';
        note.textContent = reason;
        item.cell.append(note);
        if (Number.isFinite(item.delta)) {
          const preview = document.createElement('small');
          preview.className = 'review-cell-note';
          preview.textContent = '仅供参考';
          item.deviationCell.append(preview);
        }
      }
    }
    if (selectedMeasurement) showMeasurement(selectedMeasurement);
  };
  for (const metric of [...measures, ...sideProfileMeasures]) {
    if (limits.has(metric.label)) continue;
    const label = document.createElement('label'); label.textContent = metric.label;
    const input = document.createElement('input');
    const isAngle = metric.kind === 'angle';
    Object.assign(input, { type: 'number', min: '0', max: '100', step: '0.1', placeholder: isAngle ? '度' : '百分点', value: tolerances[metric.label] ?? (isAngle ? '' : '3') });
    limits.set(metric.label, input);
    input.addEventListener('input', () => {
      tolerances[metric.label] = input.validity.valid ? input.value : '';
      try { localStorage.setItem(toleranceKey, JSON.stringify(tolerances)); } catch { /* Settings remain usable this session. */ }
      updateRatings();
      renderDraft();
    });
    label.append(input);
    get('tolerances').append(label);
  }

  function status(message, error = false) {
    get('status').textContent = message;
    get('status').dataset.error = error;
  }

  function showMeasurement(item) {
    const { metric, samples, spread, angleSpread } = item;
    let formula = metric.formula || (metric.axis ? '相对脸颊中点的坐标 ÷ 脸宽' : '标记的两点间距 ÷ 脸宽');
    if (item.manualSide) formula = formula.replace('脸宽', '鼻根至下巴距离').replace('竖直距离', '两点距离').replace(/（理想 .*?）/g, '');
    const frames = samples.map(({ face }) => face.entry.name).join('、');
    const spreadText = samples.length > 1
      ? `${samples.length} 帧中位数作为参考，读数范围相差 ${spread.toFixed(1)}${unit(metric, true)}。`
      : samples.length ? '参考来自单张图。' : '当前参考读数仅供预览。';
    const angleText = angleSpread > spread + .05 ? `附近角度读数范围相差 ${angleSpread.toFixed(1)}${unit(metric, true)}。` : '';
    get('measure-detail').textContent = `${metric.label} · ${formula}。${spreadText}${angleText}${frames ? `参考：${frames}。` : ''}${issue(item) ? `待复核：${issue(item)}。` : ''}`;
  }

  function renderDraft() {
    const draft = drafts.get(current?.source);
    const shapeList = get('shape-findings');
    shapeList.replaceChildren();
    for (const check of evidence.shape?.checks || []) {
      const finding = draft?.shapeFindings?.find(({ item }) => item === check.item);
      const line = document.createElement('li');
      const text = check.reason ? `待复核 · ${check.reason}` : finding ? `${finding.state} · ${finding.reason}` : '等 Codex 看图复核';
      line.textContent = `${check.item} · ${text}`;
      shapeList.append(line);
    }
    const checks = get('checks');
    checks.replaceChildren();
    for (const { group, item, decision, reason } of draft?.checks ?? current?.visualChecks ?? []) {
      const line = document.createElement('li');
      line.textContent = `${group} · ${item} · ${decision === '保留' ? '通过' : decision} · ${reason}`;
      checks.append(line);
    }
    const suggestion = get('suggestion');
    suggestion.textContent = draft?.suggestion || '';
    suggestion.hidden = get('use-suggestion').hidden = !draft?.suggestion;
    get('draft-status').textContent = draft && draft.version !== toleranceVersion()
      ? '容差已更新。可以重新起草，已编辑的文字会保留。' : draft?.feedback || '';
  }

  correction.addEventListener('input', () => {
    if (current) drafts.set(current.source, { ...drafts.get(current.source), text: correction.value, edited: true, version: drafts.get(current.source)?.version ?? toleranceVersion() });
  });
  correction.addEventListener('change', () => {
    if (current) onDraftChanged?.(current.source, drafts.get(current.source));
  });

  get('use-suggestion').addEventListener('click', () => {
    const draft = drafts.get(current?.source);
    if (!draft?.suggestion) return;
    draft.text = correction.value = draft.suggestion;
    draft.suggestion = '';
    draft.edited = false;
    renderDraft();
    onDraftChanged?.(current.source, draft);
  });

  async function createDraft() {
    if (!current || drafting || measuring || !facePicker.hidden) return;
    const source = current.source;
    const reviewVersion = revision;
    const version = toleranceVersion();
    drafting = draftButton.disabled = button.disabled = true;
    get('draft-status').textContent = '正在复核本轮成片并生成优化建议…';
    try {
      const measurements = { ...evidence.pose, labels: ratings.map(({ metric }) => metric.label), items: ratings.filter((item) => verdict(item) === '超差').map((item) => {
        const round = (n) => Number(n.toFixed(2));
        return { item: item.metric.label, reference: round(item.standard), candidate: round(item.actual),
          delta: round(item.delta), tolerance: tolerance(item.metric), verdict: '超差', unit: unit(item.metric, true).trim(),
          frames: item.samples.length, spread: round(item.spread) };
      }) };
      const shape = evidence.shape;
      const result = await draftRetry({ ...current, reference: evidence.reference, measurements, expectedMarks: evidence.expectedMarks,
        shape: shape && { eligible: shape.checks.filter(({ reason }) => !reason).map(({ item }) => item),
          reference: shape.reference, candidate: shape.candidate } });
      if (revision !== reviewVersion) return;
      const prior = drafts.get(source);
      const preserve = prior?.edited;
      drafts.set(source, { version, checks: result.checks, unmeasurable: result.unmeasurable, shapeFindings: result.shapeFindings, edited: preserve, text: preserve ? prior.text : result.draft,
        suggestion: preserve ? result.draft : '', feedback: result.feedback || (result.draft ? '检查并编辑草稿，确认后重试。' : '复核完成，暂无明确的修正建议。') });
      correction.value = drafts.get(source).text;
      updateRatings();
      renderDraft();
      onDraftChanged?.(source, drafts.get(source));
    } catch (error) {
      if (revision === reviewVersion) get('draft-status').textContent =
        `AI 视觉复核未完成，仍可查看本地检查结果。${error.message || '请稍后重试。'}`;
    } finally {
      drafting = false;
      draftButton.disabled = measuring || !facePicker.hidden;
      button.disabled = false;
    }
  }
  draftButton.addEventListener('click', () => void createDraft());

  function renderMeasurements({ candidate, ref, referenceSet, paint, activeMetrics, comparable, poseDrift, readIssue, nearbyIssue }) {
    rows.replaceChildren();
    for (const metric of activeMetrics) {
      const row = rows.insertRow();
      const select = document.createElement('button');
      select.type = 'button';
      select.textContent = metric.label;
      select.setAttribute('aria-pressed', 'false');
      row.insertCell().append(select);
      const samples = referenceSet.filter((face) => !readIssue(face, metric))
        .map((face) => ({ face, value: value(face, metric) })).filter((sample) => Number.isFinite(sample.value))
        .sort((a, b) => a.value - b.value);
      const middle = Math.floor(samples.length / 2);
      const standard = samples.length ? (samples[middle].value + samples[Math.floor((samples.length - 1) / 2)].value) / 2 : value(ref, metric);
      const spread = samples.length ? samples.at(-1).value - samples[0].value : 0;
      const nearby = nearbyIssue && angleSensitive(metric) ? referenceSet.filter((face) => !nearbyIssue(face, metric))
        .map((face) => value(face, metric)).filter(Number.isFinite) : [];
      const angleSpread = nearby.length >= 3 ? Math.max(...nearby) - Math.min(...nearby) : 0;
      const actual = value(candidate, metric);
      const delta = actual - standard;
      const diff = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}${unit(metric, true)}`;
      const format = (reading) => Number.isFinite(reading) ? `${reading.toFixed(1)}${unit(metric)}` : '—';
      row.insertCell().textContent = format(standard);
      row.insertCell().textContent = format(actual);
      const reason = poseDrift ? '成品姿态偏离目标原图' : !comparable ? '参考与成品角度不适合量化对比' : !Number.isFinite(delta) ? '端点之间距离过小' :
        !samples.length ? readIssue(ref, metric) || '缺少有效参考读数' :
        !ref.sideView && ref.entry.matched && samples.length < 3 ? `仅有 ${samples.length}/3 张合格参考帧` : '';
      const line = `${metric.label}：${(delta > 0 ? metric.excess : metric.short) || '向参考比例微调'}（${diff}）。`;
      const item = { metric, manualSide: Boolean(ref.sideView), standard, actual, delta, samples, spread, angleSpread, issue: reason, diff, deviationCell: row.insertCell(), cell: row.insertCell(), line };
      ratings.push(item);
      select.addEventListener('click', () => {
        for (const item of rows.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === select));
        selectedMeasurement = item;
        showMeasurement(item);
        paint(metric, samples[middle]?.face || ref);
      });
    }
    updateRatings();
    paint();
    content.hidden = false;
  }

  function showFaceChoices(source, choices) {
    const input = current;
    const image = new Image();
    image.alt = '待验收成品';
    image.src = source;
    facePicker.append(image);
    choices.forEach((face, index) => {
      const select = document.createElement('button');
      select.type = 'button';
      select.textContent = String(index + 1);
      select.setAttribute('aria-label', `验收第 ${index + 1} 张脸`);
      const center = face.points[1];
      select.style.left = `${100 * center.x / face.image.width}%`;
      select.style.top = `${100 * center.y / face.image.height}%`;
      select.addEventListener('click', async () => {
        if (current !== input) return;
        pickedFaces.set(source, face);
        const result = await review(source, input);
        if (current?.source === source) onFacePicked?.(source, result);
      });
      facePicker.append(select);
    });
    facePicker.hidden = false;
  }

  async function review(source, { region, references, targetPose, video = getVideo?.(), visualChecks, unmeasurable, promptDraft } = {}) {
    if (promptDraft && !drafts.has(source)) drafts.set(source, { ...promptDraft });
    current = { source, region, references, targetPose, video, visualChecks, unmeasurable };
    const version = ++revision;
    measuring = draftButton.disabled = true;
    content.hidden = true;
    ratings = [];
    selectedMeasurement = undefined;
    get('measure-detail').textContent = '';
    evidence = {};
    facePicker.hidden = true;
    facePicker.replaceChildren();
    get('shape-previews').hidden = true;
    get('draft-panel').hidden = false;
    correction.value = drafts.get(source)?.text || '';
    renderDraft();
    status('正在本机提取人脸关键点…');
    const sources = references ?? getReferences();
    const sideSources = sources.filter(({ sidePoints }) => sidePoints);
    const sideButton = get('side-points');
    sideButton.hidden = true;
    sideButton.textContent = '标注成品侧脸坐标';
    let detectionNote = '';
    try {
      let annotation = annotatedCandidates.get(source);
      const picked = pickedFaces.get(source);
      const detection = annotation?.confirmed ? {} : picked ? { face: picked, note: '已按你点选的人脸验收。' }
        : await inspectReviewFace(source, region, (reason) => {
          if (version === revision) status(`${reason}，正在扩大范围重试…`);
        });
      if (version !== revision) return;
      if (detection.choices) {
        const count = detection.choices.length;
        status(`${detection.reason}。请在成品上${count > 1 ? '点选要验收的人脸' : '确认找到的人脸'}。`);
        get('draft-panel').hidden = true;
        showFaceChoices(source, detection.choices);
        return { needsFaceChoice: true, failures: [], complete: false };
      }
      const detected = detection.face;
      detectionNote = detection.note || '';
      sideButton.hidden = !sideSources.length || Boolean(picked) || Boolean(detected && Math.abs(detected.yaw) < 60);
      if (!picked && !annotation && sideSources.length && analyzeSide && (!detected || Math.abs(detected.yaw) >= 60) && !attemptedSideDetection.has(source)) {
        attemptedSideDetection.add(source);
        status(`${detection.reason ? `${detection.reason}。 ` : ''}正在自动识别成品上的侧脸轮廓…`);
        const result = await recognizeSidePoints(source, { region, analyze: analyzeSide }).catch(() => null);
        if (version !== revision) return;
        if (result && Object.keys(result.points).length) {
          annotation = { ...result, confirmed: false };
          annotatedCandidates.set(source, annotation);
        }
      }
      if (annotation?.complete && sideSources.length) {
        sideButton.textContent = '确认或校正成品坐标';
        const candidate = await sideProfileFace(source, annotation.points);
        const entry = sideSources.find((photo) => photo.view === candidate?.sideView);
        if (!candidate || !entry) throw new Error('请核对鼻根、鼻尖和下巴，并选择与参考照同方向的正侧脸。');
        const reference = await sideProfileFace(entry.data, entry.sidePoints);
        if (version !== revision) return;
        if (!reference || reference.sideView !== candidate.sideView) throw new Error('参考照标注方向不一致，请回参考档案核对鼻根和鼻尖。');
        const ref = { ...reference, entry, name: entry.name };
        const verified = annotation.confirmed && entry.sidePointsSource !== 'auto';
        evidence = { reference: entry, pose: { comparable: verified, manualSide: true, direction: candidate.sideView } };
        const paint = (metric) => {
          get('reference-name').textContent = `侧脸坐标 · ${ref.name}`;
          if (metric) {
            draw(get('reference'), ref, metric);
            draw(get('candidate'), candidate, metric);
          } else {
            drawSideProfile(get('reference'), ref);
            drawSideProfile(get('candidate'), candidate);
          }
        };
        renderMeasurements({ candidate, ref, referenceSet: [ref], paint, activeMetrics: sideProfileMeasures,
          comparable: true, poseDrift: false, readIssue: () => verified ? '' : '自动坐标待确认' });
        status((detection.reason ? `${detection.reason}。 ` : detectionNote) + (verified ? '已使用确认过的侧脸坐标验收。以鼻根至下巴的距离为基准。'
          : '已自动计算侧脸比例。确认参考照和成品的坐标后，开始按容差判定。'));
        return { comparable: verified, failures: ratings.filter((item) => verdict(item) === '超差').map(({ line }) => line),
          complete: ratings.every((item) => verdict(item) === '在容差内') };
      }
      if (!detected) throw new Error(`${detection.reason}。${sideSources.length ? '如果成品是正侧脸，可标注侧脸坐标参与验收。' : '可以裁出包含完整脸部的区域后重新导入。'}`);
      const candidate = await measureView(detected);
      const targetView = targetPose?.image ? await measureView(targetPose) : targetPose;
      const poseDrift = targetView && !sameViewDirection(targetView, candidate) &&
        !(targetView.points && frontalRange(targetView, candidate));
      let videoMatch;
      let videoNote = '';
      if (!poseDrift && video && findReviewFrames) {
        status('正在按成品的实际角度重新查找参考视频帧…');
        let searches = videoReviews.get(video);
        if (!searches) { searches = new Map(); videoReviews.set(video, searches); }
        const key = [candidate.yaw, candidate.pitch, candidate.roll].map((angle) => angle.toFixed(1)).join('/');
        try {
          let search = searches.get(key);
          if (!search) {
            search = findReviewFrames(video, candidate, (index, count) => {
              if (version === revision) status(`正在匹配参考视频帧（${index}/${count}）…`);
            });
            searches.set(key, search);
            if (searches.size > 6) searches.delete(searches.keys().next().value);
          }
          videoMatch = await search;
          if (!videoMatch) videoNote = ' 参考视频未找到匹配成品角度的清晰帧。';
        } catch {
          searches.delete(key);
          videoNote = ' 参考视频选帧失败，已尝试用现有参考照。';
        }
        if (version !== revision) return;
      }
      const options = [];
      for (const original of videoMatch ? [videoMatch, ...sources] : sources) {
        if (version !== revision) return;
        const videoRematched = original === videoMatch;
        const saved = videoRematched && sources.find(({ data }) => data === original.data);
        const entry = saved ? { ...original, marks: saved.marks } : original;
        if (entry.photoOnly) continue;
        const face = await inspect(entry.data).catch((error) => {
          if (error.name === 'EncodingError') return null;
          throw error;
        });
        if (face) options.push({ ...await measureView(face), name: entry.name, entry, videoRematched });
      }
      if (version !== revision) return;
      const matchQuality = (face) => canCompare(face, candidate) ? (sameViewDirection(face, candidate) ? 2 : 1) : 0;
      options.sort((a, b) => matchQuality(b) - matchQuality(a) ||
        Number(b.videoRematched && matchQuality(b) > 0) - Number(a.videoRematched && matchQuality(a) > 0) ||
        Number(Boolean(b.entry.matched)) - Number(Boolean(a.entry.matched)) || poseGap(a, candidate) - poseGap(b, candidate));
      const ref = options[0];
      if (!ref) throw new Error(!sideButton.hidden ? '请点「标注成品侧脸坐标」，再用同方向的手动侧脸参考照验收。' : sources.some(({ photoOnly }) => photoOnly)
        ? '已保留参考照用于出图和 AI 视觉复核。量化验收需要一张能可靠测量的相近角度参考照。'
        : '参考图未检出清晰的单人脸，请添加清楚的自拍。');
      const referenceSet = [ref];
      for (const entry of ref.entry.reviewFrames || []) {
        const detectedFrame = await inspect(entry.data).catch(() => null);
        const face = detectedFrame && await measureView(detectedFrame);
        if (version !== revision) return;
        if (face && canCompare(face, candidate)) referenceSet.push({ ...face, name: entry.name, entry, videoRematched: ref.videoRematched });
      }
      const tiltDrift = targetView && tiltGap(targetView, candidate) > 15;
      const comparable = !poseDrift && canCompare(ref, candidate);
      const pose = (face) => Object.fromEntries(['yaw', 'pitch', 'roll'].map((axis) => [axis, Math.round(face[axis] * 10) / 10]));
      evidence = { reference: ref.entry, pose: { comparable, poseDrift: Boolean(poseDrift), tiltDrift: Boolean(tiltDrift),
        targetPose: targetView ? pose(targetView) : null, referencePose: pose(ref), candidatePose: pose(candidate) } };
      const checks = shapeChecks.map(({ item, points, minWidth }) => ({
        item, reason: !comparable || !sameViewDirection(ref, candidate) ? '参考脸与成品的姿态差异较大' :
          ![ref, candidate].every((face) => inFrame(face, points)) ? '对应轮廓靠近或超出画面边缘' :
          Math.min(ref.width, candidate.width) < minWidth ? '脸部在原图里太小，细节不足' : '',
      }));
      evidence.shape = { checks };
      get('shape-reference').src = leveledFaceCrop(ref).toDataURL('image/png');
      get('shape-candidate').src = leveledFaceCrop(candidate).toDataURL('image/png');
      get('shape-previews').hidden = false;
      if (checks.some(({ reason }) => !reason)) {
        evidence.shape.reference = get('shape-reference').src;
        evidence.shape.candidate = get('shape-candidate').src;
      }
      renderDraft();
      const expectedMarks = comparable && Math.abs(candidate.yaw) <= 45 ? projectMarks(candidate, ref.entry) : [];
      evidence.expectedMarks = expectedMarks.map(({ name, x, y, tolerance }) => ({
        name, x: Math.round(1000 * x / candidate.image.width), y: Math.round(1000 * y / candidate.image.height),
        tolerance, faceWidth: Math.round(1000 * candidate.width / candidate.image.width),
      }));
      const paint = (points, source = ref) => {
        get('reference-name').textContent = source.videoRematched ? `按成品角度重选 · ${source.name}`
          : source.entry.matched ? `本次同角度帧 · ${source.name}` : source.name;
        draw(get('reference'), source, points, projectMarks(source, source.entry));
        draw(get('candidate'), candidate, points, expectedMarks);
      };
      const isSideProfile = Math.abs(candidate.yaw) > 45;
      const activeMetrics = isSideProfile ? sideProfileMeasures : measures;
      renderMeasurements({ candidate, ref, referenceSet, paint, activeMetrics, comparable, poseDrift,
        readIssue: (face, metric) => !canCompare(face, candidate) ? '图像朝向差异较大' : measurementIssue(face, candidate, metric),
        nearbyIssue: (face, metric) => measurementIssue(face, candidate, metric, true) });
      const angleText = (from, to) => `转头差 ${Math.abs(from.yaw - to.yaw).toFixed(1)}°、俯仰差 ${Math.abs(from.pitch - to.pitch).toFixed(1)}°`;
      const tiltNote = tiltDrift ? `成品相对目标原图在画面内倾斜了约 ${tiltGap(targetView, candidate).toFixed(1)}°，可单独核对姿态。` : '';
      const modeTag = isSideProfile ? '【侧脸模式】' : '';
      status(detectionNote + modeTag + (poseDrift ? `成品的朝向偏离目标原图（${angleText(targetView, candidate)}），请先把姿态调回目标图。五官差值仅供参考。` : comparable
        ? `${ref.videoRematched ? '已按成品角度重选' : '已按相近角度对照'}参考图 ${referenceSet.length} 张（${angleText(ref, candidate)}）。${expectedMarks.length ? '橙色圆圈标出痣的预计位置。' : ''}`
        : `参考照与成品的朝向不适合量化对比（${angleText(ref, candidate)}），五官差值仅供参考。`) + tiltNote + videoNote);
      return { comparable, failures: ratings.filter((item) => verdict(item) === '超差').map(({ line }) => line), complete: ratings.every((item) => verdict(item) === '在容差内'), expectedMarks: evidence.expectedMarks };
    } catch (error) {
      if (version === revision) status(detectionNote + (error.message || '本地测量失败。'), true);
    } finally {
      if (version === revision) { measuring = false; draftButton.disabled = drafting || !facePicker.hidden; }
    }
  }

  get('side-points').addEventListener('click', async () => {
    if (!current || measuring || drafting) return;
    const reviewInput = current;
    try {
      const points = await editSidePoints(reviewInput.source, annotatedCandidates.get(reviewInput.source)?.points,
        '按顺序标成品上相同的部位。', true);
      if (!points || current !== reviewInput) return;
      annotatedCandidates.set(reviewInput.source, { points, complete: true, confirmed: true });
      const outcome = await review(reviewInput.source, reviewInput);
      if (current?.source === reviewInput.source) onFacePicked?.(reviewInput.source, outcome);
    } catch (error) { status(error.message, true); }
  });
  get('pick').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    const version = ++revision;
    try {
      const canvas = await normalize(selected);
      if (version === revision) await review(canvas.toDataURL('image/png'));
    } catch (error) {
      if (version === revision) status(error.message, true);
    }
  });
  button.addEventListener('click', async () => {
    const note = correction.value.trim();
    if (!note) return status('请先写下要修正的地方。', true);
    button.disabled = true;
    const version = revision;
    status('正在提交重试…');
    try {
      const error = await retry(note, current?.source);
      if (error && version === revision) status(error, true);
    } finally {
      button.disabled = false;
    }
  });

  function applyProgramDraft(source, buildText) {
    if (current?.source !== source || drafting || measuring || !facePicker.hidden) return false;
    const prior = drafts.get(source);
    const text = buildText(correction.value);
    drafts.set(source, { ...prior, version: toleranceVersion(), text, edited: true, suggestion: '',
      feedback: '已加入头肩比修正。检查提示词后点击「确认并重试」。' });
    correction.value = text;
    renderDraft();
    onDraftChanged?.(source, drafts.get(source));
    correction.focus();
    return true;
  }

  return { review, createDraft, applyProgramDraft, getDraft: (source) => drafts.get(source),
    reset: () => { current = selectedMeasurement = undefined; revision++; ratings = []; measuring = false; drafts.clear(); pickedFaces.clear(); annotatedCandidates.clear(); attemptedSideDetection.clear();
      facePicker.replaceChildren();
      content.hidden = get('draft-panel').hidden = get('side-points').hidden = facePicker.hidden = true; status('生成后自动测量，也可以导入已有成品与参考脸对照。'); },
    refresh: () => { if (current) void review(current.source, current); } };
}

