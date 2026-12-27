# Voice input (mobile)

Microphone buttons on data-entry and search fields. Not on sign-in, password, MFA or email fields.

## How speech is converted
1. A downloaded offline Whisper model for that language (Android 10+, iOS).
2. Otherwise Android's on-device recognizer (Android 12+).
3. Otherwise the app offers the model download. There is no online fallback.

Audio is held in memory, never written to disk or uploaded. Only model files are downloaded.
Recording stops after 15 seconds. Every transcript is reviewed before it enters a field.

## Bundled models (Android)
Put the built files in `apps/mobile/scripts/voice-models/` (gitignored) and build the APK. Gradle
packages them, and the app copies each one to private storage on first use, so each uses about
twice its size on the phone. No download or `VOICE_MODEL_BASE_URL` is needed.

CI cannot see gitignored files: **GitHub release APKs do not contain the models.** iOS does not
bundle them either.

## Hosted models (only for builds without bundled models)
1. Build the models: see `apps/mobile/scripts/build_voice_model.py`.
2. Upload the `voice-models/` folder to HTTPS storage (for example a public R2 bucket).
3. Set the repository variable `VOICE_MODEL_BASE_URL`, or pass it with `--dart-define`.
4. Run `flutter pub get`, then `bash scripts/lock-gradle.sh` (new dependency: `sherpa_onnx`), and commit both lockfiles.
5. On each phone, download the models on Wi-Fi before field work.

Replacing a hosted model does not update phones that already have it (clear app data to refetch).

## Model licences and accuracy
| Language | Model | Licence | Published word error rate |
| --- | --- | --- | --- |
| Sinhala | heymeowcat/whisper-small-sinhala | CC BY-SA 4.0 (attribution, share-alike) | 17% on read speech |
| Tamil | vasista22/whisper-tamil-small | Apache 2.0 | 9% on FLEURS (Indian Tamil) |
| English | openai/whisper-base.en | Apache 2.0 | check on your speakers |

Names and numbers are the weakest area. Get the Sinhala licence checked before release.

## Before using with real personal data
- On your lowest-end phone, check speed and memory use for each model.
- In airplane mode, dictate in all three languages.
- Measure accuracy on Sri Lankan speakers, names and addresses.

## Building without voice input

```bash
cd apps/mobile
flutter build apk --release --flavor full --dart-define=VOICE_INPUT=false
```

This hides the microphone buttons and leaves out the speech libraries, bundled models and microphone permission. Add your usual `--dart-define` values. In GitHub Actions, untick **Include voice input** when running the release workflow.
