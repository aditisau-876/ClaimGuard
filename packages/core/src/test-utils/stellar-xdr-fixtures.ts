
import {
  Account,
  Asset,
  BASE_FEE,
  Claimant,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

export type FixtureNetwork = "testnet" | "mainnet";

export interface ClaimableBalanceFixtureOptions {
  network?: FixtureNetwork;
  amount?: string;
  sourceAccount?: string;
  claimants: Claimant[];
  additionalOperations?: ReturnType<typeof Operation.payment>[];
}

export interface ClaimableBalanceFixture {
  xdr: string;
  sourceAccount: string;
  claimantAccounts: string[];
  network: FixtureNetwork;
}

/**
 * Generate a real Stellar transaction XDR for local testing.
 *
 * No network calls are performed.
 * No transaction is signed or submitted.
 * No secret key is returned or persisted.
 */
export function createClaimableBalanceFixture(
  options: ClaimableBalanceFixtureOptions,
): ClaimableBalanceFixture {
  const network = options.network ?? "testnet";

  const sourceAccount =
    options.sourceAccount ?? Keypair.random().publicKey();

  const account = new Account(sourceAccount, "1");

  const networkPassphrase =
    network === "mainnet"
      ? Networks.PUBLIC
      : Networks.TESTNET;

  const createBalanceOperation =
    Operation.createClaimableBalance({
      asset: Asset.native(),
      amount: options.amount ?? "10",
      claimants: options.claimants,
    });

  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase,
  });

  builder.addOperation(createBalanceOperation);

  for (const operation of options.additionalOperations ?? []) {
    builder.addOperation(operation);
  }

  const transaction = builder
    .setTimeout(180)
    .build();

  return {
    xdr: transaction.toXDR(),
    sourceAccount,
    claimantAccounts: options.claimants.map(
      (claimant) => claimant.destination,
    ),
    network,
  };
}

/**
 * Create a random public account ID for local fixtures.
 * The private key is not returned or stored.
 */
export function createFixtureAccount(): string {
  return Keypair.random().publicKey();
}
