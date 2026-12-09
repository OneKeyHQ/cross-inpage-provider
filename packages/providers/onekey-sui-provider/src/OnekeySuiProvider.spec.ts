import { EventEmitter } from 'events';

jest.mock('@mysten/wallet-standard', () => {
  class ReadonlyWalletAccount {
    readonly #address: string;
    readonly #publicKey: Uint8Array;
    readonly #chains: readonly string[];
    readonly #features: readonly string[];

    constructor(account: {
      address: string;
      publicKey: Uint8Array;
      chains: readonly string[];
      features: readonly string[];
    }) {
      this.#address = account.address;
      this.#publicKey = new Uint8Array(account.publicKey);
      this.#chains = [...account.chains];
      this.#features = [...account.features];
    }

    get address() {
      return this.#address;
    }

    get publicKey() {
      return new Uint8Array(this.#publicKey);
    }

    get chains() {
      return this.#chains;
    }

    get features() {
      return this.#features;
    }
  }

  return {
    ReadonlyWalletAccount,
    SUI_DEVNET_CHAIN: 'sui:devnet',
    SUI_TESTNET_CHAIN: 'sui:testnet',
    SUI_MAINNET_CHAIN: 'sui:mainnet',
    registerWallet: jest.fn(),
  };
});

import { ProviderSui } from './OnekeySuiProvider';
import { OnekeySuiStandardWallet } from './OnekeySuiStandardWallet';

import type {
  SuiSignAndExecuteTransactionBlockInput,
  SuiSignAndExecuteTransactionInput,
  SuiSignPersonalMessageInput,
  SuiSignTransactionBlockInput,
  SuiSignTransactionInput,
} from '@mysten/wallet-standard';

const ADDRESS = `0x${'ab'.repeat(32)}`;

// Shaped like wallet-standard's ReadonlyWalletAccount, which dApps get from
// the wallet and pass back: its fields live behind getters.
class GetterAccount {
  readonly #address: string;

  constructor(address: string) {
    this.#address = address;
  }

  get address() {
    return this.#address;
  }
}
const walletAccount = () => new GetterAccount(ADDRESS);

const transaction = {
  toJSON: () => Promise.resolve('{"version":2}'),
} as SuiSignTransactionInput['transaction'];
const transactionBlock = {
  serialize: () => '{"version":1}',
} as unknown as SuiSignTransactionBlockInput['transactionBlock'];
const message = new Uint8Array([1]);

function setup() {
  const provider = Object.create(ProviderSui.prototype) as ProviderSui;
  const bridgeRequest = jest.fn().mockResolvedValue({});
  Object.assign(provider, { bridgeRequest });
  // The bridge serializes requests, so this is what the wallet receives.
  const received = () =>
    JSON.parse(JSON.stringify(bridgeRequest.mock.calls[0][0])) as {
      params: { account?: unknown };
    };
  return { provider, received };
}

describe('Sui provider sign requests', () => {
  it.each([
    ['signTransaction', { transaction }],
    ['signAndExecuteTransaction', { transaction }],
    ['signTransactionBlock', { transactionBlock }],
    ['signAndExecuteTransactionBlock', { transactionBlock }],
    ['signMessage', { message }],
    ['signPersonalMessage', { message }],
  ] as const)('%s sends the wallet account as its address', async (method, input) => {
    const { provider, received } = setup();
    const sign = provider[method].bind(provider) as (input: unknown) => Promise<unknown>;
    await sign({ ...input, account: walletAccount(), chain: 'sui:mainnet' });

    expect(received().params.account).toEqual({ address: ADDRESS });
  });

  it('sends a plain account object as its address', async () => {
    const { provider, received } = setup();
    await provider.signPersonalMessage({
      message,
      account: { address: ADDRESS, label: 'dapp' },
    } as unknown as SuiSignPersonalMessageInput);
    expect(received().params.account).toEqual({ address: ADDRESS });
  });

  it('sends no account when the dApp gives none', async () => {
    const { provider, received } = setup();
    await provider.signTransaction({
      transaction,
      chain: 'sui:mainnet',
    } as unknown as SuiSignTransactionInput);
    expect(received().params).not.toHaveProperty('account');
  });

  it('forwards options and requestType on signAndExecuteTransactionBlock', async () => {
    const { provider, received } = setup();
    const options = {
      showEffects: true,
      showObjectChanges: true,
      showBalanceChanges: true,
      showEvents: true,
      showInput: true,
    };
    await provider.signAndExecuteTransactionBlock({
      transactionBlock,
      account: walletAccount(),
      chain: 'sui:mainnet',
      requestType: 'WaitForLocalExecution',
      options,
    } as unknown as SuiSignAndExecuteTransactionBlockInput);

    expect(received().params).toMatchObject({
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
      requestType: 'WaitForLocalExecution',
      options,
      blockSerialize: '{"version":1}',
    });
  });

  it('normalizes legacy rawEffects into base64 string effects on signAndExecuteTransaction', async () => {
    const provider = Object.create(ProviderSui.prototype) as ProviderSui;
    const bridgeRequest = jest.fn().mockResolvedValue({
      digest: 'tx-digest-1',
      effects: { status: { status: 'success' } },
      rawEffects: [1, 2, 3],
    });
    Object.assign(provider, { bridgeRequest });

    const res = await provider.signAndExecuteTransaction({
      transaction,
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignAndExecuteTransactionInput);

    expect(res).toMatchObject({
      digest: 'tx-digest-1',
      effects: 'AQID',
      rawEffects: [1, 2, 3],
    });
  });

  it('preserves standard base64 string effects on signAndExecuteTransaction', async () => {
    const provider = Object.create(ProviderSui.prototype) as ProviderSui;
    const bridgeRequest = jest.fn().mockResolvedValue({
      digest: 'tx-digest-2',
      bytes: 'dHg=',
      signature: 'c2ln',
      effects: 'AQID',
    });
    Object.assign(provider, { bridgeRequest });

    const res = await provider.signAndExecuteTransaction({
      transaction,
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignAndExecuteTransactionInput);

    expect(res).toEqual({
      digest: 'tx-digest-2',
      bytes: 'dHg=',
      signature: 'c2ln',
      effects: 'AQID',
    });
  });

  it('accepts serialized string transactions directly on signTransaction', async () => {
    const { provider, received } = setup();
    await provider.signTransaction({
      transaction: '{"version":2}' as unknown as SuiSignTransactionInput['transaction'],
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignTransactionInput);

    expect(received().params).toMatchObject({
      transaction: '{"version":2}',
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
    });
  });

  it('ignores empty or invalid rawEffects and converts Uint8Array rawEffects on signAndExecuteTransaction', async () => {
    const provider = Object.create(ProviderSui.prototype) as ProviderSui;
    const bridgeRequest = jest
      .fn()
      .mockResolvedValueOnce({
        digest: 'tx-empty',
        effects: { status: { status: 'success' } },
        rawEffects: [],
      })
      .mockResolvedValueOnce({
        digest: 'tx-invalid',
        effects: { status: { status: 'success' } },
        rawEffects: [999],
      })
      .mockResolvedValueOnce({
        digest: 'tx-u8',
        effects: { status: { status: 'success' } },
        rawEffects: new Uint8Array([1, 2, 3]),
      });
    Object.assign(provider, { bridgeRequest });

    const emptyRes = await provider.signAndExecuteTransaction({
      transaction,
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignAndExecuteTransactionInput);
    expect(emptyRes.effects).toEqual({ status: { status: 'success' } });

    const invalidRes = await provider.signAndExecuteTransaction({
      transaction,
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignAndExecuteTransactionInput);
    expect(invalidRes.effects).toEqual({ status: { status: 'success' } });

    const u8Res = await provider.signAndExecuteTransaction({
      transaction,
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignAndExecuteTransactionInput);
    expect(u8Res.effects).toBe('AQID');
  });

  it('throws Invalid Sui transaction when transaction is null or undefined', async () => {
    const { provider } = setup();
    await expect(
      provider.signTransaction({
        transaction: null,
        account: walletAccount(),
        chain: 'sui:mainnet',
      } as unknown as SuiSignTransactionInput),
    ).rejects.toThrow('Invalid Sui transaction');
  });

  it('omits raw Uint8Array message payload on signPersonalMessage', async () => {
    const { provider, received } = setup();
    await provider.signPersonalMessage({
      message: new Uint8Array([1, 2, 3]),
      account: walletAccount(),
      chain: 'sui:mainnet',
    } as unknown as SuiSignPersonalMessageInput);

    expect(received().params).toEqual({
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
      walletSerialize: '{}',
      messageSerialize: '010203',
    });
  });
});

describe('OnekeySuiStandardWallet', () => {
  function createMockProvider() {
    const emitter = new EventEmitter();
    const provider = {
      hasPermissions: jest.fn().mockResolvedValue(true),
      requestPermissions: jest.fn().mockResolvedValue(true),
      getAccounts: jest.fn().mockResolvedValue([
        { address: ADDRESS, publicKey: `0x${'11'.repeat(32)}` },
      ]),
      getActiveChain: jest.fn().mockResolvedValue('sui:mainnet'),
      disconnect: jest.fn().mockImplementation(async () => {
        emitter.emit('accountChanged', null);
      }),
      onNetworkChange: jest.fn((listener: (network: string | null) => void) => {
        emitter.on('networkChange', listener);
      }),
      onAccountChange: jest.fn(
        (listener: (account: { address: string; publicKey: string } | null) => void) => {
          emitter.on('accountChanged', listener);
        },
      ),
    };
    return { provider: provider as unknown as ProviderSui, mocks: provider, emitter };
  }

  it('connects without advertising unsupported intents and parses 0x-prefixed public keys', async () => {
    const { provider, mocks } = createMockProvider();
    mocks.hasPermissions.mockResolvedValueOnce(false).mockResolvedValue(true);
    const wallet = new OnekeySuiStandardWallet(provider);

    const res = await wallet.features['standard:connect'].connect();
    expect(res.supportedIntents).toBeUndefined();
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].address).toBe(ADDRESS);
    expect(Array.from(res.accounts[0].publicKey)).toEqual(new Array(32).fill(0x11));
  });

  it('waits for superseding accountChanged notification so connect never returns empty accounts', async () => {
    const { provider, mocks, emitter } = createMockProvider();
    mocks.hasPermissions.mockResolvedValueOnce(false).mockResolvedValue(true);

    let resolveConnectChain!: (chain: string) => void;
    let resolveEventChain!: (chain: string) => void;
    const connectChainPromise = new Promise<string>((resolve) => {
      resolveConnectChain = resolve;
    });
    const eventChainPromise = new Promise<string>((resolve) => {
      resolveEventChain = resolve;
    });

    mocks.getActiveChain
      .mockReturnValueOnce(connectChainPromise)
      .mockReturnValueOnce(eventChainPromise);

    const wallet = new OnekeySuiStandardWallet(provider);
    const connectPromise = wallet.features['standard:connect'].connect();

    // Wait until $connect() is suspended inside its handleAccountSwitch getActiveChain() call
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Concurrent accountChanged notification supersedes $connect()'s switch
    const latestAddress = `0x${'ef'.repeat(32)}`;
    emitter.emit('accountChanged', { address: latestAddress, publicKey: '44'.repeat(32) });

    // Original $connect() getActiveChain resolves first, while notification is still pending
    resolveConnectChain('sui:mainnet');
    let settled = false;
    void connectPromise.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    // Once superseding notification resolves, connect() returns the loaded account
    resolveEventChain('sui:mainnet');
    const res = await connectPromise;
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].address).toBe(latestAddress);
    expect(res.accounts[0].chains).toEqual(['sui:mainnet']);
  });

  it('prevents disconnect race from resurrecting account and keeps latest account on out-of-order switch', async () => {
    const { provider, mocks, emitter } = createMockProvider();
    mocks.hasPermissions.mockResolvedValueOnce(false).mockResolvedValue(true);

    let resolveChainA!: (chain: string) => void;
    let resolveChainB!: (chain: string) => void;
    const chainPromiseA = new Promise<string>((resolve) => {
      resolveChainA = resolve;
    });
    const chainPromiseB = new Promise<string>((resolve) => {
      resolveChainB = resolve;
    });

    const wallet = new OnekeySuiStandardWallet(provider);
    const onChange = jest.fn();
    wallet.features['standard:events'].on('change', onChange);

    // 1. In-flight account switch interrupted by disconnect must not resurrect account
    mocks.getActiveChain.mockReturnValueOnce(chainPromiseA);
    emitter.emit('accountChanged', { address: ADDRESS, publicKey: '11'.repeat(32) });
    emitter.emit('accountChanged', null);
    resolveChainA('sui:mainnet');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wallet.accounts).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();

    // 2. Out-of-order accountChanged(A) then accountChanged(B): B resolves first, A resolves second -> B wins
    const addressB = `0x${'cd'.repeat(32)}`;
    let resolveDelayedA!: (chain: string) => void;
    const delayedChainA = new Promise<string>((resolve) => {
      resolveDelayedA = resolve;
    });
    mocks.getActiveChain.mockReturnValueOnce(delayedChainA).mockReturnValueOnce(chainPromiseB);
    emitter.emit('accountChanged', { address: ADDRESS, publicKey: '11'.repeat(32) });
    emitter.emit('accountChanged', { address: addressB, publicKey: '22'.repeat(32) });
    resolveChainB('sui:testnet');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wallet.accounts[0].address).toBe(addressB);

    resolveDelayedA('sui:mainnet');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wallet.accounts[0].address).toBe(addressB);
    expect(wallet.accounts[0].chains).toEqual(['sui:testnet']);
  });

  it('handles malformed hex public keys and refreshes stale empty chains in $connected', async () => {
    const { provider, mocks } = createMockProvider();
    // Constructor $connected rejection should not cause unhandled rejection
    mocks.hasPermissions.mockRejectedValueOnce(new Error('bridge timeout'));
    const wallet = new OnekeySuiStandardWallet(provider);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Odd-length / non-hex publicKey falls back to empty Uint8Array without throwing
    mocks.hasPermissions.mockResolvedValue(true);
    mocks.getAccounts.mockResolvedValueOnce([{ address: ADDRESS, publicKey: '0xzzz' }]);
    mocks.getActiveChain.mockResolvedValueOnce(undefined);
    await wallet.features['standard:connect'].connect();
    expect(wallet.accounts).toHaveLength(1);
    expect(wallet.accounts[0].publicKey).toEqual(new Uint8Array());
    expect(wallet.accounts[0].chains).toEqual([]);

    // Next $connected refreshes when prior chains/publicKey were empty
    mocks.getAccounts.mockResolvedValueOnce([
      { address: ADDRESS, publicKey: `0x${'33'.repeat(32)}` },
    ]);
    mocks.getActiveChain.mockResolvedValueOnce('sui:mainnet');
    await wallet.$connected();
    expect(wallet.accounts[0].chains).toEqual(['sui:mainnet']);
    expect(Array.from(wallet.accounts[0].publicKey)).toEqual(new Array(32).fill(0x33));
  });

  it('emits change with empty accounts on wallet-initiated disconnect and keeps listeners', async () => {
    const { provider, mocks, emitter } = createMockProvider();
    mocks.hasPermissions.mockResolvedValueOnce(false).mockResolvedValue(true);
    const wallet = new OnekeySuiStandardWallet(provider);
    const onChange = jest.fn();
    wallet.features['standard:events'].on('change', onChange);

    await wallet.features['standard:connect'].connect();
    expect(wallet.accounts).toHaveLength(1);

    // Wallet-initiated disconnect
    emitter.emit('accountChanged', null);
    expect(wallet.accounts).toHaveLength(0);
    expect(onChange).toHaveBeenLastCalledWith({ accounts: [] });

    // Reconnect still notifies existing listener
    emitter.emit('accountChanged', { address: ADDRESS, publicKey: '22'.repeat(32) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wallet.accounts).toHaveLength(1);
    expect(onChange).toHaveBeenLastCalledWith({
      accounts: wallet.accounts,
      chains: ['sui:mainnet'],
    });
  });

  it('emits change once on dApp-initiated disconnect and updates account chains on network switch', async () => {
    const { provider, mocks, emitter } = createMockProvider();
    mocks.hasPermissions.mockResolvedValueOnce(false).mockResolvedValue(true);
    const wallet = new OnekeySuiStandardWallet(provider);
    const onChange = jest.fn();
    wallet.features['standard:events'].on('change', onChange);

    await wallet.features['standard:connect'].connect();
    emitter.emit('networkChange', 'sui:testnet');
    expect(wallet.accounts[0].chains).toEqual(['sui:testnet']);
    expect(onChange).toHaveBeenLastCalledWith({
      accounts: wallet.accounts,
      chains: ['sui:testnet'],
    });

    onChange.mockClear();
    await wallet.features['standard:disconnect'].disconnect();
    expect(wallet.accounts).toHaveLength(0);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ accounts: [] });
  });
});
