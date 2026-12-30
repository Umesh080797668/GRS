# grs_ui

Shared Flutter design system for GRS. See the [design guide](../../docs/design/DESIGN.md).

## Contents

| Area | Exports |
| --- | --- |
| Tokens | colors, spacing, typography, motion, `GrsTheme` |
| Controls | `GrsButton`, `GrsTextField`, `GrsDropdown`, `GrsConsentCheckbox`, `GrsReadOnlyBadge` |
| Layout | `GrsScaffold`, `GrsCard` |
| Status | `GrsSyncBadge`, `GrsOfflineBanner` |
| Motion | `GrsBounceTouch`, `GrsFadeSlideItem`, `GrsFadeIn`, `GrsRiseIn` |
| Fonts | Noto Sans Sinhala and Noto Sans Tamil (regular, bold) |

## Use

```dart
import 'package:grs_ui/grs_ui.dart';
```

## Test

```bash
cd packages/grs_ui
flutter pub get
flutter test
```
