import { createDemoBackend } from '@hl/demo';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../../testing/render';
import { NetWorth } from './net-worth';
import { NetWorthChart } from './net-worth-chart';

const region = async (name: string) =>
  within(await screen.findByRole('region', { name }));
const dialog = async () => within(await screen.findByRole('dialog'));
const click = (el: HTMLElement) => userEvent.click(el);
const type = async (el: HTMLElement, text: string) => {
  await userEvent.clear(el);
  await userEvent.type(el, text);
};
const closed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const money = (testId: string) =>
  Number(screen.getByTestId(testId).textContent!.replace(/[^\d-]/g, ''));

async function ready(backend = createDemoBackend({ stepMs: 5 })) {
  const utils = renderApp(<NetWorth />, 'en', { signedIn: true, backend });
  await screen.findByRole('region', { name: 'What you own' });
  await screen.findByText('Family trip');
  return utils;
}

describe('NetWorth', () => {
  it('shows assets minus debts, and the months behind it', async () => {
    await ready();
    // Each is rounded to whole units by itself.
    expect(
      Math.abs(money('nw-assets') - money('nw-debts') - money('nw-net')),
    ).toBeLessThanOrEqual(1);
    const history = await region('The last 12 months');
    expect(history.getAllByRole('row')).toHaveLength(13);
    expect(
      (await region('What you owe')).getByText('Demo Mortgage'),
    ).toBeInTheDocument();
  });

  it('adds something owned, values it, sells it, opens it again and deletes it', async () => {
    await ready();
    const before = money('nw-assets');
    await click(screen.getByRole('button', { name: 'Add asset or debt' }));
    let d = await dialog();
    await type(d.getByLabelText('Name'), 'Car');
    await userEvent.selectOptions(d.getByLabelText('Type'), 'Vehicle');
    await type(d.getByLabelText('Value'), 'much');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(d.getByRole('alert')).toHaveTextContent('not valid');
    await type(d.getByLabelText('Value'), '50000');
    await click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(money('nw-assets')).toBe(before + 50_000));

    await click(screen.getByRole('button', { name: 'Update value: Car' }));
    d = await dialog();
    await type(d.getByLabelText('Value'), '45000');
    await click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(money('nw-assets')).toBe(before + 45_000));
    await closed();

    await click(screen.getByRole('button', { name: 'Edit: Car' }));
    d = await dialog();
    await type(d.getByLabelText('Name'), 'Van');
    await click(d.getByRole('button', { name: 'Save' }));
    await click(
      await screen.findByRole('button', { name: 'Sold or paid off: Van' }),
    );
    await click((await dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(money('nw-assets')).toBe(before));
    await click(await screen.findByRole('button', { name: 'Open again: Van' }));
    await waitFor(() => expect(money('nw-assets')).toBe(before + 45_000));
    await click(screen.getByRole('button', { name: 'Delete: Van' }));
    await click((await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(money('nw-assets')).toBe(before));
    expect(screen.queryByText('Van')).toBeNull();
  });

  it('checks a balance, sets and removes the opening balance', async () => {
    await ready();
    const accounts = await region('Accounts');
    await click(
      accounts.getByRole('button', { name: 'Check balance: Demo Checking' }),
    );
    let d = await dialog();
    await type(d.getByLabelText('Balance'), '1');
    await click(d.getByRole('button', { name: 'Compare' }));
    expect(await accounts.findByText(/^Off by -₪/)).toBeInTheDocument();
    await closed();

    const change = {
      name: 'Change opening balance: Demo Credit Card',
    };
    await click(accounts.getByRole('button', change));
    d = await dialog();
    await type(d.getByLabelText('Balance'), '100.50');
    await userEvent.selectOptions(
      d.getByLabelText('Is it money you have or owe?'),
      'I owe it',
    );
    await click(d.getByRole('button', { name: 'Save' }));
    expect(
      await accounts.findByText(/Opening balance: -₪100\.50 on/),
    ).toBeInTheDocument();
    await closed();

    await click(accounts.getByRole('button', change));
    d = await dialog();
    expect(d.getByLabelText('Balance')).toHaveValue('100.5');
    expect(d.getByLabelText('Is it money you have or owe?')).toHaveValue('owe');
    await click(d.getByRole('button', { name: 'Remove' }));
    expect(await accounts.findByText('No balance yet')).toBeInTheDocument();
  });

  it('says what to do while nothing is known, and shows a failure', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    backend.resolve('SetOpeningBalance', { accountId: 'demo-acc-checking' });
    backend.resolve('SetOpeningBalance', { accountId: 'demo-acc-card' });
    const { holdings } = backend.resolve('Holdings') as {
      holdings: { id: string }[];
    };
    for (const { id } of holdings) backend.resolve('DeleteHolding', { id });
    const { unmount } = renderApp(<NetWorth />, 'en', {
      signedIn: true,
      backend,
    });
    expect(
      await screen.findByText(/^Give an account its balance/),
    ).toBeInTheDocument();
    unmount();
    renderApp(<NetWorth />, 'en', {
      signedIn: true,
      backend: {
        ...backend,
        resolve: (op, v) => {
          if (op === 'NetWorth') throw new Error('down');
          return backend.resolve(op, v);
        },
      },
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('is in Hebrew too', async () => {
    renderApp(<NetWorth />, 'he', { signedIn: true });
    expect(
      await screen.findByRole('region', { name: 'מה שבבעלותכם' }),
    ).toBeInTheDocument();
  });
});

describe('goals on the page', () => {
  it('puts money aside, takes it back, and is reached', async () => {
    await ready();
    const goals = await region('Goals');
    expect(goals.getByText('₪7,000 of ₪14,000')).toBeInTheDocument();
    expect(
      goals.getByText('Follows \u2068Demo Savings Plan\u2069'),
    ).toBeInTheDocument();
    const add = () =>
      click(goals.getByRole('button', { name: 'Add money: Family trip' }));
    await add();
    let d = await dialog();
    await type(d.getByLabelText('Amount'), '0');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(d.getByRole('alert')).toHaveTextContent('not valid');
    await type(d.getByLabelText('Amount'), '7000');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(await goals.findByText('Reached')).toBeInTheDocument();
    await closed();
    await add();
    d = await dialog();
    await type(d.getByLabelText('Amount'), '500');
    await userEvent.selectOptions(d.getByLabelText('Direction'), 'Take out');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(await goals.findByText('₪13,500 of ₪14,000')).toBeInTheDocument();
    await closed();
    await add();
    d = await dialog();
    await click(d.getByRole('button', { name: /^Remove -₪500\.00 from/ }));
    expect(await goals.findByText('₪14,000 of ₪14,000')).toBeInTheDocument();
  });

  it('adds one that follows an account, edits and deletes it', async () => {
    await ready();
    const goals = await region('Goals');
    await click(goals.getByRole('button', { name: 'Add goal' }));
    let d = await dialog();
    await type(d.getByLabelText('Name'), 'Buffer');
    await type(d.getByLabelText('Target amount'), '0');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(d.getByRole('alert')).toHaveTextContent('not valid');
    await type(d.getByLabelText('Target amount'), '900000');
    // Debts are not savings.
    expect(d.queryByRole('option', { name: 'Demo Mortgage' })).toBeNull();
    await userEvent.selectOptions(
      d.getByLabelText('How to follow it'),
      'Demo Checking',
    );
    await click(d.getByRole('button', { name: 'Save' }));
    expect(
      await goals.findByText('Follows \u2068Demo Checking\u2069'),
    ).toBeInTheDocument();
    await closed();
    expect(
      goals.queryByRole('button', { name: 'Add money: Buffer' }),
    ).toBeNull();

    await click(goals.getByRole('button', { name: 'Edit Buffer' }));
    d = await dialog();
    await userEvent.selectOptions(
      d.getByLabelText('How to follow it'),
      'I add amounts myself',
    );
    await click(d.getByRole('button', { name: 'Save' }));
    expect(await goals.findByText('₪0 of ₪900,000')).toBeInTheDocument();
    await closed();
    await click(goals.getByRole('button', { name: 'Delete Buffer' }));
    await click((await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(goals.queryByText('Buffer')).toBeNull());
  });
});

describe('NetWorthChart', () => {
  const points = [100, 300, 200].map((net, i) => ({
    month: `2026-0${i + 1}`,
    assets: net,
    debts: 0,
    net,
  }));
  const at = (plot: HTMLElement, clientX: number) => {
    plot.getBoundingClientRect = () =>
      ({ x: 0, y: 0, width: 200, height: 100 }) as DOMRect;
    fireEvent.pointerMove(plot, { clientX });
  };

  it('reads the newest month, or the one pointed at', () => {
    renderApp(<NetWorthChart points={points} />, 'en');
    const readout = screen.getByTestId('nw-readout');
    expect(readout).toHaveTextContent('March 2026 · ₪200');
    const plot = screen.getByRole('img');
    at(plot, 5);
    expect(readout).toHaveTextContent('January 2026 · ₪100');
    at(plot, 110);
    expect(readout).toHaveTextContent('February 2026 · ₪300');
    fireEvent.pointerLeave(plot);
    expect(readout).toHaveTextContent('March 2026 · ₪200');
  });

  it('runs from the right in Hebrew, and copes with a single month', () => {
    const { unmount } = renderApp(<NetWorthChart points={points} />, 'he');
    at(screen.getByRole('img'), 5);
    expect(screen.getByTestId('nw-readout')).toHaveTextContent('מרץ 2026');
    at(screen.getByRole('img'), 195);
    expect(screen.getByTestId('nw-readout')).toHaveTextContent('ינואר 2026');
    unmount();
    renderApp(<NetWorthChart points={points.slice(0, 1)} />, 'en');
    at(screen.getByRole('img'), 5);
    expect(screen.getByTestId('nw-readout')).toHaveTextContent('January 2026');
  });
});
