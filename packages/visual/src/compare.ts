import { resize } from "./frame";
import { compareImages, diffHeatmap, type PngImage } from "./png";

// A difference region in comp pixels. kind is a hint from the cells' detail:
// "missing" = the reference has detail the render lacks, "extra" = the
// reverse, "color" = similar detail in a different color, "shape" = similar
// detail and color that does not line up (offset, size or form).
export interface DifferenceRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  kind: "missing" | "extra" | "color" | "shape";
  referenceColor: string;
  renderColor: string;
}
export interface FrameComparison {
  /** 100 × (1 − mean absolute channel error); for tracking progress between passes. */
  similarity: number;
  meanAbsoluteError: number;
  /** Share of pixels whose largest channel differs by more than CHANGED_DELTA. */
  changedPixelRatio: number;
  aspectMismatch: boolean;
  regions: DifferenceRegion[];
  /** Reference | render | difference (red), side by side at the compared size. */
  review: PngImage;
}
export const CHANGED_DELTA = 32;
const GRID = 16,
  FLAG = 0.1,
  MAX_REGIONS = 8;

// Reference alpha shows the comp background, as AE's matted render does.
function overBackground(image: PngImage, background: number[]): PngImage {
  const pixels = new Uint8Array(image.pixels.length);
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = (image.pixels[index + 3] ?? 255) / 255;
    for (let channel = 0; channel < 3; channel++)
      pixels[index + channel] = Math.round(
        (image.pixels[index + channel] ?? 0) * alpha + (background[channel] ?? 0) * (1 - alpha)
      );
    pixels[index + 3] = 255;
  }
  return { width: image.width, height: image.height, pixels };
}
const hex = (rgb: number[]) =>
  "#" +
  rgb
    .map((value) => Math.round(value).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
interface Cell {
  reference: number[];
  render: number[];
  referenceSpread: number;
  renderSpread: number;
  detail: number;
  pixels: number;
}

/**
 * Compares a reference image with an opaque render. The reference is
 * composited over the comp background (0–255 RGB) and stretched to the render
 * size; scale converts compared pixels to comp pixels.
 */
export function compareFrames(
  referenceImage: PngImage,
  render: PngImage,
  background: number[],
  scale = 1
): FrameComparison {
  const { width, height } = render;
  const reference = resize(overBackground(referenceImage, background), width, height);
  const stats = compareImages(reference, render, {
    changedPixelDelta: CHANGED_DELTA,
    maximumChangedPixelRatio: 1,
    maximumMeanAbsoluteError: 1
  });
  const size = Math.max(2, Math.ceil(Math.max(width, height) / GRID)),
    columns = Math.ceil(width / size),
    rows = Math.ceil(height / size);
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const sums = [0, 0, 0, 0, 0, 0],
        luma = [0, 0, 0, 0];
      let detail = 0,
        count = 0;
      for (let y = row * size; y < Math.min(height, (row + 1) * size); y++)
        for (let x = column * size; x < Math.min(width, (column + 1) * size); x++) {
          const at = (y * width + x) * 4;
          let worst = 0;
          for (let channel = 0; channel < 3; channel++) {
            const a = reference.pixels[at + channel]!,
              b = render.pixels[at + channel]!;
            sums[channel]! += a;
            sums[channel + 3]! += b;
            worst = Math.max(worst, Math.abs(a - b));
          }
          const la =
              (reference.pixels[at]! + reference.pixels[at + 1]! + reference.pixels[at + 2]!) / 3,
            lb = (render.pixels[at]! + render.pixels[at + 1]! + render.pixels[at + 2]!) / 3;
          luma[0]! += la;
          luma[1]! += la * la;
          luma[2]! += lb;
          luma[3]! += lb * lb;
          detail += worst / 255;
          count++;
        }
      const spread = (sum: number, squares: number) =>
        Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2)) / 255;
      cells.push({
        reference: sums.slice(0, 3).map((value) => value / count),
        render: sums.slice(3).map((value) => value / count),
        referenceSpread: spread(luma[0]!, luma[1]!),
        renderSpread: spread(luma[2]!, luma[3]!),
        detail: detail / count,
        pixels: count
      });
    }
  const seen = new Set<number>(),
    found: (DifferenceRegion & { weight: number })[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (seen.has(start) || cells[start]!.detail < FLAG) continue;
    const members: number[] = [],
      stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const index = stack.pop()!;
      members.push(index);
      const row = Math.floor(index / columns),
        column = index % columns;
      for (const [r, c] of [
        [row - 1, column],
        [row + 1, column],
        [row, column - 1],
        [row, column + 1]
      ] as const) {
        const next = r * columns + c;
        if (r < 0 || c < 0 || r >= rows || c >= columns || seen.has(next)) continue;
        if (cells[next]!.detail < FLAG) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    let pixels = 0,
      weight = 0,
      referenceSpread = 0,
      renderSpread = 0;
    const reference = [0, 0, 0],
      rendered = [0, 0, 0];
    let top = rows,
      left = columns,
      bottom = 0,
      right = 0;
    for (const index of members) {
      const cell = cells[index]!,
        row = Math.floor(index / columns),
        column = index % columns;
      top = Math.min(top, row);
      left = Math.min(left, column);
      bottom = Math.max(bottom, row + 1);
      right = Math.max(right, column + 1);
      pixels += cell.pixels;
      weight += cell.detail * cell.pixels;
      referenceSpread += cell.referenceSpread * cell.pixels;
      renderSpread += cell.renderSpread * cell.pixels;
      for (let channel = 0; channel < 3; channel++) {
        reference[channel]! += cell.reference[channel]! * cell.pixels;
        rendered[channel]! += cell.render[channel]! * cell.pixels;
      }
    }
    const average = (values: number[]) => values.map((value) => value / pixels);
    referenceSpread /= pixels;
    renderSpread /= pixels;
    const referenceColor = average(reference),
      renderColor = average(rendered);
    const colorDelta =
      Math.max(...referenceColor.map((value, channel) => Math.abs(value - renderColor[channel]!))) /
      255;
    const kind =
      referenceSpread > renderSpread * 1.5 + 0.03
        ? "missing"
        : renderSpread > referenceSpread * 1.5 + 0.03
          ? "extra"
          : colorDelta > 0.08
            ? "color"
            : "shape";
    const x = Math.round(left * size * scale),
      y = Math.round(top * size * scale);
    found.push({
      x,
      y,
      width: Math.round(Math.min(width, right * size) * scale) - x,
      height: Math.round(Math.min(height, bottom * size) * scale) - y,
      score: Math.round((weight / pixels) * 100) / 100,
      kind,
      referenceColor: hex(referenceColor),
      renderColor: hex(renderColor),
      weight
    });
  }
  return {
    similarity: Math.round((1 - stats.meanAbsoluteError) * 1000) / 10,
    meanAbsoluteError: Math.round(stats.meanAbsoluteError * 10000) / 10000,
    changedPixelRatio: Math.round(stats.changedPixelRatio * 10000) / 10000,
    aspectMismatch:
      Math.abs(referenceImage.width / referenceImage.height - width / height) / (width / height) >
      0.01,
    regions: found
      .sort((a, b) => b.weight - a.weight)
      .slice(0, MAX_REGIONS)
      .map(({ weight: _weight, ...region }) => region),
    review: diffHeatmap(reference, render, CHANGED_DELTA)
  };
}
