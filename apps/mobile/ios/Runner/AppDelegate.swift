import AVFoundation
import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate {
  private var voiceRecorder: VoiceRecorder?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    GeneratedPluginRegistrant.register(with: self)
    if let controller = window?.rootViewController as? FlutterViewController {
      voiceRecorder = VoiceRecorder(messenger: controller.binaryMessenger)
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}

/// Records 16 kHz 16-bit mono PCM in memory for the offline speech model.
/// Nothing is written to disk or sent anywhere. "available" is false because
/// iOS uses only the downloaded models.
final class VoiceRecorder {
  private let channel: FlutterMethodChannel
  private let engine = AVAudioEngine()
  private var audio = Data()
  private var pending: FlutterResult?
  private var timeout: DispatchWorkItem?

  init(messenger: FlutterBinaryMessenger) {
    channel = FlutterMethodChannel(name: "grs/voice", binaryMessenger: messenger)
    channel.setMethodCallHandler { [weak self] call, result in
      switch call.method {
      case "available": result(false)
      case "record": self?.record(result)
      case "stop":
        self?.finish(keep: true)
        result(nil)
      case "cancel":
        self?.finish(keep: false)
        result(nil)
      default: result(FlutterMethodNotImplemented)
      }
    }
  }

  private func record(_ result: @escaping FlutterResult) {
    finish(keep: false)
    pending = result
    let session = AVAudioSession.sharedInstance()
    session.requestRecordPermission { granted in
      DispatchQueue.main.async {
        guard self.pending != nil else { return }
        if granted { self.start() } else { self.fail("permission") }
      }
    }
  }

  private func start() {
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement)
      try session.setActive(true)
      let input = engine.inputNode
      let source = input.outputFormat(forBus: 0)
      guard
        let target = AVAudioFormat(
          commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
        let converter = AVAudioConverter(from: source, to: target)
      else { return fail("failed") }
      audio = Data()
      input.installTap(onBus: 0, bufferSize: 4096, format: source) { [weak self] buffer, _ in
        let capacity = AVAudioFrameCount(
          Double(buffer.frameLength) * 16000 / source.sampleRate) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
        var fed = false
        converter.convert(to: out, error: nil) { _, status in
          status.pointee = fed ? .noDataNow : .haveData
          defer { fed = true }
          return fed ? nil : buffer
        }
        guard let samples = out.int16ChannelData else { return }
        let chunk = Data(bytes: samples[0], count: Int(out.frameLength) * 2)
        DispatchQueue.main.async { self?.audio.append(chunk) }
      }
      try engine.start()
      let work = DispatchWorkItem { [weak self] in self?.finish(keep: true) }
      timeout = work
      DispatchQueue.main.asyncAfter(deadline: .now() + 15, execute: work)
    } catch {
      fail("failed")
    }
  }

  private func fail(_ code: String) {
    let reply = pending
    pending = nil
    finish(keep: false)
    reply?(FlutterError(code: code, message: nil, details: nil))
  }

  private func finish(keep: Bool) {
    timeout?.cancel()
    timeout = nil
    if engine.isRunning {
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
      try? AVAudioSession.sharedInstance().setActive(false)
    }
    let reply = pending
    pending = nil
    reply?(keep ? FlutterStandardTypedData(bytes: audio) : nil)
    audio = Data()
  }
}
