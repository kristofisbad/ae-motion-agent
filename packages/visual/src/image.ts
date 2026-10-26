import { decode as decodeJpegData } from "jpeg-js";
import { decodePng, MAX_PNG_INPUT_BYTES, MAX_PNG_PIXELS, type PngImage } from "./png";

// Reference images: PNG or baseline/progressive JPEG, chosen by signature, with
// the PNG decoder's size limits applied to both.
export function decodeImage(data: Uint8Array): PngImage {
  if (data[0] === 0x89 && data[1] === 0x50) return decodePng(data);
  if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error("The image is not a PNG or JPEG file.");
  if (data.byteLength > MAX_PNG_INPUT_BYTES) throw new Error("The image file is too large.");
  const decoded = decodeJpegData(data, {
    useTArray: true,
    formatAsRGBA: true,
    maxResolutionInMP: MAX_PNG_PIXELS / 1024 / 1024,
    maxMemoryUsageInMB: 512
  });
  return { width: decoded.width, height: decoded.height, pixels: decoded.data };
}
