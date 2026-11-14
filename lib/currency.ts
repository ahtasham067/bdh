/**
 * Global Currency Configuration
 * 
 * Change the currency settings here to update currency across the entire application.
 * All currency displays will automatically use these settings.
 */

export const CURRENCY_CONFIG = {
  // Currency symbol (₨ for Pakistani Rupees)
  symbol: '₨',
  
  // Currency code
  code: 'PKR',
  
  // Currency name
  name: 'Pakistani Rupees',
  
  // Display format: 'symbol' (₨100), 'code' (PKR 100), or 'text' (Rs 100)
  format: 'symbol' as 'symbol' | 'code' | 'text',
  
  // Whether to include space between symbol and amount
  spaceBefore: false,
  
  // Decimal places (0 for rupees, 2 for currencies with cents)
  decimals: 0,
};

/**
 * Formats a number as currency using the global currency configuration
 * @param amount - The amount to format
 * @param options - Optional formatting overrides
 * @returns Formatted currency string
 */
export function formatCurrency(
  amount: number,
  options?: {
    format?: 'symbol' | 'code' | 'text';
    spaceBefore?: boolean;
    decimals?: number;
  }
): string {
  const format = options?.format ?? CURRENCY_CONFIG.format;
  const spaceBefore = options?.spaceBefore ?? CURRENCY_CONFIG.spaceBefore;
  const decimals = options?.decimals ?? CURRENCY_CONFIG.decimals;
  
  // Handle zero and negative amounts
  if (amount === 0 || isNaN(amount) || !isFinite(amount)) {
    const zeroAmount = decimals === 0 ? '0' : '0.' + '0'.repeat(decimals);
    const space = spaceBefore ? ' ' : '';
    switch (format) {
      case 'symbol':
        return `${CURRENCY_CONFIG.symbol}${space}${zeroAmount}`;
      case 'code':
        return `${CURRENCY_CONFIG.code}${space}${zeroAmount}`;
      case 'text':
        return `Rs${space}${zeroAmount}`;
      default:
        return `${CURRENCY_CONFIG.symbol}${space}${zeroAmount}`;
    }
  }
  
  // Round to specified decimal places
  const roundedAmount = decimals === 0 
    ? Math.round(amount) 
    : Number(amount.toFixed(decimals));
  
  // Format number with commas for thousands
  const formattedAmount = roundedAmount.toLocaleString('en-PK', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  
  const space = spaceBefore ? ' ' : '';
  
  switch (format) {
    case 'symbol':
      return `${CURRENCY_CONFIG.symbol}${space}${formattedAmount}`;
    case 'code':
      return `${CURRENCY_CONFIG.code}${space}${formattedAmount}`;
    case 'text':
      return `Rs${space}${formattedAmount}`;
    default:
      return `${CURRENCY_CONFIG.symbol}${space}${formattedAmount}`;
  }
}

/**
 * Gets the currency symbol
 */
export function getCurrencySymbol(): string {
  return CURRENCY_CONFIG.symbol;
}

/**
 * Gets the currency code
 */
export function getCurrencyCode(): string {
  return CURRENCY_CONFIG.code;
}

/**
 * Gets the currency name
 */
export function getCurrencyName(): string {
  return CURRENCY_CONFIG.name;
}

