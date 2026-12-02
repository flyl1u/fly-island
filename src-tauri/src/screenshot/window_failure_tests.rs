use std::cell::Cell;

#[test]
fn native_hide_runs_when_cloaking_is_unavailable() {
    let hidden=Cell::new(false);
    let result=super::hide_with_fallback(
        ||Err("DWM cloak unavailable".into()),
        ||{hidden.set(true);Ok(())},
    );
    assert!(result.is_ok());
    assert!(hidden.get(),"a conceal error must not strand the native overlay");
}

#[test]
fn native_hide_failure_is_propagated_after_either_conceal_result() {
    for cloak_succeeded in [false,true] {
        let concealed=Cell::new(false);
        let result=super::hide_with_fallback(
            ||{concealed.set(true);if cloak_succeeded{Ok(())}else{Err("cloak failed".into())}},
            ||Err("native hide failed".into()),
        );
        assert!(concealed.get());
        assert_eq!(result.unwrap_err(),"native hide failed");
    }
}
