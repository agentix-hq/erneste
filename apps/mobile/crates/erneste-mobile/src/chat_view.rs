//! Native chat presentation and state. Side effects are exposed as intents for the host.
use erneste_api::{Approval, Message, Session, StreamEvent};
use rune::tok::{type_, Family};
use rune::{col, row, text, text_input, El, TextEdit};
use rune_theme_erneste::{color, Tokens, BODY_FONT, CODE_FONT};
use std::collections::HashSet;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ContextTier {
    Compact,
    Standard,
    Full,
}
impl ContextTier {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Compact => "compact",
            Self::Standard => "standard",
            Self::Full => "full",
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct ComposerPickerState {
    pub open: bool,
    pub harness: TextEdit,
    pub model: TextEdit,
    pub thinking_level: TextEdit,
    pub context_tier: ContextTier,
    pub guardian_review: bool,
}
impl Default for ComposerPickerState {
    fn default() -> Self {
        Self {
            open: false,
            harness: TextEdit::new(""),
            model: TextEdit::new(""),
            thinking_level: TextEdit::new(""),
            context_tier: ContextTier::Standard,
            guardian_review: false,
        }
    }
}
impl ComposerPickerState {
    pub fn from_session(session: &Session) -> Self {
        Self {
            harness: TextEdit::new(&session.harness),
            model: TextEdit::new(&session.model),
            thinking_level: TextEdit::new(&session.thinking_level),
            context_tier: match session.context_tier.as_str() {
                "compact" => ContextTier::Compact,
                "full" => ContextTier::Full,
                _ => ContextTier::Standard,
            },
            guardian_review: session.guardian_review.unwrap_or(false),
            ..Self::default()
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RoutingStatus {
    Idle,
    Routing(String),
    Routed {
        router: String,
        agent: String,
        fallback: bool,
    },
}
impl Default for RoutingStatus {
    fn default() -> Self {
        Self::Idle
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandoffBanner {
    pub in_progress: bool,
    pub detail: String,
}
#[derive(Clone, Debug)]
pub struct ToolTrace {
    pub id: String,
    pub name: String,
    pub arguments: String,
    pub result: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChatIntent {
    Send(String),
    Stop,
    Dictate,
    ResolveApproval { id: String, allow: bool },
    PlaySpeech(String),
    StopSpeech,
    UpdatePicker,
}

pub struct ChatViewState {
    pub session: Option<Session>,
    pub messages: Vec<Message>,
    pub streaming_buffer: String,
    pub streaming_thinking: String,
    pub tool_traces: Vec<ToolTrace>,
    pub streaming: bool,
    pub routing: RoutingStatus,
    pub handoff: Option<HandoffBanner>,
    pub approvals: Vec<Approval>,
    pub expanded_ids: HashSet<String>,
    pub composer: TextEdit,
    pub speech_message_id: Option<String>,
    pub picker: ComposerPickerState,
    pub intents: Vec<ChatIntent>,
    pub error: Option<String>,
}
impl Default for ChatViewState {
    fn default() -> Self {
        Self {
            session: None,
            messages: Vec::new(),
            streaming_buffer: String::new(),
            streaming_thinking: String::new(),
            tool_traces: Vec::new(),
            streaming: false,
            routing: RoutingStatus::Idle,
            handoff: None,
            approvals: Vec::new(),
            expanded_ids: HashSet::new(),
            composer: TextEdit::new(""),
            speech_message_id: None,
            picker: ComposerPickerState::default(),
            intents: Vec::new(),
            error: None,
        }
    }
}
impl ChatViewState {
    /// Apply server events; approval cards stay pending until the server confirms resolution.
    pub fn apply_event(&mut self, event: StreamEvent) {
        match event {
            StreamEvent::TextDelta { delta } => {
                self.streaming = true;
                self.streaming_buffer.push_str(&delta);
            }
            StreamEvent::ThinkingDelta { text } => {
                self.streaming = true;
                self.streaming_thinking.push_str(&text);
            }
            StreamEvent::ToolCallStart { id, data } => {
                let name = data
                    .get("name")
                    .or_else(|| data.get("toolName"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("MCP Gateway tool")
                    .to_owned();
                let arguments = data
                    .get("arguments")
                    .or_else(|| data.get("args"))
                    .map(|v| v.to_string())
                    .unwrap_or_default();
                if let Some(trace) = self.tool_traces.iter_mut().find(|t| t.id == id) {
                    trace.name = name;
                    trace.arguments = arguments;
                } else {
                    self.tool_traces.push(ToolTrace {
                        id,
                        name,
                        arguments,
                        result: None,
                    });
                }
            }
            StreamEvent::ToolCallResult { id, data } => {
                if let Some(trace) = self.tool_traces.iter_mut().find(|t| t.id == id) {
                    trace.result = Some(data.to_string());
                } else {
                    self.tool_traces.push(ToolTrace {
                        id,
                        name: "MCP Gateway tool".into(),
                        arguments: String::new(),
                        result: Some(data.to_string()),
                    });
                }
            }
            StreamEvent::ApprovalRequired { id, data } => {
                let field = |key: &str| {
                    data.get(key)
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_owned()
                };
                let tool_name = data
                    .get("toolName")
                    .or_else(|| data.get("tool"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Unknown tool")
                    .to_owned();
                let args_json = data
                    .get("argsJson")
                    .and_then(|v| v.as_str())
                    .map(str::to_owned)
                    .or_else(|| data.get("args").map(|v| v.to_string()))
                    .unwrap_or_default();
                let approval = Approval {
                    id: id.clone(),
                    tool_name,
                    args_json,
                    status: "pending".into(),
                    expires_at: field("expiresAt"),
                };
                if let Some(existing) = self.approvals.iter_mut().find(|a| a.id == id) {
                    *existing = approval;
                } else {
                    self.approvals.push(approval);
                }
            }
            StreamEvent::ApprovalResolved { id, .. } => self.approvals.retain(|a| a.id != id),
            StreamEvent::RoutingStarted { router_name, .. } => {
                self.routing = RoutingStatus::Routing(router_name)
            }
            StreamEvent::RoutingCompleted {
                router_name,
                target_agent_name,
                fallback,
                ..
            } => {
                self.routing = RoutingStatus::Routed {
                    router: router_name,
                    agent: target_agent_name,
                    fallback: fallback.unwrap_or(false),
                }
            }
            StreamEvent::HandoffStarted { data } => {
                self.handoff = Some(HandoffBanner {
                    in_progress: true,
                    detail: data.map(|v| v.to_string()).unwrap_or_default(),
                })
            }
            StreamEvent::HandoffCompleted { data } => {
                self.handoff = Some(HandoffBanner {
                    in_progress: false,
                    detail: data.map(|v| v.to_string()).unwrap_or_default(),
                })
            }
            StreamEvent::SessionTitle { title } => {
                if let Some(session) = &mut self.session {
                    session.title = title;
                }
            }
            StreamEvent::Done { message } => {
                // The server's completed message is authoritative. Avoid discarding buffered text
                // if the payload is incomplete, so the host can recover it.
                let get = |key: &str| message.get(key).and_then(|v| v.as_str()).map(str::to_owned);
                if let (Some(id), Some(session_id), Some(role), Some(content), Some(created_at)) = (
                    get("id"),
                    get("sessionId"),
                    get("role"),
                    get("content"),
                    get("createdAt"),
                ) {
                    let completed = Message {
                        id: id.clone(),
                        session_id,
                        role,
                        content,
                        created_at,
                        tool_calls_json: get("toolCallsJson"),
                        thinking_text: get("thinkingText"),
                    };
                    if let Some(existing) = self.messages.iter_mut().find(|m| m.id == id) {
                        *existing = completed;
                    } else {
                        self.messages.push(completed);
                    }
                    self.streaming_buffer.clear();
                    self.streaming_thinking.clear();
                    self.tool_traces.clear();
                }
                self.streaming = false;
            }
            StreamEvent::Error { error } => {
                self.streaming = false;
                self.error = Some(error);
            }
            StreamEvent::Unknown { .. } => {}
        }
    }
    pub fn request_approval(&mut self, id: &str, allow: bool) {
        if self
            .approvals
            .iter()
            .any(|a| a.id == id && a.status == "pending")
            && !self.intents.iter().any(
                |i| matches!(i, ChatIntent::ResolveApproval { id: queued, .. } if queued == id),
            )
        {
            self.intents.push(ChatIntent::ResolveApproval {
                id: id.into(),
                allow,
            });
        }
    }
}
fn label(value: &str, c: u32) -> El {
    text(value.to_owned())
        .font(type_::BODY.family(Family::Named(BODY_FONT)))
        .color(color(c))
}
fn mono(value: &str, c: u32) -> El {
    text(value.to_owned())
        .font(type_::BODY.family(Family::Named(CODE_FONT)))
        .color(color(c))
}
fn action(value: &str, key: String, t: Tokens) -> El {
    label(value, t.accent)
        .key(key)
        .padding(10.0)
        .focusable(true)
        .role("button")
}

/// Scrollable chat view. The accessor connects this module to the host application state.
pub fn session_chat_screen<S: 'static>(
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let mut root = col()
        .key("session-chat")
        .w_full()
        .h_full()
        .gap(8.0)
        .fill(color(t.canvas));
    if let Some(session) = &s.session {
        root = root.child(label(&session.title, t.text));
    }
    match &s.routing {
        RoutingStatus::Idle => {}
        RoutingStatus::Routing(name) => {
            root = root.child(label(&format!("Routing via {name}…"), t.accent))
        }
        RoutingStatus::Routed {
            router,
            agent,
            fallback,
        } => {
            root = root.child(label(
                &format!(
                    "{router} → {agent}{}",
                    if *fallback { " (fallback)" } else { "" }
                ),
                t.accent,
            ))
        }
    }
    if let Some(h) = &s.handoff {
        root = root.child(
            col()
                .padding(12.0)
                .radius(8.0)
                .fill(color(t.surface))
                .child(label(
                    if h.in_progress {
                        "Handoff in progress"
                    } else {
                        "Handoff complete"
                    },
                    t.accent,
                ))
                .child(label(&h.detail, t.text)),
        );
    }
    root.child(message_list(s, t, get))
        .child(mobile_composer(s, t, get))
}
pub fn message_list<S: 'static>(
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let mut list = col().key("message-list").w_full().gap(12.0);
    for m in &s.messages {
        let mut card = col()
            .key(format!("message-{}", m.id))
            .padding(12.0)
            .gap(6.0)
            .radius(10.0)
            .fill(color(t.surface))
            .child(label(&m.role, t.muted));
        // Preserve Markdown text and line breaks in styled blocks; fenced code uses the mono font.
        for (i, block) in m.content.split("```").enumerate() {
            card = card.child(if i % 2 == 0 {
                label(block, t.text)
            } else {
                mono(block, t.text)
            });
        }
        if let Some(thinking) = &m.thinking_text {
            card = card.child(thinking_tool_accordion(
                &format!("thinking-{}", m.id),
                "Thinking",
                thinking,
                s,
                t,
                get,
            ));
        }
        if let Some(tools) = &m.tool_calls_json {
            card = card.child(thinking_tool_accordion(
                &format!("tools-{}", m.id),
                "MCP Gateway tool calls",
                tools,
                s,
                t,
                get,
            ));
        }
        if m.role == "assistant" {
            card = card.child(assistant_speech_bar(&m.id, s, t, get));
        }
        list = list.child(card);
    }
    if !s.streaming_thinking.is_empty() {
        list = list.child(thinking_tool_accordion(
            "stream-thinking",
            "Thinking",
            &s.streaming_thinking,
            s,
            t,
            get,
        ));
    }
    for trace in &s.tool_traces {
        let detail = format!(
            "{}\n{}",
            trace.arguments,
            trace.result.as_deref().unwrap_or("")
        );
        list = list.child(thinking_tool_accordion(
            &format!("tool-{}", trace.id),
            &trace.name,
            &detail,
            s,
            t,
            get,
        ));
    }
    if !s.streaming_buffer.is_empty() {
        list = list.child(label(&s.streaming_buffer, t.text));
    }
    for approval in &s.approvals {
        if approval.status == "pending" {
            list = list.child(approval_card(approval, t, get));
        }
    }
    if let Some(error) = &s.error {
        list = list.child(label(error, t.accent));
    }
    list.scroll(rune::ScrollSpec::default())
        .grow(1.0)
        .shrink()
        .min_h(0.0)
}
pub fn thinking_tool_accordion<S: 'static>(
    id: &str,
    title: &str,
    detail: &str,
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let expanded = s.expanded_ids.contains(id);
    let key = id.to_owned();
    let mut result = col().padding(8.0).radius(8.0).fill(color(t.surface)).child(
        action(
            &format!("{} {title}", if expanded { "▾" } else { "▸" }),
            format!("accordion-{id}"),
            t,
        )
        .on_press(move |state: &mut S| {
            let ids = &mut get(state).expanded_ids;
            if !ids.remove(&key) {
                ids.insert(key.clone());
            }
        }),
    );
    if expanded {
        result = result.child(mono(detail, t.text));
    }
    result
}
pub fn approval_card<S: 'static>(
    a: &Approval,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let allow_id = a.id.clone();
    let deny_id = a.id.clone();
    col()
        .key(format!("approval-{}", a.id))
        .padding(16.0)
        .gap(8.0)
        .radius(10.0)
        .fill(color(t.sidebar))
        .child(label("Permission required", t.accent))
        .child(label(&a.tool_name, t.text))
        .child(mono(&a.args_json, t.text))
        .child(label(
            &format!(
                "Awaiting your decision. Timeout denies this call. {}",
                a.expires_at
            ),
            t.muted,
        ))
        .child(
            row()
                .gap(8.0)
                .child(
                    action("Allow", format!("allow-{}", a.id), t)
                        .on_press(move |s: &mut S| get(s).request_approval(&allow_id, true)),
                )
                .child(
                    action("Deny", format!("deny-{}", a.id), t)
                        .on_press(move |s: &mut S| get(s).request_approval(&deny_id, false)),
                ),
        )
}
pub fn assistant_speech_bar<S: 'static>(
    id: &str,
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let playing = s.speech_message_id.as_deref() == Some(id);
    let id = id.to_owned();
    action(
        if playing {
            "■ Stop reading"
        } else {
            "▶ Read aloud"
        },
        format!("speech-{id}"),
        t,
    )
    .on_press(move |s: &mut S| {
        let chat = get(s);
        chat.intents.push(if playing {
            ChatIntent::StopSpeech
        } else {
            ChatIntent::PlaySpeech(id.clone())
        });
    })
}
pub fn mobile_composer<S: 'static>(
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let input = text_input(&s.composer, type_::BODY)
        .key("composer-input")
        .label("Message")
        .placeholder("Message Erneste", color(t.muted))
        .color(color(t.text))
        .w_full()
        .h(44.0)
        .padding(10.0)
        .fill(color(t.surface))
        .on_edit(move |state: &mut S| &mut get(state).composer);
    let mut composer = col()
        .key("mobile-composer")
        .padding(8.0)
        .gap(6.0)
        .child(input)
        .child(
            row()
                .gap(4.0)
                .child(
                    action("Options", "composer-options".into(), t)
                        .on_press(move |s: &mut S| get(s).picker.open = !get(s).picker.open),
                )
                .child(
                    action("Mic", "composer-mic".into(), t)
                        .on_press(move |s: &mut S| get(s).intents.push(ChatIntent::Dictate)),
                )
                .child(
                    action(
                        if s.streaming { "Stop" } else { "Send" },
                        "composer-send".into(),
                        t,
                    )
                    .on_press(move |s: &mut S| {
                        let chat = get(s);
                        if chat.streaming {
                            chat.intents.push(ChatIntent::Stop);
                        } else {
                            let value = chat.composer.text.clone();
                            if !value.trim().is_empty() {
                                chat.intents.push(ChatIntent::Send(value));
                                chat.composer = TextEdit::new("");
                            }
                        }
                    }),
                ),
        );
    if s.picker.open {
        composer = composer.child(composer_picker_sheet(s, t, get));
    }
    composer
}
pub fn composer_picker_sheet<S: 'static>(
    s: &ChatViewState,
    t: Tokens,
    get: fn(&mut S) -> &mut ChatViewState,
) -> El {
    let mut sheet = col()
        .key("composer-picker-sheet")
        .padding(16.0)
        .gap(8.0)
        .radius(12.0)
        .fill(color(t.surface))
        .child(label("Session options", t.text));
    sheet = sheet.child(label("Harness", t.muted)).child(
        text_input(&s.picker.harness, type_::BODY)
            .key("picker-harness")
            .label("Harness")
            .color(color(t.text))
            .w_full()
            .h(40.0)
            .on_edit(move |s: &mut S| &mut get(s).picker.harness),
    );
    sheet = sheet.child(label("Model", t.muted)).child(
        text_input(&s.picker.model, type_::BODY)
            .key("picker-model")
            .label("Model")
            .color(color(t.text))
            .w_full()
            .h(40.0)
            .on_edit(move |s: &mut S| &mut get(s).picker.model),
    );
    sheet = sheet.child(label("Thinking level", t.muted)).child(
        text_input(&s.picker.thinking_level, type_::BODY)
            .key("picker-thinking")
            .label("Thinking level")
            .color(color(t.text))
            .w_full()
            .h(40.0)
            .on_edit(move |s: &mut S| &mut get(s).picker.thinking_level),
    );
    let mut tiers = row().gap(4.0);
    for tier in [
        ContextTier::Compact,
        ContextTier::Standard,
        ContextTier::Full,
    ] {
        let name = tier.as_str();
        let selected = s.picker.context_tier == tier;
        tiers = tiers.child(
            action(
                &format!("{}{}", if selected { "✓ " } else { "" }, name),
                format!("tier-{name}"),
                t,
            )
            .on_press(move |s: &mut S| {
                let c = get(s);
                c.picker.context_tier = tier.clone();
                c.intents.push(ChatIntent::UpdatePicker);
            }),
        );
    }
    sheet
        .child(label("Context tier", t.muted))
        .child(tiers)
        .child(
            action(
                if s.picker.guardian_review {
                    "Guardian review: On"
                } else {
                    "Guardian review: Off"
                },
                "guardian-review".into(),
                t,
            )
            .on_press(move |s: &mut S| {
                let c = get(s);
                c.picker.guardian_review = !c.picker.guardian_review;
                c.intents.push(ChatIntent::UpdatePicker);
            }),
        )
        .child(
            action("Done", "picker-done".into(), t).on_press(move |s: &mut S| {
                let c = get(s);
                c.picker.open = false;
                c.intents.push(ChatIntent::UpdatePicker);
            }),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stream_updates_and_retains_incomplete_done() {
        let mut s = ChatViewState::default();
        s.apply_event(StreamEvent::TextDelta {
            delta: "hello".into(),
        });
        s.apply_event(StreamEvent::ThinkingDelta { text: "hmm".into() });
        s.apply_event(StreamEvent::RoutingStarted {
            router_id: "r".into(),
            router_name: "Router".into(),
        });
        assert_eq!(s.streaming_buffer, "hello");
        assert_eq!(s.streaming_thinking, "hmm");
        assert_eq!(s.routing, RoutingStatus::Routing("Router".into()));
        s.apply_event(StreamEvent::Done {
            message: Default::default(),
        });
        assert!(!s.streaming);
        assert_eq!(s.streaming_buffer, "hello");
    }
    #[test]
    fn approval_waits_for_server_resolution() {
        let mut s = ChatViewState::default();
        s.apply_event(StreamEvent::ApprovalRequired {
            id: "a".into(),
            data: Default::default(),
        });
        s.request_approval("a", true);
        s.request_approval("a", false);
        assert_eq!(s.intents.len(), 1);
        assert_eq!(s.approvals.len(), 1);
        s.apply_event(StreamEvent::ApprovalResolved {
            id: "a".into(),
            data: Default::default(),
        });
        assert!(s.approvals.is_empty());
    }
    #[test]
    fn picker_defaults_and_tiers() {
        let mut p = ComposerPickerState::default();
        assert_eq!(p.context_tier.as_str(), "standard");
        p.context_tier = ContextTier::Full;
        p.guardian_review = true;
        assert_eq!(p.context_tier.as_str(), "full");
        assert!(p.guardian_review);
    }
}
