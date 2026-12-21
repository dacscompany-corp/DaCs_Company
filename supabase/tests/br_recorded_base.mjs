// The migrations that 0146's receipts stand on, in live order, over pmar_base.mjs. 0142 also
// changes the upload rules, which no receipt reads: only its columns are run, verbatim.
// Shared by br_recorded_payment.pglite.mjs and br_concurrency.mjs --with-0146.
import fs from 'node:fs';
import path from 'node:path';
import { M114, M116 } from './pmar_base.mjs';
import { ROOT } from './ll_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not found: ' + from); return src.slice(a, b); };
const PUR_MONTH = mig('0096_purchase_recording.sql').match(/create or replace function pur_month_no\(p text\)[\s\S]*?\n\$\$;/)[0];
const COLUMNS_142 = cut(mig('0142_billing_payment_details.sql'), 'alter table project_budgets add column if not exists payment_method', '-- ════ 2.');

export const M146 = mig('0146_receipt_recorded_payment.sql');
export const BEFORE_0146 = [M114, M116, mig('0117_pc_receipt_payment_line.sql'), mig('0118_receipt_description.sql'), PUR_MONTH,
  COLUMNS_142, mig('0143_billing_payment_bank.sql'), mig('0144_partial_downpayment_names.sql'), mig('0145_choose_first_downpayment.sql')];
