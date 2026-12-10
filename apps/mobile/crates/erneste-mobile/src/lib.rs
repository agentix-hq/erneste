//! Erneste's native mobile shell.
pub mod account_view;
pub mod chat_view;
pub mod sessions_view;
pub mod talk_view;
pub mod transcripts_view;

use rune::tok::type_;
use rune::{
    col, el, row, secret_input, text, text_input, App, AppSpec, Cx, El, SecretInput, TextEdit,
};
use rune_theme_erneste::{color, Appearance, Tokens, THEMES};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tab {
    Talk,
    Transcripts,
    Sessions,
    Account,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SessionView {
    Sessions,
    Agents,
}

pub struct State {
    pub sessions: sessions_view::SessionsViewState,
    pub chat: chat_view::ChatViewState,
    pub transcripts: transcripts_view::TranscriptsViewState,
    pub voice: talk_view::VoiceLoopState,
    pub selected_agent: Option<String>,
    pub server_auth: account_view::ServerAuthState,
    pub voice_settings: account_view::VoiceSettingsState,
    pub android_integrations: account_view::AndroidIntegrationsState,
    pub tab: Tab,
    pub session_view: SessionView,
    pub appearance: Appearance,
    pub theme: usize,
    pub onboarding: bool,
    pub server: TextEdit,
    pub email: TextEdit,
    pub password: SecretInput,
}
impl Default for State {
    fn default() -> Self {
        Self {
            sessions: Default::default(),
            chat: Default::default(),
            transcripts: Default::default(),
            voice: Default::default(),
            selected_agent: None,
            server_auth: Default::default(),
            voice_settings: Default::default(),
            android_integrations: Default::default(),
            tab: Tab::Talk,
            session_view: SessionView::Sessions,
            appearance: Appearance::System,
            theme: 0,
            onboarding: true,
            server: TextEdit::new(""),
            email: TextEdit::new(""),
            password: SecretInput::new(""),
        }
    }
}
fn label(value: &str, c: u32) -> El {
    text(value.to_string())
        .font(type_::BODY.family(rune::tok::Family::Named(rune_theme_erneste::BODY_FONT)))
        .color(color(c))
}
fn title(value: &str, c: u32) -> El {
    text(value.to_string())
        .font(type_::TITLE.family(rune::tok::Family::Named(rune_theme_erneste::TITLE_FONT)))
        .color(color(c))
}
fn button(value: &str, key: &str, selected: bool, t: Tokens) -> El {
    label(value, if selected { t.accent } else { t.muted })
        .key(key.to_string())
        .padding(12.0)
        .focusable(true)
        .role("button")
}
/// A hat silhouette and caller-provided center glyph.
pub fn hat_icon(glyph: &str, t: Tokens) -> El {
    col()
        .key("hat-icon")
        .size(36.0, 36.0)
        .center()
        .child(
            el().size(22.0, 20.0)
                .radius(5.0)
                .fill(color(t.accent))
                .center()
                .child(label(glyph, t.canvas)),
        )
        .child(el().size(34.0, 4.0).radius(2.0).fill(color(t.accent)))
}
/// Surface for modal content; callers control visibility and closing.
pub fn bottom_sheet(content: El, t: Tokens) -> El {
    col()
        .key("bottom-sheet")
        .w_full()
        .padding(20.0)
        .radius(16.0)
        .fill(color(t.surface))
        .child(content)
}
fn onboarding(s: &State, t: Tokens) -> El {
    let field = |edit: &TextEdit, key: &str, placeholder: &str| {
        text_input(edit, type_::BODY)
            .key(key.to_string())
            .label(placeholder.to_string())
            .placeholder(placeholder.to_string(), color(t.muted))
            .color(color(t.text))
            .w_full()
            .h(44.0)
            .padding(10.0)
            .radius(7.0)
            .fill(color(t.canvas))
    };
    col()
        .key("onboarding")
        .w_full()
        .h_full()
        .padding(24.0)
        .gap(16.0)
        .fill(color(t.canvas))
        .child(
            row()
                .gap(12.0)
                .center_y()
                .child(hat_icon("~", t))
                .child(label("Erneste", t.text)),
        )
        .child(title("Sign in to Erneste", t.text))
        .child(label(
            "Sign in with your owner account to continue.",
            t.muted,
        ))
        .child(label("Server URL", t.text))
        .child(
            field(&s.server, "server", "https://erneste.example.com")
                .on_edit(|s: &mut State| &mut s.server),
        )
        .child(label("Email", t.text))
        .child(field(&s.email, "email", "you@home.lab").on_edit(|s: &mut State| &mut s.email))
        .child(label("Password", t.text))
        .child(
            secret_input(&s.password, type_::BODY)
                .key("password")
                .label("Password")
                .placeholder("Password", color(t.muted))
                .color(color(t.text))
                .w_full()
                .h(44.0)
                .padding(10.0)
                .radius(7.0)
                .fill(color(t.canvas))
                .on_secret_edit(|s: &mut State| &mut s.password),
        )
        .child(button("Sign in", "sign-in", true, t).on_press(|s: &mut State| {
            s.server_auth.server_url = s.server.text.clone();
            s.onboarding = false;
        }))
}
/// A reusable, themed pill selector with Rune Kit's accessible segment behavior.
pub fn segmented_control(
    labels: &[&str],
    selected: usize,
    t: Tokens,
    on_pick: impl Fn(&mut State, usize, &mut rune::Tx) + Clone + 'static,
) -> El {
    rune_kit::SegmentedControl::new(labels, Some(selected))
        .fit()
        .on_pick(on_pick)
        .build(&rune_theme_erneste::kit(t))
}

fn account(s: &State, t: Tokens) -> El {
    let mut themes = col()
        .key("appearance-card")
        .gap(4.0)
        .padding(16.0)
        .radius(12.0)
        .fill(color(t.surface))
        .child(label("Appearance", t.text));
    let mut modes = row().gap(4.0);
    for (name, mode) in [
        ("System", Appearance::System),
        ("Light", Appearance::Light),
        ("Dark", Appearance::Dark),
    ] {
        modes = modes.child(
            button(name, name, s.appearance == mode, t)
                .on_press(move |s: &mut State| s.appearance = mode),
        );
    }
    themes = themes.child(modes);
    for (index, theme) in THEMES.iter().enumerate() {
        themes = themes.child(
            button(theme.name, theme.id, s.theme == index, t)
                .on_press(move |s: &mut State| s.theme = index),
        );
    }
    themes
}
fn open_session(s: &mut State, id: String) {
    s.chat = Default::default();
    if let Some(item) = s.sessions.sessions.iter().find(|item| item.session.id == id) {
        s.chat.picker = chat_view::ComposerPickerState::from_session(&item.session);
        s.chat.session = Some(item.session.clone());
    }
    s.sessions.dispatch(sessions_view::SessionsAction::OpenSession(id));
    s.tab = Tab::Sessions;
}
pub fn view(s: &State, cx: &mut Cx<State>) -> El {
    let t = THEMES[s.theme].resolve(s.appearance, cx.system_dark());
    if s.onboarding {
        return onboarding(s, t);
    }
    let mut content = col()
        .key("tab-content")
        .grow(1.0)
        .w_full()
        .padding(20.0)
        .gap(16.0);
    content = match s.tab {
        Tab::Talk => content
            .child(title("Talk", t.text))
            .child(talk_view::agent_rail_picker(&s.sessions.agents, s.selected_agent.as_deref(), t, |s, id| s.selected_agent = id))
            .child(talk_view::voice_waveform(0.0, t))
            .child(talk_view::voice_loop_button(s.voice, t, |s| s.voice.toggle()))
            .child(talk_view::live_caption_card(s.voice, "", None, t, |s| { s.voice.toggle_mute(); }, |s| { s.voice.barge_in(); })),
        Tab::Transcripts => {
            let mut c = content.child(title("Transcripts", t.text)).child(transcripts_view::transcript_list(
                &s.transcripts, t, |s, id| s.transcripts.selected_id = Some(id),
                |s| s.transcripts.archived_expanded = !s.transcripts.archived_expanded));
            if let Some(entry) = s.transcripts.selected() {
                c = c.child(transcripts_view::prompt_transcript_sheet(entry, t, |_s, _id| {}, |s, id| {
                    s.transcripts.selected_id = None;
                    open_session(s, id);
                }, |s| s.transcripts.selected_id = None));
            }
            c
        }
        Tab::Sessions => {
            if matches!(&s.sessions.pending_action, Some(sessions_view::SessionsAction::OpenSession(_))) {
                let c = content.child(button("Back", "chat-back", false, t).on_press(|s: &mut State| {
                    s.sessions.pending_action = None;
                    s.chat = Default::default();
                }));
                c.child(chat_view::session_chat_screen(&s.chat, t, |s: &mut State| &mut s.chat))
            } else {
                let mut c = content.child(sessions_view::sessions_header(&s.sessions, t, |s: &mut State| &mut s.sessions));
                c = c.child(match s.sessions.sub_tab {
                    sessions_view::SessionsSubTab::Sessions => sessions_view::session_list(&s.sessions, t, |s: &mut State| &mut s.sessions, open_session),
                    sessions_view::SessionsSubTab::Agents => sessions_view::agent_grid_list(&s.sessions.agents, t, |s: &mut State| &mut s.sessions),
                });
                if let Some(sheet) = sessions_view::session_actions_sheet(&s.sessions, t, |s: &mut State| &mut s.sessions) { c = c.child(sheet); }
                if let Some(sheet) = sessions_view::command_palette_sheet(&s.sessions, t, |s: &mut State| &mut s.sessions, open_session) { c = c.child(sheet); }
                c
            }
        }
        Tab::Account => content.child(title("Account", t.text)).child(
            col().gap(12.0)
                .child(account_view::server_auth_card(&s.server_auth, t, |s| s.onboarding = true, |s| s.onboarding = true))
                .child(account_view::voice_settings_card(&s.voice_settings, t, |s, v| s.voice_settings.stt = v, |s, v| s.voice_settings.tts = v, |s, v| s.voice_settings.auto_read_aloud = v))
                .child(account_view::android_integrations_card(&s.android_integrations, t, |_s| {}, |_s, _v| {}))
                .child(account(s, t))
                .scroll(rune::ScrollSpec::default()).shrink().min_h(0.0)),
    };
    let mut nav = row()
        .key("bottom-navigation")
        .w_full()
        .justify_between()
        .fill(color(t.sidebar));
    for (name, tab) in [
        ("Talk", Tab::Talk),
        ("Transcripts", Tab::Transcripts),
        ("Sessions", Tab::Sessions),
        ("Account", Tab::Account),
    ] {
        nav = nav
            .child(button(name, name, s.tab == tab, t).on_press(move |s: &mut State| s.tab = tab));
    }
    col()
        .w_full()
        .h_full()
        .fill(color(t.canvas))
        .child(content)
        .child(nav)
}
pub fn start() {
    App::new(AppSpec::new(
        "Erneste",
        (360.0, 800.0),
        State::default,
        view,
    ))
    .run();
}
rune::android_main!(start);

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};
    #[test]
    fn headless_tabs_and_onboarding() {
        let mut rt = Runtime::new(State::default(), view, (360.0, 800.0), Env::new(true, 1.0));
        rt.frame(0.0);
        assert!(rt.find("onboarding").is_some());
        rt.state.onboarding = false;
        rt.invalidate();
        rt.frame(0.1);
        for (key, tab) in [
            ("Talk", Tab::Talk),
            ("Transcripts", Tab::Transcripts),
            ("Sessions", Tab::Sessions),
            ("Account", Tab::Account),
        ] {
            let (x, y) = rt.find(key).expect("navigation button");
            rt.pointer_down(x, y);
            rt.pointer_up(x, y);
            rt.frame(0.2);
            assert_eq!(rt.state.tab, tab);
            assert!(rt.find("tab-content").is_some());
        }
    }
}
