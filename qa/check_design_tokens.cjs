// Check visual roles, leaving responsive layout, maps and drawing geometry alone.
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const postcss = require("../frontend/node_modules/postcss");
const root = join(__dirname, "../frontend/src");
const issues = [];
let sheets = 0;
for (const file of readdirSync(root, { recursive: true })) {
  if (!file.endsWith(".css") || file.endsWith("tokens.css")) continue;
  sheets++;
  const css = postcss.parse(readFileSync(join(root, file), "utf8"));
  css.walkDecls((decl) => {
    const { prop, value } = decl;
    const raw = value.replace(/var\(--[\w-]+\)/g, "");
    const length = /\d(?:px|rem|em)\b/.test(raw);
    if (
      /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i.test(raw) ||
      (/^(animation|transition)/.test(prop) && /\dm?s\b/.test(raw)) ||
      (/^(font(-size)?|letter-spacing|text-shadow|box-shadow)$/.test(prop) && length) ||
      (prop === "font-weight" && /^(?:\d+|bold(?:er)?|lighter)\b/.test(value)) ||
      (prop === "font" && /(?:^|\s)(?:\d{1,4}|bold(?:er)?|lighter)\s/.test(raw)) ||
      (/^(?:outline(?:-offset|-width)?|border(?:-(?:inline|block|left|right|top|bottom)(?:-start|-end)?)?(?:-width)?)$/.test(prop) && length) ||
      (/^(line-height|stroke-width)$/.test(prop) && /^\s*[.\d]/.test(raw)) ||
      (file.startsWith("features") && /url\(/.test(value))
    ) {
      issues.push(`${file}:${decl.source.start.line}  ${prop}: ${value}`);
    }
  });
}
if (issues.length) {
  console.error(issues.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${sheets} stylesheets against the shared design tokens.`);
}
