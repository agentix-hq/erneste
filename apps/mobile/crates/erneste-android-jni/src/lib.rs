//! Android host contracts and a headless implementation usable on any platform.

pub type BridgeResult<T> = Result<T, String>;

pub trait AudioCaptureBridge {
    fn start_capture(&mut self, sample_rate: u32) -> BridgeResult<()>;
    fn stop_capture(&mut self) -> BridgeResult<()>;
    fn play_pcm(&mut self, samples: &[i16], sample_rate: u32) -> BridgeResult<()>;
}
pub trait TtsBridge {
    fn speak(&mut self, text: &str) -> BridgeResult<()>;
    fn stop_speaking(&mut self) -> BridgeResult<()>;
}
pub trait AndroidSystemBridge {
    fn set_secure(&mut self, secure: bool) -> BridgeResult<()>;
    fn open_assistant_settings(&mut self) -> BridgeResult<()>;
    fn launch_talk(&mut self) -> BridgeResult<()>;
}

/// Test double that records requests without requiring Android hardware.
#[derive(Default, Debug)]
pub struct HostBridge {
    pub capturing: bool,
    pub secure: bool,
    pub assistant_settings_opened: bool,
    pub talk_requested: bool,
    pub spoken: Vec<String>,
    pub playback: Vec<i16>,
}
impl AudioCaptureBridge for HostBridge {
    fn start_capture(&mut self, sample_rate: u32) -> BridgeResult<()> {
        if sample_rate == 0 { return Err("sample rate must be nonzero".into()); }
        self.capturing = true; Ok(())
    }
    fn stop_capture(&mut self) -> BridgeResult<()> { self.capturing = false; Ok(()) }
    fn play_pcm(&mut self, samples: &[i16], sample_rate: u32) -> BridgeResult<()> {
        if sample_rate == 0 { return Err("sample rate must be nonzero".into()); }
        self.playback.extend_from_slice(samples); Ok(())
    }
}
impl TtsBridge for HostBridge {
    fn speak(&mut self, text: &str) -> BridgeResult<()> { self.spoken.push(text.into()); Ok(()) }
    fn stop_speaking(&mut self) -> BridgeResult<()> { Ok(()) }
}
impl AndroidSystemBridge for HostBridge {
    fn set_secure(&mut self, secure: bool) -> BridgeResult<()> { self.secure = secure; Ok(()) }
    fn open_assistant_settings(&mut self) -> BridgeResult<()> { self.assistant_settings_opened = true; Ok(()) }
    fn launch_talk(&mut self) -> BridgeResult<()> { self.talk_requested = true; Ok(()) }
}

/// Normalized RMS of signed 16-bit PCM, in the range 0..=1.
pub fn rms_level(samples: &[i16]) -> f32 {
    if samples.is_empty() { return 0.0; }
    let sum: f64 = samples.iter().map(|&s| { let n = f64::from(s) / 32768.0; n * n }).sum();
    (sum / samples.len() as f64).sqrt() as f32
}

/// Threshold detector with a configurable number of quiet frames before speech ends.
#[derive(Debug)]
pub struct Vad { threshold: f32, hangover_frames: usize, quiet_frames: usize, speaking: bool }
impl Vad {
    pub fn new(threshold: f32, hangover_frames: usize) -> Self {
        Self { threshold: threshold.clamp(0.0, 1.0), hangover_frames, quiet_frames: 0, speaking: false }
    }
    pub fn update(&mut self, samples: &[i16]) -> bool {
        if rms_level(samples) >= self.threshold && !samples.is_empty() {
            self.speaking = true; self.quiet_frames = 0;
        } else if self.speaking {
            self.quiet_frames = self.quiet_frames.saturating_add(1);
            if self.quiet_frames >= self.hangover_frames.max(1) { self.speaking = false; }
        }
        self.speaking
    }
}

#[cfg(target_os = "android")]
pub mod android;

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn rms_handles_silence_and_extremes() {
        assert_eq!(rms_level(&[]), 0.0);
        assert_eq!(rms_level(&[0, 0]), 0.0);
        assert_eq!(rms_level(&[i16::MIN]), 1.0);
        assert!((rms_level(&[0, i16::MIN]) - 0.5_f32.sqrt()).abs() < 0.00001);
    }
    #[test] fn vad_holds_and_resets_after_quiet_frames() {
        let mut v = Vad::new(0.2, 2);
        assert!(!v.update(&[0])); assert!(v.update(&[16000]));
        assert!(v.update(&[0])); assert!(v.update(&[16000]));
        assert!(v.update(&[0])); assert!(!v.update(&[0]));
    }
    #[test] fn host_records_actions() {
        let mut h = HostBridge::default();
        h.start_capture(16000).unwrap(); h.set_secure(true).unwrap(); h.launch_talk().unwrap();
        h.speak("hello").unwrap(); h.play_pcm(&[1, 2], 16000).unwrap();
        assert!(h.capturing && h.secure && h.talk_requested);
        assert_eq!(h.spoken, ["hello"]); assert_eq!(h.playback, [1, 2]);
        h.stop_capture().unwrap(); assert!(!h.capturing);
    }
}
