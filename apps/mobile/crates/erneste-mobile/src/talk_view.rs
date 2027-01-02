//! Voice-loop state and composable Talk widgets.
use crate::{hat_icon, State};
use erneste_api::AgentProfile;
use rune::{col, el, row, text, El};
use rune_theme_erneste::{color, Tokens};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum VoiceLoopState {
    #[default]
    Idle,
    Listening,
    Transcribing,
    Routing,
    Responding,
    Speaking,
    Muted,
}
impl VoiceLoopState {
    /// Advance only through valid stages. Stopping is always allowed.
    pub fn transition(&mut self, next: Self) -> bool {
        let allowed = next == Self::Idle
            || matches!(
                (*self, next),
                (Self::Idle, Self::Listening)
                    | (Self::Listening, Self::Transcribing)
                    | (Self::Transcribing, Self::Routing)
                    | (Self::Routing, Self::Responding)
                    | (Self::Responding, Self::Speaking)
                    | (Self::Responding, Self::Listening)
                    | (Self::Speaking, Self::Listening)
                    | (Self::Listening, Self::Muted)
                    | (Self::Transcribing, Self::Muted)
                    | (Self::Routing, Self::Muted)
                    | (Self::Responding, Self::Muted)
                    | (Self::Speaking, Self::Muted)
                    | (Self::Muted, Self::Listening)
            );
        if allowed {
            *self = next;
        }
        allowed
    }
    /// Interrupt playback or a response and resume listening.
    pub fn barge_in(&mut self) -> bool {
        if matches!(self, Self::Speaking | Self::Responding) {
            *self = Self::Listening;
            true
        } else {
            false
        }
    }
    pub fn toggle(&mut self) {
        *self = if *self == Self::Idle {
            Self::Listening
        } else {
            Self::Idle
        };
    }
    pub fn toggle_mute(&mut self) -> bool {
        match *self {
            Self::Idle => false,
            Self::Muted => self.transition(Self::Listening),
            _ => self.transition(Self::Muted),
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::Idle => "Start listening",
            Self::Listening => "Listening",
            Self::Transcribing => "Transcribing",
            Self::Routing => "Routing",
            Self::Responding => "Responding",
            Self::Speaking => "Speaking",
            Self::Muted => "Muted",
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
/// Four bars scaled by normalized microphone RMS; non-finite input is treated as silence.
pub fn voice_waveform(rms: f32, t: Tokens) -> El {
    let level = if rms.is_finite() {
        rms.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let mut bars = row().key("voice-waveform").gap(5.0).center_y();
    for scale in [0.55, 1.0, 0.8, 0.45] {
        bars = bars.child(
            el().size(6.0, 6.0 + 34.0 * level * scale)
                .radius(3.0)
                .fill(color(t.accent)),
        );
    }
    bars
}
/// `None` selects the Erneste Router; `Some(id)` selects an Agent Profile.
pub fn agent_rail_picker(
    agents: &[AgentProfile],
    selected: Option<&str>,
    t: Tokens,
    on_pick: impl Fn(&mut State, Option<String>) + Clone + 'static,
) -> El {
    let cb = on_pick.clone();
    let mut rail = row().key("agent-rail-picker").gap(8.0).child(
        action("Auto", "agent-auto", t)
            .fill(color(if selected.is_none() {
                t.surface
            } else {
                t.canvas
            }))
            .on_press(move |s: &mut State| cb(s, None)),
    );
    for agent in agents {
        let id = agent.id.clone();
        let cb = on_pick.clone();
        rail = rail.child(
            col()
                .key(format!("agent-{}", agent.id))
                .padding(8.0)
                .center()
                .fill(color(if selected == Some(agent.id.as_str()) {
                    t.surface
                } else {
                    t.canvas
                }))
                .focusable(true)
                .role("button")
                .child(hat_icon(&agent.hat_glyph, t))
                .child(label(&agent.name, t.text))
                .on_press(move |s: &mut State| cb(s, Some(id.clone()))),
        );
    }
    rail.scroll(rune::ScrollSpec::default())
}
pub fn voice_loop_button(
    state: VoiceLoopState,
    t: Tokens,
    on_toggle: impl Fn(&mut State) + 'static,
) -> El {
    action(
        if state == VoiceLoopState::Idle {
            "Start voice loop"
        } else {
            "Stop voice loop"
        },
        "voice-loop-button",
        t,
    )
    .on_press(on_toggle)
}
pub fn live_caption_card(
    state: VoiceLoopState,
    partial: &str,
    routed_agent: Option<(&str, &str)>,
    t: Tokens,
    on_mute: impl Fn(&mut State) + 'static,
    on_barge_in: impl Fn(&mut State) + 'static,
) -> El {
    let mut card = col()
        .key("live-caption-card")
        .w_full()
        .gap(8.0)
        .padding(16.0)
        .radius(12.0)
        .fill(color(t.surface))
        .child(label(state.label(), t.muted))
        .child(label(partial, t.text));
    if let Some((name, glyph)) = routed_agent {
        card = card.child(
            row()
                .gap(8.0)
                .center_y()
                .child(hat_icon(glyph, t))
                .child(label(name, t.accent)),
        );
    }
    card.child(
        row()
            .gap(8.0)
            .child(
                action(
                    if state == VoiceLoopState::Muted {
                        "Unmute"
                    } else {
                        "Mute"
                    },
                    "voice-mute",
                    t,
                )
                .on_press(on_mute),
            )
            .child(action("Interrupt", "voice-barge-in", t).on_press(on_barge_in)),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transitions_and_barge_in() {
        let mut s = VoiceLoopState::Idle;
        assert!(!s.transition(VoiceLoopState::Speaking));
        for next in [
            VoiceLoopState::Listening,
            VoiceLoopState::Transcribing,
            VoiceLoopState::Routing,
            VoiceLoopState::Responding,
            VoiceLoopState::Speaking,
        ] {
            assert!(s.transition(next));
        }
        assert!(s.barge_in());
        assert_eq!(s, VoiceLoopState::Listening);
        assert!(s.toggle_mute());
        assert_eq!(s, VoiceLoopState::Muted);
        assert!(s.toggle_mute());
        s.toggle();
        assert_eq!(s, VoiceLoopState::Idle);
        assert!(!s.toggle_mute());
        assert!(!s.barge_in());
    }
}
