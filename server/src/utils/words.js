const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const below1000 = (n) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below100(n % 100)}` : ''}` : below100(n));

/** 12500.5 -> "Rupees Twelve Thousand Five Hundred and Fifty Paise Only" (Indian grouping: crore / lakh / thousand). */
export function amountInWords(amount, { major = 'Rupees', minor = 'Paise' } = {}) {
  const total = Math.round(Number(amount || 0) * 100);
  let rupees = Math.floor(total / 100); const paise = total % 100;
  if (rupees === 0 && paise === 0) return `${major} Zero Only`;
  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rupees) parts.push(below1000(rupees));
  let out = parts.join(' ');
  if (!out) return `${major} ${below100(paise)} ${minor} Only`;
  out = `${major} ${out}`;
  if (paise) out += ` and ${below100(paise)} ${minor}`;
  return `${out} Only`;
}
