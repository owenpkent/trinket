import { buildRampLut, hexToRgb, rgbToHex } from '../../src/sdk/color';

const VALID = /^\s*#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\s*$/;

// Color strings from toy definitions and the color picker. Total by design: bad
// input falls back to white, and a valid 6-digit color round trips exactly.
export function fuzz(data: Uint8Array): void {
  const text = new TextDecoder().decode(data);
  const rgb = hexToRgb(text);
  if (rgb.length !== 3 || !rgb.every((c) => Number.isFinite(c) && c >= 0 && c <= 1)) {
    throw new Error(`hexToRgb gave ${JSON.stringify(rgb)} for ${JSON.stringify(text)}`);
  }
  const match = VALID.exec(text);
  if (!match) {
    if (rgb[0] !== 1 || rgb[1] !== 1 || rgb[2] !== 1) {
      throw new Error(`invalid ${JSON.stringify(text)} did not give white`);
    }
  } else if (match[1].length === 6) {
    const back = rgbToHex(...rgb);
    if (back !== '#' + match[1].toLowerCase()) {
      throw new Error(`round trip ${JSON.stringify(text)} -> ${back}`);
    }
  }
  const lut = buildRampLut(text.split(/[,\s]+/).slice(0, 8));
  if (!(lut instanceof Uint32Array) || lut.length !== 256) throw new Error('bad ramp LUT');
}
