//! Async client for Erneste's HTTP API.
use futures_util::{Stream, StreamExt};
use reqwest::{Client, Method, Url};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::pin::Pin;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("invalid URL: {0}")] InvalidUrl(String),
    #[error("HTTP error: {0}")] Http(#[from] reqwest::Error),
    #[error("server returned {status}: {body}")] Server { status: reqwest::StatusCode, body: String },
    #[error("invalid event: {0}")] Json(#[from] serde_json::Error),
    #[error("invalid UTF-8 in event stream")] Utf8(#[from] std::string::FromUtf8Error),
    #[error("{0} is not supported by the Erneste server")] Unsupported(&'static str),
}
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProfile {
    pub id: String, pub name: String, pub description: String, pub hat_color: String,
    pub hat_glyph: String, pub default_harness: String, pub default_model: String,
    pub context_tier: String, pub guardian_review: Option<String>, pub instructions: String,
    #[serde(default)] pub meta_capabilities: Vec<Value>, pub pinned: bool, pub updated_at: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String, pub agent_profile_id: String, pub title: String, pub harness: String,
    pub model: String, pub thinking_level: String, pub context_tier: String,
    pub guardian_review: Option<bool>, pub router_id: Option<String>, pub routed_to_agent_id: Option<String>,
    pub created_at: String, pub updated_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String, pub session_id: String, pub role: String, pub content: String,
    pub tool_calls_json: Option<String>, pub thinking_text: Option<String>, pub created_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval { pub id: String, pub tool_name: String, pub args_json: String, pub status: String, pub expires_at: String }
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouterConfig {
    pub id: String, pub name: String, pub description: String, pub instructions: String,
    pub engine_type: String, pub harness: String, pub model: String, pub direct_provider_id: Option<String>,
    pub whitelist_agent_ids: Vec<String>, pub blacklist_agent_ids: Vec<String>, pub fallback_agent_id: Option<String>,
    pub enabled: bool, pub created_at: String, pub updated_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sandbox {
    pub harness: String, pub kind: Option<String>, pub name: Option<String>, pub is_default: Option<bool>,
    pub egress_domains: Option<Vec<String>>, pub usage_poll_minutes: Option<u32>, pub status: String,
    pub authenticated: Option<bool>, pub auth_status: Option<String>, pub usage_limits: Option<Value>,
    pub added: bool, pub models: Vec<Value>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceConfig { pub enabled: bool, pub can_configure: bool, pub settings: Option<Value> }
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingStatus { pub has_owner: bool, pub completed: bool }
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInput {
    #[serde(skip_serializing_if = "Option::is_none")] pub agent_profile_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub harness: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub thinking_level: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub context_tier: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub guardian_review: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")] pub router_id: Option<String>,
}
#[derive(Debug, Clone, Deserialize)]
pub struct SessionDetails { pub session: Session, pub messages: Vec<Message>, pub approvals: Vec<Approval> }
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUpdate { pub session: Session, pub handoff_summary: Option<String> }
#[derive(Debug, Clone, Deserialize)]
pub struct SignInResponse { pub user: Value, pub token: String, pub redirect: bool, pub url: Option<String> }

#[derive(Debug, Clone, PartialEq)]
pub enum StreamEvent {
    TextDelta { delta: String }, ThinkingDelta { text: String },
    ToolCallStart { id: String, data: Value }, ToolCallResult { id: String, data: Value },
    ApprovalRequired { id: String, data: Value }, ApprovalResolved { id: String, data: Value },
    RoutingStarted { router_id: String, router_name: String },
    RoutingCompleted { router_id: String, router_name: String, target_agent_id: String, target_agent_name: String, fallback: Option<bool> },
    HandoffStarted { data: Option<Value> }, HandoffCompleted { data: Option<Value> },
    SessionTitle { title: String }, Done { message: Value }, Error { error: String },
    Unknown { event: String, data: Value },
}
impl StreamEvent {
    fn parse(event: &str, data: &str) -> Result<Self> {
        #[derive(Deserialize)] #[serde(rename_all="camelCase")]
        struct Fields { delta: Option<String>, text: Option<String>, id: Option<String>, data: Option<Value>, router_id: Option<String>, router_name: Option<String>, target_agent_id: Option<String>, target_agent_name: Option<String>, fallback: Option<bool>, title: Option<String>, message: Option<Value>, error: Option<String> }
        let value: Value = serde_json::from_str(data)?;
        let f: Fields = serde_json::from_value(value.clone())?;
        let missing = |field: &str| Error::Json(<serde_json::Error as serde::de::Error>::custom(format!("missing {field} in {event}")));
        Ok(match event {
            "text_delta" => Self::TextDelta { delta: f.delta.ok_or_else(|| missing("delta"))? },
            "thinking_delta" => Self::ThinkingDelta { text: f.text.ok_or_else(|| missing("text"))? },
            "tool_call_start" => Self::ToolCallStart { id: f.id.ok_or_else(|| missing("id"))?, data: f.data.unwrap_or(Value::Null) },
            "tool_call_result" => Self::ToolCallResult { id: f.id.ok_or_else(|| missing("id"))?, data: f.data.unwrap_or(Value::Null) },
            "approval_required" => Self::ApprovalRequired { id: f.id.ok_or_else(|| missing("id"))?, data: f.data.unwrap_or(Value::Null) },
            "approval_resolved" => Self::ApprovalResolved { id: f.id.ok_or_else(|| missing("id"))?, data: f.data.unwrap_or(Value::Null) },
            "routing_started" => Self::RoutingStarted { router_id: f.router_id.ok_or_else(|| missing("routerId"))?, router_name: f.router_name.ok_or_else(|| missing("routerName"))? },
            "routing_completed" => Self::RoutingCompleted { router_id: f.router_id.ok_or_else(|| missing("routerId"))?, router_name: f.router_name.ok_or_else(|| missing("routerName"))?, target_agent_id: f.target_agent_id.ok_or_else(|| missing("targetAgentId"))?, target_agent_name: f.target_agent_name.ok_or_else(|| missing("targetAgentName"))?, fallback: f.fallback },
            "handoff_started" => Self::HandoffStarted { data: f.data }, "handoff_completed" => Self::HandoffCompleted { data: f.data },
            "session_title" => Self::SessionTitle { title: f.title.ok_or_else(|| missing("title"))? },
            "done" => Self::Done { message: f.message.ok_or_else(|| missing("message"))? },
            "error" => Self::Error { error: f.error.ok_or_else(|| missing("error"))? },
            _ => Self::Unknown { event: event.into(), data: value },
        })
    }
}
/// Incremental SSE parser; accepts arbitrary byte boundaries, including split UTF-8.
#[derive(Default)]
pub struct SseParser { pending: Vec<u8>, event: String, data: Vec<String> }
impl SseParser {
    pub fn push(&mut self, bytes: &[u8]) -> Result<Vec<StreamEvent>> {
        self.pending.extend_from_slice(bytes);
        let mut events = Vec::new();
        while let Some(i) = self.pending.iter().position(|&b| b == b'\n') {
            let mut line: Vec<u8> = self.pending.drain(..=i).collect(); line.pop();
            if line.last() == Some(&b'\r') { line.pop(); }
            self.line(String::from_utf8(line)?, &mut events)?;
        }
        Ok(events)
    }
    fn line(&mut self, line: String, events: &mut Vec<StreamEvent>) -> Result<()> {
        if line.is_empty() {
            if !self.data.is_empty() { events.push(StreamEvent::parse(if self.event.is_empty() { "message" } else { &self.event }, &self.data.join("\n"))?); }
            self.event.clear(); self.data.clear();
        } else if !line.starts_with(':') {
            let (field, value) = line.split_once(':').unwrap_or((&line, ""));
            let value = value.strip_prefix(' ').unwrap_or(value);
            match field { "event" => self.event = value.into(), "data" => self.data.push(value.into()), _ => {} }
        }
        Ok(())
    }
    pub fn finish(&mut self) -> Result<Vec<StreamEvent>> {
        let mut events = Vec::new();
        if !self.pending.is_empty() { let line = String::from_utf8(std::mem::take(&mut self.pending))?; self.line(line.trim_end_matches('\r').into(), &mut events)?; }
        self.line(String::new(), &mut events)?; Ok(events)
    }
}

#[derive(Clone)]
pub struct ApiClient { http: Client, base: Url, bearer: Option<String> }
impl ApiClient {
    pub fn new(base: &str) -> Result<Self> { Ok(Self { http: Client::builder().cookie_store(true).build()?, base: Url::parse(base).map_err(|e| Error::InvalidUrl(e.to_string()))?, bearer: None }) }
    pub fn with_bearer(mut self, token: impl Into<String>) -> Self { self.bearer = Some(token.into()); self }
    /// Adds a cookie for servers that use Better Auth session cookies.
    pub fn with_cookie_header(mut self, cookie: &str) -> Result<Self> {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(reqwest::header::COOKIE, cookie.parse().map_err(|e| Error::Json(<serde_json::Error as serde::de::Error>::custom(format!("invalid cookie header: {e}"))))?);
        self.http = Client::builder().cookie_store(true).default_headers(headers).build()?; Ok(self)
    }
    pub fn url(&self, segments: &[&str]) -> Result<Url> {
        let mut url = self.base.clone();
        { let mut path = url.path_segments_mut().map_err(|_| Error::Unsupported("non-hierarchical server URL"))?;
          path.clear(); path.push("api"); for segment in segments { path.push(segment); } }
        url.set_query(None); url.set_fragment(None); Ok(url)
    }
    fn request(&self, method: Method, path: &[&str]) -> Result<reqwest::RequestBuilder> {
        let mut req = self.http.request(method, self.url(path)?);
        if let Some(token) = &self.bearer { req = req.bearer_auth(token); } Ok(req)
    }
    async fn checked(req: reqwest::RequestBuilder) -> Result<reqwest::Response> {
        let response = req.send().await?;
        if !response.status().is_success() { let status = response.status(); let body = response.text().await?; return Err(Error::Server { status, body }); }
        Ok(response)
    }
    async fn json<T: DeserializeOwned>(req: reqwest::RequestBuilder) -> Result<T> { Ok(Self::checked(req).await?.json().await?) }
    pub async fn onboarding_status(&self) -> Result<OnboardingStatus> { Self::json(self.request(Method::GET, &["onboarding", "status"])?).await }
    pub async fn sign_in(&self, email: &str, password: &str) -> Result<SignInResponse> {
        Self::json(self.request(Method::POST, &["auth", "sign-in", "email"])?.json(&serde_json::json!({"email":email,"password":password}))).await
    }
    pub fn agents(&self) -> Agents<'_> { Agents(self) }
    pub fn sessions(&self) -> Sessions<'_> { Sessions(self) }
    pub fn approvals(&self) -> Approvals<'_> { Approvals(self) }
    pub fn routers(&self) -> Routers<'_> { Routers(self) }
    pub fn voice(&self) -> Voice<'_> { Voice(self) }
}
#[derive(Deserialize)] struct AgentsResponse { agents: Vec<AgentProfile> }
#[derive(Deserialize)] struct SessionsResponse { sessions: Vec<Session> }
#[derive(Deserialize)] struct SessionResponse { session: Session }
#[derive(Deserialize)] struct ApprovalResponse { approval: Approval }
#[derive(Deserialize)] struct RoutersResponse { routers: Vec<RouterConfig> }
pub struct Agents<'a>(&'a ApiClient);
impl Agents<'_> { pub async fn list(&self) -> Result<Vec<AgentProfile>> { Ok(ApiClient::json::<AgentsResponse>(self.0.request(Method::GET, &["agents"])?).await?.agents) } }
pub struct Sessions<'a>(&'a ApiClient);
pub type EventStream = Pin<Box<dyn Stream<Item = Result<StreamEvent>> + Send>>;
impl Sessions<'_> {
    pub async fn list(&self) -> Result<Vec<Session>> { Ok(ApiClient::json::<SessionsResponse>(self.0.request(Method::GET, &["sessions"])?).await?.sessions) }
    pub async fn get(&self, id: &str) -> Result<SessionDetails> { ApiClient::json(self.0.request(Method::GET, &["sessions", id])?).await }
    pub async fn create(&self, input: &SessionInput) -> Result<Session> { Ok(ApiClient::json::<SessionResponse>(self.0.request(Method::POST, &["sessions"])?.json(input)).await?.session) }
    pub async fn update(&self, id: &str, input: &SessionInput) -> Result<SessionUpdate> { ApiClient::json(self.0.request(Method::PATCH, &["sessions", id])?.json(input)).await }
    pub async fn delete(&self, id: &str) -> Result<()> { ApiClient::checked(self.0.request(Method::DELETE, &["sessions", id])?).await?; Ok(()) }
    pub async fn stream_message(&self, id: &str, content: &str) -> Result<EventStream> {
        let response = ApiClient::checked(self.0.request(Method::POST, &["sessions", id, "messages"])?.header(reqwest::header::ACCEPT, "text/event-stream").json(&serde_json::json!({"content": content}))).await?;
        Ok(Box::pin(async_stream::try_stream! {
            let mut chunks = response.bytes_stream(); let mut parser = SseParser::default();
            while let Some(chunk) = chunks.next().await { for event in parser.push(&chunk?)? { yield event; } }
            for event in parser.finish()? { yield event; }
        }))
    }
}
pub struct Approvals<'a>(&'a ApiClient);
impl Approvals<'_> {
    pub async fn respond(&self, id: &str, allow: bool) -> Result<Approval> { self.decide(id, if allow { "approved_once" } else { "denied" }).await }
    pub async fn decide(&self, id: &str, decision: &str) -> Result<Approval> { Ok(ApiClient::json::<ApprovalResponse>(self.0.request(Method::POST, &["approvals", id, "decide"])?.json(&serde_json::json!({"decision":decision}))).await?.approval) }
}
pub struct Routers<'a>(&'a ApiClient);
impl Routers<'_> { pub async fn list(&self) -> Result<Vec<RouterConfig>> { Ok(ApiClient::json::<RoutersResponse>(self.0.request(Method::GET, &["routers"])?).await?.routers) } }
pub struct Voice<'a>(&'a ApiClient);
impl Voice<'_> {
    pub async fn config(&self) -> Result<VoiceConfig> { ApiClient::json(self.0.request(Method::GET, &["voice", "settings"])?).await }
    /// Uploads mono 16 kHz 16-bit PCM WAV audio.
    pub async fn transcribe(&self, wav: Vec<u8>, language: Option<&str>) -> Result<String> {
        #[derive(Deserialize)] struct Transcript { text: String }
        let mut req = self.0.request(Method::POST, &["voice", "transcribe"])?.header("X-Erneste-Voice", "1").header(reqwest::header::CONTENT_TYPE, "audio/wav").body(wav);
        if let Some(lang) = language { req = req.header("X-Erneste-Language", lang); }
        Ok(ApiClient::json::<Transcript>(req).await?.text)
    }
    pub async fn speak(&self, _text: &str) -> Result<Vec<u8>> { Err(Error::Unsupported("speech synthesis")) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn models() {
        let status: OnboardingStatus = serde_json::from_str(r#"{"hasOwner":true,"completed":false}"#).unwrap(); assert!(status.has_owner);
        let message: Message = serde_json::from_str(r#"{"id":"m","sessionId":"s","role":"assistant","content":"hello","createdAt":"now"}"#).unwrap(); assert_eq!(message.session_id, "s");
        let approval: Approval = serde_json::from_str(r#"{"id":"a","toolName":"read","argsJson":"{}","status":"pending","expiresAt":"soon","sessionId":"s"}"#).unwrap(); assert_eq!(approval.tool_name, "read");
        let input = SessionInput { title: Some("rename".into()), ..Default::default() }; assert_eq!(serde_json::to_value(input).unwrap(), serde_json::json!({"title":"rename"}));
    }
    #[test] fn urls_escape_segments() {
        let api = ApiClient::new("https://example.com/base?old=1").unwrap();
        assert_eq!(api.url(&["sessions", "a/b ?#", "messages"]).unwrap().as_str(), "https://example.com/api/sessions/a%2Fb%20%3F%23/messages");
    }
    #[test] fn fragmented_events_and_utf8() {
        let mut p = SseParser::default();
        let bytes = "event: text_delta\r\ndata: {\"delta\":\"é\"}\r\n\r\nevent: thinking_delta\ndata: {\"text\":\"hmm\"}\n\nevent: tool_call_start\ndata: {\"id\":\"1\",\"data\":{\"name\":\"read\"}}\n\nevent: approval_required\ndata: {\"id\":\"a\",\"data\":{\"tool\":\"read\"}}\n\n".as_bytes();
        let mut events = Vec::new(); for chunk in bytes.chunks(1) { events.extend(p.push(chunk).unwrap()); } events.extend(p.finish().unwrap());
        assert_eq!(events.len(), 4); assert_eq!(events[0], StreamEvent::TextDelta { delta: "é".into() });
        assert!(matches!(&events[1], StreamEvent::ThinkingDelta { text } if text == "hmm"));
        assert!(matches!(&events[2], StreamEvent::ToolCallStart { id, data } if id == "1" && data["name"] == "read"));
        assert!(matches!(&events[3], StreamEvent::ApprovalRequired { id, .. } if id == "a"));
    }
    #[test] fn multiline_and_eof() { let mut p = SseParser::default(); assert!(p.push(b": comment\nevent: error\ndata: {\ndata: \"error\":\"bad\"} ").unwrap().is_empty()); assert_eq!(p.finish().unwrap(), vec![StreamEvent::Error { error: "bad".into() }]); }
}
