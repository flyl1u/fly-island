use std::{io::Write, process::{Command, Stdio}, time::Duration};
use fly_island_plugin_sdk::{json, Value};

#[test]
fn protocol_fixture() {
    let Ok(mode) = std::env::var("FLY_SDK_PUBLICATION_FIXTURE") else { return };
    if mode == "manual" {
        fly_island_plugin_sdk::run_manual_publish(Duration::from_secs(60), |_| {
            fly_island_plugin_sdk::publish(json!({"panel":{"headline":"reading"}})).map_err(|e| e.to_string())?;
            // Force completion before the poll callback returns. There must be no later SDK snapshot.
            std::thread::spawn(|| fly_island_plugin_sdk::publish(json!({"panel":{"headline":"complete"}})))
                .join().map_err(|_| "worker stopped")?.map_err(|e| e.to_string())
        }, |_, _| Ok(json!(true))).expect("manual runtime");
    } else {
        fly_island_plugin_sdk::run(Duration::from_secs(60), |_| Ok(json!({"panel":{"headline":"legacy"}})), |_, _| Ok(json!(true)))
            .expect("legacy runtime");
    }
}

fn publications(mode: &str) -> Vec<Value> {
    let mut child = Command::new(std::env::current_exe().expect("test executable"))
        .args(["--exact", "protocol_fixture", "--nocapture"])
        .env("FLY_SDK_PUBLICATION_FIXTURE", mode)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().expect("fixture");
    child.stdin.take().expect("stdin").write_all(concat!(
        "{\"jsonrpc\":\"2.0\",\"id\":0,\"method\":\"initialize\",\"params\":{\"apiVersion\":1,\"settings\":{}}}\n",
        "{\"jsonrpc\":\"2.0\",\"method\":\"shutdown\",\"params\":{}}\n"
    ).as_bytes()).expect("requests");
    let output = child.wait_with_output().expect("fixture output");
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout).expect("UTF-8").lines()
        .filter_map(|line| line.find("{\"jsonrpc\"").and_then(|i| serde_json::from_str::<Value>(&line[i..]).ok()))
        .filter(|message| message["method"] == "publish").collect()
}

#[test]
fn completed_async_publication_is_not_overwritten_when_poll_returns() {
    let messages = publications("manual");
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0]["params"]["panel"]["headline"], "reading");
    assert_eq!(messages[1]["params"]["panel"]["headline"], "complete");
}

#[test]
fn legacy_runtime_still_publishes_its_returned_snapshot() {
    let messages = publications("legacy");
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["params"]["panel"]["headline"], "legacy");
}
