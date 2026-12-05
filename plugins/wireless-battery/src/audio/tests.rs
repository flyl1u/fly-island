use super::*;
use std::cell::RefCell;

struct Fake {
    roles: RefCell<[String; 3]>,
    calls: RefCell<Vec<(String, usize)>>,
    fail: Option<usize>,
    ignore: bool,
    rollback_fails: bool,
    alter_communications: bool,
}
impl Fake {
    fn new() -> Self { Self { roles: RefCell::new(["speaker".into(), "speaker".into(), "comms".into()]), calls: RefCell::new(vec![]), fail: None, ignore: false, rollback_fails: false, alter_communications: false } }
}
impl Backend for Fake {
    fn outputs(&self) -> Result<Vec<Output>, ()> {
        Ok(["speaker", "headset", "comms"].map(|id| Output { id: id.into(), name: id.into() }).to_vec())
    }
    fn default(&self, role: usize) -> Result<String, ()> { Ok(self.roles.borrow()[role].clone()) }
    fn set_default(&self, id: &str, role: usize) -> Result<(), ()> {
        self.calls.borrow_mut().push((id.into(), role));
        if (id == "headset" && self.fail == Some(role)) || (id == "speaker" && self.rollback_fails) { return Err(()); }
        if !self.ignore { self.roles.borrow_mut()[role] = id.into(); }
        if id == "headset" && self.alter_communications { self.roles.borrow_mut()[2] = id.into(); }
        Ok(())
    }
}

#[test] fn query_never_changes_defaults() {
    let backend = Fake::new();
    let snapshot = execute(&backend, None);
    assert_eq!(snapshot.current_id.as_deref(), Some("speaker"));
    assert_eq!(snapshot.devices.len(), 3);
    assert!(backend.calls.borrow().is_empty());
}
#[test] fn switch_updates_console_and_media_but_never_communications() {
    let backend = Fake::new();
    let result = execute(&backend, Some("headset"));
    assert_eq!(result.error, None);
    assert_eq!(result.current_id.as_deref(), Some("headset"));
    assert_eq!(*backend.roles.borrow(), ["headset", "headset", "comms"]);
    assert_eq!(*backend.calls.borrow(), [("headset".into(), 0), ("headset".into(), 1)]);
    let before = backend.calls.borrow().len();
    assert_eq!(execute(&backend, Some("headset")).error, None);
    assert_eq!(backend.calls.borrow().len(), before, "already selected roles need no writes");
}
#[test] fn unavailable_unbound_and_invalid_targets_never_change_defaults() {
    for target in ["", "missing", "bad\0id", &"x".repeat(4097)] {
        let backend = Fake::new();
        assert!(execute(&backend, Some(target)).error.is_some());
        assert!(backend.calls.borrow().is_empty());
    }
}
#[test] fn partial_failure_rolls_back_and_reports_the_actual_default() {
    let backend = Fake { fail: Some(1), ..Fake::new() };
    let result = execute(&backend, Some("headset"));
    assert_eq!(result.error, Some("switch-failed"));
    assert_eq!(result.current_id.as_deref(), Some("speaker"));
    assert_eq!(*backend.roles.borrow(), ["speaker", "speaker", "comms"]);
}
#[test] fn false_success_and_communications_side_effect_are_detected() {
    for backend in [Fake { ignore: true, ..Fake::new() }, Fake { alter_communications: true, ..Fake::new() }] {
        assert_eq!(execute(&backend, Some("headset")).error, Some("switch-failed"));
        assert_eq!(*backend.roles.borrow(), ["speaker", "speaker", "comms"]);
    }
}
#[test] fn failed_rollback_does_not_claim_success() {
    let backend = Fake { fail: Some(1), rollback_fails: true, ..Fake::new() };
    assert_eq!(execute(&backend, Some("headset")).error, Some("rollback-failed"));
    assert_eq!(backend.roles.borrow()[0], "headset");
}
#[test] fn bindings_are_explicit_distinct_and_bounded() {
    let settings = serde_json::json!({"speaker-output":"speaker","headset-output":"headset"});
    assert_eq!(binding(&settings, "headset"), Some("headset"));
    assert_eq!(binding(&settings, "capture"), None);
    assert_eq!(binding(&serde_json::json!({}), "speaker"), None);
    assert_eq!(binding(&serde_json::json!({"speaker-output":"same","headset-output":"same"}), "speaker"), None);
}
