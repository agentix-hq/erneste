//! Sessions and Agent Profile browser. Network operations are emitted as actions for the host.
use erneste_api::{AgentProfile, Session};
use rune::tok::type_;
use rune::{col, row, text, text_input, El, TextEdit};
use rune_theme_erneste::{color, Tokens};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SessionsSubTab {
    #[default]
    Sessions,
    Agents,
}

/// Data not present on the server's Session model, supplied by the host.
#[derive(Clone, Debug)]
pub struct SessionItem {
    pub session: Session,
    pub last_message: String,
    pub pinned: bool,
    pub archived: bool,
    pub running: bool,
    pub approval_pending: bool,
}

/// Requests are consumed by the host, which owns navigation and persistence.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SessionsAction {
    NewSession(Option<String>),
    OpenSession(String),
    SetPinned { id: String, pinned: bool },
    Rename(String),
    Handoff(String),
    SetArchived { id: String, archived: bool },
    Delete(String),
}

pub struct SessionsViewState {
    pub sub_tab: SessionsSubTab,
    pub sessions: Vec<SessionItem>,
    pub agents: Vec<AgentProfile>,
    pub search_query: TextEdit,
    pub command_palette_open: bool,
    pub actions_target: Option<String>,
    pub pending_action: Option<SessionsAction>,
}
impl Default for SessionsViewState {
    fn default() -> Self {
        Self {
            sub_tab: SessionsSubTab::Sessions,
            sessions: Vec::new(),
            agents: Vec::new(),
            search_query: TextEdit::new(""),
            command_palette_open: false,
            actions_target: None,
            pending_action: None,
        }
    }
}
impl SessionsViewState {
    pub fn open_palette(&mut self) {
        self.actions_target = None;
        self.command_palette_open = true;
    }
    pub fn close_palette(&mut self) {
        self.command_palette_open = false;
        self.search_query.replace_text("");
    }
    pub fn open_actions(&mut self, id: impl Into<String>) {
        self.close_palette();
        self.actions_target = Some(id.into());
    }
    pub fn dispatch(&mut self, action: SessionsAction) {
        self.actions_target = None;
        self.close_palette();
        self.pending_action = Some(action);
    }
    pub fn take_action(&mut self) -> Option<SessionsAction> {
        self.pending_action.take()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SessionGroup {
    Pinned,
    Active,
    Archived,
}
pub fn session_group(item: &SessionItem) -> SessionGroup {
    if item.archived {
        SessionGroup::Archived
    } else if item.pinned {
        SessionGroup::Pinned
    } else {
        SessionGroup::Active
    }
}
fn matches_query(query: &str, values: &[&str]) -> bool {
    let query = query.trim().to_lowercase();
    query.is_empty()
        || values
            .iter()
            .any(|value| value.to_lowercase().contains(&query))
}
pub fn filter_sessions<'a>(sessions: &'a [SessionItem], query: &str) -> Vec<&'a SessionItem> {
    sessions
        .iter()
        .filter(|item| {
            matches_query(
                query,
                &[
                    &item.session.title,
                    &item.last_message,
                    &item.session.harness,
                    &item.session.model,
                ],
            )
        })
        .collect()
}
pub fn filter_agents<'a>(agents: &'a [AgentProfile], query: &str) -> Vec<&'a AgentProfile> {
    agents
        .iter()
        .filter(|a| {
            matches_query(
                query,
                &[
                    &a.name,
                    &a.description,
                    &a.default_harness,
                    &a.default_model,
                    &a.context_tier,
                ],
            )
        })
        .collect()
}

fn label(value: &str, c: u32) -> El {
    text(value.to_string())
        .font(type_::BODY.family(rune::tok::Family::Named(rune_theme_erneste::BODY_FONT)))
        .color(color(c))
}
fn button(value: &str, key: String, t: Tokens) -> El {
    label(value, t.text)
        .key(key)
        .padding(10.0)
        .focusable(true)
        .role("button")
}
/// Render the header. `state` accesses this module's state in the host Rune state.
pub fn sessions_header<S: 'static>(
    view: &SessionsViewState,
    t: Tokens,
    state: fn(&mut S) -> &mut SessionsViewState,
) -> El {
    let mut tabs = row().gap(4.0);
    for (name, tab) in [
        ("Sessions", SessionsSubTab::Sessions),
        ("Agents", SessionsSubTab::Agents),
    ] {
        tabs = tabs.child(
            label(
                name,
                if view.sub_tab == tab {
                    t.accent
                } else {
                    t.muted
                },
            )
            .key(format!("sessions-tab-{name}"))
            .padding(10.0)
            .focusable(true)
            .role("button")
            .on_press(move |s: &mut S| state(s).sub_tab = tab),
        );
    }
    row()
        .w_full()
        .center_y()
        .justify_between()
        .child(tabs)
        .child(
            button("Search", "sessions-search".into(), t)
                .on_press(move |s: &mut S| state(s).open_palette()),
        )
        .child(
            button("+", "session-new".into(), t)
                .on_press(move |s: &mut S| state(s).dispatch(SessionsAction::NewSession(None))),
        )
}
/// Read-only Agent Profile cards; selecting one requests a new session.
pub fn agent_grid_list<S: 'static>(
    agents: &[AgentProfile],
    t: Tokens,
    state: fn(&mut S) -> &mut SessionsViewState,
) -> El {
    let mut list = col().key("agent-grid-list").gap(8.0).w_full();
    for a in agents {
        let id = a.id.clone();
        list = list.child(
            row()
                .key(format!("agent-{}", a.id))
                .w_full()
                .gap(12.0)
                .padding(12.0)
                .radius(10.0)
                .fill(color(t.surface))
                .center_y()
                .focusable(true)
                .role("button")
                .on_press(move |s: &mut S| {
                    state(s).dispatch(SessionsAction::NewSession(Some(id.clone())))
                })
                .child(crate::hat_icon(&a.hat_glyph, t))
                .child(
                    col()
                        .gap(4.0)
                        .child(label(&a.name, t.text))
                        .child(label(
                            &format!("{} · {}", a.default_harness, a.default_model),
                            t.accent,
                        ))
                        .child(label(&format!("Context: {}", a.context_tier), t.muted)),
                ),
        );
    }
    list
}
/// Render mutually exclusive Pinned, Active, and Archived groups.
pub fn session_list<S: 'static>(
    view: &SessionsViewState,
    t: Tokens,
    state: fn(&mut S) -> &mut SessionsViewState,
    on_open: fn(&mut S, String),
) -> El {
    let mut list = col().key("session-list").w_full().gap(10.0);
    for (heading, group) in [
        ("Pinned", SessionGroup::Pinned),
        ("Active", SessionGroup::Active),
        ("Archived", SessionGroup::Archived),
    ] {
        let items: Vec<_> = view
            .sessions
            .iter()
            .filter(|item| session_group(item) == group)
            .collect();
        if items.is_empty() {
            continue;
        }
        list = list.child(label(heading, t.muted));
        for item in items {
            let id = item.session.id.clone();
            let action_id = id.clone();
            let glyph = view
                .agents
                .iter()
                .find(|a| a.id == item.session.agent_profile_id)
                .map(|a| a.hat_glyph.as_str())
                .unwrap_or("~");
            let mut details = col()
                .gap(4.0)
                .grow(1.0)
                .child(label(&item.session.title, t.text))
                .child(label(&item.last_message, t.muted));
            if item.running {
                details = details.child(label("Running", t.accent));
            }
            if item.approval_pending {
                details = details.child(label("Approval pending", t.accent));
            }
            list = list.child(
                row()
                    .key(format!("session-row-{}", id))
                    .w_full()
                    .center_y()
                    .gap(8.0)
                    .padding(10.0)
                    .radius(10.0)
                    .fill(color(t.surface))
                    .child(
                        row()
                            .key(format!("session-open-{id}"))
                            .grow(1.0)
                            .center_y()
                            .gap(8.0)
                            .focusable(true)
                            .role("button")
                            .on_press(move |s: &mut S| {
                                on_open(s, id.clone())
                            })
                            .child(crate::hat_icon(glyph, t))
                            .child(details),
                    )
                    .child(
                        button("⋯", format!("session-actions-{action_id}"), t)
                            .on_press(move |s: &mut S| state(s).open_actions(action_id.clone())),
                    ),
            );
        }
    }
    list
}
/// Actions are requests; the host applies successful updates to its source of truth.
pub fn session_actions_sheet<S: 'static>(
    view: &SessionsViewState,
    t: Tokens,
    state: fn(&mut S) -> &mut SessionsViewState,
) -> Option<El> {
    let item = view
        .sessions
        .iter()
        .find(|item| Some(&item.session.id) == view.actions_target.as_ref())?;
    let id = &item.session.id;
    let choices = [
        (
            if item.pinned { "Unpin" } else { "Pin" },
            SessionsAction::SetPinned {
                id: id.clone(),
                pinned: !item.pinned,
            },
        ),
        ("Rename", SessionsAction::Rename(id.clone())),
        ("Handoff", SessionsAction::Handoff(id.clone())),
        (
            if item.archived {
                "Unarchive"
            } else {
                "Archive"
            },
            SessionsAction::SetArchived {
                id: id.clone(),
                archived: !item.archived,
            },
        ),
        ("Delete", SessionsAction::Delete(id.clone())),
    ];
    let mut content = col().gap(4.0).child(label(&item.session.title, t.text));
    for (name, action) in choices {
        content = content.child(
            button(name, format!("session-action-{name}"), t)
                .on_press(move |s: &mut S| state(s).dispatch(action.clone())),
        );
    }
    content = content.child(
        button("Cancel", "session-actions-cancel".into(), t)
            .on_press(move |s: &mut S| state(s).actions_target = None),
    );
    Some(crate::bottom_sheet(content, t))
}
/// Search and jump across sessions and Agent Profiles.
pub fn command_palette_sheet<S: 'static>(
    view: &SessionsViewState,
    t: Tokens,
    state: fn(&mut S) -> &mut SessionsViewState,
    on_open: fn(&mut S, String),
) -> Option<El> {
    if !view.command_palette_open {
        return None;
    }
    let mut content = col().key("command-palette").gap(8.0).child(
        text_input(&view.search_query, type_::BODY)
            .key("command-search")
            .label("Search sessions and agents")
            .placeholder("Search sessions and agents", color(t.muted))
            .color(color(t.text))
            .w_full()
            .h(44.0)
            .on_edit(move |s: &mut S| &mut state(s).search_query),
    );
    let sessions = filter_sessions(&view.sessions, &view.search_query.text);
    if !sessions.is_empty() {
        content = content.child(label("Sessions", t.muted));
    }
    for item in sessions {
        let id = item.session.id.clone();
        content = content.child(
            button(&item.session.title, format!("palette-session-{id}"), t).on_press(
                move |s: &mut S| on_open(s, id.clone()),
            ),
        );
    }
    let agents = filter_agents(&view.agents, &view.search_query.text);
    if !agents.is_empty() {
        content = content.child(label("Agents", t.muted));
    }
    for agent in agents {
        let id = agent.id.clone();
        content = content.child(
            button(&agent.name, format!("palette-agent-{id}"), t).on_press(move |s: &mut S| {
                state(s).dispatch(SessionsAction::NewSession(Some(id.clone())))
            }),
        );
    }
    content = content.child(
        button("Close", "palette-close".into(), t)
            .on_press(move |s: &mut S| state(s).close_palette()),
    );
    Some(crate::bottom_sheet(
        content
            .scroll(rune::ScrollSpec::default())
            .shrink()
            .min_h(0.0),
        t,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn item(title: &str, pinned: bool, archived: bool) -> SessionItem {
        SessionItem {
            session: Session {
                id: title.into(),
                agent_profile_id: "a".into(),
                title: title.into(),
                harness: "Claude".into(),
                model: "model".into(),
                thinking_level: "".into(),
                context_tier: "".into(),
                guardian_review: None,
                router_id: None,
                routed_to_agent_id: None,
                created_at: "".into(),
                updated_at: "".into(),
            },
            last_message: "Latest message".into(),
            pinned,
            archived,
            running: false,
            approval_pending: false,
        }
    }
    fn agent() -> AgentProfile {
        AgentProfile {
            id: "a".into(),
            name: "Researcher".into(),
            description: "Find facts".into(),
            hat_color: "".into(),
            hat_glyph: "R".into(),
            default_harness: "Claude".into(),
            default_model: "Sonnet".into(),
            context_tier: "full".into(),
            guardian_review: None,
            instructions: "".into(),
            meta_capabilities: vec![],
            pinned: false,
            updated_at: None,
        }
    }
    #[test]
    fn filters_case_insensitively_across_fields() {
        let items = vec![item("Hello", false, false), item("World", false, false)];
        assert_eq!(filter_sessions(&items, " HELLO ").len(), 1);
        assert_eq!(filter_sessions(&items, "latest").len(), 2);
        assert!(filter_sessions(&items, "absent").is_empty());
        let agents = vec![agent()];
        assert_eq!(filter_agents(&agents, "SONNET").len(), 1);
        assert_eq!(filter_agents(&agents, " ").len(), 1);
    }
    #[test]
    fn groups_are_exclusive_and_archive_takes_priority() {
        assert_eq!(session_group(&item("p", true, false)), SessionGroup::Pinned);
        assert_eq!(
            session_group(&item("a", false, false)),
            SessionGroup::Active
        );
        assert_eq!(
            session_group(&item("x", true, true)),
            SessionGroup::Archived
        );
    }
    #[test]
    fn transitions_close_sheets_and_emit_one_action() {
        let mut state = SessionsViewState::default();
        state.open_palette();
        state.search_query.replace_text("query");
        state.open_actions("id");
        assert!(!state.command_palette_open);
        assert!(state.search_query.text.is_empty());
        assert_eq!(state.actions_target.as_deref(), Some("id"));
        let action = SessionsAction::SetPinned {
            id: "id".into(),
            pinned: true,
        };
        state.dispatch(action.clone());
        assert_eq!(state.actions_target, None);
        assert_eq!(state.take_action(), Some(action));
        assert_eq!(state.take_action(), None);
    }
}
