//! 7TV presence: tells 7TV you're active in a Twitch channel, the same ping the 7TV browser
//! extension sends. 7TV then announces you on its event feed, which is how overlays such as UChat
//! learn your paint and badge (they don't look them up themselves). Sent from Rust so the
//! webview's cross-origin rules don't apply; 7TV needs no login for it.

use std::sync::OnceLock;
use std::time::Duration;

use reqwest::Client;

fn client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(8))
            .user_agent("Chatzooka (7TV presence)")
            .build()
            .expect("HTTP client")
    })
}

/// IDs go into the URL, so only plain 7TV / Twitch IDs are accepted.
fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

#[tauri::command]
pub async fn seventv_presence(user_id: String, channel_id: String) -> Result<(), String> {
    if !plain_id(&user_id) || !plain_id(&channel_id) {
        return Err("invalid 7TV user or Twitch channel ID".into());
    }
    let body = format!(r#"{{"kind":1,"passive":false,"data":{{"platform":"TWITCH","id":"{channel_id}"}}}}"#);
    let res = client()
        .post(format!("https://7tv.io/v3/users/{user_id}/presences"))
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status().is_success() {
        Ok(())
    } else {
        Err(format!("7TV answered {}", res.status()))
    }
}
