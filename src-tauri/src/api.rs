// 서버 통신 한 곳 (계획 3장). 화면은 경로만 넘기고 서버 주소는 여기에만 있다.
// 실패는 고정된 종류만 돌려준다. reqwest 오류 글에는 주소가 들어가므로 로그에도 응답에도 쓰지 않는다.
use std::sync::OnceLock;
use std::time::Duration;

use reqwest::{Client, Method, Url, header};

/// 빌드할 때 굳힌다. 값이 바뀌면 다시 빌드한다 (`build.rs`의 `rerun-if-env-changed`).
const BASE_URL: Option<&str> = option_env!("POS_API_BASE_URL");
const PATH_PREFIX: &str = "/pickup/pos/";
/// 화면의 `REQUEST_TIMEOUT_MS`와 같다.
const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(serde::Serialize, Debug)]
pub struct ApiResponse {
    status: u16,
    body: String,
    date: Option<String>,
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum ApiFailure {
    Timeout,
    Network,
    /// 연결은 됐는데 답을 다 받지 못했다. 서버가 요청을 처리했을 수 있다.
    Interrupted,
    NotConfigured,
    InvalidRequest,
}

/// 다른 서버로 넘기는 응답은 따라가지 않는다. 토큰이 따라가지 않게 하려는 것이다.
fn client(timeout: Duration) -> Result<Client, ApiFailure> {
    Client::builder()
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| ApiFailure::Network)
}

/// 서버 주소 아래의 `/pickup/pos/` 밖으로는 보내지 않는다. `..` 는 URL로 만든 뒤에야 풀리므로 만든 값을 본다.
fn target(base: &str, path: &str) -> Option<Url> {
    if !path.starts_with(PATH_PREFIX) {
        return None;
    }
    let base = base.trim_end_matches('/');
    let root = Url::parse(base).ok()?;
    // http는 토큰이 평문으로 나가므로 내 PC 서버만 받는다 (mocked-features.ts와 같은 규칙).
    let local = matches!(root.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    let secure = root.scheme() == "https" || (root.scheme() == "http" && local);
    if !secure || !root.username().is_empty() || root.password().is_some() {
        return None;
    }
    let url = Url::parse(&format!("{base}{path}")).ok()?;
    let allowed = format!("{}{PATH_PREFIX}", root.path().trim_end_matches('/'));
    (url.origin() == root.origin() && url.path().starts_with(&allowed)).then_some(url)
}

/// 4xx · 5xx 도 성공으로 돌려준다. 해석은 화면이 한다.
async fn send(
    client: &Client,
    base: Option<&str>,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Option<serde_json::Value>,
) -> Result<ApiResponse, ApiFailure> {
    let base = base
        .filter(|b| !b.is_empty())
        .ok_or(ApiFailure::NotConfigured)?;
    let method = match method {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err(ApiFailure::InvalidRequest),
    };
    let url = target(base, path).ok_or(ApiFailure::InvalidRequest)?;
    let mut request = client.request(method, url);
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    if let Some(body) = body {
        request = request
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string());
    }
    let response = request.send().await.map_err(failure)?;
    let status = response.status().as_u16();
    let date = response
        .headers()
        .get(header::DATE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let body = response.text().await.map_err(failure)?;
    Ok(ApiResponse { status, body, date })
}

fn failure(error: reqwest::Error) -> ApiFailure {
    if error.is_timeout() {
        ApiFailure::Timeout
    } else if error.is_builder() {
        ApiFailure::InvalidRequest
    } else if error.is_connect() {
        ApiFailure::Network
    } else {
        ApiFailure::Interrupted
    }
}

#[tauri::command]
pub async fn api_request(
    method: String,
    path: String,
    token: Option<String>,
    body: Option<serde_json::Value>,
) -> Result<ApiResponse, ApiFailure> {
    // 연결을 다시 쓰도록 한 번만 만든다.
    static CLIENT: OnceLock<Client> = OnceLock::new();
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let new = client(TIMEOUT)?;
            CLIENT.get_or_init(|| new)
        }
    };
    send(client, BASE_URL, &method, &path, token.as_deref(), body).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use tauri::async_runtime::block_on;

    /// 한 번만 받는 가짜 서버. 받은 요청 원문을 채널로 돌려준다.
    fn serve(response: &'static str) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut buf = [0u8; 4096];
            loop {
                let n = stream.read(&mut buf).unwrap_or(0);
                seen.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&seen).into_owned();
                let complete = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                    let length = head
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length: ")
                                .and_then(|v| v.parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    body.len() >= length
                });
                if n == 0 || complete {
                    // 요청을 안 보는 테스트는 받는 쪽을 버린다.
                    tx.send(text).ok();
                    break;
                }
            }
            stream.write_all(response.as_bytes()).unwrap();
            // 응답이 없는 서버(시간 초과)를 흉내 낼 때 연결을 잠시 붙들어 둔다.
            if response.is_empty() {
                std::thread::sleep(Duration::from_secs(2));
            }
        });
        (base, rx)
    }

    fn call(
        base: Option<&str>,
        method: &str,
        path: &str,
        token: Option<&str>,
        body: Option<serde_json::Value>,
    ) -> Result<ApiResponse, ApiFailure> {
        let client = client(Duration::from_millis(500)).unwrap();
        block_on(send(&client, base, method, path, token, body))
    }

    const OK: &str = "HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}";

    #[test]
    fn sends_method_path_token_and_json_body() {
        let (base, seen) = serve(OK);
        call(
            Some(&base),
            "POST",
            "/pickup/pos/auth/refresh",
            Some("tok-1"),
            Some(serde_json::json!({ "refreshToken": "r" })),
        )
        .unwrap();
        let request = seen.recv().unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /pickup/pos/auth/refresh http/1.1"));
        assert!(request.contains("authorization: bearer tok-1"));
        assert!(request.contains("content-type: application/json"));
        assert!(request.ends_with(r#"{"refreshtoken":"r"}"#));
    }

    #[test]
    fn returns_4xx_as_a_response_with_date() {
        let (base, _) = serve(
            "HTTP/1.1 401 Unauthorized\r\ndate: Thu, 24 Dec 2026 01:00:00 GMT\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}",
        );
        let response = call(Some(&base), "GET", "/pickup/pos/x", None, None).unwrap();
        assert_eq!(response.status, 401);
        assert_eq!(response.body, "{}");
        assert_eq!(
            response.date.as_deref(),
            Some("Thu, 24 Dec 2026 01:00:00 GMT")
        );
    }

    #[test]
    fn returns_empty_body_for_204() {
        let (base, _) = serve("HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n");
        let response = call(Some(&base), "POST", "/pickup/pos/auth/logout", None, None).unwrap();
        assert_eq!((response.status, response.body.as_str()), (204, ""));
        assert_eq!(response.date, None);
    }

    #[test]
    fn does_not_follow_redirects() {
        let (base, _) = serve(
            "HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:1/other\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
        );
        let response = call(Some(&base), "GET", "/pickup/pos/x", None, None).unwrap();
        assert_eq!(response.status, 302);
    }

    #[test]
    fn times_out() {
        let (base, _seen) = serve("");
        let result = call(Some(&base), "GET", "/pickup/pos/x", None, None);
        assert_eq!(result.unwrap_err(), ApiFailure::Timeout);
    }

    #[test]
    fn reports_connection_failure_without_the_address() {
        // 열었다 바로 닫은 포트에는 아무도 없다.
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let base = format!("http://127.0.0.1:{port}");
        let error = call(Some(&base), "GET", "/pickup/pos/x", None, None).unwrap_err();
        assert_eq!(serde_json::to_string(&error).unwrap(), "\"network\"");
    }

    #[test]
    fn keeps_the_base_sub_path_with_or_without_trailing_slash() {
        for base in ["http://127.0.0.1:1/base", "http://127.0.0.1:1/base/"] {
            let url = target(base, "/pickup/pos/x").unwrap();
            assert_eq!(url.as_str(), "http://127.0.0.1:1/base/pickup/pos/x");
            assert!(target(base, "/pickup/pos/../../../x").is_none(), "{base}");
        }
    }

    #[test]
    fn tells_a_dropped_response_from_a_failed_connection() {
        // 요청을 받고 답 없이 끊는다.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.read(&mut [0u8; 4096]).ok();
        });
        // 본문을 보내다 끊는다.
        let (cut, _seen) = serve("HTTP/1.1 200 OK\r\ncontent-length: 10\r\n\r\n{}");
        for base in [base, cut] {
            let error = call(Some(&base), "POST", "/pickup/pos/x", None, None).unwrap_err();
            assert_eq!(serde_json::to_string(&error).unwrap(), "\"interrupted\"");
        }
    }

    #[test]
    fn allows_http_only_for_this_pc() {
        for base in [
            "https://api.example.invalid",
            "http://127.0.0.1:1",
            "http://localhost:1",
            "http://[::1]:1",
        ] {
            assert!(target(base, "/pickup/pos/x").is_some(), "{base}");
        }
        for base in [
            "http://api.example.invalid",
            "http://127.0.0.1.evil.invalid",
            "http://localhost.evil.invalid",
            "http://localhost@evil.invalid",
            "https://user@api.example.invalid",
            "ftp://127.0.0.1",
        ] {
            let result = call(Some(base), "GET", "/pickup/pos/x", None, None);
            assert_eq!(result.unwrap_err(), ApiFailure::InvalidRequest, "{base}");
        }
    }

    #[test]
    fn refuses_without_base_url() {
        for base in [None, Some("")] {
            let result = call(base, "GET", "/pickup/pos/x", None, None);
            assert_eq!(result.unwrap_err(), ApiFailure::NotConfigured);
        }
    }

    #[test]
    fn refuses_paths_outside_pickup_pos_and_odd_methods() {
        let base = Some("http://127.0.0.1:1");
        for path in [
            "/admin/x",
            "/pickup/posx",
            "/pickup/pos/../../admin",
            "/pickup/pos/%2e%2e/%2e%2e/admin",
            "http://other.invalid/pickup/pos/x",
            "@other.invalid/pickup/pos/x",
        ] {
            let result = call(base, "GET", path, None, None);
            assert_eq!(result.unwrap_err(), ApiFailure::InvalidRequest, "{path}");
        }
        let result = call(base, "TRACE", "/pickup/pos/x", None, None);
        assert_eq!(result.unwrap_err(), ApiFailure::InvalidRequest);
    }
}
