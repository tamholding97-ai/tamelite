/** A card number as printed: 12 digits in groups of four ("9010 0000 0017"); anything else as it is. */
export function formatCardNumber(number: string | null): string | null {
  if (!number) return number;
  return /^\d{12}$/.test(number) ? number.replace(/(\d{4})(?=\d)/g, "$1 ") : number;
}
