/**
 * 归一化三层：
 * ① 空白与全半角（NFKC）
 * ② 行尾连字符（PDF 抽文本的典型噪声）
 * ③ 数值（中文数字 ↔ 阿拉伯数字），只用于 C 级数值复查
 *
 * 第三层不是模糊匹配，是同一套归一化在数值维度的延伸。
 */

const CN_DIGITS = "零一二三四五六七八九";
const CN_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };

/** 中文数字转阿拉伯数字，支持 十五 / 五十六 / 二百 / 三千五百 / 一万 这类写法 */
export function cnToNumber(input: string): number | null {
  const s = input.replace(/两/g, "二");
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);

  let total = 0;
  let section = 0;
  let current = 0;
  let seen = false;

  for (const ch of s) {
    if (ch === "零") {
      seen = true;
      continue;
    }
    const digit = CN_DIGITS.indexOf(ch);
    if (digit >= 0) {
      current = digit;
      seen = true;
      continue;
    }
    const unit = CN_UNITS[ch];
    if (unit === undefined) return null;
    if (unit === 10000) {
      total += (section + current) * unit;
      section = 0;
      current = 0;
    } else {
      section += (current === 0 ? 1 : current) * unit;
      current = 0;
    }
    seen = true;
  }

  if (!seen) return null;
  return total + section + current;
}

/** 文本归一化：用于"引用是否落在原文上"的比对，不改变语义 */
export function normalizeForMatch(input: string): string {
  let s = input.normalize("NFKC");
  s = s.replace(/\u00AD/g, ""); // soft hyphen
  s = s.replace(/[*`]/g, ""); // Markdown 强调标记：合同原文带 ** 时引文不能因此对不上
  s = s.replace(/[‐‑‒–—-]\s*\n\s*/g, ""); // 行尾连字符（含 ASCII 连字符）
  s = s.replace(/(\d)\.(\d)/g, "$1\u0000DOT\u0000$2"); // 先保护小数点
  s = s.replace(/[，、。；：！？（）《》〈〉「」『』“”‘’·…,.;:!?()<>]/g, ""); // 中文标点 + NFKC 后的半角标点
  s = s.replace(/\u0000DOT\u0000/g, ".");
  s = s.replace(/\s+/g, "");
  return s;
}

/** 抽取文本中的所有数值（阿拉伯 + 中文 + 百分之X），用于 C 级数值复查 */
export function extractNumbers(input: string): number[] {
  const s = input.normalize("NFKC");
  const out: number[] = [];

  for (const m of s.matchAll(/百分之([零一二三四五六七八九十百千万两]+)/g)) {
    const n = cnToNumber(m[1]);
    if (n !== null) out.push(n);
  }

  for (const m of s.matchAll(/(\d+(?:\.\d+)?)/g)) {
    out.push(Number(m[1]));
  }

  for (const m of s.matchAll(/[零一二三四五六七八九十百千万两]{1,12}/g)) {
    const n = cnToNumber(m[0]);
    if (n !== null && n > 0 && n < 100000) out.push(n);
  }

  return [...new Set(out)];
}

/** claim 里是否出现了某个数值（用于判断"声称的数字有没有落在条款里"） */
export function claimNumbersAppearIn(claim: string, clauseText: string): boolean {
  const claimed = extractNumbers(claim);
  if (claimed.length === 0) return true; // 没有数字就不做数值复查
  const inClause = extractNumbers(clauseText);
  return claimed.some((n) => inClause.includes(n));
}
