# Receipts print how their own billing was paid (0146)

Owner, 20 Dec 2026: "Yes, fix receipts". Before this, every Project Control Acknowledgement Receipt
printed the one account saved in Acknowledgement Settings (GCash), whatever the client used.

- **What prints:** Payment Via, from the billing period's own payment (0142 / 0143): "BPI bank transfer",
  "Bank transfer", "GCash", "Cash" or "Cheque". No account number or name: a billing does not record one.
- **Nothing recorded:** no Payment Via line. Settings' account is never used instead.
- **Who decides:** the server copies it onto the receipt (`bar_issue_recorded`, `bar_reissue_recorded`).
  The browser sends no method and no amount.
- **The windows** (issue, and void and re-issue) show what will print, or say that nothing is recorded and
  to use the pencil first. The reference box starts with the billing's reference. When re-issuing, an
  automatic line follows the date and reference boxes; a line the owner typed stays as typed.
- **Receipts already issued never change.** Void and re-issue one to give it its billing's payment.
- **Project Management receipts are unchanged** (their payment's own method, 0141).
- **Order:** apply 0146 before publishing the web code. Without it, issuing is refused with a message.
