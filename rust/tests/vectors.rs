//! Check the Rust client (public + admin, deployed + latest) against test/vectors.json.

use base64::Engine;
use serde_json::Value;
use synatra_client::*;

fn vectors() -> Value {
    let text = include_str!("../../test/vectors.json");
    serde_json::from_str(text).unwrap()
}

fn key(v: &Value) -> Pubkey {
    v.as_str().unwrap().parse().unwrap()
}

fn opt_key(v: &Value) -> Option<Pubkey> {
    v.as_str().map(|s| s.parse().unwrap())
}

fn data(v: &Value) -> Vec<u8> {
    base64::engine::general_purpose::STANDARD
        .decode(v.as_str().unwrap())
        .unwrap()
}

fn check_vec(ix: Instruction, want: &Value, label: &str) {
    assert_eq!(ix.program_id, program_id(), "{label} program_id");
    let keys: Vec<Value> = ix
        .accounts
        .iter()
        .map(|m| {
            serde_json::json!({
                "pubkey": m.pubkey.to_string(),
                "signer": m.is_signer,
                "writable": m.is_writable,
            })
        })
        .collect();
    assert_eq!(Value::Array(keys), want["keys"], "{label} keys");
    let hex: String = ix.data.iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(hex, want["data"].as_str().unwrap(), "{label} data");
}

#[test]
fn bundled_idls_match_repo_idls() {
    let root: Value = serde_json::from_str(include_str!("../../synatra-idl.json")).unwrap();
    assert_eq!(idl(), &root);
    assert_eq!(
        idl_for(IdlTarget::Deployed, IdlSurface::Admin),
        &serde_json::from_str::<Value>(include_str!("../../idl/deployed.json")).unwrap()
    );
    assert_eq!(
        idl_for(IdlTarget::Deployed, IdlSurface::Public),
        &serde_json::from_str::<Value>(include_str!("../../idl/deployed-public.json")).unwrap()
    );
    assert_eq!(
        idl_for(IdlTarget::Latest, IdlSurface::Admin),
        &serde_json::from_str::<Value>(include_str!("../../idl/latest.json")).unwrap()
    );
    assert_eq!(
        idl_for(IdlTarget::Latest, IdlSurface::Public),
        &serde_json::from_str::<Value>(include_str!("../../idl/latest-public.json")).unwrap()
    );
    assert_eq!(
        program_id().to_string(),
        vectors()["programId"].as_str().unwrap()
    );
}

#[test]
fn pdas() {
    let v = vectors();
    for p in v["pdas"].as_array().unwrap() {
        let seed = p["seed"].as_str().unwrap();
        let (address, bump) = find_program_address(&[seed.as_bytes()], &program_id()).unwrap();
        assert_eq!(address, key(&p["address"]), "{seed}");
        assert_eq!(bump as u64, p["bump"].as_u64().unwrap(), "{seed}");
    }
    let find_seed = |arr: &Value, name: &str| {
        key(&arr
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["seed"] == name)
            .unwrap()["address"])
    };
    assert_eq!(global_address(), find_seed(&v["pdas"], "global"));
    assert_eq!(pool_address(1), find_seed(&v["pdas"], "pool-1"));
    assert_eq!(pool_address(5), find_seed(&v["pdas"], "pool-5"));
    assert_eq!(claim_address(1, 42), find_seed(&v["pdas"], "claim-1-42"));
    assert!(key(&v["user"]).is_on_curve());
    assert!(!pool_address(0).is_on_curve());

    let devnet = key(&v["devnetProgramId"]);
    for p in v["customProgramPdas"].as_array().unwrap() {
        let seed = p["seed"].as_str().unwrap();
        let (address, bump) = find_program_address(&[seed.as_bytes()], &devnet).unwrap();
        assert_eq!(address, key(&p["address"]), "devnet:{seed}");
        assert_eq!(bump as u64, p["bump"].as_u64().unwrap(), "devnet:{seed}");
    }
    assert_eq!(
        global_address_for(&devnet),
        find_seed(&v["customProgramPdas"], "global")
    );
    assert_eq!(
        pool_address_for(&devnet, 5),
        find_seed(&v["customProgramPdas"], "pool-5")
    );
    assert_eq!(
        claim_address_for(&devnet, 5, 7),
        find_seed(&v["customProgramPdas"], "claim-5-7")
    );
}

#[test]
fn atas() {
    for a in vectors()["atas"].as_array().unwrap() {
        let ata = associated_token_address(&key(&a["owner"]), &key(&a["mint"]));
        assert_eq!(ata, key(&a["address"]));
    }
}

#[test]
fn public_instructions() {
    let v = vectors();
    let user = key(&v["user"]);
    let payer = key(&v["payer"]);
    let usdc = key(&v["atas"][1]["mint"]);
    let (ysol, yusd) = (key(&v["receiptMints"][0]), key(&v["receiptMints"][1]));

    fn find<'a>(arr: &'a Value, name: &str) -> &'a Value {
        arr.as_array()
            .unwrap()
            .iter()
            .find(|i| i["name"] == name)
            .unwrap()
    }

    check_vec(
        stake_sol(&user, 0, &ysol, 1_000_000_000).unwrap(),
        find(&v["instructions"], "stake_sol"),
        "deployed:stake_sol",
    );
    check_vec(
        stake_token(&user, 1, &usdc, &yusd, 1_000_000_000).unwrap(),
        find(&v["instructions"], "stake_token"),
        "deployed:stake_token",
    );
    check_vec(
        unstake(&user, 1, &yusd, 42, 1_000_000_000).unwrap(),
        find(&v["instructions"], "unstake"),
        "deployed:unstake",
    );
    let pool = Pool::decode(&data(&v["accounts"][0]["data"])).unwrap();
    check_vec(
        stake(&pool, &user, 1_000_000_000).unwrap(),
        find(&v["instructions"], "stake_token"),
        "deployed:stake",
    );
    assert_eq!(stake_sol(&user, 0, &ysol, 0), Err(Error::ZeroAmount));

    let latest = ClientConfig::latest();
    check_vec(
        stake_sol_with_config(&user, 0, &ysol, 1_000_000_000, Some(&payer), &latest).unwrap(),
        find(&v["latestPublicInstructions"], "stake_sol"),
        "latest:stake_sol",
    );
    check_vec(
        stake_token_with_config(&user, 1, &usdc, &yusd, 1_000_000_000, None, &latest).unwrap(),
        find(&v["latestPublicInstructions"], "stake_token"),
        "latest:stake_token",
    );
    check_vec(
        unstake_with_config(&user, 1, &yusd, 42, 1_000_000_000, None, &latest).unwrap(),
        find(&v["latestPublicInstructions"], "unstake"),
        "latest:unstake",
    );
}

#[test]
fn admin_instructions() {
    let v = vectors();
    for item in v["adminInstructions"].as_array().unwrap() {
        let target_str = item["target"].as_str().unwrap();
        let cfg = match target_str {
            "deployed" => ClientConfig::deployed(),
            "latest" => ClientConfig::latest(),
            other => panic!("unexpected target {other}"),
        };
        let name = item["name"].as_str().unwrap();
        let p = &item["params"];
        let ix = match name {
            "initialize" => admin::initialize_with_config(
                &key(&p["signer"]),
                &key(&p["admin"]),
                p["count"].as_str().unwrap().parse().unwrap(),
                p["allow_public_pool_creation"].as_bool().unwrap(),
                &cfg,
            )
            .unwrap(),
            "create_pool" => admin::create_pool_with_config(
                &key(&p["signer"]),
                &admin::CreatePoolParams {
                    pool_id: p["pool_id"].as_u64().unwrap(),
                    manager: key(&p["manager"]),
                    oracle: key(&p["oracle"]),
                    stake_token: key(&p["stake_token"]),
                    receipt_token: key(&p["receipt_token"]),
                    stake_rate: p["stake_rate"].as_str().unwrap().parse().unwrap(),
                    unstake_rate: p["unstake_rate"].as_str().unwrap().parse().unwrap(),
                    receipt_max_supply: p["receipt_max_supply"].as_str().unwrap().parse().unwrap(),
                    nonce: p["nonce"].as_str().unwrap().parse().unwrap(),
                },
                &cfg,
            )
            .unwrap(),
            "set_rates" => admin::set_rates_with_config(
                &key(&p["signer"]),
                p["pool_id"].as_u64().unwrap(),
                p["stake_rate"].as_str().unwrap().parse().unwrap(),
                p["unstake_rate"].as_str().unwrap().parse().unwrap(),
                &cfg,
            )
            .unwrap(),
            "update_limit" => admin::update_limit_with_config(
                &key(&p["manager"]),
                p["pool_id"].as_u64().unwrap(),
                p["new_limit"].as_str().unwrap().parse().unwrap(),
                &cfg,
            )
            .unwrap(),
            "fulfill_sol" => admin::fulfill_sol_with_config(
                &key(&p["signer"]),
                p["pool_id"].as_u64().unwrap(),
                p["nonce"].as_u64().unwrap(),
                &key(&p["claimer"]),
                &cfg,
            )
            .unwrap(),
            "fulfill_token" => admin::fulfill_token_with_config(
                &key(&p["signer"]),
                p["pool_id"].as_u64().unwrap(),
                p["nonce"].as_u64().unwrap(),
                &key(&p["stake_token"]),
                &key(&p["claimer"]),
                &cfg,
            )
            .unwrap(),
            "withdraw_sol" => admin::withdraw_sol_with_config(
                &key(&p["manager"]),
                p["pool_id"].as_u64().unwrap(),
                p["amount"].as_str().unwrap().parse().unwrap(),
                &key(&p["destination"]),
                &cfg,
            )
            .unwrap(),
            "withdraw_token" => admin::withdraw_token_with_config(
                &key(&p["manager"]),
                p["pool_id"].as_u64().unwrap(),
                p["amount"].as_str().unwrap().parse().unwrap(),
                &key(&p["token_mint"]),
                &key(&p["destination"]),
                &cfg,
            )
            .unwrap(),
            "update_config" => admin::update_config_with_config(
                &key(&p["signer"]),
                opt_key(&p["new_admin"]),
                p["allow_public_pool_creation"].as_bool(),
                &cfg,
            )
            .unwrap(),
            "update_pool_roles" => admin::update_pool_roles_with_config(
                &key(&p["signer"]),
                p["pool_id"].as_u64().unwrap(),
                opt_key(&p["new_manager"]),
                opt_key(&p["new_oracle"]),
                &cfg,
            )
            .unwrap(),
            other => panic!("unhandled admin vector {other}"),
        };
        check_vec(ix, item, &format!("{target_str}:{name}"));
    }

    let user = key(&v["user"]);
    assert!(matches!(
        admin::update_config_with_config(&user, Some(user), Some(true), &ClientConfig::deployed()),
        Err(Error::UnsupportedInstruction {
            target: IdlTarget::Deployed,
            ..
        })
    ));
    assert!(matches!(
        admin::update_pool_roles_with_config(&user, 0, Some(user), None, &ClientConfig::deployed()),
        Err(Error::UnsupportedInstruction {
            target: IdlTarget::Deployed,
            ..
        })
    ));
}

#[test]
fn accounts_and_math() {
    let v = vectors();
    for a in v["accounts"].as_array().unwrap() {
        let name = a["name"].as_str().unwrap();
        let decoded = decode_account(name, &data(&a["data"])).unwrap();
        let fields = a["fields"].as_object().unwrap();
        assert_eq!(decoded.len(), fields.len(), "{name}");
        for (k, want) in fields {
            let got = &decoded[k];
            let expected = match want {
                Value::Bool(b) => Field::Bool(*b),
                Value::String(s) if s.len() < 32 => Field::U64(s.parse().unwrap()),
                Value::String(s) => Field::Pubkey(s.parse().unwrap()),
                _ => unreachable!(),
            };
            assert_eq!(got, &expected, "{name}.{k}");
        }
    }
    let pool = Pool::decode(&data(&v["accounts"][0]["data"])).unwrap();
    assert_eq!(pool.receipt_max_supply, u64::MAX);
    let claim = ClaimRecord::decode(&data(&v["accounts"][1]["data"])).unwrap();
    assert!(claim.fulfilled);
    assert_eq!(claim.receipt_amount, 2_500_000);
    let global = Global::decode(&data(&v["accounts"][2]["data"])).unwrap();
    assert_eq!(global.count, 6);
    assert!(!global.allow_public_pool_creation);

    for m in v["rateMath"].as_array().unwrap() {
        let amount: u64 = m["amount"].as_str().unwrap().parse().unwrap();
        let rate: u64 = m["rate"].as_str().unwrap().parse().unwrap();
        let expected: u64 = m["expected"].as_str().unwrap().parse().unwrap();
        let got = match m["kind"].as_str().unwrap() {
            "stake" => preview_stake(amount, rate).unwrap(),
            "unstake" => preview_unstake(amount, rate).unwrap(),
            other => panic!("unexpected math kind {other}"),
        };
        assert_eq!(got, expected);
    }
}

#[test]
fn rejects_bad_account_data() {
    let v = vectors();
    let pool = data(&v["accounts"][0]["data"]);
    let claim = data(&v["accounts"][1]["data"]);
    assert!(matches!(
        Pool::decode(&claim),
        Err(Error::WrongDiscriminator(_))
    ));
    for cut in [4, 12, 40, pool.len() - 1] {
        assert!(Pool::decode(&pool[..cut]).is_err(), "cut at {cut}");
    }
}
