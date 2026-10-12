const maxPricePaise = 100_000_000;

export function parseInrToPaise(value) {
  if (typeof value !== 'string' || !/^\d{1,8}(\.\d{1,2})?$/.test(value)) return null;
  const [rupees, fractionalPaise = ''] = value.split('.');
  const paise = Number(rupees) * 100 + Number(fractionalPaise.padEnd(2, '0'));
  return Number.isSafeInteger(paise) && paise <= maxPricePaise ? paise : null;
}

export function formatInrFromPaise(amountPaise = 0) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
  }).format(amountPaise / 100);
}
