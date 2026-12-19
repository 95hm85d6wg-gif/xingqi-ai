import { isFrontal } from './face-review.mjs';

export const views = [
  { id: 'front', label: '正脸', yaw: 0 },
  { id: 'left', label: '左斜侧', yaw: -28 },
  { id: 'right', label: '右斜侧', yaw: 28 },
];
export const maxReferenceYaw = 90;

export function profilePointsInFrame(face, includeForehead = true) {
  const nearSide = face.yaw < 0 ? 454 : 234;
  const cheeks = Math.abs(face.yaw) >= 55 ? [nearSide] : [234, 454];
  const margin = face.width * .004;
  const required = [152, 1, 13, ...cheeks];
  if (includeForehead) required.push(10);
  return required.every((index) => {
    const { x, y } = face.points[index];
    return x >= margin && x <= face.image.width - margin && y >= margin && y <= face.image.height - margin;
  });
}

export const landmarks = [
  [105, '左眉峰'], [334, '右眉峰'], [33, '左外眼角'], [133, '左内眼角'],
  [362, '右内眼角'], [263, '右外眼角'], [1, '鼻尖'], [2, '鼻底'],
  [98, '左鼻翼'], [327, '右鼻翼'], [61, '左嘴角'], [291, '右嘴角'],
  [13, '唇中'], [234, '左脸颊'], [454, '右脸颊'], [172, '左下颌'],
  [397, '右下颌'], [152, '下巴'],
];

export function referenceView(face) {
  if (!face) return;
  if (isFrontal(face)) return 'front';
  const yaw = Math.abs(face.yaw);
  if (yaw >= 15 && yaw <= maxReferenceYaw && Math.abs(face.pitch) <= 18 && Math.abs(face.roll) <= 16 && profilePointsInFrame(face)) {
    return face.yaw < 0 ? 'left' : 'right';
  }
}

export function acceptsFrontPhoto(face) {
  if (!face || Math.abs(face.yaw) > 18 || Math.abs(face.pitch) > 28 || Math.abs(face.roll) > 25) return false;
  return [1, 13, 152].every((index) => {
    const point = face.points[index];
    return point && point.x >= 0 && point.x < face.image.width && point.y >= 0 && point.y < face.image.height;
  });
}

function axis(face) {
  // 侧脸时使用单侧脸颊点建立坐标系
  const isSideProfile = Math.abs(face.yaw) >= 45;
  
  if (isSideProfile) {
    // 侧脸：用近侧脸颊和下巴建立轴
    const nearSide = face.yaw < 0 ? 454 : 234;
    const cheek = face.points[nearSide];
    const chin = face.points[152];
    const dx = chin.x - cheek.x;
    const dy = chin.y - cheek.y;
    const length = Math.hypot(dx, dy);
    if (length < face.width * 0.01) {
      // 退化情况：脸颊和下巴距离太近，回退到双脸颊
      const a = face.points[234], b = face.points[454];
      return { origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        ux: (b.x - a.x) / face.width, uy: (b.y - a.y) / face.width };
    }
    // 以脸颊-下巴连线的垂线作为横轴
    return {
      origin: { x: (cheek.x + chin.x) / 2, y: (cheek.y + chin.y) / 2 },
      ux: dy / face.width,
      uy: -dx / face.width
    };
  }
  
  // 正脸：保持原有逻辑
  const a = face.points[234], b = face.points[454];
  return { origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    ux: (b.x - a.x) / face.width, uy: (b.y - a.y) / face.width };
}

export function coordinates(face, point, origin = axis(face).origin) {
  const { ux, uy } = axis(face);
  const dx = (point.x - origin.x) / face.width, dy = (point.y - origin.y) / face.width;
  return { x: dx * ux + dy * uy, y: dy * ux - dx * uy };
}

function place(face, x, y, origin = axis(face).origin) {
  const { ux, uy } = axis(face);
  return { x: origin.x + face.width * (ux * x - uy * y), y: origin.y + face.width * (uy * x + ux * y) };
}

export function describePhoto(face) {
  return {
    pose: { yaw: face.yaw, pitch: face.pitch, roll: face.roll },
    coordinates: Object.fromEntries(landmarks.map(([id]) => [id, coordinates(face, face.points[id])])),
  };
}

export function makeMark(face, point) {
  let closest = Infinity;
  let anchor;
  for (const [id] of landmarks) {
    const p = face.points[id];
    const distance = Math.hypot(p.x - point.x, p.y - point.y);
    if (distance < closest) { closest = distance; anchor = id; }
  }
  if (closest > face.width * .4) return null;
  return { anchor, offset: coordinates(face, point, face.points[anchor]), position: coordinates(face, point),
    name: '痣', size: '', shade: '', tolerance: 3 };
}

export function projectMarks(face, ref) {
  return (ref?.marks || []).map((mark) => ({
    ...mark, ...place(face, mark.offset.x, mark.offset.y, face.points[mark.anchor]),
  })).filter(({ x, y }) => x >= 0 && y >= 0 && x < face.image.width && y < face.image.height);
}

export function drawProfile(canvas, face, ref, showPoints, active) {
  const scale = Math.min(1, 1100 / Math.max(face.image.width, face.image.height));
  const width = Math.round(face.image.width * scale), height = Math.round(face.image.height * scale);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(face.image, 0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.lineWidth = 1.6 / scale;
  function line(from, to) {
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
  }
  function dot(p, radius) {
    ctx.beginPath(); ctx.arc(p.x, p.y, radius / scale, 0, Math.PI * 2); ctx.stroke();
  }
  if (showPoints) {
    ctx.strokeStyle = '#a6ebac';
    ctx.setLineDash([5 / scale, 4 / scale]);
    line(place(face, -.57, 0), place(face, .57, 0));
    line(place(face, 0, -.62), place(face, 0, .58));
    ctx.setLineDash([]);
    for (const [id] of landmarks) dot(face.points[id], id === active ? 7 : 3);
  }
  ctx.strokeStyle = '#ffad69';
  for (const mark of projectMarks(face, ref)) dot(mark, 5);
}
