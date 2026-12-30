/**
 * TapToPayBlock — the `sas.card` contribution (specs/sas/sas-card-opens-tap-to-pay.md): under a chosen « CB », the amount to collect,
 * the Qonto account, the button opening Tap to Pay, then « Paiement accepté ? ». Qonto answers nothing: the answer is the operator's,
 * held by the SAS. Draws nothing off an iPhone (the only device measured).
 *
 * Props: the slot's contract (rule 10). `data` is `{ url, accountName }`.
 */
import React from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { formatCurrency } from '../sdk';

export default function TapToPayBlock({ data: { url, accountName }, amount, disabled = false, status = null, onStatus, onRefuse }) {
  if (!/iPhone/.test(navigator.userAgent)) return null;
  if (status === 'accepted') {
    return <Typography variant="body1" role="status" color="success.main" sx={{ fontWeight: 700 }}>Paiement accepté · {formatCurrency(amount)}</Typography>;
  }
  if (status === 'pending') {
    return (
      <Stack spacing={1} role="group" aria-label="Paiement accepté ?">
        <Typography variant="body1" sx={{ fontWeight: 700 }}>Paiement de {formatCurrency(amount)} accepté ?</Typography>
        <Typography variant="body2" color="text.secondary">Compte {accountName}</Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" sx={{ flex: 1, minHeight: 44 }} onClick={() => onStatus('accepted')}>Oui</Button>
          <Button variant="outlined" color="inherit" sx={{ flex: 1, minHeight: 44 }} onClick={onRefuse}>Non</Button>
        </Stack>
      </Stack>
    );
  }
  return (
    <Stack spacing={1}>
      <Typography variant="body2" color="text.secondary">À encaisser sur le compte {accountName}</Typography>
      <Typography variant="kpiValue" component="p">{disabled ? '—' : formatCurrency(amount)}</Typography>
      {/* The question replaces the link only after the tap has navigated: a link removed during its own click opens nothing. */}
      <Button variant="outlined" fullWidth href={disabled ? undefined : url} disabled={disabled} sx={{ minHeight: 44 }} onClick={() => setTimeout(() => onStatus('pending'), 0)}>
        Ouvrir Tap to Pay
      </Button>
    </Stack>
  );
}
