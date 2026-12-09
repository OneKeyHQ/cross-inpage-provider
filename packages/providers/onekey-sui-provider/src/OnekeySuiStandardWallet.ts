import {
  ReadonlyWalletAccount,
  SUI_DEVNET_CHAIN,
  SUI_TESTNET_CHAIN,
  SUI_MAINNET_CHAIN,
  registerWallet,
} from '@mysten/wallet-standard';
import mitt from 'mitt';

import { hexToBytes } from '@onekeyfe/cross-inpage-provider-core';

import { ALL_PERMISSION_TYPES } from './types';

import type { ProviderSui } from './OnekeySuiProvider';
import type { AccountInfo, PermissionType, WalletInfo } from './types';
import type {
  IdentifierArray,
  IdentifierString,
  StandardConnectFeature,
  StandardConnectMethod,
  StandardDisconnectFeature,
  StandardDisconnectMethod,
  StandardEventsFeature,
  StandardEventsListeners,
  StandardEventsOnMethod,
  SuiSignAndExecuteTransactionBlockFeature,
  SuiSignAndExecuteTransactionBlockMethod,
  SuiSignAndExecuteTransactionFeature,
  SuiSignAndExecuteTransactionMethod,
  SuiSignMessageFeature,
  SuiSignMessageMethod,
  SuiSignPersonalMessageFeature,
  SuiSignPersonalMessageMethod,
  SuiSignTransactionBlockFeature,
  SuiSignTransactionBlockMethod,
  SuiSignTransactionFeature,
  SuiSignTransactionMethod,
  Wallet,
} from '@mysten/wallet-standard';
import type { Emitter } from 'mitt';

type WalletEventsMap = {
  [E in keyof StandardEventsListeners]: Parameters<StandardEventsListeners[E]>[0];
};

type Features = StandardConnectFeature &
  StandardDisconnectFeature &
  StandardEventsFeature &
  SuiSignAndExecuteTransactionBlockFeature &
  SuiSignTransactionBlockFeature &
  SuiSignMessageFeature &
  // standard features 1.1
  SuiSignPersonalMessageFeature &
  // standard features 2.0
  SuiSignAndExecuteTransactionFeature &
  SuiSignTransactionFeature;

enum Feature {
  STANDARD__CONNECT = 'standard:connect',
  STANDARD__DISCONNECT = 'standard:disconnect',
  STANDARD__EVENTS = 'standard:events',
  SUI__SIGN_AND_EXECUTE_TRANSACTION_BLOCK = 'sui:signAndExecuteTransactionBlock',
  SUI__SIGN_TRANSACTION_BLOCK = 'sui:signTransactionBlock',
  SUI__SIGN_MESSAGE = 'sui:signMessage',
  SUI__SIGN_PERSONAL_MESSAGE = 'sui:signPersonalMessage',
  SUI__SIGN_AND_EXECUTE_TRANSACTION = 'sui:signAndExecuteTransaction',
  SUI__SIGN_TRANSACTION = 'sui:signTransaction',
}

function parsePublicKeyBytes(publicKey: string | Uint8Array | null | undefined): Uint8Array {
  if (publicKey instanceof Uint8Array) {
    return new Uint8Array(publicKey);
  }
  if (typeof publicKey !== 'string') {
    return new Uint8Array();
  }
  const normalized = publicKey.trim().replace(/^0x/i, '');
  if (!normalized || normalized.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(normalized)) {
    return new Uint8Array();
  }
  return hexToBytes(normalized);
}

function areBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export class OnekeySuiStandardWallet implements Wallet {
  readonly version = '1.0.0' as const;
  readonly _name = 'OneKey Wallet' as const;
  readonly provider: ProviderSui;
  readonly options?: WalletInfo;

  _events: Emitter<WalletEventsMap>;
  _account: ReadonlyWalletAccount | null;
  private _accountRevision = 0;
  private _disconnectRevision = 0;
  private _pendingAccountSwitch: Promise<void> | null = null;

  get name() {
    return this.options?.name ?? this._name;
  }

  get icon() {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return, @typescript-eslint/no-explicit-any
    return (this.options?.logo || '') as any;
  }

  get chains() {
    return [SUI_DEVNET_CHAIN, SUI_TESTNET_CHAIN, SUI_MAINNET_CHAIN] as IdentifierArray;
  }

  get accounts() {
    return this._account ? [this._account] : [];
  }

  get features(): Features {
    return {
      [Feature.STANDARD__CONNECT]: {
        version: '1.0.0',
        connect: this.$connect,
      },
      [Feature.STANDARD__DISCONNECT]: {
        version: '1.0.0',
        disconnect: this.$disconnect,
      },
      [Feature.STANDARD__EVENTS]: {
        version: '1.0.0',
        on: this.$on,
      },
      [Feature.SUI__SIGN_AND_EXECUTE_TRANSACTION_BLOCK]: {
        version: '1.0.0',
        signAndExecuteTransactionBlock: this.$signAndExecuteTransactionBlock,
      },
      [Feature.SUI__SIGN_TRANSACTION_BLOCK]: {
        version: '1.0.0',
        signTransactionBlock: this.$signTransactionBlock,
      },
      [Feature.SUI__SIGN_MESSAGE]: {
        version: '1.0.0',
        signMessage: this.$signMessage,
      },
      [Feature.SUI__SIGN_PERSONAL_MESSAGE]: {
        version: '1.1.0',
        signPersonalMessage: this.$signPersonalMessage,
      },
      [Feature.SUI__SIGN_AND_EXECUTE_TRANSACTION]: {
        version: '2.0.0',
        signAndExecuteTransaction: this.$signAndExecuteTransaction,
      },
      [Feature.SUI__SIGN_TRANSACTION]: {
        version: '2.0.0',
        signTransaction: this.$signTransaction,
      },
    };
  }

  constructor(provider: ProviderSui, options?: WalletInfo) {
    this.provider = provider;
    this._events = mitt();
    this._account = null;
    this.options = options;
    this.subscribeEventFromBackend();
    void this.$connected().catch(() => undefined);
  }

  $on: StandardEventsOnMethod = (event, listener) => {
    this._events.on(event, listener);
    return () => this._events.off(event, listener);
  };

  $connected = async () => {
    const disconnectRevision = this._disconnectRevision;
    if (!(await this.$hasPermissions(['viewAccount']))) {
      return;
    }
    if (disconnectRevision !== this._disconnectRevision) {
      return;
    }
    const accounts = await this.provider.getAccounts();
    if (disconnectRevision !== this._disconnectRevision) {
      return;
    }
    const [account] = accounts;
    if (!account) {
      return;
    }

    const activateAccount = this._account;
    const nextPublicKey = parsePublicKeyBytes(account.publicKey);
    if (
      activateAccount &&
      activateAccount.address === account.address &&
      activateAccount.chains.length > 0 &&
      areBytesEqual(new Uint8Array(activateAccount.publicKey), nextPublicKey)
    ) {
      return { accounts: this.accounts };
    }

    await this.handleAccountSwitch(account);
    return { accounts: this.accounts };
  };

  $connect: StandardConnectMethod = async (input) => {
    if (!input?.silent) {
      await this.provider.requestPermissions();
    }

    await this.$connected();

    return {
      accounts: this.accounts,
    };
  };

  $disconnect: StandardDisconnectMethod = async () => {
    await this.provider.disconnect();
    this.handleDisconnected();
  };

  getActiveChain() {
    return this.provider.getActiveChain();
  }

  $hasPermissions(permissions: readonly PermissionType[] = ALL_PERMISSION_TYPES) {
    return this.provider.hasPermissions(permissions);
  }

  $signAndExecuteTransactionBlock: SuiSignAndExecuteTransactionBlockMethod = async (input) => {
    return this.provider.signAndExecuteTransactionBlock(input);
  };

  $signTransactionBlock: SuiSignTransactionBlockMethod = async (input) => {
    return this.provider.signTransactionBlock(input);
  };

  $signMessage: SuiSignMessageMethod = async (input) => {
    return this.provider.signMessage(input);
  };

  $signPersonalMessage: SuiSignPersonalMessageMethod = async (input) => {
    return this.provider.signPersonalMessage(input);
  };

  $signAndExecuteTransaction: SuiSignAndExecuteTransactionMethod = async (input) => {
    return this.provider.signAndExecuteTransaction(input);
  };

  $signTransaction: SuiSignTransactionMethod = async (input) => {
    return this.provider.signTransaction(input);
  };

  subscribeEventFromBackend() {
    this.provider.onNetworkChange((network) => {
      if (!network) {
        return;
      }
      this.handleNetworkSwitch({ network: network });
    });

    this.provider.onAccountChange((account) => {
      if (!account) {
        this.handleDisconnected();
        return;
      }
      void this.handleAccountSwitch(account).catch(() => undefined);
    });
  }

  handleDisconnected = () => {
    this._disconnectRevision += 1;
    this._accountRevision += 1;
    this._pendingAccountSwitch = null;
    const hadAccount = this._account !== null;
    this._account = null;
    if (hadAccount) {
      this._events.emit('change', {
        accounts: [],
      });
    }
  };

  private _createWalletAccount({
    address,
    publicKey,
    chains,
  }: {
    address: string;
    publicKey: Uint8Array;
    chains: IdentifierArray;
  }) {
    return new ReadonlyWalletAccount({
      address,
      publicKey,
      chains,
      features: [
        Feature.STANDARD__CONNECT,
        Feature.SUI__SIGN_AND_EXECUTE_TRANSACTION_BLOCK,
        Feature.SUI__SIGN_TRANSACTION_BLOCK,
        Feature.SUI__SIGN_MESSAGE,
        Feature.SUI__SIGN_PERSONAL_MESSAGE,
        Feature.SUI__SIGN_AND_EXECUTE_TRANSACTION,
        Feature.SUI__SIGN_TRANSACTION,
      ],
    });
  }

  handleAccountSwitch = async (payload: AccountInfo) => {
    this._accountRevision += 1;
    const revision = this._accountRevision;
    const { address, publicKey } = payload;

    const run: Promise<void> = (async () => {
      try {
        const activateChain = await this.getActiveChain();
        if (revision !== this._accountRevision) {
          return;
        }
        const chains: IdentifierArray = activateChain ? [activateChain] : [];
        this._account = this._createWalletAccount({
          address,
          publicKey: parsePublicKeyBytes(publicKey),
          chains,
        });

        this._events.emit('change', {
          accounts: this.accounts,
          chains,
        });
      } finally {
        if (revision === this._accountRevision) {
          this._pendingAccountSwitch = null;
        }
      }
    })();

    this._pendingAccountSwitch = run;
    await run;
    // If a newer account notification superseded this switch, wait for it so
    // callers like `$connect()` do not return empty accounts prematurely.
    while (this._pendingAccountSwitch !== null && this._pendingAccountSwitch !== run) {
      const latest: Promise<void> = this._pendingAccountSwitch;
      await latest.catch(() => undefined);
      if (this._pendingAccountSwitch === latest) {
        break;
      }
    }
  };

  handleNetworkSwitch = (payload: { network: string }) => {
    const { network } = payload;
    const chains: IdentifierArray = [network as IdentifierString];
    if (this._account) {
      this._account = this._createWalletAccount({
        address: this._account.address,
        publicKey: new Uint8Array(this._account.publicKey),
        chains,
      });
    }

    this._events.emit('change', {
      accounts: this.accounts,
      chains,
    });
  };
}

export function registerSuiWallet(provider: ProviderSui, options?: WalletInfo) {
  try {
    registerWallet(new OnekeySuiStandardWallet(provider, options));
  } catch (error) {
    console.error(error);
  }
}
