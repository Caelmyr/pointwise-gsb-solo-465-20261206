// Fixed-length code-table header, stored separately from the tape.
// The tape counts only valid data bits; neither the seal number nor this
// header is part of the 192/191-bit reel budget.
//
// Binary layout (all records fixed width):
//   16 bits : number of distinct grays (uint16 BE, here always 8)
//   per gray, fixed 11 bits:
//       8 bits : gray value (0..255)
//       3 bits : code length (1..5)
// Grays are registered in ascending value order. The actual codewords are
// regenerated canonically from the registered lengths, so the header pins the
// one locked table without embedding variable-length words.

const RECORD_BITS = 11;
const GRAY_BITS = 8;
const LEN_BITS = 3;

const toBits = (value, width) => value.toString(2).padStart(width, '0');
const fromBits = text => parseInt(text, 2);

export function encodeHeader(table, sealId, tapeId) {
  const entries = table.grays.map((gray, i) => ({gray, length: table.lengths[i]}));
  let bits = toBits(entries.length, 16);
  for (const {gray, length} of entries) {
    if (gray < 0 || gray > 255) throw new RangeError('Gray value must fit one byte.');
    if (length < 1 || length > (2 ** LEN_BITS - 1)) throw new RangeError('Code length must fit the fixed length field.');
    bits += toBits(gray, GRAY_BITS) + toBits(length, LEN_BITS);
  }
  return {
    version: 1,
    sealId,
    tapeId,
    entries,
    bits,
    headerBits: bits.length,
  };
}

export function decodeHeader(header) {
  const text = header.bits;
  const count = fromBits(text.slice(0, 16));
  const entries = [];
  let offset = 16;
  for (let i = 0; i < count; i++) {
    const gray = fromBits(text.slice(offset, offset + GRAY_BITS));
    const length = fromBits(text.slice(offset + GRAY_BITS, offset + RECORD_BITS));
    entries.push({gray, length});
    offset += RECORD_BITS;
  }
  if (offset !== text.length) throw new RangeError('Corrupt fixed-width header.');
  return {sealId: header.sealId, tapeId: header.tapeId, entries};
}
