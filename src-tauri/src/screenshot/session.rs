//! Capture callbacks carry a generation so that only their own overlay can be closed.
use std::sync::atomic::{AtomicU64, Ordering};

const IDLE: u64 = 0;
const ACTIVE: u64 = 1;
const CLOSING: u64 = 2;
const PHASE_MASK: u64 = 3;

pub(super) struct CaptureSession(AtomicU64);

impl CaptureSession {
    pub(super) const fn new() -> Self {
        Self(AtomicU64::new(IDLE))
    }

    pub(super) fn open(&self) -> Option<u64> {
        let idle = self.0.load(Ordering::Acquire);
        if idle & PHASE_MASK != IDLE {
            return None;
        }
        let id = (idle >> 2) + 1;
        self.transition(idle, (id << 2) | ACTIVE).then_some(id)
    }

    pub(super) fn active_id(&self) -> Option<u64> {
        let state = self.0.load(Ordering::Acquire);
        (state & PHASE_MASK == ACTIVE).then_some(state >> 2)
    }

    pub(super) fn begin_close(&self, id: u64) -> bool {
        self.transition((id << 2) | ACTIVE, (id << 2) | CLOSING)
    }

    pub(super) fn finish_close(&self, id: u64) {
        self.transition((id << 2) | CLOSING, (id << 2) | IDLE);
    }

    pub(super) fn is_closing(&self, id: u64) -> bool {
        self.0.load(Ordering::Acquire) == (id << 2) | CLOSING
    }

    pub(super) fn invalidate(&self) {
        self.0.fetch_and(!PHASE_MASK, Ordering::AcqRel);
    }

    fn transition(&self, before: u64, after: u64) -> bool {
        self.0
            .compare_exchange(before, after, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trigger_during_close_is_dropped_and_next_trigger_opens() {
        let session = CaptureSession::new();
        let id = session.open().unwrap();
        assert_eq!(session.open(), None);
        assert!(session.begin_close(id));
        assert_eq!(session.open(), None);
        session.finish_close(id);
        assert!(session.open().is_some());
    }

    #[test]
    fn delayed_escape_and_activation_cannot_close_a_new_capture() {
        let session = CaptureSession::new();
        let old = session.open().unwrap();
        assert!(session.begin_close(old));
        assert!(!session.begin_close(old));
        session.finish_close(old);
        let new = session.open().unwrap();
        assert!(!session.begin_close(old));
        session.finish_close(old);
        assert_eq!(session.active_id(), Some(new));
    }

    #[test]
    fn watchdog_and_shutdown_allow_rearming_without_reusing_the_id() {
        let session = CaptureSession::new();
        let old = session.open().unwrap();
        session.invalidate();
        let new = session.open().unwrap();
        assert_ne!(old, new);
        assert!(!session.begin_close(old));
    }
}
