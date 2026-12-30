import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../../testing/render';
import { Settings } from './settings';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const open = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const setup = (locale: 'en' | 'he' = 'en') =>
  renderApp(<Settings />, locale, { signedIn: true });
const dialog = () => screen.findByRole('dialog');

afterEach(() => window.history.replaceState(null, '', '/'));

describe('Settings: accounts', () => {
  it('lists, creates, edits and deletes an account', async () => {
    setup();
    expect(await screen.findByText('Demo Checking')).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'Settings sections' }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    let d = within(await dialog());
    await userEvent.type(d.getByLabelText('Name'), 'Fake Wallet');
    await userEvent.selectOptions(d.getByLabelText('Type'), 'Cash');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Fake Wallet')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(
      screen.getByRole('button', { name: 'Edit Fake Wallet' }),
    );
    d = within(await dialog());
    const name = d.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Fake Purse');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Fake Purse')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Delete Fake Purse' }),
    );
    d = within(await dialog());
    await userEvent.click(d.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Fake Purse')).toBeNull());
  });

  it('validates the form and shows the API error for an account that has transactions', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    let d = within(await dialog());
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await d.findByRole('alert')).toHaveTextContent(
      'The account details are not valid.',
    );
    await userEvent.click(d.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: 'Delete Demo Credit Card' }),
    );
    d = within(await dialog());
    await userEvent.click(d.getByRole('button', { name: 'Delete' }));
    expect(await d.findByRole('alert')).toHaveTextContent(
      'This account still has transactions',
    );
  });
});

describe('Settings: categories', () => {
  it('locks the built-in ones and manages custom ones', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await open('Categories');
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Groceries' }),
    ).toBeNull();
    expect(screen.getAllByText('Built-in').length).toBeGreaterThan(5);

    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    const d = within(await dialog());
    await userEvent.type(d.getByLabelText('Name'), 'Fake Pets');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Fake Pets')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Delete Fake Pets' }),
    );
    await userEvent.click(
      within(await dialog()).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(screen.queryByText('Fake Pets')).toBeNull());
  });
});

describe('Settings: rules', () => {
  it('creates a rule, reorders by priority, edits and deletes', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await open('Rules');
    expect(await screen.findByText('cafe')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    let d = within(await dialog());
    await userEvent.type(d.getByLabelText('Text to match'), 'fake shop');
    await userEvent.selectOptions(d.getByLabelText('What to do'), 'Shopping');
    expect(d.getByLabelText('Priority')).toHaveValue('20');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('fake shop')).toBeInTheDocument();
    const order = () =>
      screen
        .getAllByRole('listitem')
        .map((li) => li.querySelector('b')?.textContent);
    expect(order()).toEqual(['cafe', 'fake shop']);

    await userEvent.click(
      screen.getByRole('button', { name: 'Move fake shop earlier' }),
    );
    await waitFor(() => expect(order()).toEqual(['fake shop', 'cafe']));
    expect(
      screen.getByRole('button', { name: 'Move fake shop earlier' }),
    ).toBeDisabled();

    await userEvent.click(
      screen.getByRole('button', { name: 'Edit fake shop' }),
    );
    d = within(await dialog());
    await userEvent.selectOptions(
      d.getByLabelText('What to do'),
      'Demo Credit Card',
    );
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(/Transfer with Demo Credit Card/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Edit cafe' }));
    d = within(await dialog());
    await userEvent.clear(d.getByLabelText('Priority'));
    await userEvent.type(d.getByLabelText('Priority'), 'abc');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(await d.findByRole('alert')).toHaveTextContent(
      'The rule details are not valid.',
    );
    await userEvent.click(d.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(
      screen.getByRole('button', { name: 'Delete fake shop' }),
    );
    await userEvent.click(
      within(await dialog()).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(screen.queryByText('fake shop')).toBeNull());
  });
});

describe('Settings: budgets', () => {
  it('sets a planned amount for the month and rejects a bad one', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await open('Budgets');
    const input = await screen.findByLabelText(/Groceries/);
    await userEvent.clear(input);
    await userEvent.type(input, '12x');
    const row = input.closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Save' }));
    expect(within(row).getByRole('alert')).toHaveTextContent(
      'The budget amount is not valid.',
    );

    await userEvent.clear(input);
    await userEvent.type(input, '2500,50');
    await userEvent.click(within(row).getByRole('button', { name: 'Save' }));
    expect(await within(row).findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(input).toHaveValue('2500.5'));
    expect(within(row).getByText(/Spent so far/)).toBeInTheDocument();
  });

  it('switches month', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await open('Budgets');
    await screen.findByLabelText(/Groceries/);
    const select = screen.getByLabelText('Month');
    const first = (select as HTMLSelectElement).options[0]!.value;
    await userEvent.selectOptions(select, first);
    expect(await screen.findByLabelText(/Groceries/)).toBeInTheDocument();
  });
});

describe('Settings: household', () => {
  it('shows the invite token and link once, copies the link, and joins with a token', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    setup();
    await screen.findByText('Demo Checking');
    await open('Household');
    expect(await screen.findByText('Owner')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Invite someone' }),
    );
    const box = within(await screen.findByTestId('invite'));
    const token = (box.getByLabelText('Invite token') as HTMLInputElement)
      .value;
    expect(token).toMatch(/^demo-invite-/);
    expect(
      (box.getByLabelText('Invite link') as HTMLInputElement).value,
    ).toContain(`/settings?invite=${token}`);
    expect(box.getByText(/shown only now/)).toBeInTheDocument();
    await userEvent.click(box.getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(token));
    expect(await box.findByText('Copied')).toBeInTheDocument();

    const join = screen.getByRole('button', { name: 'Join' });
    expect(join).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Invite token or link'), token);
    await userEvent.click(join);
    // There are accounts here, so say first what happens to them.
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/you can switch back at any time/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Join' }));
    expect(
      await screen.findByText('You joined the household.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('invite')).toBeNull();
  });

  it('names members, hands over ownership, removes, switches and leaves', async () => {
    const { backend } = setup();
    backend.resolve('AcceptInvite', { token: 't' });
    await open('Household');
    await screen.findByText('Gil’s household');
    // A plain member manages nobody and cannot invite.
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();

    await userEvent.type(screen.getByLabelText('Display name'), 'Dana');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Dana (you)')).toBeInTheDocument();

    const confirm = async (button: string | RegExp, action: string) => {
      await userEvent.click(screen.getByRole('button', { name: button }));
      const dialog = within(await screen.findByRole('dialog'));
      await userEvent.click(dialog.getByRole('button', { name: action }));
    };
    await userEvent.click(
      screen.getByRole('button', { name: 'Switch to My household' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Switch to Gil’s household' }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Switch to Gil’s household' }),
    );
    await screen.findByRole('button', { name: 'Leave household' });
    await confirm('Leave household', 'Leave household');
    await waitFor(() => expect(screen.queryByText('Gil')).toBeNull());
    expect(screen.queryByText('Your households')).toBeNull();
  });

  it('an owner can promote and remove members, after confirming', async () => {
    setup();
    await open('Household');
    const confirm = async (button: string, action: string, says: RegExp) => {
      await userEvent.click(
        await screen.findByRole('button', { name: button }),
      );
      const d = within(await dialog());
      expect(d.getByText(says)).toBeInTheDocument();
      await userEvent.click(d.getByRole('button', { name: action }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await confirm('Remove Noa', 'Remove', /loses access to this household/);
    await waitFor(() => expect(screen.queryByText('Noa')).toBeNull());
    cleanup();

    setup();
    await open('Household');
    await confirm('Make Noa an owner', 'Make owner', /invite and remove/);
    expect(await screen.findAllByText('Owner')).toHaveLength(2);
    // An owner can leave now, but can no longer be removed.
    expect(screen.queryByRole('button', { name: 'Remove Noa' })).toBeNull();
  });

  it('explains a refusal, and cancelling changes nothing', async () => {
    const { backend } = setup();
    const { resolve } = backend;
    const refuse = (operation: string, code: string) => {
      backend.resolve = (op, v) => {
        if (op === operation) throw Object.assign(new Error(code), { code });
        return resolve(op, v);
      };
    };
    await open('Household');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Leave household' }),
    );
    let d = within(await dialog());
    await userEvent.click(d.getByRole('button', { name: 'Leave household' }));
    expect(await d.findByRole('alert')).toHaveTextContent(/owner/);
    await userEvent.click(d.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Noa')).toBeInTheDocument();

    const join = async (answer: string) => {
      await userEvent.click(screen.getByRole('button', { name: 'Join' }));
      d = within(await dialog());
      await userEvent.click(d.getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    refuse('AcceptInvite', 'INVITE_EXPIRED');
    await userEvent.type(screen.getByLabelText('Invite token or link'), 'old');
    await join('Cancel');
    expect(screen.queryByRole('alert')).toBeNull();
    await join('Join');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('You joined the household.')).toBeNull();

    refuse('InviteMember', 'FORBIDDEN');
    await userEvent.click(
      screen.getByRole('button', { name: 'Invite someone' }),
    );
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.queryByTestId('invite')).toBeNull();
  });

  it('opens on the household section with the token from an invite link', async () => {
    window.history.replaceState(null, '', '/settings?invite=tok-123');
    setup();
    expect(await screen.findByLabelText('Invite token or link')).toHaveValue(
      'tok-123',
    );
  });
});

describe('Settings: your data', () => {
  it('offers every file, under a name of its own', async () => {
    setup();
    await open('Your data');
    for (const name of ['Transactions', 'Bills', 'Goals'])
      expect(
        screen.getByRole('button', { name: `Download ${name}` }),
      ).toBeEnabled();
  });

  it.each([
    ['en', 'Your data', 'Delete this household', 'DELETE', 'Delete', 'delete '],
    ['he', 'הנתונים שלכם', 'מחיקת משק הבית', 'מחיקה', 'מחיקה', 'מחיקה'],
  ] as const)(
    'deletes the household only once the word is typed (%s)',
    async (locale, tab, title, word, submit, typed) => {
      const { backend } = setup(locale);
      await open(tab);
      await userEvent.click(await screen.findByRole('button', { name: title }));
      const d = within(await dialog());
      const go = d.getByRole('button', { name: submit });
      expect(go).toBeDisabled();
      const input = d.getByLabelText(new RegExp(word));
      await userEvent.type(input, 'x');
      expect(go).toBeDisabled();
      await userEvent.clear(input);
      await userEvent.type(input, typed);
      await userEvent.click(go);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(backend.resolve('Accounts')).toEqual({ accounts: [] });
      expect(await screen.findByRole('status')).toHaveTextContent(
        locale === 'en' ? 'The household was deleted' : 'משק הבית נמחק',
      );
    },
  );

  it('cancelling keeps everything, and only owners are offered it', async () => {
    const { backend } = setup();
    await open('Your data');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Delete this household' }),
    );
    await userEvent.click(
      within(await dialog()).getByRole('button', { name: 'Cancel' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      (backend.resolve('Accounts') as { accounts: unknown[] }).accounts,
    ).not.toEqual([]);

    cleanup();
    backend.resolve('AcceptInvite'); // a member there, not an owner
    renderApp(<Settings />, 'en', { signedIn: true, backend });
    await open('Your data');
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Delete this household' }),
      ).toBeNull(),
    );
  });
});

describe('Settings: connected apps', () => {
  const refuse = (
    backend: ReturnType<typeof setup>['backend'],
    operation: string,
    code: string,
  ) => {
    const { resolve } = backend;
    backend.resolve = (op, v) => {
      if (op === operation) throw Object.assign(new Error(code), { code });
      return resolve(op, v);
    };
    return () => (backend.resolve = resolve);
  };
  const start = async () => {
    const utils = setup();
    await open('Connected apps');
    await screen.findByText('chores.example.com');
    return utils;
  };

  it('says what is shared, and moves purchases to another account', async () => {
    const { backend } = await start();
    expect(screen.getByText(/never sees balances/)).toBeInTheDocument();
    const [current] = await screen.findAllByRole('combobox', {
      name: 'Account for its purchases',
    });
    await waitFor(() => expect(current).toHaveValue('demo-acc-card'));
    const restore = refuse(backend, 'SetConnectionAccount', 'FORBIDDEN');
    await userEvent.selectOptions(current!, 'Demo Checking');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    restore();
    await userEvent.selectOptions(current!, 'Demo Checking');
    await waitFor(() => expect(current).toHaveValue('demo-acc-checking'));
  });

  it('shows a code to type into the other app until it is used', async () => {
    const { backend } = await start();
    const create = await screen.findByRole('button', { name: 'Create a code' });
    const restore = refuse(backend, 'CreatePairingCode', 'CONNECTIONS_OFF');
    await userEvent.click(create);
    expect(await screen.findByRole('alert')).toHaveTextContent('not set up');
    restore();
    await userEvent.click(create);
    const code = await screen.findByLabelText('Code');
    expect((code as HTMLInputElement).value).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    expect(screen.getByLabelText('Address')).toHaveValue(
      'https://copia.example.com',
    );
    fireEvent.focus(code);
    // The other app used it: the list finds out by itself, and the code goes away.
    backend.resolve('ConnectApp', {
      input: { url: 'https://two.example', draftAccountId: 'demo-acc-card' },
    });
    expect(
      await screen.findByText('two.example', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText('Code')).toBeNull());
  }, 10_000);

  it('connects with an address and a code, or explains why not', async () => {
    await start();
    const url = await screen.findByLabelText('Its address');
    const connect = screen.getByRole('button', { name: 'Connect' });
    expect(connect).toBeDisabled();
    await userEvent.selectOptions(
      screen.getAllByRole('combobox', {
        name: 'Account for its purchases',
      })[1]!,
      'Demo Checking',
    );
    await userEvent.type(url, 'http://two.example');
    await userEvent.type(screen.getByLabelText('Its code'), 'ABCD');
    await userEvent.click(connect);
    expect(await screen.findByRole('alert')).toHaveTextContent('https://');
    await userEvent.clear(url);
    await userEvent.type(url, 'https://two.example');
    await userEvent.click(connect);
    expect(await screen.findByText('two.example')).toBeInTheDocument();
    expect(url).toHaveValue('');
  });

  it('disconnects after asking', async () => {
    const { backend } = await start();
    const ask = async () => {
      await userEvent.click(
        await screen.findByRole('button', {
          name: 'Disconnect chores.example.com',
        }),
      );
      return within(await dialog());
    };
    let d = await ask();
    await userEvent.click(d.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    d = await ask();
    const restore = refuse(backend, 'DisconnectApp', 'CONNECTION_NOT_FOUND');
    await userEvent.click(d.getByRole('button', { name: 'Disconnect' }));
    expect(await d.findByRole('alert')).toHaveTextContent('no longer exists');
    restore();
    await userEvent.click(d.getByRole('button', { name: 'Disconnect' }));
    expect(
      await screen.findByText('Nothing is connected.'),
    ).toBeInTheDocument();
  });

  it('is only to look at for members, and explains when it is off', async () => {
    const { backend } = setup();
    cleanup();
    backend.resolve('AcceptInvite'); // a member there, not an owner
    renderApp(<Settings />, 'en', { signedIn: true, backend });
    await open('Connected apps');
    expect(await screen.findByText(/Only an owner/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Disconnect/ })).toBeNull();
    expect(
      screen.getByRole('combobox', { name: 'Account for its purchases' }),
    ).toBeDisabled();
    cleanup();

    const { resolve } = backend;
    backend.resolve = (op, v) =>
      op === 'Connections'
        ? {
            connections: {
              __typename: 'Connections',
              enabled: false,
              baseUrl: null,
              links: [],
            },
          }
        : resolve(op, v);
    renderApp(<Settings />, 'en', { signedIn: true, backend });
    await open('Connected apps');
    expect(await screen.findByText(/docs\/connections.md/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create a code' })).toBeNull();
  });
});

describe('Settings: language and RTL', () => {
  it('offers the language switcher', async () => {
    setup();
    await screen.findByText('Demo Checking');
    await open('Language');
    expect(
      await screen.findByRole('group', { name: 'Language' }),
    ).toBeInTheDocument();
  });

  it('renders in Hebrew, right-to-left', async () => {
    setup('he');
    expect(
      await screen.findByRole('heading', { name: 'הגדרות' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Demo Checking')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'משק בית' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    fireEvent.click(screen.getByRole('button', { name: 'כללים' }));
    expect(
      await screen.findByRole('button', { name: 'הוספת כלל' }),
    ).toBeInTheDocument();
  });
});
