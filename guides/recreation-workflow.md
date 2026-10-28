# Recreation workflow

Use this when the user gives a style frame (a still image) and asks for it as
an editable After Effects scene. The goal is a usable starting point made of
native layers the user can animate, not a pixel-perfect copy. Nothing here
generates images.

## 1. Get the reference file

- You read the image with your own vision. To compare against it, the tool
  needs it as a local PNG or JPEG file: an absolute Windows path such as
  `C:\Users\Name\Desktop\frame.png`. From WSL, map a path with `wslpath -w`.
- If the user only pasted the image, ask for its file path; you can still build
  from what you see and skip the comparison.

## 2. Read the image before building

Write down, briefly:

- **Size and aspect.** Build the comp with the reference's aspect ratio
  (1920×1080 for 16:9; keep the reference size when it is a common one). If
  you do not know it, the first `ae_compare_frames` reports it.
- **Background:** flat color, gradient (approximate with a solid of its main
  color plus a large soft shape if needed) or photo.
- **Elements, back to front:** text (exact words, approximate size in comp
  pixels, weight, color, alignment), shapes (rectangles, rounded cards,
  circles, lines, rings), logos, icons and photos.
- **Positions** as element centers in comp pixels. Measure against the image
  size, then scale to the comp size.
- **Colors** as `#RRGGBB`, sampled from flat areas, not antialiased edges.

## 3. Choose a fallback per element

Use the first option that works and record it on the element as `fallback`:

1. `native`: text, shapes and solids that match closely.
2. `approximation`: a simpler native form (a rounded rect for a complex card,
   a solid for a gradient, an ellipse for a soft glow, a similar installed font
   for a missing one).
3. `image`: only when the user gave a separate file for that element (a logo or
   photo), as an `image` element with its path. Never crop or invent files.
4. `placeholder`: a neutral shape or text labelled with what belongs there
   (for example `name: "Photo placeholder"`), with a warning to the user.

Give every element `confidence`: `high` (clear and matched), `medium`
(approximate size, color or font), `low` (guessed). The build result lists them
under `recreation`; report the medium and low ones to the user.

## 4. Build

- Use one `ae_build_scene` with explicit `#RRGGBB` colors (palette roles fit
  presets, not references), `layout.position` for every element, and
  `maxWidth` on headlines. Pick fonts with one `ae_list_fonts` call listing
  every candidate (`"optima|marcellus|gill sans"`): the closest installed
  family and weight; say which you substituted.
- Give the comp a normal duration (5 seconds unless the user says otherwise),
  never a single frame: AE cannot preview a 1-frame comp and the user may
  animate it later.
- Make it static unless the user asked for motion. If they did, add the
  animation after the layout matches, and compare at a frame where everything
  has settled.

## 5. Compare and correct at most twice

1. Call `ae_compare_frames` with `reference` (the path) and the new comp's
   `compId`, at a settled `frame`.
2. Look at the review image (reference | render | differences in red) and the
   `regions`, largest first. `kind` is a hint: `missing` = something in the
   reference is absent, `extra` = something in the render is not in the
   reference, `color` = right place, wrong color (compare `referenceColor` and
   `renderColor`), `shape` = present but offset, mis-sized or a different form.
3. Fix the biggest problems with one `ae_apply_plan` (inspect the comp first
   for the revision and layer ids), then compare again.
4. Stop after two correction passes, or earlier when `similarity` stops
   improving or the remaining regions are fonts, textures, photos or effects
   you cannot make natively.

Similarity is for tracking progress between passes, not a target: antialiasing,
font differences and photos keep it below 100 even when the result is good.

## 6. Report

Tell the user what was built natively, what was approximated or left as a
placeholder (with the low-confidence elements), the font substitutions, the
final similarity, and how many Ctrl+Z revert the scene and the corrections.
