use std::time::Duration;

use reqwest::{redirect::Policy, Client, Proxy, RequestBuilder};

use crate::system::updater::get_updater_proxy;

const USER_AGENT: &str = concat!(
    "Fly-Island/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/flyl1u/fly-island)"
);
const RESPONSE_LIMIT: usize = 256 * 1024;

pub(super) fn client() -> Result<Client, String> {
    build_client(
        Duration::from_secs(12),
        Route::System(get_updater_proxy().as_deref()),
    )
}

pub(super) fn direct_client() -> Result<Client, String> {
    build_client(Duration::from_secs(4), Route::Direct)
}

enum Route<'a> {
    Direct,
    System(Option<&'a str>),
}

fn build_client(timeout: Duration, route: Route<'_>) -> Result<Client, String> {
    let builder = Client::builder()
        .timeout(timeout)
        .redirect(Policy::none())
        .user_agent(USER_AGENT);
    let builder = match route {
        Route::Direct => builder.no_proxy(),
        Route::System(Some(proxy)) => {
            builder.proxy(Proxy::all(proxy).map_err(|_| "Invalid weather proxy configuration.")?)
        }
        Route::System(None) => builder,
    };
    builder
        .build()
        .map_err(|error| format!("Could not create weather request: {error}"))
}

pub(super) async fn response(request: RequestBuilder) -> Result<Vec<u8>, String> {
    let mut response = request
        .send()
        .await
        .map_err(|error| format!("Weather request failed: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Weather service unavailable: {}",
            response.status()
        ));
    }
    if response
        .content_length()
        .is_some_and(|length| length > RESPONSE_LIMIT as u64)
    {
        return Err("Weather response is too large.".into());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Could not read weather: {error}"))?
    {
        if data.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("Weather response is too large.".into());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
    };

    fn endpoint(body: &'static str) -> (String, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let thread = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut input = Vec::new();
            while !input.ends_with(b"\r\n\r\n") {
                let mut byte = [0];
                stream.read_exact(&mut byte).unwrap();
                input.push(byte[0]);
            }
            stream.write_all(body.as_bytes()).unwrap();
            String::from_utf8(input).unwrap()
        });
        (url, thread)
    }

    #[tokio::test]
    async fn system_route_uses_the_selected_proxy_and_direct_route_reaches_origin() {
        const OK: &str = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";
        let (origin, direct_request) = endpoint(OK);
        let (proxy, proxied_request) = endpoint(OK);
        let timeout = Duration::from_secs(2);
        let system = build_client(timeout, Route::System(Some(&proxy))).unwrap();
        let direct = direct_client().unwrap();
        assert_eq!(response(system.get(&origin)).await.unwrap(), b"{}");
        assert_eq!(response(direct.get(&origin)).await.unwrap(), b"{}");
        assert!(proxied_request
            .join()
            .unwrap()
            .starts_with(&format!("GET {origin}/ HTTP/1.1")));
        assert!(direct_request.join().unwrap().starts_with("GET / HTTP/1.1"));
    }

    #[tokio::test]
    async fn rejects_redirects_and_oversized_responses() {
        let direct = direct_client().unwrap();
        let (url, request) = endpoint(
            "HTTP/1.1 302 Found\r\nLocation: https://example.invalid/\r\nContent-Length: 0\r\n\r\n",
        );
        assert!(response(direct.get(url)).await.unwrap_err().contains("302"));
        assert!(request.join().unwrap().contains("flyl1u/fly-island"));
        let (url, request) = endpoint("HTTP/1.1 200 OK\r\nContent-Length: 262145\r\n\r\n");
        assert!(response(direct.get(url))
            .await
            .unwrap_err()
            .contains("too large"));
        request.join().unwrap();
    }
}
