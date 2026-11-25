// AI-written expressions (decision D15): expression text is data that AE's
// expression engine evaluates, never host script. These guards are
// belt-and-braces on top of the "javascript-1.0" engine requirement; the ES3
// host (batch.jsx expressionTextProblem) mirrors the scanner below and reads
// the same BATCH_CONTRACT.expressions data.
export const EXPRESSION_CONTRACT = {
  maxLength: 4000,
  // Inspection reports the first inspectText characters plus the total length;
  // a failed readback quotes errorText characters of AE's own message.
  inspectText: 500,
  errorText: 300,
  engine: "javascript-1.0",
  // Token matches outside string literals and comments. "$" is the ExtendScript
  // global; #include/@include/@target directives are refused as the characters
  // "#" and "@" outside strings and comments.
  blocked: [
    "system",
    "callSystem",
    "eval",
    "Function",
    "File",
    "Folder",
    "Socket",
    "XMLHttpRequest",
    "require",
    "import",
    "$",
    "app",
    "executeCommand",
    "writeln",
    "prototype",
    "__proto__",
    "constructor"
  ],
  // A "/" after one of these words starts a regular expression, not a division.
  regexKeywords: [
    "return",
    "typeof",
    "case",
    "do",
    "else",
    "in",
    "of",
    "void",
    "delete",
    "new",
    "throw",
    "instanceof",
    "yield",
    "await"
  ],
  // "(" after one of these words opens a condition: a "/" after its ")" is a regex.
  conditionKeywords: ["if", "while", "for", "with"]
} as const;

const NUMBER = /^(?:0[xX][0-9A-Fa-f]+|[0-9]+(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?)/;
function lineTerminator(code: number): boolean {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}
function identStart(c: string): boolean {
  return /[A-Za-z_$]/.test(c);
}
function identPart(c: string): boolean {
  return /[A-Za-z0-9_$]/.test(c);
}
/**
 * Message when the expression text is refused, undefined when it passes. The
 * scanner is deliberately strict: anything it cannot classify with certainty
 * (regular expression literals, template literals, backslash escapes outside
 * strings, \u and \x escapes anywhere) is refused rather than guessed.
 */
export function expressionTextProblem(source: string): string | undefined {
  const limits = EXPRESSION_CONTRACT;
  if (source.length === 0 || source.length > limits.maxLength)
    return "Expressions are 1-" + limits.maxLength + " characters.";
  if (source.includes("\0")) return "Expressions cannot contain NUL characters.";
  const blocked = new Set<string>(limits.blocked);
  const regexWords = new Set<string>(limits.regexKeywords);
  const conditionWords = new Set<string>(limits.conditionKeywords);
  // prev: what ends the previous significant token. "value" allows a division.
  let prev: "none" | "value" | "operator" | "keyword" | "brace" = "none";
  let prevWord = "";
  const parens: boolean[] = [];
  let closedCondition = false;
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i]!;
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === "/") {
      const next = source[i + 1];
      if (next === "/") {
        // A line comment ends at any JS line terminator (LF, CR, U+2028, U+2029).
        i += 2;
        while (i < n && !lineTerminator(source.charCodeAt(i))) i += 1;
        continue;
      }
      if (next === "*") {
        const end = source.indexOf("*/", i + 2);
        if (end < 0) return "Unterminated comment.";
        i = end + 2;
        continue;
      }
      const division =
        (prev === "value" && !closedCondition) || (prev === "keyword" && !regexWords.has(prevWord));
      if (!division)
        return "Regular expression literals are not supported; use plain string and math code.";
      prev = "operator";
      closedCondition = false;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      i += 1;
      for (;;) {
        if (i >= n || source[i] === "\n" || source[i] === "\r") return "Unterminated string.";
        const s = source[i]!;
        if (s === c) break;
        if (s === "\\") {
          const escaped = source[i + 1];
          if (escaped === undefined) return "Unterminated string.";
          if (escaped === "u" || escaped === "x" || escaped === "U" || escaped === "X")
            return "Backslash-u and backslash-x escapes are not supported.";
          i += 2;
          continue;
        }
        i += 1;
      }
      i += 1;
      prev = "value";
      closedCondition = false;
      continue;
    }
    if (source.charCodeAt(i) > 126)
      return "Use plain ASCII outside strings and comments (no other spaces or line separators).";
    if (c === "`") return "Template literals are not supported.";
    if (c === "\\") return "Backslash escapes outside strings are not supported.";
    if (c === "#" || c === "@")
      return "Directives (#include, @include, @target) are not supported.";
    if (identStart(c)) {
      let j = i + 1;
      while (j < n && identPart(source[j]!)) j += 1;
      const word = source.slice(i, j);
      if (blocked.has(word)) return "'" + word + "' is not allowed in expressions.";
      prevWord = word;
      prev = regexWords.has(word) || conditionWords.has(word) ? "keyword" : "value";
      closedCondition = false;
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      // Scan the literal only, so a name chained on it (1..constructor) is checked.
      const j = i + NUMBER.exec(source.slice(i))![0].length;
      if (j < n && identPart(source[j]!))
        return "Numbers must be followed by an operator or space.";
      prev = "value";
      closedCondition = false;
      i = j;
      continue;
    }
    if (c === "(") {
      parens.push(prev === "keyword" && conditionWords.has(prevWord));
      prev = "operator";
      closedCondition = false;
    } else if (c === ")") {
      const condition = parens.pop() ?? false;
      prev = "value";
      closedCondition = condition;
    } else if (c === "]") {
      prev = "value";
      closedCondition = false;
    } else if (c === "}") {
      prev = "brace";
      closedCondition = false;
    } else {
      prev = "operator";
      closedCondition = false;
    }
    i += 1;
  }
  return undefined;
}
