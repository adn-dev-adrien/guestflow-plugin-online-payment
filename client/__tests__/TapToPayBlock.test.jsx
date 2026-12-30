// specs/sas/sas-card-opens-tap-to-pay.md — what `online-payment` draws in the slot `sas.card`.
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import TapToPayBlock from '../TapToPayBlock';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)';
const URL = 'qonto://deeplinks?action=charge.payments&organization_slug=acme-1&amount=12.50';

const userAgent = vi.spyOn(window.navigator, 'userAgent', 'get');
beforeEach(() => userAgent.mockReturnValue(IPHONE));
afterEach(() => vi.clearAllMocks());

function Harness({ disabled = false, onRefuse = () => {} }) {
  const [status, setStatus] = useState(null);
  return <TapToPayBlock data={{ url: URL, accountName: 'ACME' }} amount={47.5} disabled={disabled} status={status} onStatus={setStatus} onRefuse={onRefuse} />;
}

test('rules 1, 4, 5 — amount, account and link; then the question and « Oui »', async () => {
  render(<Harness />);
  expect(screen.getByText('À encaisser sur le compte ACME')).toBeInTheDocument();
  expect(screen.getByText(/47,50/)).toBeInTheDocument();
  const link = screen.getByRole('link', { name: 'Ouvrir Tap to Pay' });
  expect(link).toHaveAttribute('href', URL);
  fireEvent.click(link);
  expect(await screen.findByText(/Paiement de 47,50.€ accepté \?/)).toBeInTheDocument();
  expect(screen.getByText('Compte ACME')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Oui' }));
  expect(screen.getByText(/Paiement accepté · 47,50/)).toBeInTheDocument();
});

test('rule 5 — « Non » is the SAS\'s refusal', async () => {
  const onRefuse = vi.fn();
  render(<Harness onRefuse={onRefuse} />);
  fireEvent.click(screen.getByRole('link'));
  fireEvent.click(await screen.findByRole('button', { name: 'Non' }));
  expect(onRefuse).toHaveBeenCalledTimes(1);
});

test('rule 9 — neither amount nor address while the amount is recomputed or could not be', () => {
  render(<Harness disabled />);
  expect(screen.queryByText(/47,50/)).not.toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ouvrir Tap to Pay' })).toBeDisabled();
});

test('rule 7 — nothing off an iPhone', () => {
  userAgent.mockReturnValue('Mozilla/5.0 (Macintosh)');
  render(<Harness />);
  expect(screen.queryByText('Ouvrir Tap to Pay')).not.toBeInTheDocument();
});
