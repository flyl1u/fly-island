//! 一次截图会话的状态：空闲 → 进行中 → 关闭中 → 空闲。
//!
//! 进行中和关闭中再按快捷键一律忽略，不排队：排队的触发会在关闭后连着弹出好几次，
//! 每次都抓一整屏，连按时电脑会被拖住。
use std::sync::atomic::{AtomicU8, Ordering};
const IDLE: u8 = 0;
const ACTIVE: u8 = 1;
const CLOSING: u8 = 2;

pub(super) struct CaptureSession(AtomicU8);
impl CaptureSession {
    pub(super) const fn new() -> Self { Self(AtomicU8::new(IDLE)) }
    /// 只有空闲时才能开始新会话。
    pub(super) fn open(&self) -> bool {
        self.0.compare_exchange(IDLE, ACTIVE, Ordering::AcqRel, Ordering::Acquire).is_ok()
    }
    pub(super) fn active(&self) -> bool { self.0.load(Ordering::Acquire) == ACTIVE }
    pub(super) fn begin_close(&self) -> bool {
        self.0.compare_exchange(ACTIVE, CLOSING, Ordering::AcqRel, Ordering::Acquire).is_ok()
    }
    pub(super) fn finish_close(&self) {
        let _ = self.0.compare_exchange(CLOSING, IDLE, Ordering::AcqRel, Ordering::Acquire);
    }
    pub(super) fn cancel(&self) { self.0.store(IDLE, Ordering::Release); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn presses_during_a_session_or_its_close_are_dropped() {
        let session = CaptureSession::new();
        assert!(session.open()); assert!(!session.open());
        assert!(session.begin_close()); assert!(!session.begin_close());
        assert!(!session.open(), "a press while closing must not queue another capture");
        session.finish_close();
        assert!(!session.active());
        assert!(session.open());
    }
    #[test]
    fn failed_capture_can_rearm() {
        let session = CaptureSession::new();
        assert!(session.open()); session.cancel(); assert!(session.open());
    }
    #[test]
    fn finishing_twice_does_not_end_a_new_session() {
        let session = CaptureSession::new();
        assert!(session.open()); assert!(session.begin_close()); session.finish_close();
        assert!(session.open()); session.finish_close();
        assert!(session.active());
    }
}
