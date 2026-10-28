// Font search for ae_list_fonts (Stage 10): families with their styles, several
// alternatives per query ("optima|marcellus|gill"), and near names when nothing
// matches, so one call answers what used to take one guess per call.
export interface InstalledFont {
  postScriptName: string;
  familyName: string;
  styleName: string;
}
export interface FontFamily {
  family: string;
  // style -> exact PostScript name for createText/setTextStyle
  styles: Record<string, string>;
}
export interface FontSearch {
  totalFamilies: number;
  matched: number;
  families: FontFamily[];
  suggestions?: string[];
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
function longestCommon(a: string, b: string): number {
  let best = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      let length = 0;
      while (a[i + length] !== undefined && a[i + length] === b[j + length]) length++;
      if (length > best) best = length;
    }
  return best;
}

export function groupFonts(fonts: InstalledFont[]): FontFamily[] {
  const families = new Map<string, FontFamily>();
  for (const font of fonts) {
    // Fonts without family metadata group by their PostScript prefix.
    const family = font.familyName || font.postScriptName.split("-")[0]!;
    const style = font.styleName || font.postScriptName.split("-").slice(1).join("-") || "Regular";
    const entry = families.get(family) ?? { family, styles: {} };
    entry.styles[entry.styles[style] === undefined ? style : font.postScriptName] =
      font.postScriptName;
    families.set(family, entry);
  }
  return [...families.values()].sort((a, b) => a.family.localeCompare(b.family));
}

export function searchFonts(
  fonts: InstalledFont[],
  query: string | undefined,
  limit: number
): FontSearch {
  const families = groupFonts(fonts);
  const wanted = (query ?? "")
    .split(/[|,]/)
    .map(plain)
    .filter((part) => part.length > 0);
  const matches =
    wanted.length === 0
      ? families
      : families.filter((family) => {
          const haystack =
            plain(family.family) + " " + Object.entries(family.styles).flat().map(plain).join(" ");
          return wanted.some((part) => haystack.includes(part));
        });
  const result: FontSearch = {
    totalFamilies: families.length,
    matched: matches.length,
    families: matches.slice(0, limit)
  };
  if (matches.length === 0 && wanted.length > 0) {
    const scored = families
      .map((family) => ({
        family: family.family,
        score: Math.max(...wanted.map((part) => longestCommon(part, plain(family.family))))
      }))
      .filter((entry) => entry.score >= 3)
      .sort((a, b) => b.score - a.score || a.family.localeCompare(b.family));
    result.suggestions = scored.slice(0, 8).map((entry) => entry.family);
  }
  return result;
}
