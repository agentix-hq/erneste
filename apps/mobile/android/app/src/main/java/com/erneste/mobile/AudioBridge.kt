package com.erneste.mobile

import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.provider.Settings
import android.speech.tts.TextToSpeech
import java.lang.ref.WeakReference
import kotlin.concurrent.thread
import kotlin.math.sqrt

/** Call initialize from the host Activity, load the Rust cdylib, and request RECORD_AUDIO before capture. */
object AudioBridge {
    private var activity = WeakReference<Activity>(null)
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    @Volatile private var capturing = false
    private var recorder: AudioRecord? = null
    private var captureThread: Thread? = null
    private var player: AudioTrack? = null

    @JvmStatic external fun nativeOnAudioFrame(samples: ShortArray, rms: Float)

    @JvmStatic @Synchronized fun initialize(host: Activity) {
        activity = WeakReference(host)
        if (tts == null) {
            tts = TextToSpeech(host.applicationContext) { status -> ttsReady = status == TextToSpeech.SUCCESS }
        }
    }

    /** Call on final host teardown; stop capture before unloading the native library. */
    @JvmStatic @Synchronized fun release() {
        stopCapture()
        player?.release(); player = null
        tts?.shutdown(); tts = null; ttsReady = false
        activity.clear()
    }

    @JvmStatic @Synchronized fun startCapture(sampleRate: Int): Boolean {
        if (capturing) return true
        if (recorder != null) stopCapture()
        if (sampleRate <= 0) return false
        val min = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        val record = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, sampleRate, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(min, sampleRate / 5 * 2))
        } catch (_: Exception) { return false }
        if (record.state != AudioRecord.STATE_INITIALIZED) { record.release(); return false }
        try { record.startRecording() } catch (_: Exception) { record.release(); return false }
        recorder = record
        capturing = true
        captureThread = thread(name = "erneste-audio-capture") {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO)
            val buffer = ShortArray(maxOf(1, sampleRate / 50))
            while (capturing) {
                val count = record.read(buffer, 0, buffer.size)
                if (count <= 0) break
                val frame = buffer.copyOf(count)
                val rms = sqrt(frame.sumOf { val v = it.toDouble() / 32768.0; v * v } / count).toFloat()
                nativeOnAudioFrame(frame, rms)
            }
            capturing = false
        }
        return true
    }

    @JvmStatic @Synchronized fun stopCapture(): Boolean {
        capturing = false
        val record = recorder
        try { record?.stop() } catch (_: IllegalStateException) { }
        captureThread?.join()
        captureThread = null
        record?.release(); recorder = null
        return true
    }

    @JvmStatic @Synchronized fun playPcm(samples: ShortArray, sampleRate: Int): Boolean {
        if (sampleRate <= 0 || samples.isEmpty()) return false
        val min = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) return false
        return try {
            player?.release()
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(AudioFormat.Builder().setSampleRate(sampleRate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setTransferMode(AudioTrack.MODE_STREAM).setBufferSizeInBytes(maxOf(min, samples.size * 2)).build()
            player = track
            track.play()
            track.write(samples, 0, samples.size) == samples.size
        } catch (_: Exception) { player?.release(); player = null; false }
    }

    @JvmStatic fun speak(text: String): Boolean = ttsReady && tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "erneste") == TextToSpeech.SUCCESS
    @JvmStatic fun stopSpeaking(): Boolean = tts?.stop() == TextToSpeech.SUCCESS
    @JvmStatic fun setSecure(secure: Boolean): Boolean {
        val host = activity.get() ?: return false
        PrivacyGuard.setSecure(host, secure); return true
    }
    @JvmStatic fun openAssistantSettings(): Boolean {
        val host = activity.get() ?: return false
        return try {
            host.startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)); true
        } catch (_: Exception) { false }
    }
    @JvmStatic fun launchTalk(): Boolean {
        val host = activity.get() ?: return false
        val intent = TalkEntry.intent(host) ?: return false
        return try { host.startActivity(intent); true } catch (_: Exception) { false }
    }
}
