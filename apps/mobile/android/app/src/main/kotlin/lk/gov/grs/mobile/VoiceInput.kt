package lk.gov.grs.mobile

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

/**
 * Voice input. Two paths, neither of which sends audio off the phone:
 * - "record" returns raw 16 kHz PCM to Dart for the bundled offline engine (all Android versions).
 * - "listen" uses Android's ON-DEVICE recognizer (API 31+).
 *
 * Privacy rule: never use SpeechRecognizer.createSpeechRecognizer() here. That service may send
 * audio to a server. Audio stays in memory and is never written to disk.
 */
class VoiceInput(private val activity: Activity, messenger: BinaryMessenger) {
    private val channel = MethodChannel(messenger, "grs/voice")
    private var recognizer: SpeechRecognizer? = null
    private var pending: MethodChannel.Result? = null
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var recording = false
    @Volatile private var discard = false

    init {
        channel.setMethodCallHandler { call, result ->
            val language = call.argument<String>("language") ?: "en-US"
            when (call.method) {
                "available" -> result.success(available())
                "listen" -> listen(language, result)
                "record" -> record(result)
                "stop" -> {
                    recording = false
                    recognizer?.stopListening()
                    result.success(null)
                }
                "cancel" -> {
                    discard = true
                    recording = false
                    finish(null)
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun available(): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)

    private fun request(language: String) =
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                )
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }

    private fun listen(language: String, result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !available()) {
            result.error("unavailable", "No on-device recognizer", null)
            return
        }
        finish(null)
        pending = result
        try {
            recognizer =
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(activity).apply {
                        setRecognitionListener(listener)
                        startListening(request(language))
                    }
        } catch (e: Exception) {
            finish(null, "failed")
        }
    }

    /** Records until "stop", "cancel" or 15 s (longer speech can exceed the model's output limit). Dart checks the permission first. */
    @SuppressLint("MissingPermission")
    private fun record(result: MethodChannel.Result) {
        if (recording) {
            result.error("failed", "Already recording", null)
            return
        }
        val rate = 16000
        val minimum =
                AudioRecord.getMinBufferSize(
                        rate,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                )
        val mic =
                try {
                    AudioRecord(
                            MediaRecorder.AudioSource.VOICE_RECOGNITION,
                            rate,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                            maxOf(minimum, 4096) * 2
                    )
                } catch (e: Exception) {
                    null
                }
        if (mic == null || mic.state != AudioRecord.STATE_INITIALIZED) {
            mic?.release()
            result.error("failed", "Microphone unavailable", null)
            return
        }
        recording = true
        discard = false
        thread {
            val audio = ByteArrayOutputStream()
            val buffer = ByteArray(3200) // 100 ms
            try {
                mic.startRecording()
                while (recording && audio.size() < rate * 2 * 15) {
                    val read = mic.read(buffer, 0, buffer.size)
                    if (read <= 0) break
                    audio.write(buffer, 0, read)
                }
                mic.stop()
            } catch (e: Exception) {
                discard = true
            } finally {
                mic.release()
                recording = false
            }
            val bytes = if (discard) null else audio.toByteArray()
            main.post { result.success(bytes) }
        }
    }

    /** Replies to the waiting "listen" call exactly once and releases the microphone. */
    private fun finish(text: String?, error: String? = null) {
        val reply = pending
        pending = null
        recognizer?.destroy()
        recognizer = null
        if (error != null) reply?.error(error, null, null) else reply?.success(text)
    }

    fun dispose() {
        discard = true
        recording = false
        finish(null)
        channel.setMethodCallHandler(null)
    }

    private fun first(bundle: Bundle?): String? =
            bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()

    private val listener =
            object : RecognitionListener {
                override fun onResults(results: Bundle?) = finish(first(results))

                override fun onPartialResults(partial: Bundle?) {
                    val text = first(partial) ?: return
                    channel.invokeMethod("partial", text)
                }

                override fun onError(error: Int) {
                    // 12 and 13 are ERROR_LANGUAGE_NOT_SUPPORTED / _UNAVAILABLE (API 31+).
                    finish(
                            null,
                            when (error) {
                                SpeechRecognizer.ERROR_NO_MATCH,
                                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no_speech"
                                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
                                12, 13 -> "language"
                                else -> "failed"
                            }
                    )
                }

                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            }
}
