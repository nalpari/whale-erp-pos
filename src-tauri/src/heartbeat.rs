//! 연결 신호의 15초를 잰다. 화면의 타이머는 숨은 창에서 늦어질 수 있어 Rust가 알려 주고, 보내기는 화면이 한다.

use std::time::Duration;

/// 화면(`heartbeat-ticker.ts`)이 듣는 이벤트 이름.
pub const EVENT: &str = "heartbeat-tick";
pub const INTERVAL: Duration = Duration::from_secs(15);

/// `interval`마다 `tick`을 부르는 스레드 하나를 띄운다. 한 번 실패해도 멈추지 않는다.
pub fn start(interval: Duration, tick: impl Fn() -> Result<(), String> + Send + 'static) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(interval);
            if let Err(e) = tick() {
                log::warn!("[heartbeat] 알림 보내기 실패: {e}");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn keeps_ticking_after_a_failed_tick() {
        let (tx, rx) = mpsc::channel();
        start(Duration::from_millis(1), move || {
            let _ = tx.send(());
            Err("보내기 실패".to_string())
        });
        for _ in 0..3 {
            rx.recv_timeout(Duration::from_secs(5)).unwrap();
        }
    }
}
