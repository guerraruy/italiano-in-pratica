import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("app/globals.css", "utf8");
function token(name: string) {
  const value = css.match(new RegExp(`--color-${name}: (#[a-f0-9]{6});`))?.[1];
  if (!value) throw new Error(`Missing theme token: ${name}`);
  return value;
}
function luminance(hex: string) {
  const rgb = hex.slice(1).match(/../g)!.map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
describe("global theme accessibility", () => {
  it("defines a single blue primary palette with AA text and meaningful control contrast", () => {
    expect(token("primary")).toBe("#2563eb");
    for (const background of ["#ffffff", "#fafaf9", token("primary-soft")]) {
      expect(contrast(token("primary"), background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token("primary-ink"), background)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token("primary-hover"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("primary-ink"), token("primary-border"))).toBeGreaterThanOrEqual(4.5);
  });
});
