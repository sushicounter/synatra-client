"""Check the Python client (public + admin, deployed + latest) against test/vectors.json."""

import base64
import json
import unittest
from pathlib import Path

import synatra_client as sc
from synatra_client import admin as sc_admin

ROOT = Path(__file__).resolve().parents[2]
VECTORS = json.loads((ROOT / 'test' / 'vectors.json').read_text())
USER = sc.Pubkey(VECTORS['user'])


def metas(ix):
    return [
        {'pubkey': str(m.pubkey), 'signer': m.is_signer, 'writable': m.is_writable}
        for m in ix.accounts
    ]


class IdlTest(unittest.TestCase):
    def test_bundled_idls_match_repo_idls(self):
        root = json.loads((ROOT / 'synatra-idl.json').read_text())
        self.assertEqual(sc.IDL, root)
        pkg_idl_dir = Path(sc.__file__).parent / 'idl'
        for name in ('deployed.json', 'deployed-public.json', 'latest.json', 'latest-public.json'):
            self.assertEqual(
                json.loads((pkg_idl_dir / name).read_text()),
                json.loads((ROOT / 'idl' / name).read_text()),
                name,
            )

    def test_resolve_idl_and_surface_separation(self):
        self.assertEqual(str(sc.PROGRAM_ID), VECTORS['programId'])
        pub_idl = sc.resolve_idl(target='deployed', surface='public')
        self.assertEqual([ix['name'] for ix in pub_idl['instructions']], ['stake_sol', 'stake_token', 'unstake'])
        self.assertEqual(pub_idl['address'], VECTORS['programId'])

        dev_idl = sc.resolve_idl(target='latest', surface='admin', program_id=VECTORS['devnetProgramId'])
        self.assertEqual(dev_idl['address'], VECTORS['devnetProgramId'])
        self.assertEqual(len(dev_idl['instructions']), 13)

        # Public top-level module must not expose admin mutators
        self.assertFalse(hasattr(sc, 'set_rates_instruction'))
        self.assertFalse(hasattr(sc, 'withdraw_sol_instruction'))
        self.assertFalse(hasattr(sc, 'update_config_instruction'))


class AddressTest(unittest.TestCase):
    def test_pdas(self):
        for v in VECTORS['pdas']:
            address, bump = sc.find_program_address([v['seed'].encode()])
            self.assertEqual((str(address), bump), (v['address'], v['bump']), v['seed'])
        by_seed = {v['seed']: v['address'] for v in VECTORS['pdas']}
        self.assertEqual(str(sc.global_address()), by_seed['global'])
        self.assertEqual(str(sc.pool_address(1)), by_seed['pool-1'])
        self.assertEqual(str(sc.pool_address(5)), by_seed['pool-5'])
        self.assertEqual(str(sc.claim_address(1, 42)), by_seed['claim-1-42'])

    def test_custom_program_pdas(self):
        devnet = sc.Pubkey(VECTORS['devnetProgramId'])
        for v in VECTORS['customProgramPdas']:
            address, bump = sc.find_program_address([v['seed'].encode()], devnet)
            self.assertEqual((str(address), bump), (v['address'], v['bump']), v['seed'])
        by_seed = {v['seed']: v['address'] for v in VECTORS['customProgramPdas']}
        self.assertEqual(str(sc.global_address(devnet)), by_seed['global'])
        self.assertEqual(str(sc.pool_address(5, devnet)), by_seed['pool-5'])
        self.assertEqual(str(sc.claim_address(5, 7, devnet)), by_seed['claim-5-7'])

    def test_atas(self):
        for v in VECTORS['atas']:
            ata = sc.get_associated_token_address(sc.Pubkey(v['owner']), sc.Pubkey(v['mint']))
            self.assertEqual(str(ata), v['address'])

    def test_on_curve(self):
        self.assertTrue(sc.is_on_curve(bytes(USER)))
        self.assertFalse(sc.is_on_curve(bytes(sc.pool_address(0))))

    def test_base58_round_trip(self):
        for text in [VECTORS['user'], '11111111111111111111111111111111']:
            self.assertEqual(str(sc.Pubkey(text)), text)


class PublicInstructionTest(unittest.TestCase):
    def check(self, ix, vector):
        self.assertEqual(ix.program_id, sc.PROGRAM_ID)
        self.assertEqual(metas(ix), vector['keys'], vector['name'])
        self.assertEqual(ix.data.hex(), vector['data'], vector['name'])

    def test_deployed_public_instructions(self):
        usdc = sc.Pubkey(VECTORS['atas'][1]['mint'])
        ysol, yusd = (sc.Pubkey(m) for m in VECTORS['receiptMints'])
        by_name = {i['name']: i for i in VECTORS['instructions']}
        self.check(sc.stake_sol_instruction(USER, 0, ysol, 1_000_000_000), by_name['stake_sol'])
        self.check(sc.stake_token_instruction(USER, 1, usdc, yusd, 1_000_000_000), by_name['stake_token'])
        self.check(sc.unstake_instruction(USER, 1, yusd, 42, 1_000_000_000), by_name['unstake'])

        pool = sc.decode_account('Pool', base64.b64decode(VECTORS['accounts'][0]['data']))
        self.check(sc.stake_instruction(pool, USER, 1_000_000_000), by_name['stake_token'])

    def test_latest_public_instructions(self):
        usdc = sc.Pubkey(VECTORS['atas'][1]['mint'])
        ysol, yusd = (sc.Pubkey(m) for m in VECTORS['receiptMints'])
        payer = sc.Pubkey(VECTORS['payer'])
        by_name = {i['name']: i for i in VECTORS['latestPublicInstructions']}
        self.check(
            sc.stake_sol_instruction(USER, 0, ysol, 1_000_000_000, payer=payer, idl_target='latest'),
            by_name['stake_sol'],
        )
        self.check(
            sc.stake_token_instruction(USER, 1, usdc, yusd, 1_000_000_000, idl_target='latest'),
            by_name['stake_token'],
        )
        self.check(
            sc.unstake_instruction(USER, 1, yusd, 42, 1_000_000_000, idl_target='latest'),
            by_name['unstake'],
        )

    def test_rejects_bad_amounts(self):
        receipt = sc.Pubkey(VECTORS['receiptMints'][0])
        for bad in [0, -1, 1.5, 2**64, True]:
            with self.assertRaises(ValueError):
                sc.stake_sol_instruction(USER, 0, receipt, bad)


class AdminInstructionTest(unittest.TestCase):
    def test_all_admin_instructions_deployed_and_latest(self):
        for v in VECTORS['adminInstructions']:
            p = v['params']
            target = v['target']
            name = v['name']
            if name == 'initialize':
                ix = sc_admin.initialize_instruction(
                    p['signer'], p['admin'], int(p['count']), p['allow_public_pool_creation'], idl_target=target
                )
            elif name == 'create_pool':
                ix = sc_admin.create_pool_instruction(
                    p['signer'],
                    p['pool_id'],
                    p['manager'],
                    p['oracle'],
                    p['stake_token'],
                    p['receipt_token'],
                    int(p['stake_rate']),
                    int(p['unstake_rate']),
                    int(p['receipt_max_supply']),
                    int(p['nonce']),
                    idl_target=target,
                )
            elif name == 'set_rates':
                ix = sc_admin.set_rates_instruction(
                    p['signer'], p['pool_id'], int(p['stake_rate']), int(p['unstake_rate']), idl_target=target
                )
            elif name == 'update_limit':
                ix = sc_admin.update_limit_instruction(
                    p['manager'], p['pool_id'], int(p['new_limit']), idl_target=target
                )
            elif name == 'fulfill_sol':
                ix = sc_admin.fulfill_sol_instruction(
                    p['signer'], p['pool_id'], p['nonce'], p['claimer'], idl_target=target
                )
            elif name == 'fulfill_token':
                ix = sc_admin.fulfill_token_instruction(
                    p['signer'], p['pool_id'], p['nonce'], p['stake_token'], p['claimer'], idl_target=target
                )
            elif name == 'withdraw_sol':
                ix = sc_admin.withdraw_sol_instruction(
                    p['manager'], p['pool_id'], int(p['amount']), p['destination'], idl_target=target
                )
            elif name == 'withdraw_token':
                ix = sc_admin.withdraw_token_instruction(
                    p['manager'], p['pool_id'], int(p['amount']), p['token_mint'], p['destination'], idl_target=target
                )
            elif name == 'update_config':
                ix = sc_admin.update_config_instruction(
                    p['signer'], p['new_admin'], p['allow_public_pool_creation'], idl_target=target
                )
            elif name == 'update_pool_roles':
                ix = sc_admin.update_pool_roles_instruction(
                    p['signer'], p['pool_id'], p['new_manager'], p['new_oracle'], idl_target=target
                )
            else:
                self.fail(f'unhandled admin instruction {name}')

            self.assertEqual(ix.program_id, sc.PROGRAM_ID, f'{target}:{name}')
            self.assertEqual(metas(ix), v['keys'], f'{target}:{name} keys')
            self.assertEqual(ix.data.hex(), v['data'], f'{target}:{name} data')

    def test_latest_only_instructions_rejected_on_deployed(self):
        with self.assertRaises(ValueError):
            sc_admin.update_config_instruction(USER, USER, True, idl_target='deployed')
        with self.assertRaises(ValueError):
            sc_admin.update_pool_roles_instruction(USER, 0, USER, None, idl_target='deployed')


class AccountAndMathTest(unittest.TestCase):
    def test_decode_all_accounts(self):
        for v in VECTORS['accounts']:
            decoded = sc.decode_account(v['name'], base64.b64decode(v['data']))
            expected = {
                k: val if isinstance(val, bool) else int(val) if len(val) < 32 else sc.Pubkey(val)
                for k, val in v['fields'].items()
            }
            self.assertEqual(decoded, expected, v['name'])
        global_vec = next(a for a in VECTORS['accounts'] if a['name'] == 'Global')
        self.assertEqual(sc_admin.decode_global(base64.b64decode(global_vec['data']))['count'], 6)

    def test_rate_math(self):
        for v in VECTORS['rateMath']:
            fn = sc.preview_stake if v['kind'] == 'stake' else sc.preview_unstake
            self.assertEqual(str(fn(int(v['amount']), int(v['rate']))), v['expected'])

    def test_rejects_wrong_discriminator(self):
        data = base64.b64decode(VECTORS['accounts'][1]['data'])
        with self.assertRaises(ValueError):
            sc.decode_account('Pool', data)

    def test_rejects_short_data(self):
        data = base64.b64decode(VECTORS['accounts'][0]['data'])
        for cut in [12, 40, len(data) - 1]:
            with self.assertRaises(ValueError):
                sc.decode_account('Pool', data[:cut])


if __name__ == '__main__':
    unittest.main()
