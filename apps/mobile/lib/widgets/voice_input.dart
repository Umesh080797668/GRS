import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';

import '../services/voice_engine.dart';

/// Voice input for form fields.
///
/// Speech is converted by a downloaded offline model (see voice_engine.dart) or,
/// without one, by Android's on-device recognizer. There is deliberately no
/// online fallback. The transcript is always shown for
/// review and nothing reaches a field until the user taps "Use text".
const voiceChannel = MethodChannel('grs/voice');

/// False in builds made with --dart-define=VOICE_INPUT=false.
const voiceEnabled = bool.fromEnvironment('VOICE_INPUT', defaultValue: true);

enum VoiceKind { text, number, phone }

/// The value offered for review: text is appended to what is already there,
/// numbers and phone numbers keep only their characters and replace it.
String voiceValue(String current, String heard, VoiceKind kind) {
  switch (kind) {
    case VoiceKind.number:
      return heard
          .replaceAll(RegExp(r'[^0-9.]'), '')
          .replaceAll(RegExp(r'^\.+|\.+$'), '');
    case VoiceKind.phone:
      return heard.replaceAll(RegExp(r'[^0-9+]'), '');
    case VoiceKind.text:
      return '${current.trim()} ${heard.trim()}'.trim();
  }
}

const _languages = {'en': 'en-US', 'si': 'si-LK', 'ta': 'ta-LK'};
const _names = {'en': 'English', 'si': 'සිංහල', 'ta': 'தமிழ்'};

const _strings = <String, List<String>>{
  'cut': [
    'Text was shortened to fit this field',
    'මෙම ක්ෂේත්‍රයට ගැළපෙන ලෙස පෙළ කෙටි කරන ලදී',
    'இந்தப் புலத்தில் பொருந்த உரை சுருக்கப்பட்டது',
  ],
  // key: [English, Sinhala, Tamil]
  'speak': ['Voice input', 'හඬ ආදානය', 'குரல் உள்ளீடு'],
  'listening': ['Listening…', 'සවන් දෙමින්…', 'கேட்கிறது…'],
  'stop': ['Stop', 'නවත්වන්න', 'நிறுத்து'],
  'retry': ['Speak again', 'නැවත කතා කරන්න', 'மீண்டும் பேசவும்'],
  'use': ['Use text', 'පෙළ යොදන්න', 'உரையைப் பயன்படுத்து'],
  'cancel': ['Cancel', 'අවලංගු කරන්න', 'ரத்து'],
  'check': [
    'Check the text before using it.',
    'යෙදීමට පෙර පෙළ පරීක්ෂා කරන්න.',
    'பயன்படுத்தும் முன் உரையைச் சரிபார்க்கவும்.',
  ],
  'private': [
    'Processed on this phone only.',
    'මෙම දුරකථනය තුළ පමණක් සැකසේ.',
    'இந்தத் தொலைபேசியில் மட்டுமே செயலாக்கப்படும்.',
  ],
  'no_speech': [
    'Nothing was recognised. Try again or type.',
    'කිසිවක් හඳුනා නොගැනිණි. නැවත උත්සාහ කරන්න හෝ ටයිප් කරන්න.',
    'எதுவும் அடையாளம் காணப்படவில்லை. மீண்டும் முயலவும் அல்லது தட்டச்சு செய்யவும்.',
  ],
  'model': [
    'This language needs an offline voice model. Download it on Wi-Fi before field work.',
    'මෙම භාෂාවට නොබැඳි හඬ ආකෘතියක් අවශ්‍යයි. ක්ෂේත්‍ර වැඩට පෙර Wi-Fi හරහා බාගන්න.',
    'இந்த மொழிக்கு ஆஃப்லைன் குரல் மாதிரி தேவை. களப்பணிக்கு முன் Wi-Fi இல் பதிவிறக்கவும்.',
  ],
  'download': ['Download model', 'ආකෘතිය බාගන්න', 'மாதிரியைப் பதிவிறக்கு'],
  'downloading': ['Downloading…', 'බාගත වෙමින්…', 'பதிவிறக்கப்படுகிறது…'],
  'download_failed': [
    'Download failed. Check the connection and free space.',
    'බාගැනීම අසාර්ථකයි. සම්බන්ධතාව සහ ඉඩ පරීක්ෂා කරන්න.',
    'பதிவிறக்கம் தோல்வி. இணைப்பையும் இடத்தையும் சரிபார்க்கவும்.',
  ],
  'preparing': [
    'Preparing the voice model…',
    'හඬ ආකෘතිය සූදානම් කරමින්…',
    'குரல் மாதிரி தயாராகிறது…',
  ],
  'storage': [
    'Could not prepare the voice model. Free some space and try again.',
    'හඬ ආකෘතිය සූදානම් කළ නොහැකි විය. ඉඩ නිදහස් කර නැවත උත්සාහ කරන්න.',
    'குரல் மாதிரியைத் தயாரிக்க முடியவில்லை. இடத்தைக் காலியாக்கி மீண்டும் முயலவும்.',
  ],
  'processing': ['Converting to text…', 'පෙළට හරවමින්…', 'உரையாக மாற்றுகிறது…'],
  'permission': [
    'Allow microphone access to use voice input.',
    'හඬ ආදානය සඳහා මයික්‍රොෆෝනයට අවසර දෙන්න.',
    'குரல் உள்ளீட்டிற்கு ஒலிவாங்கி அனுமதி அளிக்கவும்.',
  ],
  'settings': ['Open settings', 'සැකසුම් විවෘත කරන්න', 'அமைப்புகளைத் திற'],
  'failed': [
    'Voice input failed. You can type instead.',
    'හඬ ආදානය අසාර්ථක විය. ඔබට ටයිප් කළ හැක.',
    'குரல் உள்ளீடு தோல்வியடைந்தது. தட்டச்சு செய்யலாம்.',
  ],
};

String _t(BuildContext context, String key) {
  final i = [
    'en',
    'si',
    'ta',
  ].indexOf(Localizations.localeOf(context).languageCode);
  return _strings[key]![i < 0 ? 0 : i];
}

/// Microphone button for a field's suffix. Hidden when the field is disabled or
/// this build has no way to convert speech on this phone.
class VoiceInputButton extends StatefulWidget {
  const VoiceInputButton({
    super.key,
    required this.controller,
    this.onChanged,
    this.enabled = true,
    this.kind = VoiceKind.text,
    this.maxLength,
  });

  final TextEditingController controller;

  /// Flutter does not call a field's onChanged for programmatic edits.
  final ValueChanged<String>? onChanged;
  final bool enabled;
  final VoiceKind kind;
  final int? maxLength;

  @override
  State<VoiceInputButton> createState() => _VoiceInputButtonState();
}

class _VoiceInputButtonState extends State<VoiceInputButton> {
  bool _available = false;

  @override
  void initState() {
    super.initState();
    _check();
  }

  Future<void> _check() async {
    var ok = false;
    try {
      final system =
          await voiceChannel.invokeMethod<bool>('available') ?? false;
      ok =
          system ||
          VoiceModels.configured ||
          await VoiceModels.hasBundled ||
          await VoiceModels.hasSaved;
    } on MissingPluginException {
      // Desktop, web and tests: no native side, so no button.
    } on PlatformException {
      // Treat as unavailable.
    }
    if (mounted && ok) setState(() => _available = true);
  }

  Future<void> _open() async {
    FocusScope.of(context).unfocus();
    final value = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) =>
          _VoiceSheet(current: widget.controller.text, kind: widget.kind),
    );
    if (value == null || !mounted) return;
    final max = widget.maxLength;
    final text = max != null && value.characters.length > max
        ? value.characters.take(max).toString()
        : value;
    widget.controller.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    widget.onChanged?.call(text);
    if (text != value) {
      ScaffoldMessenger.maybeOf(
        context,
      )?.showSnackBar(SnackBar(content: Text(_t(context, 'cut'))));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!voiceEnabled) return const SizedBox.shrink();
    if (!_available || !widget.enabled) return const SizedBox.shrink();
    return IconButton(
      tooltip: _t(context, 'speak'),
      icon: const Icon(Icons.mic_none_rounded, size: 20),
      onPressed: _open,
    );
  }
}

/// For fields built from `initialValue`: owns the controller the mic writes to.
class VoiceField extends StatefulWidget {
  const VoiceField({
    super.key,
    this.initialValue,
    required this.onChanged,
    required this.builder,
    this.enabled = true,
    this.kind = VoiceKind.text,
    this.maxLength,
  });

  final String? initialValue;
  final ValueChanged<String> onChanged;
  final Widget Function(TextEditingController controller, Widget mic) builder;
  final bool enabled;
  final VoiceKind kind;
  final int? maxLength;

  @override
  State<VoiceField> createState() => _VoiceFieldState();
}

class _VoiceFieldState extends State<VoiceField> {
  late final _controller = TextEditingController(text: widget.initialValue);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.builder(
    _controller,
    VoiceInputButton(
      controller: _controller,
      onChanged: widget.onChanged,
      enabled: widget.enabled,
      kind: widget.kind,
      maxLength: widget.maxLength,
    ),
  );
}

class _VoiceSheet extends StatefulWidget {
  const _VoiceSheet({required this.current, required this.kind});

  final String current;
  final VoiceKind kind;

  @override
  State<_VoiceSheet> createState() => _VoiceSheetState();
}

class _VoiceSheetState extends State<_VoiceSheet> with WidgetsBindingObserver {
  final _review = TextEditingController();
  String? _language;
  String _partial = '';
  String? _problem;
  bool _listening = false;
  bool _blocked = false;
  bool _processing = false;
  bool _preparing = false;
  double? _progress;
  int _session = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    voiceChannel.setMethodCallHandler((call) async {
      if (call.method == 'partial' && mounted && _listening) {
        setState(() => _partial = call.arguments as String);
      }
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_language != null) return;
    final code = Localizations.localeOf(context).languageCode;
    _language = _languages.containsKey(code) ? code : 'en';
    WidgetsBinding.instance.addPostFrameCallback((_) => _listen());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Never keep the microphone open in the background.
    if (state == AppLifecycleState.paused) _cancel();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    voiceChannel.setMethodCallHandler(null);
    voiceChannel.invokeMethod<void>('cancel').ignore();
    _review.dispose();
    super.dispose();
  }

  Future<void> _cancel() async {
    _session++;
    if (mounted) setState(() => _listening = false);
    await voiceChannel.invokeMethod<void>('cancel');
  }

  Future<void> _listen() async {
    if (!mounted) return;
    final session = ++_session;
    setState(() {
      _listening = true;
      _processing = false;
      _preparing = true;
      _partial = '';
      _problem = null;
      _blocked = false;
      _review.clear();
    });
    String? heard;
    String? problem;
    // iOS asks from its recorder; asking here would need extra Podfile setup.
    final permission = defaultTargetPlatform == TargetPlatform.iOS
        ? PermissionStatus.granted
        : await Permission.microphone.request();
    if (!mounted || session != _session) return;
    if (!permission.isGranted) {
      problem = 'permission';
      _blocked = permission.isPermanentlyDenied;
    } else {
      try {
        heard = await _hear(session);
      } on PlatformException catch (e) {
        problem = e.code == 'language'
            ? 'model'
            : (_strings.containsKey(e.code) ? e.code : 'failed');
      } on _NeedsModel {
        problem = 'model';
      } catch (_) {
        problem = 'failed';
      }
    }
    if (!mounted || session != _session) return;
    final value = heard == null
        ? ''
        : voiceValue(widget.current, heard, widget.kind);
    setState(() {
      _listening = false;
      _processing = false;
      _review.text = value;
      _problem = problem ?? (value.isEmpty ? 'no_speech' : null);
    });
  }

  /// A downloaded model wins; otherwise the system's on-device recognizer.
  Future<String?> _hear(int session) async {
    final language = _language!;
    // The first use of a bundled model copies it out of the APK. Recording must
    // not appear to have started until that is done.
    final model = await VoiceModels.installedPath(language);
    if (!mounted || session != _session) return null;
    setState(() => _preparing = false);
    if (model != null) {
      final pcm = await voiceChannel.invokeMethod<Uint8List>('record');
      if (pcm == null || !mounted || session != _session) return null;
      setState(() => _processing = true);
      return transcribe(model, language, pcm);
    }
    if (await voiceChannel.invokeMethod<bool>('available') != true) {
      throw _NeedsModel();
    }
    return voiceChannel.invokeMethod<String>('listen', {
      'language': _languages[language],
    });
  }

  Future<void> _download() async {
    final language = _language!;
    setState(() => _progress = 0);
    var ok = true;
    try {
      await VoiceModels.download(language, (p) {
        // Whole percents only, to avoid a rebuild per network chunk.
        if (mounted && p - (_progress ?? 0) >= 0.01) {
          setState(() => _progress = p);
        }
      });
    } catch (_) {
      ok = false;
    }
    if (!mounted) return;
    setState(() {
      _progress = null;
      if (!ok) _problem = 'download_failed';
    });
    if (ok && _language == language) await _listen();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        16,
        0,
        16,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_progress != null) ...[
            LinearProgressIndicator(value: _progress),
            const SizedBox(height: 8),
            Text(_t(context, 'downloading'), textAlign: TextAlign.center),
          ],
          Wrap(
            spacing: 8,
            alignment: WrapAlignment.center,
            children: [
              for (final l in _names.entries)
                ChoiceChip(
                  label: Text(l.value),
                  selected: _language == l.key,
                  onSelected: _progress != null
                      ? null
                      : (_) async {
                          await _cancel();
                          _language = l.key;
                          await _listen();
                        },
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (_listening) ...[
            const LinearProgressIndicator(),
            const SizedBox(height: 12),
            Text(
              _t(
                context,
                _preparing
                    ? 'preparing'
                    : (_processing ? 'processing' : 'listening'),
              ),
              textAlign: TextAlign.center,
            ),
            Text(
              _partial,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            if (!_processing && !_preparing)
              TextButton(
                onPressed: () => voiceChannel.invokeMethod<void>('stop'),
                child: Text(_t(context, 'stop')),
              ),
          ] else ...[
            if (_problem != null)
              Text(_t(context, _problem!), textAlign: TextAlign.center)
            else
              TextField(
                controller: _review,
                minLines: 1,
                maxLines: 5,
                keyboardType: widget.kind == VoiceKind.text
                    ? TextInputType.multiline
                    : TextInputType.phone,
                decoration: InputDecoration(helperText: _t(context, 'check')),
                onChanged: (_) => setState(() {}),
              ),
            if (VoiceModels.configured &&
                (_problem == 'model' || _problem == 'download_failed'))
              TextButton(
                onPressed: _progress == null ? _download : null,
                child: Text(_t(context, 'download')),
              ),
            if (_blocked)
              TextButton(
                onPressed: openAppSettings,
                child: Text(_t(context, 'settings')),
              ),
            const SizedBox(height: 8),
            OverflowBar(
              alignment: MainAxisAlignment.end,
              spacing: 8,
              children: [
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: Text(_t(context, 'cancel')),
                ),
                TextButton(
                  onPressed: _progress == null ? _listen : null,
                  child: Text(_t(context, 'retry')),
                ),
                FilledButton(
                  onPressed: _problem != null || _review.text.trim().isEmpty
                      ? null
                      : () => Navigator.pop(context, _review.text.trim()),
                  child: Text(_t(context, 'use')),
                ),
              ],
            ),
          ],
          const SizedBox(height: 8),
          Text(
            _t(context, 'private'),
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _NeedsModel implements Exception {}
