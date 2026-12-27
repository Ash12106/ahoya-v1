const DOB_LABEL = /\b(?:DATE\s+OF\s+BIRTH|D\.?\s*O\.?\s*B\.?)\b/i;
const DATE_VALUE = /\b(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})\b/;

function toIsoDate(value) {
  const parts = value.split(/[./-]/).map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) return null;

  const [year, month, day] = parts[0] >= 1000 ? parts : [parts[2], parts[1], parts[0]];
  if (year < 1900 || year > new Date().getUTCFullYear() || month < 1 || month > 12) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function extractDateOfBirth(ocrText) {
  if (typeof ocrText !== "string") return null;
  const lines = ocrText.replaceAll("\r", "").split("\n");
  const dates = new Set();

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const label = DOB_LABEL.exec(line);
    if (!label) continue;

    const sameLine = line.slice(label.index + label[0].length);
    const value = DATE_VALUE.exec(sameLine) ?? DATE_VALUE.exec(lines[index + 1] ?? "");
    if (!value) continue;
    const normalized = toIsoDate(value[1]);
    if (normalized) dates.add(normalized);
  }

  return dates.size === 1 ? [...dates][0] : null;
}

export function extractName(ocrText) {
  if (typeof ocrText !== "string") return null;
  const lines = ocrText.replaceAll("\r", "").split("\n").map((line) => line.trim());
  const label = /^name(?:\s+of\s+(?:the\s+)?(?:person|holder))?\s*[:-]?\s*(.*)$/i;

  for (let index = 0; index < lines.length; index += 1) {
    const match = label.exec(lines[index]);
    if (!match) continue;
    const value = (match[1] || lines[index + 1] || "").trim();
    if (
      value.length >= 2 &&
      value.length <= 80 &&
      /\p{L}/u.test(value) &&
      !/^date\b|^dob\b|^address\b/i.test(value)
    ) {
      return value.replace(/\s+/g, " ");
    }
  }

  return null;
}
