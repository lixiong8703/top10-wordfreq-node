// Fastest Top-10 Word Frequency Sprint in Node (make.fun entry).
// Plain JavaScript in a .ts file: Node 22 runs it with type stripping.
// Reads the single <id>.in in MAKEFUN_INPUT_DIR (or /input), writes the
// top 10 words to <id>.out in MAKEFUN_OUTPUT_DIR (or /output).
//
// One pass over the input bytes with a custom open-addressing hash table:
// - words up to 10 letters pack exactly into one number (5 bits per letter
//   plus a leading marker, below 2^51), so key equality is word equality
//   and no string is allocated per occurrence;
// - longer words are hashed (4 bytes at a time) and, on a hash-and-length
//   match, compared in full with the stored first occurrence, so distinct
//   words are never merged by a hash collision and no word is truncated;
// - counts are Uint32, exact well past 65,535; "constructor" is a plain key;
// - the top 10 come from a partial scan over distinct words only, count
//   first and lexicographic byte order only to break ties (a JS byte loop
//   for short words, native memcmp only for long ones, whose call overhead
//   otherwise dominates tie-heavy inputs).
// Table sizing (initial capacity ~ file size / 10, grow at 55% load) and
// the split scan loop were picked by benchmarking against a Map-of-strings
// counter, a packed-key Map, a trie and a regex-split baseline on profiles
// matching the published hidden-test shapes.
const fs = require('fs');

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function bytesEqual(buf, a, b, len) {
  if (len > 32) return buf.compare(buf, b, b + len, a, a + len) === 0;
  for (let k = 0; k < len; k++) if (buf[a + k] !== buf[b + k]) return false;
  return true;
}

// Lexicographic byte order: negative when word A sorts before word B,
// a word that begins another coming first.
function lexCompare(buf, aStart, aLen, bStart, bLen) {
  if (aLen > 32 && bLen > 32) {
    return buf.compare(buf, bStart, bStart + bLen, aStart, aStart + aLen);
  }
  const m = aLen < bLen ? aLen : bLen;
  for (let k = 0; k < m; k++) {
    const d = buf[aStart + k] - buf[bStart + k];
    if (d !== 0) return d;
  }
  return aLen - bLen;
}

function solve(buf) {
  const n = buf.length;
  let cap = 16384;
  while (cap < n / 10 && cap < 262144) cap <<= 1;
  let mask = cap - 1;
  let keys = new Float64Array(cap); // packed word, or 2^52 + hash for long words; 0 = empty
  let starts = new Uint32Array(cap);
  let lens = new Uint32Array(cap);
  let counts = new Uint32Array(cap);
  let distinctIdx = new Uint32Array(1024);
  let distinct = 0;

  function mix(pack) {
    let h = Math.imul(pack | 0, 0x9e3779b1);
    if (pack > 4294967295) h ^= Math.imul((pack / 4294967296) | 0, 0x85ebca6b);
    h ^= h >>> 15;
    return h;
  }

  function grow() {
    const oldKeys = keys, oldStarts = starts, oldLens = lens, oldCounts = counts;
    cap <<= 1;
    mask = cap - 1;
    keys = new Float64Array(cap);
    starts = new Uint32Array(cap);
    lens = new Uint32Array(cap);
    counts = new Uint32Array(cap);
    for (let d = 0; d < distinct; d++) {
      const oi = distinctIdx[d];
      const len = oldLens[oi];
      const key = oldKeys[oi];
      let idx = (len <= 10 ? mix(key) : key - 4503599627370496) & mask;
      while (keys[idx] !== 0) idx = (idx + 1) & mask;
      keys[idx] = key;
      starts[idx] = oldStarts[oi];
      lens[idx] = len;
      counts[idx] = oldCounts[oi];
      distinctIdx[d] = idx;
    }
  }

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let pack = 1;
    let cnt = 0;
    while (cnt < 10 && i < n) {
      c = buf[i];
      if (c < 97 || c > 122) break;
      pack = pack * 32 + (c - 96);
      cnt++;
      i++;
    }
    if (cnt === 10 && i < n && buf[i] >= 97 && buf[i] <= 122) {
      do { i++; } while (i < n && buf[i] >= 97 && buf[i] <= 122);
    }
    const len = i - start;

    let key, idx;
    if (len <= 10) {
      key = pack;
      idx = mix(pack) & mask;
    } else {
      let h = (0x811c9dc5 ^ len) | 0;
      let k = start;
      const end4 = i - 3;
      for (; k < end4; k += 4) h = Math.imul(h ^ buf.readUInt32LE(k), 0x01000193);
      for (; k < i; k++) h = Math.imul(h ^ buf[k], 0x01000193);
      key = (h >>> 0) + 4503599627370496; // 2^52: disjoint from packed keys, never 0
      idx = h & mask;
    }

    for (;;) {
      const k = keys[idx];
      if (k === 0) {
        if (distinct + 1 > cap * 0.55) {
          grow();
          idx = (len <= 10 ? mix(key) : key - 4503599627370496) & mask;
          let found = false;
          while (keys[idx] !== 0) {
            if (keys[idx] === key &&
                (len <= 10 || (lens[idx] === len &&
                  bytesEqual(buf, start, starts[idx], len)))) {
              found = true;
              break;
            }
            idx = (idx + 1) & mask;
          }
          if (found) { counts[idx]++; break; }
        }
        keys[idx] = key;
        starts[idx] = start;
        lens[idx] = len;
        counts[idx] = 1;
        if (distinct === distinctIdx.length) {
          const nd = new Uint32Array(distinctIdx.length * 2);
          nd.set(distinctIdx);
          distinctIdx = nd;
        }
        distinctIdx[distinct++] = idx;
        break;
      }
      if (k === key &&
          (len <= 10 || (lens[idx] === len &&
            bytesEqual(buf, start, starts[idx], len)))) {
        counts[idx]++;
        break;
      }
      idx = (idx + 1) & mask;
    }
  }

  // Partial selection: keep the best 10 distinct words, sorted by count
  // descending then word ascending; lexicographic comparison runs only
  // when counts tie, so a large vocabulary is never fully sorted.
  const top = [];
  for (let d = 0; d < distinct; d++) {
    const idx = distinctIdx[d];
    const c = counts[idx];
    if (top.length === 10) {
      const last = top[9];
      if (c < counts[last]) continue;
      if (c === counts[last] &&
          lexCompare(buf, starts[idx], lens[idx], starts[last], lens[last]) > 0) continue;
    }
    let j = top.length;
    while (j > 0) {
      const o = top[j - 1];
      if (counts[o] > c) break;
      if (counts[o] === c &&
          lexCompare(buf, starts[o], lens[o], starts[idx], lens[idx]) < 0) break;
      j--;
    }
    top.splice(j, 0, idx);
    if (top.length > 10) top.length = 10;
  }

  let out = '';
  for (let t = 0; t < top.length; t++) {
    const idx = top[t];
    out += buf.toString('latin1', starts[idx], starts[idx] + lens[idx]) +
           ' ' + counts[idx] + '\n';
  }
  return out;
}

const names = fs.readdirSync(inputDir);
for (let f = 0; f < names.length; f++) {
  const name = names[f];
  if (!name.endsWith('.in')) continue;
  const buf = fs.readFileSync(inputDir + '/' + name);
  const out = solve(buf);
  const outPath = outputDir + '/' + name.slice(0, -3) + '.out';
  try {
    fs.writeFileSync(outPath, out);
  } catch (e) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outPath, out);
  }
}
