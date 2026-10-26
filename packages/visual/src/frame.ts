import { decodePng, encodePng, type PngImage } from "./png";

export interface PreparedFrame {
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  png: Uint8Array;
}
// AE's saveFrameToPng mattes color with the comp background (transparent
// pixels carry the background RGB at alpha 0; verified on AE 26.5 16-bit
// output), so the RGB already shows what the comp viewer shows: keep it opaque.
export function flattenMatted(image: PngImage): PngImage {
  const pixels = new Uint8Array(image.pixels);
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
  return { width: image.width, height: image.height, pixels };
}
// Area-average resample to an exact size (nearest pixel when upscaling).
export function resize(image: PngImage, width: number, height: number): PngImage {
  if (width === image.width && height === image.height) return image;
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
// Area-average downscale so the longest side is at most maxSize (never upscales).
export function downscale(image: PngImage, maxSize: number): PngImage {
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  if (scale === 1) return image;
  return resize(
    image,
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale))
  );
}
export function prepareFrame(png: Uint8Array, maxSize: number): PreparedFrame {
  const decoded = decodePng(png);
  const image = downscale(flattenMatted(decoded), maxSize);
  return {
    width: image.width,
    height: image.height,
    sourceWidth: decoded.width,
    sourceHeight: decoded.height,
    png: encodePng(image)
  };
}
