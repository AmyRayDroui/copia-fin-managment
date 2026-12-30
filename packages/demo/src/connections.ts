import { formatCode } from '@hl/connections';
import {
  drop,
  fail,
  find,
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

/** Nothing leaves the page: any code connects, unless the address is not HTTPS. */
export const connectionOperations = (s: DemoState): Operations => ({
  Connections: () => ({
    connections: typed('Connections', {
      enabled: true,
      baseUrl: 'https://copia.example.com',
      links: typedAll('Connection', s.links),
    }),
  }),
  CreatePairingCode: () => ({
    createPairingCode: typed('PairingCode', {
      code: formatCode([1, 4, 7, 10, 13, 16, 19, 22, 25, 3, 6, 9]),
      expiresAt: new Date(s.now.getTime() + 10 * 60_000).toISOString(),
    }),
  }),
  ConnectApp: (v) => {
    const { url, draftAccountId } = input(v) as {
      url: string;
      draftAccountId: string;
    };
    if (!/^https:\/\/[^/]+\.[^/]+/.test(url.trim()))
      throw fail('INVALID_PEER_URL');
    const link = {
      id: s.nextId('link'),
      host: new URL(url.trim()).host,
      draftAccountId,
      createdAt: s.now.toISOString(),
      failing: false,
    };
    s.links.push(link);
    return { connectApp: typed('Connection', link) };
  },
  SetConnectionAccount: (v) => {
    const link = find(s.links, v['id']);
    link['draftAccountId'] = v['draftAccountId'];
    return { setConnectionAccount: typed('Connection', link) };
  },
  DisconnectApp: (v) => ({ disconnectApp: drop(s.links, v['id']) }),
});
