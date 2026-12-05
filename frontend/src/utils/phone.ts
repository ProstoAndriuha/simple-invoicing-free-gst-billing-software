/**
 * Turning a stored phone number into something wa.me will accept.
 *
 * Nothing in this app normalises phone numbers: `Ledger.phone_number` and
 * `Invoice.ledger_phone` are free text, filled in by hand over years — with or
 * without a `+`, with spaces, dashes, brackets, an STD `0`, or nothing at all.
 * wa.me wants bare digits including a country code, so the gap has to be closed
 * here, and it can only be closed by guessing.
 *
 * The guess is therefore deliberately narrow, and every uncertain case answers
 * `null` rather than inventing a country code. A wrong guess does not fail
 * loudly — it silently addresses a customer's invoice to a stranger who happens
 * to own that number in another country. `null` costs the user two taps in
 * WhatsApp's own contact picker, which is the cheaper mistake by a wide margin.
 */

/**
 * Best-effort E.164-ish digits for wa.me, or `null` when the input is not
 * confidently a phone number.
 *
 * - every non-digit is stripped (`+`, spaces, dashes, brackets)
 * - a leading `00` (the international access prefix, as in `0091…`) is dropped
 * - otherwise one leading `0` is dropped (the Indian STD prefix, and the same
 *   habit elsewhere)
 * - exactly 10 digits is read as a national number and gets `defaultCountryCode`
 * - 11 to 13 digits is read as already carrying a country code and is used as-is
 * - anything else — empty, too short, too long, or text — is `null`
 */
export function toWhatsAppNumber(
  raw: string | null | undefined,
  defaultCountryCode = '91',
): string | null {
  if (!raw) {
    return null;
  }

  // Some records store two numbers in one field ("98765 43210 / 91234 56789",
  // comma-separated, or joined by "or"). Use the first number.
  const first = raw.split(/\s*(?:\/|,|\bor\b)\s*/i)[0]?.trim() ?? '';
  if (!first) {
    return null;
  }

  const isInternational = /^\(?\s*(?:\+|00)/.test(first);
  if (isInternational) {
    const rest = first.replace(/^\(?\s*(?:\+|00)/, '');
    // Drop a trunk zero written after the country code, e.g. "+91 (0) 98765...",
    // "(+91) 098111...", or "+44 (0)20 7946 0958".
    const trunkMatch = rest.match(/^\s*(\d{1,3})(?:\)[\s.-]*0(?=\d)|[\s.-]*\(0\)|[\s.-]+0(?=\d))(.*)$/);
    const digits = trunkMatch
      ? `${trunkMatch[1]}${trunkMatch[2].replace(/\D/g, '')}`
      : rest.replace(/\D/g, '');

    if (!digits || digits.startsWith('0')) {
      return null;
    }
    if (defaultCountryCode === '91' && digits.startsWith('91')) {
      return digits.length === 12 ? digits : null;
    }
    if (digits.length >= 10 && digits.length <= 15) {
      return digits;
    }
    return null;
  }

  const digits = first.replace(/\D/g, '');
  let trimmed = digits;
  if (trimmed.startsWith('0')) {
    trimmed = trimmed.slice(1);
  }
  if (!trimmed || trimmed.startsWith('0')) {
    return null;
  }

  if (trimmed.length === 10) {
    return `${defaultCountryCode}${trimmed}`;
  }

  if (trimmed.length >= 11 && trimmed.length <= 13) {
    if (defaultCountryCode === '91' && trimmed.startsWith('91') && trimmed.length !== 12) {
      return null;
    }
    return trimmed;
  }

  return null;
}

/**
 * A wa.me deep link for `message`, addressed to `number` when there is one.
 *
 * With no number WhatsApp opens its own contact picker holding the message —
 * the intended path for every number `toWhatsAppNumber` would not vouch for,
 * not a degraded one.
 */
export function buildWhatsAppUrl(number: string | null, message: string): string {
  const baseUrl = number ? `https://wa.me/${number}` : 'https://wa.me/';
  return message ? `${baseUrl}?text=${encodeURIComponent(message)}` : baseUrl;
}
