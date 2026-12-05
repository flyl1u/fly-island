//! The small part of GitHub's REST API a backup needs: read one file, commit one file.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use reqwest::{Method, Response, StatusCode};
use serde::{Deserialize, Serialize};
use std::time::Duration;

use super::model::{MAX_REMOTE_BYTES, MAX_UPLOAD_BYTES};

const API: &str = "https://api.github.com";
const CONTENTS_LIMIT: usize = 8 * 1024 * 1024;
const COMMIT_NAME: &str = "github-actions[bot]";
const COMMIT_EMAIL: &str = "41898282+github-actions[bot]@users.noreply.github.com";

pub(super) struct GitHub {
    client: reqwest::Client,
    token: String,
    repo: String,
}

pub(super) struct RepoInfo {
    pub default_branch: String,
}

pub(super) struct RemoteFile {
    pub sha: String,
    pub bytes: Vec<u8>,
}

pub(super) struct WriteResult {
    pub blob_sha: String,
}

impl GitHub {
    pub(super) fn new(token: &str, repo: &str) -> Result<Self, String> {
        let mut builder = reqwest::Client::builder()
            .user_agent("fly-island-github-sync")
            .timeout(Duration::from_secs(60))
            .redirect(reqwest::redirect::Policy::none());
        if let Some(proxy) = crate::system::updater::get_updater_proxy() {
            builder = builder.proxy(reqwest::Proxy::all(&proxy)
                .map_err(|e| format!("githubSync:proxy:{e}"))?);
        }
        Ok(Self {
            client: builder.build().map_err(|e| format!("githubSync:network:{e}"))?,
            token: token.to_string(),
            repo: repo.to_string(),
        })
    }

    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.client.request(method, format!("{API}/repos/{}{path}", self.repo))
            .bearer_auth(&self.token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
    }

    pub(super) async fn repo_info(&self) -> Result<RepoInfo, String> {
        let response = self.request(Method::GET, "").send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Repo {
            default_branch: Option<String>,
            private: Option<bool>,
            permissions: Option<Permissions>,
        }
        #[derive(Deserialize)]
        struct Permissions { push: Option<bool> }
        let repo: Repo = response.json().await.map_err(|_| "githubSync:badResponse")?;
        if repo.private != Some(true) {
            return Err("githubSync:publicRepo".into());
        }
        if repo.permissions.as_ref().and_then(|p| p.push) == Some(false) {
            return Err("githubSync:noWrite".into());
        }
        let default_branch = repo.default_branch.filter(|value| !value.is_empty())
            .ok_or("githubSync:emptyRepo")?;
        Ok(RepoInfo { default_branch })
    }

    pub(super) async fn verify_branch(&self, branch: &str) -> Result<(), String> {
        self.head_ref(branch).await?;
        Ok(())
    }

    pub(super) async fn read_file(&self, path: &str, branch: &str) -> Result<Option<RemoteFile>, String> {
        let response = self.request(Method::GET, &format!("/contents/{}", encode_path(path)))
            .query(&[("ref", branch)])
            .header("Accept", "application/vnd.github.object+json")
            .send().await.map_err(|e| format!("githubSync:network:{e}"))?;
        if response.status() == StatusCode::NOT_FOUND { return Ok(None); }
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Content {
            #[serde(rename = "type")] kind: String,
            sha: String,
            size: Option<i64>,
            encoding: Option<String>,
            content: Option<String>,
        }
        let content: Content = response.json().await.map_err(|_| "githubSync:badResponse")?;
        let size = content.size.unwrap_or(0);
        if content.kind != "file" || content.sha.is_empty() || size < 0 {
            return Err("githubSync:remoteCorrupt".into());
        }
        if size as usize > MAX_REMOTE_BYTES { return Err("githubSync:tooLarge".into()); }
        if content.encoding.as_deref() == Some("base64") {
            if let Some(encoded) = content.content.filter(|value| !value.is_empty()) {
                let bytes = STANDARD.decode(encoded.replace('\n', "")).map_err(|_| "githubSync:badResponse")?;
                if bytes.len() as i64 != size { return Err("githubSync:badResponse".into()); }
                return Ok(Some(RemoteFile { sha: content.sha, bytes }));
            }
        }
        let bytes = self.read_blob(&content.sha, size).await?;
        Ok(Some(RemoteFile { sha: content.sha, bytes }))
    }

    async fn read_blob(&self, sha: &str, size: i64) -> Result<Vec<u8>, String> {
        let response = self.request(Method::GET, &format!("/git/blobs/{sha}")).send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Blob { content: String, encoding: String }
        let blob: Blob = response.json().await.map_err(|_| "githubSync:badResponse")?;
        if blob.encoding != "base64" { return Err("githubSync:badResponse".into()); }
        let bytes = STANDARD.decode(blob.content.replace('\n', "")).map_err(|_| "githubSync:badResponse")?;
        if bytes.len() as i64 != size { return Err("githubSync:badResponse".into()); }
        Ok(bytes)
    }

    /// Writes one file. `expected_sha` is the version read before this write: GitHub refuses
    /// the commit if another computer changed the file meanwhile.
    pub(super) async fn write_file(&self, path: &str, branch: &str, bytes: &[u8],
        message: &str, expected_sha: Option<&str>, allow_initialize: bool,
    ) -> Result<WriteResult, String> {
        if bytes.len() > MAX_UPLOAD_BYTES { return Err("githubSync:tooLarge".into()); }
        if bytes.len() <= CONTENTS_LIMIT {
            let contents_branch = if expected_sha.is_some() || !allow_initialize { Some(branch) } else { None };
            return self.put_contents(path, contents_branch, bytes, message, expected_sha).await;
        }
        self.put_large(path, branch, bytes, message, expected_sha).await
    }

    async fn put_contents(&self, path: &str, branch: Option<&str>, bytes: &[u8],
        message: &str, expected_sha: Option<&str>,
    ) -> Result<WriteResult, String> {
        #[derive(Serialize)]
        struct Identity<'a> { name: &'a str, email: &'a str }
        #[derive(Serialize)]
        struct Body<'a> {
            message: &'a str,
            content: String,
            #[serde(skip_serializing_if = "Option::is_none")]
            branch: Option<&'a str>,
            #[serde(skip_serializing_if = "Option::is_none")]
            sha: Option<&'a str>,
            author: Identity<'a>,
            committer: Identity<'a>,
        }
        let body = Body {
            message,
            content: STANDARD.encode(bytes),
            branch,
            sha: expected_sha,
            author: Identity { name: COMMIT_NAME, email: COMMIT_EMAIL },
            committer: Identity { name: COMMIT_NAME, email: COMMIT_EMAIL },
        };
        let response = self.request(Method::PUT, &format!("/contents/{}", encode_path(path)))
            .json(&body).send().await.map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Written { content: Option<Item> }
        #[derive(Deserialize)]
        struct Item { sha: String }
        let written: Written = response.json().await.map_err(|_| "githubSync:badResponse")?;
        Ok(WriteResult {
            blob_sha: written.content.and_then(|item| (!item.sha.is_empty()).then_some(item.sha))
                .ok_or("githubSync:badResponse")?,
        })
    }

    async fn put_large(&self, path: &str, branch: &str, bytes: &[u8],
        message: &str, expected_sha: Option<&str>,
    ) -> Result<WriteResult, String> {
        let head = match self.head_ref(branch).await? {
            Some(head) => head,
            None => return Err("githubSync:firstBackupTooLarge".into()),
        };
        if let Some(expected) = expected_sha {
            if self.file_sha(path, &head).await?.as_deref() != Some(expected) {
                return Err("githubSync:conflict".into());
            }
        }
        let tree = self.commit_tree(&head).await?;
        let blob = self.create_blob(bytes).await?;
        let tree = self.create_tree(&tree, path, &blob).await?;
        let commit = self.create_commit(message, &tree, &head).await?;
        self.move_ref(branch, &commit).await?;
        Ok(WriteResult { blob_sha: blob })
    }

    async fn head_ref(&self, branch: &str) -> Result<Option<String>, String> {
        let response = self.request(Method::GET, &format!("/git/ref/heads/{}", encode_path(branch)))
            .send().await.map_err(|e| format!("githubSync:network:{e}"))?;
        if response.status() == StatusCode::CONFLICT { return Ok(None); }
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Ref { object: Item }
        #[derive(Deserialize)]
        struct Item { sha: String }
        let value: Ref = response.json().await.map_err(|_| "githubSync:badResponse")?;
        Ok(Some(value.object.sha))
    }

    async fn file_sha(&self, path: &str, ref_: &str) -> Result<Option<String>, String> {
        let response = self.request(Method::GET, &format!("/contents/{}", encode_path(path)))
            .query(&[("ref", ref_)])
            .send().await.map_err(|e| format!("githubSync:network:{e}"))?;
        if response.status() == StatusCode::NOT_FOUND { return Ok(None); }
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Content { sha: String }
        let content: Content = response.json().await.map_err(|_| "githubSync:badResponse")?;
        Ok(Some(content.sha))
    }

    async fn commit_tree(&self, commit: &str) -> Result<String, String> {
        let response = self.request(Method::GET, &format!("/git/commits/{commit}")).send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        #[derive(Deserialize)]
        struct Commit { tree: Item }
        #[derive(Deserialize)]
        struct Item { sha: String }
        let value: Commit = response.json().await.map_err(|_| "githubSync:badResponse")?;
        Ok(value.tree.sha)
    }

    async fn create_blob(&self, bytes: &[u8]) -> Result<String, String> {
        #[derive(Serialize)]
        struct Body { content: String, encoding: &'static str }
        let response = self.request(Method::POST, "/git/blobs")
            .json(&Body { content: STANDARD.encode(bytes), encoding: "base64" })
            .send().await.map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        sha_of(response).await
    }

    async fn create_tree(&self, base: &str, path: &str, blob: &str) -> Result<String, String> {
        #[derive(Serialize)]
        struct Entry<'a> { path: &'a str, mode: &'static str, #[serde(rename = "type")] kind: &'static str, sha: &'a str }
        #[derive(Serialize)]
        struct Body<'a> { base_tree: &'a str, tree: [Entry<'a>; 1] }
        let body = Body { base_tree: base, tree: [Entry { path, mode: "100644", kind: "blob", sha: blob }] };
        let response = self.request(Method::POST, "/git/trees").json(&body).send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        sha_of(response).await
    }

    async fn create_commit(&self, message: &str, tree: &str, parent: &str) -> Result<String, String> {
        #[derive(Serialize)]
        struct Identity<'a> { name: &'a str, email: &'a str }
        #[derive(Serialize)]
        struct Body<'a> { message: &'a str, tree: &'a str, parents: [&'a str; 1], author: Identity<'a>, committer: Identity<'a> }
        let body = Body { message, tree, parents: [parent],
            author: Identity { name: COMMIT_NAME, email: COMMIT_EMAIL },
            committer: Identity { name: COMMIT_NAME, email: COMMIT_EMAIL } };
        let response = self.request(Method::POST, "/git/commits").json(&body).send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        let response = check(response).await?;
        sha_of(response).await
    }

    async fn move_ref(&self, branch: &str, commit: &str) -> Result<(), String> {
        #[derive(Serialize)]
        struct Body<'a> { sha: &'a str, force: bool }
        let response = self.request(Method::PATCH, &format!("/git/refs/heads/{}", encode_path(branch)))
            .json(&Body { sha: commit, force: false }).send().await
            .map_err(|e| format!("githubSync:network:{e}"))?;
        check(response).await?;
        Ok(())
    }
}

async fn sha_of(response: Response) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Sha { sha: String }
    let value: Sha = response.json().await.map_err(|_| "githubSync:badResponse")?;
    if value.sha.is_empty() { Err("githubSync:badResponse".into()) } else { Ok(value.sha) }
}

async fn check(response: Response) -> Result<Response, String> {
    if response.status().is_success() { return Ok(response); }
    let status = response.status();
    let rate_limited = response.headers().get("x-ratelimit-remaining").and_then(|v| v.to_str().ok()) == Some("0")
        || response.headers().contains_key("retry-after");
    let message = response.text().await.unwrap_or_default();
    let message: String = message.chars().take(240).collect();
    Err(match status {
        StatusCode::UNAUTHORIZED => "githubSync:http401".into(),
        StatusCode::FORBIDDEN if rate_limited => "githubSync:rateLimited".into(),
        StatusCode::FORBIDDEN => format!("githubSync:http403:{message}"),
        StatusCode::NOT_FOUND => "githubSync:http404".into(),
        StatusCode::PAYLOAD_TOO_LARGE => "githubSync:tooLarge".into(),
        StatusCode::CONFLICT | StatusCode::UNPROCESSABLE_ENTITY if message.contains("not found") => "githubSync:http404".into(),
        StatusCode::CONFLICT | StatusCode::UNPROCESSABLE_ENTITY => "githubSync:conflict".into(),
        StatusCode::TOO_MANY_REQUESTS => "githubSync:rateLimited".into(),
        _ if status.is_server_error() => format!("githubSync:githubUnavailable:{status}"),
        _ => format!("githubSync:http{}:{}", status.as_u16(), message),
    })
}

fn encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~' | b'/') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_percent_encoded_but_keep_their_folders() {
        assert_eq!(encode_path("a/b c.json"), "a/b%20c.json");
        assert_eq!(encode_path("配置/文件.json"), "%E9%85%8D%E7%BD%AE/%E6%96%87%E4%BB%B6.json");
    }
}
