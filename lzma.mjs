// Minimal LZMA ("alone" .lzma / .bi5) decoder — a straight port of Igor Pavlov's public-domain LzmaSpec.
// Used for the free historical quote archive files (BID_candles_*.bi5). Input: Uint8Array/Buffer, output: Uint8Array.

const kNumBitModelTotalBits = 11, kBitModelTotal = 1 << kNumBitModelTotalBits, kNumMoveBits = 5;
const initProbs = n => { const a = new Uint16Array(n); a.fill(kBitModelTotal >>> 1); return a; };

class RangeDecoder {
  constructor(buf, pos) {
    this.buf = buf; this.pos = pos; this.range = 0xFFFFFFFF; this.code = 0;
    if (this.byte() !== 0) throw new Error('lzma: bad range coder init');
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.byte()) >>> 0;
    if (this.code === this.range) throw new Error('lzma: corrupted');
  }
  byte() { if (this.pos >= this.buf.length) throw new Error('lzma: unexpected end of input'); return this.buf[this.pos++]; }
  normalize() { if (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | this.byte()) >>> 0; } }
  directBits(n) {
    let res = 0;
    do {
      this.range >>>= 1; this.code = (this.code - this.range) >>> 0;
      const t = 0 - (this.code >>> 31); // 0 or -1
      this.code = (this.code + (this.range & t)) >>> 0;
      res = ((res << 1) + (t + 1)) >>> 0;
      this.normalize();
    } while (--n);
    return res;
  }
  bit(probs, i) {
    const v = probs[i], bound = (this.range >>> kNumBitModelTotalBits) * v;
    let sym;
    if (this.code < bound) { probs[i] = v + ((kBitModelTotal - v) >>> kNumMoveBits); this.range = bound >>> 0; sym = 0; }
    else { probs[i] = v - (v >>> kNumMoveBits); this.code = (this.code - bound) >>> 0; this.range = (this.range - bound) >>> 0; sym = 1; }
    this.normalize();
    return sym;
  }
}
function bitTree(rc, probs, numBits, off = 0) { let m = 1; for (let i = 0; i < numBits; i++) m = (m << 1) + rc.bit(probs, off + m); return m - (1 << numBits); }
function bitTreeReverse(rc, probs, off, numBits) { let m = 1, sym = 0; for (let i = 0; i < numBits; i++) { const b = rc.bit(probs, off + m); m = (m << 1) + b; sym |= b << i; } return sym; }

class LenDecoder {
  constructor() { this.choice = initProbs(2); this.low = initProbs(16 << 3); this.mid = initProbs(16 << 3); this.high = initProbs(256); }
  decode(rc, posState) {
    if (!rc.bit(this.choice, 0)) return bitTree(rc, this.low, 3, posState << 3);
    if (!rc.bit(this.choice, 1)) return 8 + bitTree(rc, this.mid, 3, posState << 3);
    return 16 + bitTree(rc, this.high, 8);
  }
}

export function lzmaDecompress(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.length < 13) throw new Error('lzma: too short');
  let d = buf[0]; if (d >= 9 * 5 * 5) throw new Error('lzma: bad properties');
  const lc = d % 9; d = (d / 9) | 0; const lp = d % 5, pb = (d / 5) | 0;
  let dictSize = (buf[1] | (buf[2] << 8) | (buf[3] << 16) | (buf[4] << 24)) >>> 0; if (dictSize < 4096) dictSize = 4096;
  let unpackSize = 0, sizeDefined = false;
  for (let i = 0; i < 8; i++) { const b = buf[5 + i]; if (b !== 0xFF) sizeDefined = true; unpackSize += b * 2 ** (8 * i); }
  if (!sizeDefined) unpackSize = -1;
  const rc = new RangeDecoder(buf, 13);
  // output window = the whole output (archive files are small)
  let out = new Uint8Array(unpackSize > 0 ? unpackSize : Math.max(1 << 16, buf.length * 8)), outPos = 0;
  const put = b => { if (outPos >= out.length) { const n = new Uint8Array(out.length * 2); n.set(out); out = n; } out[outPos++] = b; };
  const getByte = dist => out[outPos - dist];
  const literalProbs = initProbs(0x300 << (lc + lp));
  const posSlot = []; for (let i = 0; i < 4; i++) posSlot.push(initProbs(1 << 6));
  const posDecoders = initProbs(1 + 114), align = initProbs(1 << 4);
  const isMatch = initProbs(12 << 4), isRep = initProbs(12), isRepG0 = initProbs(12), isRepG1 = initProbs(12), isRepG2 = initProbs(12), isRep0Long = initProbs(12 << 4);
  const lenDec = new LenDecoder(), repLenDec = new LenDecoder();
  let rep0 = 0, rep1 = 0, rep2 = 0, rep3 = 0, state = 0;
  const pbMask = (1 << pb) - 1, lpMask = (1 << lp) - 1;
  const decodeLiteral = () => {
    const prevByte = outPos > 0 ? out[outPos - 1] : 0;
    const litState = ((outPos & lpMask) << lc) + (prevByte >>> (8 - lc));
    const off = 0x300 * litState;
    let sym = 1;
    if (state >= 7) {
      let matchByte = getByte(rep0 + 1);
      do {
        const matchBit = (matchByte >>> 7) & 1; matchByte <<= 1;
        const bit = rc.bit(literalProbs, off + ((1 + matchBit) << 8) + sym);
        sym = (sym << 1) | bit;
        if (matchBit !== bit) break;
      } while (sym < 0x100);
    }
    while (sym < 0x100) sym = (sym << 1) | rc.bit(literalProbs, off + sym);
    put(sym - 0x100);
  };
  const decodeDistance = len => {
    let lenState = len; if (lenState > 3) lenState = 3;
    const ps = bitTree(rc, posSlot[lenState], 6);
    if (ps < 4) return ps;
    const numDirect = (ps >>> 1) - 1;
    let dist = ((2 | (ps & 1)) << numDirect) >>> 0;
    if (ps < 14) dist = (dist + bitTreeReverse(rc, posDecoders, dist - ps, numDirect)) >>> 0;
    else { dist = (dist + ((rc.directBits(numDirect - 4) << 4) >>> 0)) >>> 0; dist = (dist + bitTreeReverse(rc, align, 0, 4)) >>> 0; }
    return dist;
  };
  for (;;) {
    if (unpackSize >= 0 && outPos >= unpackSize) break;
    const posState = outPos & pbMask;
    if (!rc.bit(isMatch, (state << 4) + posState)) {
      decodeLiteral();
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let len;
    if (rc.bit(isRep, state)) {
      if (outPos === 0) throw new Error('lzma: data error');
      if (!rc.bit(isRepG0, state)) {
        if (!rc.bit(isRep0Long, (state << 4) + posState)) { state = state < 7 ? 9 : 11; put(getByte(rep0 + 1)); continue; }
      } else {
        let dist;
        if (!rc.bit(isRepG1, state)) dist = rep1;
        else { if (!rc.bit(isRepG2, state)) dist = rep2; else { dist = rep3; rep3 = rep2; } rep2 = rep1; }
        rep1 = rep0; rep0 = dist;
      }
      len = repLenDec.decode(rc, posState);
      state = state < 7 ? 8 : 11;
    } else {
      rep3 = rep2; rep2 = rep1; rep1 = rep0;
      len = lenDec.decode(rc, posState);
      state = state < 7 ? 7 : 10;
      rep0 = decodeDistance(len);
      if (rep0 === 0xFFFFFFFF) break; // end marker
      if (rep0 >= dictSize || rep0 >= outPos) throw new Error('lzma: distance out of range');
    }
    len += 2;
    for (let i = 0; i < len; i++) { if (unpackSize >= 0 && outPos >= unpackSize) break; put(getByte(rep0 + 1)); }
  }
  return out.subarray(0, outPos);
}
