import { decodePng, encodePng, type PngImage } from "./png";

export interface PreparedFrame {
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  png: Uint8Array;
}
// AE's saveFrameToPng writes premultiplied RGBA. Composite over the comp
// background (0-1 RGB) so the AI sees what the comp viewer shows.
export function compositeOnBackground(image: PngImage, background: number[]): PngImage {
  const pixels = new Uint8Array(image.pixels.length);
  const bg = [0, 1, 2].map((channel) =>
    Math.round(Math.min(1, Math.max(0, background[channel] ?? 0)) * 255)
  );
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = (image.pixels[index + 3] ?? 0) / 255;
    for (let channel = 0; channel < 3; channel++)
      pixels[index + channel] = Math.min(
        255,
        Math.round((image.pixels[index + channel] ?? 0) + bg[channel]! * (1 - alpha))
      );
    pixels[index + 3] = 255;
  }
  return { width: image.width, height: image.height, pixels };
}
// Area-average downscale so the longest side is at most maxSize (never upscales).
export function downscale(image: PngImage, maxSize: number): PngImage {
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  if (scale === 1) return image;
  const width = Math.max(1, Math.round(image.width * scale)),
    height = Math.max(1, Math.round(image.height * scale));
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * image.height) / height),
      bottom = Math.max(top + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * image.width) / width),
        right = Math.max(left + 1, Math.floor(((x + 1) * image.width) / width));
      const sum = [0, 0, 0, 0];
      for (let sy = top; sy < bottom; sy++)
        for (let sx = left; sx < right; sx++) {
          const offset = (sy * image.width + sx) * 4;
          for (let channel = 0; channel < 4; channel++)
            sum[channel]! += image.pixels[offset + channel] ?? 0;
        }
      const count = (bottom - top) * (right - left),
        target = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++)
        pixels[target + channel] = Math.round(sum[channel]! / count);
    }
  }
  return { width, height, pixels };
}
export function prepareFrame(
  png: Uint8Array,
  background: number[],
  maxSize: number
): PreparedFrame {
  const decoded = decodePng(png);
  const image = downscale(compositeOnBackground(decoded, background), maxSize);
  return {
    width: image.width,
    height: image.height,
    sourceWidth: decoded.width,
    sourceHeight: decoded.height,
    png: encodePng(image)
  };
}
