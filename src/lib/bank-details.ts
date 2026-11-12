/**
 * Where a guest paying by bank transfer sends the money.
 *
 * Read from the environment rather than written into a component, because
 * these change — a new bank, a renamed business, a second account for another
 * currency — and a redeploy is the wrong ceremony for that. They are also the
 * one piece of configuration where a typo costs somebody real money, so the
 * fallbacks below are deliberately NOT a plausible-looking account number: a
 * placeholder that reads like a real account is a way to send a guest's
 * payment into nowhere.
 *
 * NEXT_PUBLIC_ is correct here. These are published on the checkout page by
 * design — the whole point is that the guest can see and copy them — so there
 * is nothing to protect.
 */
export type BankDetails = {
  bankName: string;
  accountName: string;
  accountNumber: string;
};

const PLACEHOLDER = "NOT CONFIGURED";

export function getBankDetails(): BankDetails {
  return {
    bankName: process.env.NEXT_PUBLIC_TRANSFER_BANK_NAME || PLACEHOLDER,
    accountName: process.env.NEXT_PUBLIC_TRANSFER_ACCOUNT_NAME || PLACEHOLDER,
    accountNumber: process.env.NEXT_PUBLIC_TRANSFER_ACCOUNT_NUMBER || PLACEHOLDER,
  };
}

/**
 * Whether transfer can be offered at all.
 *
 * If the account is not configured, the option is hidden rather than shown
 * with a placeholder. Offering a payment method that cannot receive money is
 * worse than offering one method — the guest picks it, follows the
 * instructions, and sends nothing anywhere.
 */
export function bankTransferConfigured(): boolean {
  const d = getBankDetails();
  return (
    d.bankName !== PLACEHOLDER &&
    d.accountName !== PLACEHOLDER &&
    d.accountNumber !== PLACEHOLDER
  );
}
