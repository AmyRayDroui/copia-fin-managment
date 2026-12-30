import { useTranslations } from 'next-intl';
import { Field } from '../../../components/dialog';
import { parseAmount } from '@hl/money';

export interface SignedAmount {
  text: string;
  owed: boolean;
}
export const toSignedAmount = (value: number | null, owed: boolean) => ({
  text: value === null ? '' : String(Math.abs(value)),
  owed: value === null ? owed : value < 0,
});
/** The balance someone typed, or undefined. */
export function fromSignedAmount({ text, owed }: SignedAmount) {
  const amount = parseAmount(text);
  return amount === undefined ? undefined : owed ? -amount + 0 : amount;
}

/** A balance: how much, and whether it is money to have or to owe (nobody has to type a minus). */
export function SignedAmountField({
  value,
  onChange,
}: {
  value: SignedAmount;
  onChange: (v: SignedAmount) => void;
}) {
  const t = useTranslations('networth.opening');
  return (
    <>
      <Field label={t('amount')}>
        <input
          className="input num"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          required
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
        />
      </Field>
      <Field label={t('sign')}>
        <select
          className="input"
          value={value.owed ? 'owe' : 'have'}
          onChange={(e) =>
            onChange({ ...value, owed: e.target.value === 'owe' })
          }
        >
          <option value="have">{t('have')}</option>
          <option value="owe">{t('owe')}</option>
        </select>
      </Field>
    </>
  );
}
