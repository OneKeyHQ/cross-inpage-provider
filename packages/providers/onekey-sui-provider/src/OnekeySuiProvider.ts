import { bytesToHex } from '@onekeyfe/cross-inpage-provider-core';
/* eslint-disable tsdoc/syntax */
import type { IInpageProviderConfig } from '@onekeyfe/cross-inpage-provider-core';
import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import type { IJsonRpcRequest } from '@onekeyfe/cross-inpage-provider-types';
import { getOrCreateExtInjectedJsBridge } from '@onekeyfe/extension-bridge-injected';

import { ProviderSuiBase } from './ProviderSuiBase';
import { ALL_PERMISSION_TYPES } from './types';

import type * as TypeUtils from './type-utils';
import type { AccountInfo , PermissionType } from './types';
import type {
  IdentifierString,
  SignedTransaction,
  SuiSignAndExecuteTransactionBlockInput,
  SuiSignAndExecuteTransactionBlockOutput,
  SuiSignAndExecuteTransactionInput,
  SuiSignAndExecuteTransactionOutput,
  SuiSignMessageInput,
  SuiSignMessageOutput,
  SuiSignPersonalMessageInput,
  SuiSignPersonalMessageOutput,
  SuiSignTransactionBlockInput,
  SuiSignTransactionBlockOutput,
  SuiSignTransactionInput,
} from '@mysten/wallet-standard';

const PROVIDER_EVENTS = {
  'connect': 'connect',
  'disconnect': 'disconnect',
  'accountChanged': 'accountChanged',
  'networkChange': 'networkChange',
  'message_low_level': 'message_low_level',
} as const;

type SuiProviderEventsMap = {
  [PROVIDER_EVENTS.connect]: (account: string) => void;
  [PROVIDER_EVENTS.disconnect]: () => void;
  [PROVIDER_EVENTS.accountChanged]: (
    account: { address: string; publicKey: string } | null,
  ) => void;
  [PROVIDER_EVENTS.networkChange]: (name: string | null) => void;
  [PROVIDER_EVENTS.message_low_level]: (payload: IJsonRpcRequest) => void;
};

type SignAndExecuteTransactionBlockInput = Omit<SuiSignAndExecuteTransactionBlockInput, 'transactionBlock'> & {
  blockSerialize: string;
  walletSerialize: string;
};
type SignTransactionBlockInput = Omit<SuiSignTransactionBlockInput, 'transactionBlock'> & {
  blockSerialize: string;
  walletSerialize: string;
};
type SignMessageInput = Omit<SuiSignMessageInput, 'message'> & {
  messageSerialize: string;
  walletSerialize: string;
};

type SignPersonalMessageInput = Omit<SuiSignPersonalMessageInput, 'message'> & {
  messageSerialize: string;
  walletSerialize: string;
};

type OneKeySuiSignTransactionInput = Omit<SuiSignTransactionInput, 'transaction' | 'signal'> & {
  transaction: string;
};

type OneKeySuiSignAndExecuteTransactionInput = Omit<
  SuiSignAndExecuteTransactionInput,
  'transaction' | 'signal'
> & {
  transaction: string;
};

type SuiSerializableTransaction =
  | string
  | {
      serialize?: () => string;
      toJSON?: (options?: { supportedIntents?: string[] }) => string | Promise<string>;
    };

export const SUI_SUPPORTED_TRANSACTION_INTENTS = ['CoinWithBalance'] as const;

function isValidByteArray(value: unknown): value is readonly number[] | Uint8Array {
  if (value instanceof Uint8Array) {
    return value.length > 0;
  }
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }
  const items = value as readonly unknown[];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
      return false;
    }
  }
  return true;
}

function bytesToBase64(bytes: readonly number[] | Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function normalizeSignAndExecuteTransactionOutput(
  result: unknown,
): SuiSignAndExecuteTransactionOutput {
  if (!result || typeof result !== 'object') {
    return result as SuiSignAndExecuteTransactionOutput;
  }
  const output = result as Record<string, unknown>;
  if (typeof output.effects !== 'string' && isValidByteArray(output.rawEffects)) {
    return {
      ...output,
      effects: bytesToBase64(output.rawEffects),
    } as unknown as SuiSignAndExecuteTransactionOutput;
  }
  return output as unknown as SuiSignAndExecuteTransactionOutput;
}

async function serializeSuiTransaction(transaction: SuiSerializableTransaction) {
  if (typeof transaction === 'string') {
    return transaction;
  }
  if (!transaction || typeof transaction !== 'object') {
    throw new Error('Invalid Sui transaction');
  }
  if (transaction.toJSON) {
    return transaction.toJSON({
      supportedIntents: [...SUI_SUPPORTED_TRANSACTION_INTENTS],
    });
  }
  if (transaction.serialize) {
    return transaction.serialize();
  }
  throw new Error('Invalid Sui transaction');
}

async function serializeSuiTransactionBlock(transaction: SuiSerializableTransaction) {
  if (typeof transaction === 'string') {
    return transaction;
  }
  if (!transaction || typeof transaction !== 'object') {
    throw new Error('Invalid Sui transaction');
  }
  if (transaction.serialize) {
    try {
      return transaction.serialize();
    } catch (error) {
      if (!transaction.toJSON) {
        throw error;
      }
    }
  }
  return serializeSuiTransaction(transaction);
}

export type SuiRequest = {
  'hasPermissions': (permissions: readonly PermissionType[]) => Promise<boolean>;

  'requestPermissions': (permissions: readonly PermissionType[]) => Promise<boolean>;

  'disconnect': () => Promise<void>;

  'getActiveChain': () => Promise<IdentifierString | undefined>;

  'getAccounts': () => Promise<AccountInfo[]>;

  'signAndExecuteTransactionBlock': (
    input: SignAndExecuteTransactionBlockInput,
  ) => Promise<SuiSignAndExecuteTransactionBlockOutput>;

  'signTransactionBlock': (
    input: SignTransactionBlockInput,
  ) => Promise<SuiSignTransactionBlockOutput>;

  'signMessage': (input: SignMessageInput) => Promise<SuiSignMessageOutput>;

  'signPersonalMessage': (input: SignPersonalMessageInput) => Promise<SuiSignPersonalMessageOutput>;

  'signTransaction': (input: OneKeySuiSignTransactionInput) => Promise<SignedTransaction>;

  'signAndExecuteTransaction': (
    input: OneKeySuiSignAndExecuteTransactionInput,
  ) => Promise<SuiSignAndExecuteTransactionOutput>;
};

type JsBridgeRequest = {
  [K in keyof SuiRequest]: (
    params: Parameters<SuiRequest[K]>[0],
  ) => Promise<TypeUtils.WireStringified<TypeUtils.ResolvePromise<ReturnType<SuiRequest[K]>>>>;
};

type JsBridgeRequestParams<T extends keyof JsBridgeRequest> = Parameters<JsBridgeRequest[T]>[0];

type JsBridgeRequestResponse<T extends keyof JsBridgeRequest> = ReturnType<JsBridgeRequest[T]>;

export type PROVIDER_EVENTS_STRINGS = keyof typeof PROVIDER_EVENTS;

export interface IProviderSui {
  hasPermissions(permissions: readonly PermissionType[]): Promise<boolean>;

  requestPermissions(permissions: readonly PermissionType[]): Promise<boolean>;

  /**
   * Disconnect wallet
   */
  disconnect(): Promise<void>;

  /**
   * Connect wallet, and get wallet info
   * @emits `connect` on success
   */
  getAccounts(): Promise<AccountInfo[]>;
}

export type OneKeySuiProviderProps = IInpageProviderConfig & {
  timeout?: number;
};

// Wallet-standard accounts expose their fields through getters, which the
// bridge drops when serializing: send a request's account as its address.
function withBridgeAccount(request: { method: string; params: unknown }) {
  const params = request.params as { account?: { address: string } } | undefined;
  if (!params?.account) {
    return request;
  }
  return { ...request, params: { ...params, account: { address: params.account.address } } };
}

function isWalletEventMethodMatch({ method, name }: { method: string; name: string }) {
  return method === `wallet_events_${name}`;
}

class ProviderSui extends ProviderSuiBase implements IProviderSui {
  protected _account: AccountInfo | null = null;

  constructor(props: OneKeySuiProviderProps) {
    super({
      ...props,
      bridge: props.bridge || getOrCreateExtInjectedJsBridge({ timeout: props.timeout }),
    });

    this._registerEvents();
  }

  private _registerEvents() {
    window.addEventListener('onekey_bridge_disconnect', () => {
      this._handleDisconnected();
    });

    this.on(PROVIDER_EVENTS.message_low_level, (payload) => {
      if (!payload) return;
      const { method, params } = payload;

      if (isWalletEventMethodMatch({ method, name: PROVIDER_EVENTS.accountChanged })) {
        this._handleAccountChange(params as AccountInfo | undefined);
      }

      if (isWalletEventMethodMatch({ method, name: PROVIDER_EVENTS.networkChange })) {
        this._handleNetworkChange(params as string);
      }
    });
  }

  private _callBridge<T extends keyof JsBridgeRequest>(params: {
    method: T;
    params: JsBridgeRequestParams<T>;
  }): JsBridgeRequestResponse<T> {
    return this.bridgeRequest(withBridgeAccount(params)) as JsBridgeRequestResponse<T>;
  }

  private _handleConnected(account: AccountInfo, options: { emit: boolean } = { emit: true }) {
    if (options.emit) {
      this.emit('connect', account?.address ?? null);
      this.emit(
        'accountChanged',
        account ? { address: account?.address, publicKey: account?.publicKey } : null,
      );
    }
  }

  private _handleDisconnected(options: { emit: boolean } = { emit: true }) {
    this._account = null;

    if (options.emit) {
      this.emit('disconnect');
      this.emit('accountChanged', null);
    }
  }

  isAccountsChanged(account: AccountInfo | undefined) {
    return account?.address !== this._account?.address;
  }

  // trigger by bridge account change event
  private _handleAccountChange(payload: AccountInfo | undefined) {
    if (!payload) {
      this._handleDisconnected();
      return;
    }

    if (this.isAccountsChanged(payload)) {
      this._handleConnected(payload);
    }

    this._account = payload;
  }

  private _network: string | null | undefined;
  isNetworkChanged(network: string) {
    return this._network === undefined || network !== this._network;
  }

  private _handleNetworkChange(payload: string) {
    const network = payload;
    if (this.isNetworkChanged(network)) {
      this.emit('networkChange', network || null);
    }
    this._network = network;
  }

  async hasPermissions(permissions: readonly PermissionType[] = ALL_PERMISSION_TYPES) {
    return await this._callBridge({
      method: 'hasPermissions',
      params: permissions,
    });
  }

  async requestPermissions(permissions: readonly PermissionType[] = ALL_PERMISSION_TYPES) {
    return await this._callBridge({
      method: 'requestPermissions',
      params: permissions,
    });
  }

  async disconnect(): Promise<void> {
    await this._callBridge({
      method: 'disconnect',
      params: void 0,
    });
    this._handleDisconnected();
  }

  async getAccounts() {
    const accounts = await this._callBridge({
      method: 'getAccounts',
      params: undefined,
    });
    if (accounts.length === 0) {
      this._handleDisconnected();
      throw web3Errors.provider.unauthorized();
    }
    return accounts;
  }

  async getActiveChain() {
    return this._callBridge({
      method: 'getActiveChain',
      params: undefined,
    });
  }

  async signAndExecuteTransactionBlock(
    input: SuiSignAndExecuteTransactionBlockInput,
  ): Promise<SuiSignAndExecuteTransactionBlockOutput> {
    return this._callBridge({
      method: 'signAndExecuteTransactionBlock',
      params: {
        account: input.account,
        chain: input.chain,
        ...(input.options ? { options: input.options } : {}),
        ...(input.requestType ? { requestType: input.requestType } : {}),
        walletSerialize: JSON.stringify(input.account),
        blockSerialize: await serializeSuiTransactionBlock(input.transactionBlock),
      },
    }) as Promise<SuiSignAndExecuteTransactionBlockOutput>;
  }

  async signTransactionBlock(
    input: SuiSignTransactionBlockInput,
  ): Promise<SuiSignTransactionBlockOutput> {
    return this._callBridge({
      method: 'signTransactionBlock',
      params: {
        account: input.account,
        chain: input.chain,
        walletSerialize: JSON.stringify(input.account),
        blockSerialize: await serializeSuiTransactionBlock(input.transactionBlock),
      },
    });
  }

  async signMessage(input: SuiSignMessageInput): Promise<SuiSignMessageOutput> {
    return this._callBridge({
      method: 'signMessage',
      params: {
        account: input.account,
        walletSerialize: JSON.stringify(input.account),
        messageSerialize: bytesToHex(input.message),
      },
    });
  }

  async signPersonalMessage(
    input: SuiSignPersonalMessageInput,
  ): Promise<SuiSignPersonalMessageOutput> {
    return this._callBridge({
      method: 'signPersonalMessage',
      params: {
        account: input.account,
        ...(input.chain ? { chain: input.chain } : {}),
        walletSerialize: JSON.stringify(input.account),
        messageSerialize: bytesToHex(input.message),
      },
    });
  }

  async signTransaction(input: SuiSignTransactionInput): Promise<SignedTransaction> {
    return this._callBridge({
      method: 'signTransaction',
      params: {
        transaction: await serializeSuiTransaction(input.transaction),
        account: input.account,
        chain: input.chain,
      },
    });
  }

  async signAndExecuteTransaction(
    input: SuiSignAndExecuteTransactionInput,
  ): Promise<SuiSignAndExecuteTransactionOutput> {
    const result = await this._callBridge({
      method: 'signAndExecuteTransaction',
      params: {
        transaction: await serializeSuiTransaction(input.transaction),
        account: input.account,
        chain: input.chain,
      },
    });
    return normalizeSignAndExecuteTransactionOutput(result);
  }

  isConnected() {
    return this._account !== null;
  }

  onNetworkChange(listener: SuiProviderEventsMap['networkChange']): this {
    return super.on(PROVIDER_EVENTS.networkChange, listener);
  }

  onAccountChange(listener: SuiProviderEventsMap['accountChanged']): this {
    return super.on(PROVIDER_EVENTS.accountChanged, listener);
  }

  on<E extends keyof SuiProviderEventsMap>(event: E, listener: SuiProviderEventsMap[E]): this {
    return super.on(event, listener);
  }

  emit<E extends keyof SuiProviderEventsMap>(
    event: E,
    ...args: Parameters<SuiProviderEventsMap[E]>
  ): boolean {
    return super.emit(event, ...args);
  }
}

export { ProviderSui };
