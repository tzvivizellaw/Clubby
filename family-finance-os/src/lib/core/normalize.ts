/** נרמול שם בית עסק לצורך התאמה: הסרת מספרי סניף, סימני פיסוק, סיומות משפטיות. */
export function normalizeMerchant(description: string): string {
  let s = description.toLowerCase();
  s = s.replace(/["'׳״`]/g, "");
  s = s.replace(/\bבעמ\b|\bבע\s*מ\b|\bltd\b|\binc\b|\bcom\b|\bwww\b/g, " ");
  s = s.replace(/[*#_\-./\\|,:;()[\]{}]/g, " ");
  s = s.replace(/\d+/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s || description.trim().toLowerCase();
}
