import {
  agentError,
  sceneProblem,
  type ColorRole,
  type Pair,
  type PlanOperation,
  type SceneColor,
  type SceneElement,
  type SceneSpec,
  type StylePreset
} from "@ae-motion-agent/contracts";
import { MotionAgentError } from "./errors";
import { expandRigs } from "./rigs";
import { curveKeys } from "./curves";

export interface StyleDefinition {
  palette: Record<ColorRole, string>;
  // Exact PostScript names in preference order; the first installed one wins.
  display: string[];
  body: string[];
}
export const STYLES: Record<StylePreset, StyleDefinition> = {
  midnight: {
    palette: {
      background: "#0E0F14",
      text: "#F5F5F7",
      muted: "#9AA0AE",
      accent: "#6C8CFF",
      accent2: "#FF6B8B"
    },
    display: ["Geist-Bold", "Inter-Bold", "Arial-BoldMT"],
    body: ["Geist-Regular", "Inter-Regular", "ArialMT"]
  },
  daylight: {
    palette: {
      background: "#F7F6F2",
      text: "#16161A",
      muted: "#6B6B76",
      accent: "#2F6BFF",
      accent2: "#FF8A3D"
    },
    display: ["Geist-Bold", "Inter-Bold", "Arial-BoldMT"],
    body: ["Geist-Regular", "Inter-Regular", "ArialMT"]
  },
  bold: {
    palette: {
      background: "#111111",
      text: "#FFFFFF",
      muted: "#BDBDBD",
      accent: "#FFD400",
      accent2: "#FF3B30"
    },
    display: ["BebasNeue-Regular", "Bahnschrift-Bold", "Impact", "Arial-BoldMT"],
    body: ["Bahnschrift", "ArialMT"]
  },
  pastel: {
    palette: {
      background: "#FFF4EC",
      text: "#2B2440",
      muted: "#7E7591",
      accent: "#8E7CFF",
      accent2: "#FF9FB2"
    },
    display: ["Geist-SemiBold", "Bahnschrift-SemiBold", "Arial-BoldMT"],
    body: ["Geist-Regular", "Bahnschrift", "ArialMT"]
  },
  mono: {
    palette: {
      background: "#000000",
      text: "#FFFFFF",
      muted: "#8A8A8A",
      accent: "#FFFFFF",
      accent2: "#8A8A8A"
    },
    display: ["Geist-Bold", "Arial-BoldMT"],
    body: ["Geist-Regular", "ArialMT"]
  }
};
export const DEFAULT_SAFE_MARGIN = 0.05;
// Rough text box before AE measures it; the build's fit pass corrects it.
export function estimateTextBox(
  text: string,
  size: number
): { width: number; height: number; baseline: number } {
  const lines = text.split(/\r\n|\r|\n/);
  const longest = Math.max(...lines.map((line) => line.length));
  const height = size * 0.72 + (lines.length - 1) * size * 1.2;
  return { width: Math.max(1, longest) * size * 0.56, height, baseline: size * 0.72 - height / 2 };
}
export interface SafeArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export function safeArea(size: Pair, margin: number): SafeArea {
  return {
    left: size[0] * margin,
    top: size[1] * margin,
    right: size[0] * (1 - margin),
    bottom: size[1] * (1 - margin)
  };
}
export interface SceneTextFit {
  id: string;
  // Comp-space target box the measured text must fit and align to.
  maxWidth: number;
  align: { h: "left" | "center" | "right"; v: "top" | "center" | "bottom" } | null;
  center: Pair;
  offset: Pair;
  size: number;
  parent: string | null;
  positionKeyed: boolean;
}
export interface CompiledScene {
  style: StylePreset;
  comp: PlanOperation;
  operations: PlanOperation[];
  // Element id that produced each operation (for error messages).
  owners: string[];
  fonts: Record<string, string>;
  texts: SceneTextFit[];
  safe: SafeArea;
}
function fail(
  message: string,
  code: "VALIDATION_FAILED" | "FONT_MISSING" = "VALIDATION_FAILED"
): never {
  throw new MotionAgentError(
    agentError(code, message, { hint: "Correct the SceneSpec; nothing was changed." })
  );
}
function color(
  value: SceneColor | undefined,
  fallback: ColorRole,
  palette: Record<ColorRole, string>
): string {
  const chosen = value ?? fallback;
  return chosen.startsWith("#") ? chosen.toUpperCase() : palette[chosen as ColorRole];
}
function extent(element: SceneElement, compSize: Pair): Pair {
  if (element.type === "text") {
    const box = estimateTextBox(element.text, element.size);
    return [box.width, box.height];
  }
  if (element.type === "shape") {
    if (element.shape === "path") {
      const xs = element.geometry.vertices.map((point) => point[0]),
        ys = element.geometry.vertices.map((point) => point[1]);
      return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    }
    if (element.shape === "polygon") return [element.radius * 2, element.radius * 2];
    return element.size;
  }
  if (element.type === "solid") return element.size ?? compSize;
  if (element.type === "image") return element.size ?? [0, 0];
  return [0, 0];
}
// Comp-space center from the layout: explicit position, or alignment inside
// the safe area using the element's (estimated) extent, plus offset.
function center(element: SceneElement, compSize: Pair, safe: SafeArea): Pair {
  const layout = element.layout;
  const offset = layout?.offset ?? [0, 0];
  if (layout?.position) return [layout.position[0] + offset[0], layout.position[1] + offset[1]];
  if (!layout?.align) return [compSize[0] / 2 + offset[0], compSize[1] / 2 + offset[1]];
  const [width, height] = extent(element, compSize);
  const x =
    layout.align.h === "left"
      ? safe.left + width / 2
      : layout.align.h === "right"
        ? safe.right - width / 2
        : compSize[0] / 2;
  const y =
    layout.align.v === "top"
      ? safe.top + height / 2
      : layout.align.v === "bottom"
        ? safe.bottom - height / 2
        : compSize[1] / 2;
  return [x + offset[0], y + offset[1]];
}
const round = (value: number) => Math.round(value * 100) / 100;
// Deterministic SceneSpec -> plans. `fonts` are the installed PostScript names.
export function compileScene(spec: unknown, fonts: string[]): CompiledScene {
  const issue = sceneProblem(spec);
  if (issue) throw new MotionAgentError(issue);
  const scene = expandRigs(spec as SceneSpec);
  const expanded = sceneProblem(scene);
  if (expanded)
    throw new MotionAgentError({
      ...expanded,
      message: "After rig expansion: " + expanded.message
    });
  const style = scene.style ?? "midnight";
  const definition = STYLES[style];
  const palette = definition.palette;
  const installed = new Set(fonts);
  const pick = (role: "display" | "body") => {
    const font = definition[role].find((name) => installed.has(name));
    if (!font) fail("No installed " + role + " font for style " + style + ".", "FONT_MISSING");
    return font;
  };
  const size = scene.comp.size;
  const safe = safeArea(size, scene.safeMargin ?? DEFAULT_SAFE_MARGIN);
  const elements = new Map(scene.elements.map((element) => [element.id, element]));
  const keyed = new Set(
    scene.animations
      .filter((animation) => animation.property === "position")
      .map((animation) => animation.target)
  );
  // Value each layer's position is created with (text: baseline point).
  const placed = new Map<string, Pair>();
  const centers = new Map<string, Pair>();
  for (const element of scene.elements) {
    const point = center(element, size, safe);
    centers.set(element.id, point);
    placed.set(
      element.id,
      element.type === "text"
        ? [point[0], point[1] + estimateTextBox(element.text, element.size).baseline]
        : point
    );
  }
  const local = (element: SceneElement): Pair => {
    const own = placed.get(element.id)!;
    if (!element.parent) return [round(own[0]), round(own[1])];
    const parent = placed.get(element.parent)!;
    return [round(own[0] - parent[0]), round(own[1] - parent[1])];
  };
  const operations: PlanOperation[] = [];
  const owners: string[] = [];
  const chosenFonts: Record<string, string> = {};
  const texts: SceneTextFit[] = [];
  const add = (owner: string, op: PlanOperation) => {
    operations.push(op);
    owners.push(owner);
  };
  for (const element of scene.elements) {
    const name = element.name ?? element.id;
    const position = local(element);
    if (element.type === "text") {
      const font = element.font ?? pick(element.role ?? "body");
      if (element.font && !installed.has(element.font))
        fail(
          'Font "' + element.font + '" is not installed (element ' + element.id + ").",
          "FONT_MISSING"
        );
      chosenFonts[element.id] = font;
      add(element.id, {
        op: "createText",
        ref: element.id,
        name,
        text: element.text,
        style: { font, size: element.size, fill: color(element.fill, "text", palette) },
        position
      });
      texts.push({
        id: element.id,
        maxWidth: Math.min(element.maxWidth ?? Infinity, safe.right - safe.left),
        align: element.layout?.align ?? null,
        center: centers.get(element.id)!,
        offset: element.layout?.offset ?? [0, 0],
        size: element.size,
        parent: element.parent ?? null,
        positionKeyed: keyed.has(element.id)
      });
    } else if (element.type === "shape") {
      const fill = color(element.fill, "accent", palette);
      if (element.shape === "path")
        add(element.id, {
          op: "createShape",
          ref: element.id,
          name,
          shape: "path",
          geometry: element.geometry,
          fill,
          position
        });
      else if (element.shape === "polygon")
        add(element.id, {
          op: "createShape",
          ref: element.id,
          name,
          shape: "polygon",
          points: element.points,
          radius: element.radius,
          fill,
          position
        });
      else
        add(element.id, {
          op: "createShape",
          ref: element.id,
          name,
          shape: element.shape,
          size: element.size,
          fill,
          position
        });
    } else if (element.type === "solid")
      add(element.id, {
        op: "createSolid",
        ref: element.id,
        name,
        size: element.size ?? size,
        fill: color(element.fill, "background", palette),
        position
      });
    else if (element.type === "image")
      add(element.id, {
        op: "createImage",
        ref: element.id,
        name,
        file: element.file,
        position,
        ...(element.size ? { size: element.size } : {})
      });
    else add(element.id, { op: "createNull", ref: element.id, name, position });
  }
  // Shape outlines/transparency: plan shapes hold path [1,1] and fill [1,2].
  for (const element of scene.elements) {
    if (element.type !== "shape") continue;
    if (element.fillOpacity !== undefined)
      add(element.id, {
        op: "setFill",
        layer: { ref: element.id },
        vector: [1, 2],
        fill: { opacity: element.fillOpacity }
      });
    if (element.stroke)
      add(element.id, {
        op: "setStroke",
        layer: { ref: element.id },
        group: [1],
        index: 3,
        stroke: { color: color(element.stroke.color, "text", palette), width: element.stroke.width }
      });
  }
  for (const element of scene.elements)
    if (element.parent && elements.has(element.parent))
      add(element.id, {
        op: "setParent",
        layer: { ref: element.id },
        parent: { ref: element.parent }
      });
  for (const animation of scene.animations)
    add(animation.target, {
      op: "setKeyframes",
      layer: { ref: animation.target },
      property: animation.property,
      keys: curveKeys(animation)
    });
  return {
    style,
    comp: {
      op: "createComp",
      ref: "scene",
      name: scene.comp.name,
      size,
      frameRate: scene.comp.frameRate,
      durationFrames: scene.comp.durationFrames,
      background: color(scene.comp.background, "background", palette)
    },
    operations,
    owners,
    fonts: chosenFonts,
    texts,
    safe
  };
}
