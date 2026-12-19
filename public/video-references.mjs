import { inspectFrame, poseGap, sameViewDirection, viewGap } from './face-review.mjs';
import { describePhoto, maxReferenceYaw, profilePointsInFrame, referenceView, views } from './reference-profile.mjs';

const frameIndexes = new WeakMap();

function videoEvent(video, expected, failure) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => done(failure), 12_000);
    const ready = () => done();
    const error = () => done(failure);
    function done(message) {
      clearTimeout(timeout);
      video.removeEventListener(expected, ready);
      video.removeEventListener('error', error);
      if (message) reject(new Error(message));
      else resolve();
    }
    video.addEventListener(expected, ready);
    video.addEventListener('error', error);
  });
}

async function seek(video, time) {
  if (Math.abs(video.currentTime - time) < .001 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const ready = videoEvent(video, 'seeked', '视频某一帧解码失败。可以试试 H.264 编码的 MP4。');
  video.currentTime = time;
  await ready;
}

function canvasFor(video, size) {
  const scale = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  return canvas;
}

function sharpness(canvas, face, detail) {
  const center = face.points[1];
  const half = face.width * .31;
  const left = Math.max(0, center.x - half), top = Math.max(0, center.y - half);
  const width = Math.min(half * 2, canvas.width - left), height = Math.min(half * 2, canvas.height - top);
  if (width < 2 || height < 2) return 0;
  detail.drawImage(canvas, left, top, width, height, 0, 0, 64, 64);
  const { data } = detail.getImageData(0, 0, 64, 64);
  const luminance = (index) => .299 * data[index] + .587 * data[index + 1] + .114 * data[index + 2];
  let total = 0;
  for (let y = 1; y < 63; y++) {
    for (let x = 1; x < 63; x++) {
      const pixel = (y * 64 + x) * 4;
      const edge = 4 * luminance(pixel) - luminance(pixel - 4) - luminance(pixel + 4) - luminance(pixel - 256) - luminance(pixel + 256);
      total += edge * edge;
    }
  }
  return Math.log1p(total / (62 * 62));
}

function eyeScore(face) {
  const ratio = (top, bottom, inner, outer) => {
    const points = face.points;
    return Math.hypot(points[top].x - points[bottom].x, points[top].y - points[bottom].y) /
      Math.max(1, Math.hypot(points[inner].x - points[outer].x, points[inner].y - points[outer].y));
  };
  if (Math.abs(face.yaw) >= 55) {
    const near = face.yaw < 0 ? ratio(386, 374, 362, 263) : ratio(159, 145, 133, 33);
    return Math.min(1, near / .18);
  }
  return Math.min(1, (ratio(159, 145, 133, 33) + ratio(386, 374, 362, 263)) / .36);
}

function frameName(index, seconds) {
  const time = Number(seconds).toFixed(2);
  return `视频帧${index + 1}（${time} 秒）.png`;
}

export function matchesApproximateView(face, { direction, turn, pitch }) {
  const yaw = Math.abs(face.yaw);
  if (direction === 'front' ? yaw > 16 : (direction === 'left' ? face.yaw >= 0 : face.yaw <= 0) ||
      (turn === 'profile' ? yaw < 48 : yaw < 15 || yaw > 60)) return false;
  return pitch === 'up' ? face.pitch <= -5 : pitch === 'down' ? face.pitch >= 5 : Math.abs(face.pitch) < 18;
}

export async function pickVideoReferences(file, onProgress, targetPose, { forReview = false, approximateView, signal } = {}) {
  const video = document.createElement('video');
  const source = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const ready = videoEvent(video, 'loadeddata', '浏览器无法读取该视频。可以试试 H.264 编码的 MP4 或 WebM。');
    video.src = source;
    await ready;
    signal?.throwIfAborted();
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth || !video.videoHeight) throw new Error('无法读取这段视频的时长或画面尺寸。');

    const sampleCanvas = canvasFor(video, 640);
    const sampleContext = sampleCanvas.getContext('2d');
    const detailCanvas = document.createElement('canvas');
    detailCanvas.width = detailCanvas.height = 64;
    const detail = detailCanvas.getContext('2d', { willReadFrequently: true });
    const count = Math.min(120, Math.max(30, Math.ceil(duration * 10)));
    const candidates = [...(frameIndexes.get(file) || [])];
    const step = duration / count;
    async function sample(time) {
      await seek(video, time);
      signal?.throwIfAborted();
      sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
      const face = await inspectFrame(sampleCanvas);
      signal?.throwIfAborted();
      if (face && Math.abs(face.yaw) <= maxReferenceYaw) {
        const eyes = eyeScore(face);
        candidates.push({ time, yaw: face.yaw, pitch: face.pitch, roll: face.roll, view: eyes >= .5 ? referenceView(face) : undefined,
          quality: sharpness(sampleCanvas, face, detail) / 2 + eyes * .65 });
      }
    }
    if (!frameIndexes.has(file)) {
      for (let index = 0; index < count; index++) {
        await sample(step * (index + .5));
        onProgress(index + 1, count);
      }
      frameIndexes.set(file, [...candidates]);
    }
    const output = canvasFor(video, 1280);
    const painter = output.getContext('2d');
    if (targetPose || approximateView) {
      const matches = approximateView ? (face) => matchesApproximateView(face, approximateView) : (face) => sameViewDirection(face, targetPose);
      const score = approximateView ? (frame) => -frame.quality : (frame) => poseGap(frame, targetPose) - frame.quality * (forReview ? .4 : 1.2);
      const near = [...candidates].filter((frame) => !approximateView || matches(frame)).sort((a, b) => score(a) - score(b));
      const segments = [];
      for (const frame of near) {
        if (segments.every((other) => Math.abs(frame.time - other.time) > step)) segments.push(frame);
        if (segments.length === 5) break;
      }
      for (const { time } of segments) {
        for (const fraction of [-.4, -.2, .2, .4]) await sample(time + step * fraction);
      }
      const ranked = candidates.filter(matches).sort((a, b) => score(a) - score(b));
      const selected = [];
      const separation = Math.min(.2, duration / 8);
      for (const frame of ranked) {
        if (selected.some((entry) => Math.abs(entry.time - frame.time) < separation)) continue;
        await seek(video, frame.time);
        signal?.throwIfAborted();
        painter.drawImage(video, 0, 0, output.width, output.height);
        const face = await inspectFrame(output);
        signal?.throwIfAborted();
        if (!face || Math.abs(face.yaw) > maxReferenceYaw || !matches(face) ||
            eyeScore(face) < .4 || !profilePointsInFrame(face, false)) continue;
        if (!forReview && !approximateView && selected.length && viewGap(face, selected[0].pose) > 6) continue;
        selected.push({ name: `视频 ${frame.time.toFixed(2)} 秒.png`, data: output.toDataURL('image/png'),
          matched: true, time: frame.time, ...describePhoto(face), marks: [] });
        if (selected.length === 5) break;
      }
      return selected.length ? { ...selected[0], reviewFrames: selected.slice(1) } : null;
    }
    if (candidates.length && !candidates.some((item) => item.view === 'front')) {
      const near = [...candidates].sort((a, b) => Math.hypot(a.yaw, a.pitch, a.roll) - Math.hypot(b.yaw, b.pitch, b.roll)).slice(0, 5);
      for (const { time } of near) {
        for (const fraction of [-.4, -.2, .2, .4]) await sample(time + step * fraction);
      }
    }
    const references = [];
    for (const [index, { id, yaw }] of views.entries()) {
      const score = (frame) => frame.quality - Math.hypot(frame.yaw - yaw, frame.pitch, frame.roll) * .11;
      const ranked = candidates.filter((frame) => frame.view === id).sort((a, b) => score(b) - score(a));
      for (const sample of ranked.slice(0, 5)) {
        await seek(video, sample.time);
        signal?.throwIfAborted();
        painter.drawImage(video, 0, 0, output.width, output.height);
        const face = await inspectFrame(output);
        signal?.throwIfAborted();
        if (referenceView(face) !== id) continue;
        references.push({ name: frameName(index, sample.time), data: output.toDataURL('image/png'),
          view: id, time: sample.time, ...describePhoto(face), marks: [] });
        break;
      }
    }
    if (!references.length) throw new Error('视频中未找到合格的正脸或斜侧照。请试试光线充足、平视并缓慢转头的视频。');
    return references;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  }
}
