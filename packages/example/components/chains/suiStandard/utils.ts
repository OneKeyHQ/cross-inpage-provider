// Copyright (c) Mysten Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';

export function createSuiClient(network: 'mainnet' | 'testnet') {
  return new SuiGrpcClient({ network, baseUrl: `https://fullnode.${network}.sui.io:443` });
}

export async function sponsorTransaction(
  client: SuiGrpcClient,
  sender: string,
  transactionKindBytes: Uint8Array,
) {
  const { objects } = await client.listCoins({ owner: sender, limit: 1 });

  const tx = Transaction.fromKind(transactionKindBytes);
  tx.setSender(sender);
  tx.setGasOwner(sender);
  tx.setGasPayment(objects.map(({ objectId, version, digest }) => ({ objectId, version, digest })));

  return tx;
}
