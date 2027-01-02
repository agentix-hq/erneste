//! Transcript list, selection and prompt detail widgets.
use crate::{bottom_sheet, hat_icon, State};
use rune::{col, row, text, El};
use rune_theme_erneste::{color, Tokens};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TranscriptEntry {
    pub id: String,
    pub timestamp: String,
    pub prompt: String,
    pub agent_id: Option<String>,
    pub agent_name: Option<String>,
    pub agent_glyph: Option<String>,
    pub router_name: Option<String>,
    pub session_id: Option<String>,
    pub archived: bool,
}
#[derive(Clone, Debug, Default)]
pub struct TranscriptsViewState {
    pub entries: Vec<TranscriptEntry>,
    pub archived_expanded: bool,
    pub selected_id: Option<String>,
}
impl TranscriptsViewState {
    pub fn active(&self) -> impl Iterator<Item = &TranscriptEntry> {
        self.entries.iter().filter(|e| !e.archived)
    }
    pub fn archived(&self) -> impl Iterator<Item = &TranscriptEntry> {
        self.entries.iter().filter(|e| e.archived)
    }
    pub fn selected(&self) -> Option<&TranscriptEntry> {
        self.entries
            .iter()
            .find(|e| Some(e.id.as_str()) == self.selected_id.as_deref())
    }
    pub fn set_archived(&mut self, id: &str, archived: bool) -> bool {
        if let Some(entry) = self.entries.iter_mut().find(|e| e.id == id) {
            entry.archived = archived;
            true
        } else {
            false
        }
    }
}
fn label(value: &str, c: u32) -> El {
    text(value.to_string()).color(color(c))
}
fn action(value: &str, key: &str, t: Tokens) -> El {
    label(value, t.accent)
        .key(key.to_string())
        .padding(10.0)
        .focusable(true)
        .role("button")
}
pub fn transcript_row(
    entry: &TranscriptEntry,
    t: Tokens,
    on_select: impl Fn(&mut State, String) + 'static,
) -> El {
    let id = entry.id.clone();
    let snippet: String = entry.prompt.chars().take(100).collect();
    row()
        .key(format!("transcript-{}", entry.id))
        .w_full()
        .gap(10.0)
        .padding(12.0)
        .center_y()
        .focusable(true)
        .role("button")
        .fill(color(t.surface))
        .child(hat_icon(entry.agent_glyph.as_deref().unwrap_or("~"), t))
        .child(
            col()
                .gap(4.0)
                .child(label(&entry.timestamp, t.muted))
                .child(label(&snippet, t.text)),
        )
        .on_press(move |s: &mut State| on_select(s, id.clone()))
}
pub fn transcript_list(
    view: &TranscriptsViewState,
    t: Tokens,
    on_select: impl Fn(&mut State, String) + Clone + 'static,
    on_toggle_archived: impl Fn(&mut State) + 'static,
) -> El {
    let mut list = col()
        .key("transcript-list")
        .w_full()
        .gap(8.0)
        .child(label("Active", t.text));
    for entry in view.active() {
        list = list.child(transcript_row(entry, t, on_select.clone()));
    }
    list = list.child(
        action(
            if view.archived_expanded {
                "Archived ▾"
            } else {
                "Archived ▸"
            },
            "transcripts-archived",
            t,
        )
        .on_press(on_toggle_archived),
    );
    if view.archived_expanded {
        for entry in view.archived() {
            list = list.child(transcript_row(entry, t, on_select.clone()));
        }
    }
    list.scroll(rune::ScrollSpec::default())
}
pub fn prompt_transcript_sheet(
    entry: &TranscriptEntry,
    t: Tokens,
    on_replay: impl Fn(&mut State, String) + 'static,
    on_open_session: impl Fn(&mut State, String) + 'static,
    on_close: impl Fn(&mut State) + 'static,
) -> El {
    let id = entry.id.clone();
    let mut content = col()
        .key("prompt-transcript-sheet")
        .gap(10.0)
        .child(action("Close", "transcript-close", t).on_press(on_close))
        .child(label("Prompt transcript", t.text))
        .child(label(&entry.timestamp, t.muted))
        .child(label(&entry.prompt, t.text))
        .child(label(
            &format!(
                "Agent: {}",
                entry.agent_name.as_deref().unwrap_or("Not routed")
            ),
            t.muted,
        ))
        .child(label(
            &format!(
                "Router: {}",
                entry.router_name.as_deref().unwrap_or("Direct")
            ),
            t.muted,
        ))
        .child(
            action("Replay", "transcript-replay", t)
                .on_press(move |s: &mut State| on_replay(s, id.clone())),
        );
    if let Some(session_id) = entry.session_id.clone() {
        content = content.child(
            action("Open in Session", "transcript-open-session", t)
                .on_press(move |s: &mut State| on_open_session(s, session_id.clone())),
        );
    }
    bottom_sheet(content, t)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn entry(id: &str) -> TranscriptEntry {
        TranscriptEntry {
            id: id.into(),
            timestamp: "now".into(),
            prompt: "hello".into(),
            agent_id: None,
            agent_name: None,
            agent_glyph: None,
            router_name: None,
            session_id: None,
            archived: false,
        }
    }
    #[test]
    fn archive_filter_and_selection() {
        let mut s = TranscriptsViewState {
            entries: vec![entry("a"), entry("b")],
            selected_id: Some("b".into()),
            ..Default::default()
        };
        assert!(s.set_archived("b", true));
        assert!(!s.set_archived("missing", true));
        assert_eq!(s.active().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["a"]);
        assert_eq!(s.archived().count(), 1);
        assert_eq!(s.selected().unwrap().id, "b");
        assert!(s.set_archived("b", false));
        assert_eq!(s.active().count(), 2);
    }
}
