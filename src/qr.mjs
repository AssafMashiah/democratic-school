// A small QR code encoder (ISO/IEC 18004): bytes, error correction level M, versions 1 to 9, which hold 180 bytes.
// That is more than any address of a form on this site.

// For each version: the error correction codewords in a block, the blocks, all codewords, and the alignment patterns.
const versions = [
  [10, 1, 26, []], [16, 1, 44, [6, 18]], [26, 1, 70, [6, 22]], [18, 2, 100, [6, 26]], [24, 2, 134, [6, 30]],
  [16, 4, 172, [6, 34]], [18, 4, 196, [6, 22, 38]], [22, 4, 242, [6, 24, 42]], [22, 5, 292, [6, 26, 46]],
];

// Multiplication in GF(256) with the polynomial of QR codes.
function multiply(x, y) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((y >>> bit) & 1) * x;
  }
  return product;
}

function divisor(degree) {
  const result = Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) result[j] = multiply(result[j], root) ^ (result[j + 1] ?? 0);
    root = multiply(root, 2);
  }
  return result;
}

function remainder(data, by) {
  const result = by.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    by.forEach((value, i) => { result[i] ^= multiply(value, factor); });
  }
  return result;
}

// The data with its error correction, in the order in which it is drawn.
function codewords(bytes, [correction, count, total]) {
  const capacity = total - correction * count;
  const bits = [0, 1, 0, 0];
  const push = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(bytes.length, 8);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  const by = divisor(correction);
  const short = Math.floor(capacity / count);
  const shortBlocks = count - capacity % count;
  const blocks = Array.from({ length: count }, (_, i) => {
    const start = i * short + Math.max(0, i - shortBlocks);
    return data.slice(start, start + short + (i < shortBlocks ? 0 : 1));
  });
  const checks = blocks.map(block => remainder(block, by));
  const interleave = (lists, length) => Array.from({ length }, (_, i) => lists.map(list => list[i])).flat().filter(value => value !== undefined);
  return [...interleave(blocks, short + 1), ...interleave(checks, correction)];
}

const masks = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
  (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
];

// How hard a code is to read: long runs, blocks, shapes like a corner, and too much of one colour.
function penalty(rows) {
  const size = rows.length;
  const columns = rows.map((_, x) => rows.map(row => row[x]));
  let result = 0;
  for (const line of [...rows, ...columns].map(cells => cells.map(Number).join(""))) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) result += run.length - 2;
    result += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let y = 1; y < size; y++) for (let x = 1; x < size; x++) {
    if (rows[y][x] === rows[y - 1][x] && rows[y][x] === rows[y][x - 1] && rows[y][x] === rows[y - 1][x - 1]) result += 3;
  }
  const dark = rows.flat().filter(Boolean).length;
  return result + 10 * Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
}

// Rows of cells, true for a dark one, without the empty margin.
export function qrCode(value) {
  const bytes = new TextEncoder().encode(value);
  const index = versions.findIndex(([correction, count, total]) => bytes.length + 2 <= total - correction * count);
  if (index < 0) throw new Error("The address is too long for a QR code");
  const version = index + 1;
  const alignment = versions[index][3];
  const size = version * 4 + 17;
  const grid = () => Array.from({ length: size }, () => Array(size).fill(false));
  const cells = grid();
  const fixed = grid();
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    cells[y][x] = Boolean(dark);
    fixed[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const rings = (x, y, radius, light) => {
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      set(x + dx, y + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  };
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) rings(x, y, 4, [2, 4]);
  const last = alignment.length - 1;
  alignment.forEach((x, i) => alignment.forEach((y, j) => {
    if (!(i === 0 && j === 0) && !(i === 0 && j === last) && !(i === last && j === 0)) rings(x, y, 2, [1]);
  }));
  if (version >= 7) {
    let check = version;
    for (let i = 0; i < 12; i++) check = (check << 1) ^ ((check >>> 11) * 0x1f25);
    const bits = version << 12 | check;
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + i % 3, Math.floor(i / 3)];
      set(a, b, bits >>> i & 1);
      set(b, a, bits >>> i & 1);
    }
  }
  const drawFormat = mask => {
    let check = mask; // Level M is 00.
    for (let i = 0; i < 10; i++) check = (check << 1) ^ ((check >>> 9) * 0x537);
    const bits = (mask << 10 | check) ^ 0x5412;
    const bit = i => bits >>> i & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);

  const words = codewords(bytes, versions[index]);
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) for (const x of [right, right - 1]) {
      const y = (right + 1) & 2 ? step : size - 1 - step;
      if (fixed[y][x] || at >= words.length * 8) continue;
      cells[y][x] = Boolean(words[at >>> 3] >>> (7 - (at & 7)) & 1);
      at++;
    }
  }

  let best;
  masks.forEach((flips, mask) => {
    drawFormat(mask);
    const rows = cells.map((row, y) => row.map((dark, x) => fixed[y][x] ? dark : dark !== (flips(x, y) === 0)));
    const score = penalty(rows);
    if (!best || score < best.score) best = { score, rows };
  });
  return best.rows;
}

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  view.setUint32(data.length + 8, crc32(bytes.subarray(4, data.length + 8)));
  return bytes;
}

// The code as a black and white PNG with the margin that readers need, about 1,000 pixels wide: enough for print.
export async function qrPng(value) {
  const rows = qrCode(value);
  const margin = 4;
  const scale = Math.ceil(1000 / (rows.length + margin * 2));
  const side = (rows.length + margin * 2) * scale;
  const pixels = new Uint8Array((side + 1) * side).fill(255);
  for (let y = 0; y < side; y++) {
    pixels[y * (side + 1)] = 0; // Each line starts with its filter: none.
    const row = rows[Math.floor(y / scale) - margin];
    for (let x = 0; row && x < side; x++) if (row[Math.floor(x / scale) - margin]) pixels[y * (side + 1) + 1 + x] = 0;
  }
  const packed = new Response(pixels).body.pipeThrough(new CompressionStream("deflate"));
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, side);
  new DataView(header.buffer).setUint32(4, side);
  header[8] = 8; // Eight bits a pixel, grey.
  return new Blob([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header),
    chunk("IDAT", new Uint8Array(await new Response(packed).arrayBuffer())), chunk("IEND", new Uint8Array()),
  ]).arrayBuffer();
}
