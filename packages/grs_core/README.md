# grs_core

Shared, Flutter-independent Dart code for GRS.

## Contents

| Area | Path (under `lib/src`) | Main types |
| --- | --- | --- |
| Validators | `validators.dart` | `GrsValidators`, `ValidationResult` |
| Duplicate matching | `duplicates.dart` | `GrsDuplicates`, `DuplicateScoreResult` |
| Date formatting | `date_formatters.dart` | |
| Models | `models/` | area, client, household, auth, sync, config, lookup, device |
| API client | `api/` | `GrsApiClient`, `GrsApiException` |
| Campaign constants | `dd_campaign/` | `DdCampaignConstants` |

## Use

```dart
import 'package:grs_core/grs_core.dart';
```

## Test

```bash
cd packages/grs_core
dart pub get
dart test
```
