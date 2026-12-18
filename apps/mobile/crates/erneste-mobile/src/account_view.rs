//! Account, voice preferences and Android integration widgets.
use crate::State;
use erneste_android_jni::{AndroidSystemBridge, BridgeResult};
use rune::{col, row, text, El};
use rune_theme_erneste::{color, Tokens};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ConnectionStatus {
    #[default]
    Disconnected,
    Connecting,
    Connected,
    Error,
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ServerAuthState {
    pub server_url: String,
    pub status: ConnectionStatus,
    pub owner_email: Option<String>,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum VoiceProvider {
    #[default]
    Server,
    OnDevice,
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct VoiceSettingsState {
    pub stt: VoiceProvider,
    pub tts: VoiceProvider,
    pub auto_read_aloud: bool,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TileStatus {
    #[default]
    Unknown,
    Available,
    Added,
    Unavailable,
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AndroidIntegrationsState {
    pub tile: TileStatus,
    pub secure: bool,
}
impl AndroidIntegrationsState {
    /// Update the UI state only after the platform confirms the change.
    pub fn set_secure(
        &mut self,
        bridge: &mut impl AndroidSystemBridge,
        secure: bool,
    ) -> BridgeResult<()> {
        bridge.set_secure(secure)?;
        self.secure = secure;
        Ok(())
    }
    pub fn open_assistant_settings(
        &self,
        bridge: &mut impl AndroidSystemBridge,
    ) -> BridgeResult<()> {
        bridge.open_assistant_settings()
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
fn card(key: &str, title: &str, t: Tokens) -> El {
    col()
        .key(key.to_string())
        .w_full()
        .gap(8.0)
        .padding(16.0)
        .radius(12.0)
        .fill(color(t.surface))
        .child(label(title, t.text))
}
/// The host supplies URL editing and authentication actions; no credentials are retained here.
pub fn server_auth_card(
    state: &ServerAuthState,
    t: Tokens,
    on_edit_server: impl Fn(&mut State) + 'static,
    on_auth: impl Fn(&mut State) + 'static,
) -> El {
    let status = match state.status {
        ConnectionStatus::Disconnected => "Disconnected",
        ConnectionStatus::Connecting => "Connecting",
        ConnectionStatus::Connected => "Connected",
        ConnectionStatus::Error => "Connection error",
    };
    card("server-auth-card", "Erneste Server", t)
        .child(label(
            if state.server_url.is_empty() {
                "No server URL"
            } else {
                &state.server_url
            },
            t.text,
        ))
        .child(action("Edit server URL", "server-url-edit", t).on_press(on_edit_server))
        .child(label(status, t.muted))
        .child(label(
            state.owner_email.as_deref().unwrap_or("Owner signed out"),
            t.muted,
        ))
        .child(
            action(
                if state.owner_email.is_some() {
                    "Sign out"
                } else {
                    "Owner sign in"
                },
                "owner-auth",
                t,
            )
            .on_press(on_auth),
        )
}
/// Callbacks receive the requested value, so persistence and capability checks remain with the host.
pub fn voice_settings_card(
    state: &VoiceSettingsState,
    t: Tokens,
    on_stt: impl Fn(&mut State, VoiceProvider) + Clone + 'static,
    on_tts: impl Fn(&mut State, VoiceProvider) + Clone + 'static,
    on_read_aloud: impl Fn(&mut State, bool) + 'static,
) -> El {
    let mut card = card("voice-settings-card", "Voice settings", t);
    {
        let mut choices = row().gap(8.0).child(label("Speech to text", t.text));
        for (caption, provider) in [
            ("Server", VoiceProvider::Server),
            ("On device", VoiceProvider::OnDevice),
        ] {
            let cb = on_stt.clone();
            choices = choices.child(
                action(caption, &format!("stt-{caption}"), t)
                    .fill(color(if state.stt == provider {
                        t.canvas
                    } else {
                        t.surface
                    }))
                    .on_press(move |s: &mut State| cb(s, provider)),
            );
        }
        card = card.child(choices);
    }
    let mut choices = row().gap(8.0).child(label("Text to speech", t.text));
    for (caption, provider) in [
        ("Server", VoiceProvider::Server),
        ("On device", VoiceProvider::OnDevice),
    ] {
        let cb = on_tts.clone();
        choices = choices.child(
            action(caption, &format!("tts-{caption}"), t)
                .fill(color(if state.tts == provider {
                    t.canvas
                } else {
                    t.surface
                }))
                .on_press(move |s: &mut State| cb(s, provider)),
        );
    }
    let read_aloud = !state.auto_read_aloud;
    card.child(choices).child(
        action(
            if state.auto_read_aloud {
                "Auto read-aloud: on"
            } else {
                "Auto read-aloud: off"
            },
            "auto-read-aloud",
            t,
        )
        .on_press(move |s: &mut State| on_read_aloud(s, read_aloud)),
    )
}
/// Callbacks should invoke `AndroidIntegrationsState` bridge methods and surface failures.
pub fn android_integrations_card(
    state: &AndroidIntegrationsState,
    t: Tokens,
    on_assistant: impl Fn(&mut State) + 'static,
    on_secure: impl Fn(&mut State, bool) + 'static,
) -> El {
    let tile = match state.tile {
        TileStatus::Unknown => "Unknown",
        TileStatus::Available => "Available",
        TileStatus::Added => "Added",
        TileStatus::Unavailable => "Unavailable",
    };
    let secure = !state.secure;
    card("android-integrations-card", "Android integrations", t)
        .child(label(&format!("Quick Settings Tile: {tile}"), t.muted))
        .child(
            action(
                "Default Digital Assistant settings",
                "assistant-settings",
                t,
            )
            .on_press(on_assistant),
        )
        .child(
            action(
                if state.secure {
                    "Screen protection: on"
                } else {
                    "Screen protection: off"
                },
                "flag-secure",
                t,
            )
            .on_press(move |s: &mut State| on_secure(s, secure)),
        )
}
#[cfg(test)]
mod tests {
    use super::*;
    use erneste_android_jni::HostBridge;
    #[test]
    fn settings_and_android_bridge() {
        let mut voice = VoiceSettingsState::default();
        assert_eq!(voice.stt, VoiceProvider::Server);
        voice.tts = VoiceProvider::OnDevice;
        voice.auto_read_aloud = true;
        assert!(voice.auto_read_aloud);
        let mut integration = AndroidIntegrationsState::default();
        let mut bridge = HostBridge::default();
        integration.set_secure(&mut bridge, true).unwrap();
        assert!(integration.secure && bridge.secure);
        integration.open_assistant_settings(&mut bridge).unwrap();
        assert!(bridge.assistant_settings_opened);
        let auth = ServerAuthState::default();
        assert_eq!(auth.status, ConnectionStatus::Disconnected);
        assert!(auth.owner_email.is_none());
    }
}
