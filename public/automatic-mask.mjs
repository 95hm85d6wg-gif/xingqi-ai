let segmenter;

async function loadSegmenter() {
  const { ImageSegmenter, FilesetResolver } = await import('/vision/vision_bundle.mjs');
  const vision = await FilesetResolver.forVisionTasks('/vision/wasm');
  return ImageSegmenter.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/vision/selfie_multiclass_256x256.tflite', delegate: 'CPU' },
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  });
}

// SelfieMulticlass categories: hair 1, body skin 2, face skin 3.
export function selectHeadPixels(labels, width, height, region, changeHair, neckOnly = false) {
  const { x, y, rx, ry } = region;
  const visited = new Uint8Array(labels.length);
  const heads = [];
  for (let i = 0; i < labels.length; i++) {
    if (visited[i] || labels[i] !== 3) continue;
    const pixels = [i];
    visited[i] = 1;
    let inside = 0;
    let distance = 0;
    for (let k = 0; k < pixels.length; k++) {
      const index = pixels[k], col = index % width, row = Math.floor(index / width);
      const radius = ((col - x) / rx) ** 2 + ((row - y) / ry) ** 2;
      distance += radius;
      if (radius <= 1) inside++;
      for (const next of [col > 0 ? index - 1 : -1, col + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (labels[next] !== 3 || visited[next]) continue;
        visited[next] = 1;
        pixels.push(next);
      }
    }
    if (inside > Math.max(32, rx * ry * .055) && inside / pixels.length > .66) heads.push({ pixels, score: inside / (1 + distance / pixels.length) });
  }
  heads.sort((a, b) => b.score - a.score);
  if (!heads.length || heads[1]?.score >= heads[0].score * .55) return null;
  const mask = new Uint8Array(labels.length);
  const chin = new Int32Array(width).fill(-1);
  let bottomRow = 0;
  for (const index of heads[0].pixels) {
    const col = index % width, row = Math.floor(index / width);
    chin[col] = Math.max(chin[col], row);
    bottomRow = Math.max(bottomRow, row);
    if (!neckOnly) mask[index] = 1;
  }
  const depth = Math.max(2, Math.round(ry * .18));
  const skinStarts = (col) => chin[col] >= 0 && chin[col] >= bottomRow - 3 * depth &&
    labels[(chin[col] + 1) * width + col] === 2;
  let neck = false;
  for (let col = 1; col < width - 1; col++) {
    if (!skinStarts(col - 1) || !skinStarts(col) || !skinStarts(col + 1)) continue;
    const row = chin[col];
    for (let step = 1; step <= depth && row + step < height; step++) {
      const index = (row + step) * width + col;
      if (labels[index] !== 2) break;
      mask[index] = Math.round(252 * (1 - (step - 1) / depth)) + 3;
      neck = true;
    }
    if (neckOnly) {
      for (let step = 0; step < depth && row >= step; step++) {
        const index = (row - step) * width + col;
        if (labels[index] !== 3) break;
        mask[index] = Math.round(252 * (1 - step / depth)) + 3;
      }
    }
  }
  if (neckOnly) return neck ? mask : null;
  if (!changeHair) return mask;

  const join = Math.max(2, Math.round(Math.min(rx, ry) * .12));
  const hair = [];
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== 1) continue;
    const col = i % width, row = Math.floor(i / width);
    for (let step = -join; step <= join; step++) {
      if ([row * width + Math.max(0, Math.min(width - 1, col + step)), Math.max(0, Math.min(height - 1, row + step)) * width + col].some((index) => mask[index] === 1)) {
        hair.push(i);
        mask[i] = 2;
        break;
      }
    }
  }
  if (!hair.length) return null;
  for (let k = 0; k < hair.length; k++) {
    const index = hair[k], col = index % width;
    for (const next of [col > 0 ? index - 1 : -1, col + 1 < width ? index + 1 : -1, index - width, index + width]) {
      if (labels[next] !== 1 || mask[next]) continue;
      mask[next] = 2;
      hair.push(next);
    }
  }
  // A segment touching the crop edge may be cut off. Use the original-image route.
  if (hair.some((i) => i < width || i >= width * (height - 1) || i % width === 0 || i % width === width - 1)) return null;
  let top = height, bottom = 0;
  for (const i of heads[0].pixels) {
    const row = Math.floor(i / width);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }
  for (let row = top; row < top + (bottom - top) * .72; row++) {
    for (let col = join; col < width - join; col++) {
      const i = row * width + col;
      if (labels[i] !== 2) continue;
      const neighbours = mask.subarray(i - join, i + join + 1);
      if (neighbours.includes(1) && neighbours.includes(2)) mask[i] = 3;
    }
  }
  return mask;
}

export async function automaticCoverage(original, region, changeHair, neckOnly = false) {
  segmenter ??= loadSegmenter().catch((error) => { segmenter = undefined; throw error; });
  const engine = await segmenter;
  const { x, y, rx, ry } = region;
  const left = Math.max(0, Math.floor(x - 1.38 * rx));
  const top = Math.max(0, Math.floor(y - 1.7 * ry));
  const width = Math.min(original.width, Math.ceil(x + 1.38 * rx)) - left;
  const height = Math.min(original.height, Math.ceil(y + 1.44 * ry)) - top;
  if (width < 24 || height < 24) return null;
  const crop = document.createElement('canvas');
  const scale = Math.min(1, 480 / Math.max(width, height));
  crop.width = Math.round(width * scale);
  crop.height = Math.round(height * scale);
  crop.getContext('2d').drawImage(original, left, top, width, height, 0, 0, crop.width, crop.height);
  let pixels;
  engine.segment(crop, ({ categoryMask }) => {
    if (!categoryMask) return;
    const w = categoryMask.width, h = categoryMask.height;
    const mask = selectHeadPixels(categoryMask.getAsUint8Array(), w, h, {
      x: (x - left) * w / width, y: (y - top) * h / height, rx: rx * w / width, ry: ry * h / height,
    }, changeHair, neckOnly);
    if (mask) pixels = { mask, w, h };
  });
  if (!pixels) return null;
  const map = document.createElement('canvas');
  map.width = pixels.w;
  map.height = pixels.h;
  const paint = map.getContext('2d');
  const image = paint.createImageData(map.width, map.height);
  for (const [i, category] of pixels.mask.entries()) {
    if (!category) continue;
    image.data.set([164, 160, 155, category <= 3 ? 255 : category], i * 4);
  }
  paint.putImageData(image, 0, 0);
  const coverage = document.createElement('canvas');
  coverage.width = original.width;
  coverage.height = original.height;
  coverage.getContext('2d').drawImage(map, left, top, width, height);
  return coverage;
}

export async function inspectPortraitRegions(source) {
  segmenter ??= loadSegmenter().catch((error) => { segmenter = undefined; throw error; });
  const engine = await segmenter;
  const scale = Math.min(1, 560 / Math.max(source.width, source.height));
  const input = portraitCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
  input.getContext('2d').drawImage(source, 0, 0, input.width, input.height);
  let regions;
  engine.segment(input, ({ categoryMask }) => {
    if (!categoryMask) return;
    const { width, height } = categoryMask;
    regions = { width, height, labels: new Uint8Array(categoryMask.getAsUint8Array()) };
  });
  if (!regions || !regions.labels.some((value) => value > 0 && value < 5)) {
    throw new Error('未能识别人物，请换一张人物轮廓清楚的单人照。');
  }
  const rows = new Uint32Array(regions.height);
  let face = 0;
  for (let index = 0; index < regions.labels.length; index++) {
    if (regions.labels[index] !== 3) continue;
    rows[Math.floor(index / regions.width)]++;
    face++;
  }
  if (face >= 20) {
    let total = 0;
    let brow;
    for (let row = 0; row < rows.length; row++) {
      total += rows[row];
      if (total >= face * .05 && brow === undefined) brow = row;
      if (total < face * .95) continue;
      // Clothing above eye level is usually scenery misclassified near the hair.
      regions.clothingTop = Math.floor(row - (row - brow) * .26);
      break;
    }
  }
  return regions;
}

function portraitCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function categoryLayer(regions, opacityAt) {
  const { width, height, labels } = regions;
  const layer = portraitCanvas(width, height);
  const context = layer.getContext('2d');
  const pixels = context.createImageData(width, height);
  let count = 0;
  for (let index = 0; index < labels.length; index++) {
    const opacity = opacityAt(labels[index], index);
    if (!opacity) continue;
    pixels.data[index * 4 + 3] = opacity;
    count++;
  }
  if (count < labels.length * .003) throw new Error('该区域在照片中不够清楚，请换图或调整换衣范围。');
  context.putImageData(pixels, 0, 0);
  return layer;
}

function outfitLayer(regions, garmentPart, waist) {
  const { labels, width, height, clothingTop = 0 } = regions;
  const person = personLayer(regions).getContext('2d').getImageData(0, 0, width, height).data;
  const firstRow = Math.max(clothingTop, garmentPart === 'lower' ? Math.ceil(waist * height) : 0);
  const lastRow = garmentPart === 'upper' ? Math.floor(waist * height) : height - 1;
  const firstPixel = firstRow * width;
  const endPixel = Math.min(labels.length, (lastRow + 1) * width);
  const distances = new Uint8Array(labels.length).fill(255);
  const queue = new Uint32Array(labels.length);
  let end = 0;
  for (let index = firstPixel; index < endPixel; index++) {
    if (labels[index] !== 4 || !person[index * 4 + 3]) continue;
    distances[index] = 0;
    queue[end++] = index;
  }
  if (end < labels.length * .003) throw new Error('该区域在照片中不够清楚，请换图或调整换衣范围。');

  const core = Math.max(2, Math.round(Math.max(width, height) * .015));
  const feather = Math.max(2, Math.round(core / 2));
  for (let cursor = 0; cursor < end; cursor++) {
    const index = queue[cursor];
    const nextDistance = distances[index] + 1;
    if (nextDistance > core + feather) continue;
    const column = index % width;
    const neighbors = [index - width, index + width, column > 0 ? index - 1 : -1, column < width - 1 ? index + 1 : -1];
    for (const next of neighbors) {
      if (next < firstPixel || next >= endPixel || distances[next] !== 255) continue;
      // Stray fabric may be labeled as background or an accessory. Keep skin and hair protected.
      if (labels[next] !== 0 && labels[next] !== 5) continue;
      distances[next] = nextDistance;
      queue[end++] = next;
    }
  }
  return categoryLayer(regions, (_label, index) => {
    const distance = distances[index];
    return distance <= core ? 255 : Math.max(0, Math.round(255 * (1 - (distance - core) / feather)));
  });
}

function editMaskFromLayer(layer, width, height, invert = false) {
  const mask = portraitCanvas(width, height);
  const context = mask.getContext('2d');
  if (invert) context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = invert ? 'destination-out' : 'source-over';
  context.drawImage(layer, 0, 0, width, height);
  return mask;
}

function keepMainPortrait(layer) {
  const { width, height } = layer;
  const paint = layer.getContext('2d');
  const pixels = paint.getImageData(0, 0, width, height);
  const count = width * height;
  const groups = new Uint32Array(count);
  const queue = new Uint32Array(count);
  let group = 0, main = 0, largest = 0;
  for (let start = 0; start < count; start++) {
    if (groups[start] || !pixels.data[start * 4 + 3]) continue;
    groups[start] = ++group;
    queue[0] = start;
    let end = 1;
    for (let cursor = 0; cursor < end; cursor++) {
      const index = queue[cursor];
      const column = index % width;
      const neighbors = [index - width, index + width, column > 0 ? index - 1 : -1, column < width - 1 ? index + 1 : -1];
      for (const next of neighbors) {
        if (!pixels.data[next * 4 + 3] || groups[next]) continue;
        groups[next] = group;
        queue[end++] = next;
      }
    }
    if (end > largest) { main = group; largest = end; }
  }
  for (let index = 0; index < count; index++) {
    if (groups[index] !== main) pixels.data[index * 4 + 3] = 0;
  }
  paint.putImageData(pixels, 0, 0);
}

function personLayer(regions) {
  const person = categoryLayer(regions, (label, index) => label > 0 && label <= 5 &&
    (label !== 4 || Math.floor(index / regions.width) >= (regions.clothingTop ?? 0)) ? 255 : 0);
  keepMainPortrait(person);
  return person;
}

export function preparePortraitEdit(source, regions, { kind, reference, garmentPart, waist, zoom, x, y }) {
  const { width, height } = source;
  const preview = portraitCanvas(width, height);
  const view = preview.getContext('2d');
  if (kind === 'outfit') {
    const garment = outfitLayer(regions, garmentPart, waist);
    const mask = editMaskFromLayer(garment, width, height, true);
    view.drawImage(source, 0, 0);
    const tint = portraitCanvas(width, height);
    const color = tint.getContext('2d');
    color.fillStyle = '#aee888';
    color.fillRect(0, 0, width, height);
    color.globalCompositeOperation = 'destination-in';
    color.drawImage(garment, 0, 0, width, height);
    view.globalAlpha = .36;
    view.drawImage(tint, 0, 0);
    return { base: source, mask, preview };
  }
  const person = personLayer(regions);
  const size = reference ? zoom : 1;
  const left = (width - width * size) / 2 + (reference ? x * width : 0);
  const top = (height - height * size) / 2 + (reference ? y * height : 0);
  const cutout = portraitCanvas(width, height);
  const foreground = cutout.getContext('2d');
  foreground.drawImage(source, 0, 0);
  foreground.globalCompositeOperation = 'destination-in';
  foreground.drawImage(person, 0, 0, width, height);
  const subject = portraitCanvas(width, height);
  subject.getContext('2d').drawImage(cutout, left, top, width * size, height * size);
  const mask = portraitCanvas(width, height);
  mask.getContext('2d').drawImage(person, left, top, width * size, height * size);
  const layout = portraitCanvas(width, height);
  const paper = layout.getContext('2d');
  paper.fillStyle = '#fff';
  paper.fillRect(0, 0, width, height);
  paper.drawImage(mask, 0, 0);
  if (!reference) return { base: source, subject, mask, layout, preview: source };

  const scene = portraitCanvas(width, height);
  const frame = scene.getContext('2d');
  const scale = Math.max(width / reference.width, height / reference.height);
  frame.drawImage(reference, (width - reference.width * scale) / 2, (height - reference.height * scale) / 2,
    reference.width * scale, reference.height * scale);
  view.drawImage(scene, 0, 0);
  view.drawImage(subject, 0, 0);
  return { base: preview, subject, scene, mask, layout, preview };
}
