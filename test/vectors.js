// Reference vectors for the JS, Python, and Rust clients, computed with @solana/web3.js and the
// Anchor coder from the canonical IDLs (`idl/{deployed,deployed-public,latest,latest-public}.json`
// and legacy `synatra-idl.json`): PDAs, public & admin instruction keys and data across deployed
// and latest targets, and account decoding (`Pool`, `ClaimRecord`, `Global`).
// `node test/vectors.js` rewrites test/vectors.json; test/vectors.test.js fails if it is stale.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as anchor from '@coral-xyz/anchor'
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { resolveIdl, SYNATRA_PROGRAM_ADDRESS, previewStake, previewUnstake } from '../src/core.js'

const { BorshAccountsCoder, BorshInstructionCoder, web3 } = anchor
const { BN } = anchor.default
const { PublicKey, SystemProgram } = web3

const PROGRAM_ID = new PublicKey(SYNATRA_PROGRAM_ADDRESS)
const DEVNET_PROGRAM_ID = new PublicKey('G2HTbxYa9XpiZviwnjtTrPCpfRxT8c6L9BvvJFo59ESx')
const USER = new PublicKey('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU')
const PAYER = new PublicKey('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d')
const MANAGER = new PublicKey('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin')
const ORACLE = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const DESTINATION = new PublicKey('SysvarRent111111111111111111111111111111111')
const SOL = new PublicKey('So11111111111111111111111111111111111111111')
const USDC = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const RECEIPTS = [
  new PublicKey('yso11GJ3cEsFbmLV9XaFNg2rAmH9yN4oNNbGSDUAVq6'),
  new PublicKey('yUSDGaRxJ2Xh4nJdqaR1JRHLxEr7BTCqdnfhSaaETPE'),
]

const pdaFor = (programId, seed) =>
  PublicKey.findProgramAddressSync([Buffer.from(seed)], programId)
const pda = (seed) => pdaFor(PROGRAM_ID, seed)
const ata = (owner, mint) =>
  PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )[0]

const deployedAdminIdl = resolveIdl({ target: 'deployed', surface: 'admin', programAddress: PROGRAM_ID })
const latestAdminIdl = resolveIdl({ target: 'latest', surface: 'admin', programAddress: PROGRAM_ID })

const deployedIxCoder = new BorshInstructionCoder(deployedAdminIdl)
const latestIxCoder = new BorshInstructionCoder(latestAdminIdl)
const accountsCoder = new BorshAccountsCoder(deployedAdminIdl)

const meta = (pubkey, signer, writable) => ({ pubkey: pubkey.toBase58(), signer, writable })

function buildKeysFromIdl(idl, ixName, map) {
  const ix = idl.instructions.find((i) => i.name === ixName)
  if (!ix) throw new Error(`Missing instruction ${ixName} in IDL`)
  return ix.accounts.map((a) => {
    const pubkey = a.address ? new PublicKey(a.address) : map[a.name]
    if (!pubkey) throw new Error(`Missing account ${a.name} for ${ixName}`)
    return meta(pubkey, Boolean(a.signer), Boolean(a.writable))
  })
}

export const buildVectors = async () => {
  const pdas = ['global', 'pool-0', 'pool-1', 'pool-5', 'claim-0-0', 'claim-1-42'].map((seed) => {
    const [address, bump] = pda(seed)
    return { seed, address: address.toBase58(), bump }
  })
  const customProgramPdas = ['global', 'pool-0', 'pool-5', 'claim-5-7'].map((seed) => {
    const [address, bump] = pdaFor(DEVNET_PROGRAM_ID, seed)
    return { seed, address: address.toBase58(), bump }
  })
  const atas = [
    [USER, SOL],
    [USER, USDC],
    [pda('pool-1')[0], USDC],
  ].map(([owner, mint]) => ({
    owner: owner.toBase58(),
    mint: mint.toBase58(),
    address: ata(owner, mint).toBase58(),
  }))

  const globalPda = pda('global')[0]
  const pool0 = pda('pool-0')[0]
  const pool1 = pda('pool-1')[0]
  const pool2 = pda('pool-2')[0]
  const claim0_4 = pda('claim-0-4')[0]
  const claim1_42 = pda('claim-1-42')[0]
  const amount = '1000000000'

  // Legacy-compatible `instructions` array (deployed public instructions)
  const instructions = [
    {
      name: 'stake_sol',
      poolId: 0,
      amount,
      keys: buildKeysFromIdl(deployedAdminIdl, 'stake_sol', {
        signer: USER,
        payer: USER,
        pool: pool0,
        receipt_token: RECEIPTS[0],
        user_receipt_ata: ata(USER, RECEIPTS[0]),
      }),
      data: deployedIxCoder.encode('stake_sol', { amount: new BN(amount) }).toString('hex'),
    },
    {
      name: 'stake_token',
      poolId: 1,
      amount,
      keys: buildKeysFromIdl(deployedAdminIdl, 'stake_token', {
        signer: USER,
        payer: USER,
        pool: pool1,
        stake_token: USDC,
        receipt_token: RECEIPTS[1],
        user_stake_ata: ata(USER, USDC),
        user_receipt_ata: ata(USER, RECEIPTS[1]),
        pool_stake_ata: ata(pool1, USDC),
      }),
      data: deployedIxCoder.encode('stake_token', { amount: new BN(amount) }).toString('hex'),
    },
    {
      name: 'unstake',
      poolId: 1,
      nonce: 42,
      amount,
      keys: buildKeysFromIdl(deployedAdminIdl, 'unstake', {
        signer: USER,
        payer: USER,
        pool: pool1,
        receipt_token: RECEIPTS[1],
        user_receipt_ata: ata(USER, RECEIPTS[1]),
        claim_record: claim1_42,
      }),
      data: deployedIxCoder.encode('unstake', { receipt_amount: new BN(amount) }).toString('hex'),
    },
  ]

  // Latest-target public instructions (captures account & writable changes, plus separate payer)
  const latestPublicInstructions = [
    {
      name: 'stake_sol',
      poolId: 0,
      amount,
      payer: PAYER.toBase58(),
      keys: buildKeysFromIdl(latestAdminIdl, 'stake_sol', {
        signer: USER,
        payer: PAYER,
        pool: pool0,
        receipt_token: RECEIPTS[0],
        user_receipt_ata: ata(USER, RECEIPTS[0]),
      }),
      data: latestIxCoder.encode('stake_sol', { amount: new BN(amount) }).toString('hex'),
    },
    {
      name: 'stake_token',
      poolId: 1,
      amount,
      keys: buildKeysFromIdl(latestAdminIdl, 'stake_token', {
        signer: USER,
        payer: USER,
        pool: pool1,
        stake_token: USDC,
        receipt_token: RECEIPTS[1],
        user_stake_ata: ata(USER, USDC),
        user_receipt_ata: ata(USER, RECEIPTS[1]),
        pool_stake_ata: ata(pool1, USDC),
      }),
      data: latestIxCoder.encode('stake_token', { amount: new BN(amount) }).toString('hex'),
    },
    {
      name: 'unstake',
      poolId: 1,
      nonce: 42,
      amount,
      keys: buildKeysFromIdl(latestAdminIdl, 'unstake', {
        signer: USER,
        payer: USER,
        pool: pool1,
        receipt_token: RECEIPTS[1],
        user_receipt_ata: ata(USER, RECEIPTS[1]),
        claim_record: claim1_42,
      }),
      data: latestIxCoder.encode('unstake', { receipt_amount: new BN(amount) }).toString('hex'),
    },
  ]

  // Admin instructions across both `deployed` and `latest` targets
  const buildAdminCases = (idl, coder, target) => {
    const cases = [
      {
        target,
        name: 'initialize',
        params: {
          signer: USER.toBase58(),
          admin: MANAGER.toBase58(),
          count: '0',
          allow_public_pool_creation: false,
        },
        keys: buildKeysFromIdl(idl, 'initialize', { signer: USER, global: globalPda }),
        data: coder
          .encode('initialize', {
            admin: MANAGER,
            count: new BN(0),
            allow_public_pool_creation: false,
          })
          .toString('hex'),
      },
      {
        target,
        name: 'create_pool',
        params: {
          signer: USER.toBase58(),
          pool_id: 2,
          manager: MANAGER.toBase58(),
          oracle: ORACLE.toBase58(),
          stake_token: USDC.toBase58(),
          receipt_token: RECEIPTS[1].toBase58(),
          stake_rate: '100000',
          unstake_rate: '100000',
          receipt_max_supply: '1000000000000',
          nonce: '0',
        },
        keys: buildKeysFromIdl(idl, 'create_pool', {
          signer: USER,
          global: globalPda,
          pool: pool2,
          receipt_token: RECEIPTS[1],
        }),
        data: coder
          .encode('create_pool', {
            manager: MANAGER,
            oracle: ORACLE,
            stake_token: USDC,
            stake_rate: new BN(100_000),
            unstake_rate: new BN(100_000),
            receipt_max_supply: new BN('1000000000000'),
            nonce: new BN(0),
          })
          .toString('hex'),
      },
      {
        target,
        name: 'set_rates',
        params: {
          signer: ORACLE.toBase58(),
          pool_id: 0,
          stake_rate: '105000',
          unstake_rate: '104500',
        },
        keys: buildKeysFromIdl(idl, 'set_rates', { signer: ORACLE, pool: pool0 }),
        data: coder
          .encode('set_rates', {
            stake_rate: new BN(105_000),
            unstake_rate: new BN(104_500),
          })
          .toString('hex'),
      },
      {
        target,
        name: 'update_limit',
        params: {
          manager: MANAGER.toBase58(),
          pool_id: 1,
          new_limit: '5000000000',
        },
        keys: buildKeysFromIdl(idl, 'update_limit', { manager: MANAGER, pool: pool1 }),
        data: coder.encode('update_limit', { new_limit: new BN('5000000000') }).toString('hex'),
      },
      {
        target,
        name: 'fulfill_sol',
        params: {
          signer: MANAGER.toBase58(),
          pool_id: 0,
          nonce: 4,
          claimer: USER.toBase58(),
        },
        keys: buildKeysFromIdl(idl, 'fulfill_sol', {
          signer: MANAGER,
          pool: pool0,
          claim_record: claim0_4,
          claimer: USER,
        }),
        data: coder.encode('fulfill_sol', {}).toString('hex'),
      },
      {
        target,
        name: 'fulfill_token',
        params: {
          signer: MANAGER.toBase58(),
          pool_id: 1,
          nonce: 42,
          stake_token: USDC.toBase58(),
          claimer: USER.toBase58(),
        },
        keys: buildKeysFromIdl(idl, 'fulfill_token', {
          signer: MANAGER,
          pool: pool1,
          claim_record: claim1_42,
          stake_token: USDC,
          claimer: USER,
          fulfiller_stake_ata: ata(MANAGER, USDC),
          claimer_stake_ata: ata(USER, USDC),
        }),
        data: coder.encode('fulfill_token', {}).toString('hex'),
      },
      {
        target,
        name: 'withdraw_sol',
        params: {
          manager: MANAGER.toBase58(),
          pool_id: 0,
          amount: '500000000',
          destination: DESTINATION.toBase58(),
        },
        keys: buildKeysFromIdl(idl, 'withdraw_sol', {
          manager: MANAGER,
          pool: pool0,
          destination: DESTINATION,
        }),
        data: coder.encode('withdraw_sol', { amount: new BN(500_000_000) }).toString('hex'),
      },
      {
        target,
        name: 'withdraw_token',
        params: {
          manager: MANAGER.toBase58(),
          pool_id: 1,
          amount: '250000000',
          token_mint: USDC.toBase58(),
          destination: DESTINATION.toBase58(),
        },
        keys: buildKeysFromIdl(idl, 'withdraw_token', {
          manager: MANAGER,
          pool: pool1,
          token: USDC,
          destination: DESTINATION,
          pool_ata: ata(pool1, USDC),
          destination_ata: ata(DESTINATION, USDC),
        }),
        data: coder.encode('withdraw_token', { amount: new BN(250_000_000) }).toString('hex'),
      },
    ]

    if (target === 'latest') {
      cases.push(
        {
          target,
          name: 'update_config',
          variant: 'both_some',
          params: {
            signer: USER.toBase58(),
            new_admin: MANAGER.toBase58(),
            allow_public_pool_creation: true,
          },
          keys: buildKeysFromIdl(idl, 'update_config', { signer: USER, global: globalPda }),
          data: coder
            .encode('update_config', {
              new_admin: MANAGER,
              allow_public_pool_creation: true,
            })
            .toString('hex'),
        },
        {
          target,
          name: 'update_config',
          variant: 'admin_none',
          params: {
            signer: USER.toBase58(),
            new_admin: null,
            allow_public_pool_creation: false,
          },
          keys: buildKeysFromIdl(idl, 'update_config', { signer: USER, global: globalPda }),
          data: coder
            .encode('update_config', {
              new_admin: null,
              allow_public_pool_creation: false,
            })
            .toString('hex'),
        },
        {
          target,
          name: 'update_pool_roles',
          variant: 'oracle_only',
          params: {
            signer: USER.toBase58(),
            pool_id: 0,
            new_manager: null,
            new_oracle: ORACLE.toBase58(),
          },
          keys: buildKeysFromIdl(idl, 'update_pool_roles', {
            signer: USER,
            global: globalPda,
            pool: pool0,
          }),
          data: coder
            .encode('update_pool_roles', {
              new_manager: null,
              new_oracle: ORACLE,
            })
            .toString('hex'),
        }
      )
    }

    return cases
  }

  const adminInstructions = [
    ...buildAdminCases(deployedAdminIdl, deployedIxCoder, 'deployed'),
    ...buildAdminCases(latestAdminIdl, latestIxCoder, 'latest'),
  ]

  const pool = {
    id: '1',
    manager: USER.toBase58(),
    oracle: SystemProgram.programId.toBase58(),
    stake_token: USDC.toBase58(),
    receipt_token: RECEIPTS[1].toBase58(),
    stake_rate: '104321',
    unstake_rate: '104000',
    receipt_max_supply: '18446744073709551615',
    nonce: '42',
  }
  const claim = {
    pool_id: '1',
    claimer: USER.toBase58(),
    nonce: '41',
    receipt_amount: '2500000',
    unstake_rate: '104000',
    fulfilled: true,
  }
  const globalAccount = {
    admin: MANAGER.toBase58(),
    count: '6',
    allow_public_pool_creation: false,
  }
  const toBn = (o) =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => [
        k,
        typeof v === 'boolean' ? v : v.length < 32 ? new BN(v) : new PublicKey(v),
      ])
    )
  const accounts = [
    {
      name: 'Pool',
      fields: pool,
      data: (await accountsCoder.encode('Pool', toBn(pool))).toString('base64'),
    },
    {
      name: 'ClaimRecord',
      fields: claim,
      data: (await accountsCoder.encode('ClaimRecord', toBn(claim))).toString('base64'),
    },
    {
      name: 'Global',
      fields: globalAccount,
      data: (await accountsCoder.encode('Global', toBn(globalAccount))).toString('base64'),
    },
  ]

  const rateMath = [
    {
      kind: 'stake',
      amount: '1000000000',
      rate: '104321',
      expected: previewStake(1_000_000_000n, 104_321n).toString(),
    },
    {
      kind: 'unstake',
      amount: '2500000',
      rate: '104000',
      expected: previewUnstake(2_500_000n, 104_000n).toString(),
    },
  ]

  return {
    programId: PROGRAM_ID.toBase58(),
    devnetProgramId: DEVNET_PROGRAM_ID.toBase58(),
    user: USER.toBase58(),
    payer: PAYER.toBase58(),
    manager: MANAGER.toBase58(),
    oracle: ORACLE.toBase58(),
    destination: DESTINATION.toBase58(),
    receiptMints: RECEIPTS.map((r) => r.toBase58()),
    pdas,
    customProgramPdas,
    atas,
    instructions,
    latestPublicInstructions,
    adminInstructions,
    accounts,
    rateMath,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = fileURLToPath(new URL('./vectors.json', import.meta.url))
  writeFileSync(path, JSON.stringify(await buildVectors(), null, 2) + '\n')
  console.log(`wrote ${path}`)
}
