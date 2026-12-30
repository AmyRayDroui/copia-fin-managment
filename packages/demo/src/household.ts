import { DELETE_CONFIRMATION } from '@hl/identity';
import {
  drop,
  fail,
  find,
  typed,
  typedAll,
  type DemoState,
  type Operations,
  type Row,
} from './state.js';

interface Household {
  id: string;
  members: Row[];
}

/** You and a partner. The demo has one data set, so joining only changes the household around it. */
export function householdOperations(s: DemoState): Operations {
  const me = {
    id: 'demo-user',
    locale: 'en',
    displayName: null as string | null,
  };
  const households: Household[] = [
    {
      id: 'demo-household',
      members: [
        {
          id: 'demo-member-dana',
          userId: me.id,
          role: 'owner',
          displayName: null,
        },
        {
          id: 'demo-member-noa',
          userId: 'demo-user-2',
          role: 'member',
          displayName: 'Noa',
        },
      ],
    },
  ];
  let active = 'demo-household';
  const current = () =>
    households.find((h) => h.id === active) ?? households.at(-1)!;
  const view = (h: Household) =>
    typed('Household', { id: h.id, members: typedAll('Member', h.members) });
  const activate = (id: string) => {
    active = id;
    s.touched();
    return view(current());
  };

  return {
    Me: () => ({ me: typed('User', me) }),
    UpdateLocale: (v) => {
      me.locale = String(v['locale']);
      return { updateLocale: typed('User', me) };
    },
    Household: () => ({ household: view(current()) }),
    MyHouseholds: () => ({
      household: view(current()),
      me: typed('User', me),
      myHouseholds: households.map(view),
    }),
    SwitchHousehold: (v) => ({ switchHousehold: activate(String(v['id'])) }),
    UpdateDisplayName: (v) => {
      me.displayName = String(v['displayName']).trim() || null;
      for (const h of households)
        for (const m of h.members)
          if (m['userId'] === me.id) m['displayName'] = me.displayName;
      return { updateDisplayName: typed('User', me) };
    },
    MakeOwner: (v) => {
      find(current().members, v['memberId'])['role'] = 'owner';
      return { makeOwner: view(current()) };
    },
    RemoveMember: (v) => {
      drop(current().members, v['memberId']);
      return { removeMember: view(current()) };
    },
    LeaveHousehold: () => {
      const h = current();
      if (
        !h.members.some((m) => m['role'] === 'owner' && m['userId'] !== me.id)
      )
        throw fail('LAST_OWNER');
      drop(households, h.id);
      return { leaveHousehold: true };
    },
    DeleteHousehold: (v) => {
      if (v['confirmation'] !== DELETE_CONFIRMATION)
        throw fail('CONFIRMATION_REQUIRED');
      const h = current();
      if (
        !h.members.some((m) => m['role'] === 'owner' && m['userId'] === me.id)
      )
        throw fail('FORBIDDEN');
      drop(households, h.id);
      if (households.length === 0)
        households.push({
          id: s.nextId('household'),
          members: [
            {
              id: s.nextId('member'),
              userId: me.id,
              role: 'owner',
              displayName: me.displayName,
            },
          ],
        });
      s.wipe();
      return { deleteHousehold: true };
    },
    InviteMember: () => ({
      inviteMember: {
        __typename: 'Invite',
        token: s.nextId('invite'),
        expiresAt: new Date(s.now.getTime() + 7 * 86_400_000).toISOString(),
      },
    }),
    AcceptInvite: () => {
      const member = (
        userId: string,
        displayName: string | null,
        role: string,
      ) => ({
        id: s.nextId('member'),
        userId,
        role,
        displayName,
      });
      const joined = {
        id: s.nextId('household'),
        members: [
          member('demo-user-3', 'Gil', 'owner'),
          member(me.id, me.displayName, 'member'),
        ],
      };
      households.push(joined);
      return { acceptInvite: activate(joined.id) };
    },
  };
}
