//! JNI calls into the Kotlin host. The application initializes the Kotlin host with
//! its Activity and passes its JavaVM to this bridge before using it.
use crate::{AndroidSystemBridge, AudioCaptureBridge, BridgeResult, TtsBridge};
use jni::{objects::{JClass, JShortArray, JValue}, sys::{jfloat, jshortArray}, JNIEnv, JavaVM};
use std::sync::Mutex;

static FRAMES: Mutex<Vec<(Vec<i16>, f32)>> = Mutex::new(Vec::new());

/// Drain captured frames; callers should drain regularly to bound memory use.
pub fn take_audio_frames() -> Vec<(Vec<i16>, f32)> {
    std::mem::take(&mut *FRAMES.lock().unwrap_or_else(|e| e.into_inner()))
}

#[no_mangle]
pub extern "system" fn Java_com_erneste_mobile_AudioBridge_nativeOnAudioFrame(
    mut env: JNIEnv, _class: JClass, samples: jshortArray, level: jfloat,
) {
    if samples.is_null() { return; }
    let array = unsafe { JShortArray::from_raw(samples) };
    if let Ok(len) = env.get_array_length(&array) {
        let mut frame = vec![0; len as usize];
        if env.get_short_array_region(&array, 0, &mut frame).is_ok() {
            let mut queue = FRAMES.lock().unwrap_or_else(|e| e.into_inner());
            // Avoid unbounded growth if the consumer is paused.
            if queue.len() >= 128 { queue.remove(0); }
            queue.push((frame, level));
        }
    }
}

pub struct AndroidBridge { vm: JavaVM }
impl AndroidBridge {
    pub fn new(vm: JavaVM) -> Self { Self { vm } }
    fn call(&self, name: &str, signature: &str, args: &[JValue<'_, '_>]) -> BridgeResult<()> {
        let mut env = self.vm.attach_current_thread().map_err(|e| e.to_string())?;
        let result = env.call_static_method("com/erneste/mobile/AudioBridge", name, signature, args);
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
            return Err(format!("Android host {name} threw an exception"));
        }
        result.map_err(|e| e.to_string())?.z().map_err(|e| e.to_string()).and_then(|ok| if ok { Ok(()) } else { Err(format!("Android host {name} failed")) })
    }
}
impl AudioCaptureBridge for AndroidBridge {
    fn start_capture(&mut self, rate: u32) -> BridgeResult<()> {
        let rate = i32::try_from(rate).map_err(|e| e.to_string())?;
        self.call("startCapture", "(I)Z", &[JValue::Int(rate)])
    }
    fn stop_capture(&mut self) -> BridgeResult<()> { self.call("stopCapture", "()Z", &[]) }
    fn play_pcm(&mut self, samples: &[i16], rate: u32) -> BridgeResult<()> {
        let rate = i32::try_from(rate).map_err(|e| e.to_string())?;
        let mut env = self.vm.attach_current_thread().map_err(|e| e.to_string())?;
        let array = env.new_short_array(i32::try_from(samples.len()).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        env.set_short_array_region(&array, 0, samples).map_err(|e| e.to_string())?;
        self.call("playPcm", "([SI)Z", &[JValue::Object(array.as_ref()), JValue::Int(rate)])
    }
}
impl TtsBridge for AndroidBridge {
    fn speak(&mut self, text: &str) -> BridgeResult<()> {
        let env = self.vm.attach_current_thread().map_err(|e| e.to_string())?;
        let text = env.new_string(text).map_err(|e| e.to_string())?;
        self.call("speak", "(Ljava/lang/String;)Z", &[JValue::Object(text.as_ref())])
    }
    fn stop_speaking(&mut self) -> BridgeResult<()> { self.call("stopSpeaking", "()Z", &[]) }
}
impl AndroidSystemBridge for AndroidBridge {
    fn set_secure(&mut self, secure: bool) -> BridgeResult<()> { self.call("setSecure", "(Z)Z", &[JValue::Bool(secure as u8)]) }
    fn open_assistant_settings(&mut self) -> BridgeResult<()> { self.call("openAssistantSettings", "()Z", &[]) }
    fn launch_talk(&mut self) -> BridgeResult<()> { self.call("launchTalk", "()Z", &[]) }
}
