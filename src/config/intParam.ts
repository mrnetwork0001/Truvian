/**
 * Whole-number request params as the Telegraph node sends them.
 *
 * The node forwards a number it has parsed as a float in the shortest float
 * format, which switches to an exponent from 1,000,000 up: block 21000000
 * arrives as "2.1e+07", 73467314 as "7.3467314e+07" (seen on 2026-12-24 for
 * ONCHAIN_METRIC_VERIFY_GENERAL). exactInteger accepts plain digits, and
 * scientific notation only when it denotes a whole number exactly, and
 * returns the plain decimal digits without leading zeros. Anything else,
 * including a fraction such as "2.15e+00", is null: no rounding, ever.
 * Pure.
 */
export function exactInteger(raw: unknown, maxDigits = 18): string | null {
  const s = String(raw ?? '').trim();
  let digits: string;
  const plain = /^\d+$/.exec(s);
  if (plain) digits = s;
  else {
    const m = /^(\d+)(?:\.(\d+))?[eE]\+?(\d{1,2})$/.exec(s);
    if (!m) return null;
    const [, int, frac = '', expRaw] = m;
    const exp = Number(expRaw);
    if (frac.length > exp) {
      // Only zeros may sit past the decimal point after the shift.
      if (!/^0*$/.test(frac.slice(exp))) return null;
    }
    digits = int + frac.slice(0, exp).padEnd(exp, '0');
  }
  digits = digits.replace(/^0+(?=\d)/, '');
  return digits.length <= maxDigits ? digits : null;
}
