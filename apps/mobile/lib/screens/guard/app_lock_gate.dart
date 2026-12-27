import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n.dart';
import '../../providers/auth_provider.dart';
import '../../providers/database_provider.dart';
import '../../services/app_lock_service.dart';
import '../../widgets/l10n_text.dart';

enum _Mode { open, checking, create, confirm, unlock }

/// Covers the app with a PIN screen for a signed-in user: on start-up and
/// after [relockAfter] in the background. Uses its own keypad because it sits
/// above the navigator, and so that no keyboard app sees the PIN.
class AppLockGate extends ConsumerStatefulWidget {
  const AppLockGate({super.key, required this.child});

  static const Duration relockAfter = Duration(minutes: 1);

  final Widget child;

  @override
  ConsumerState<AppLockGate> createState() => _AppLockGateState();
}

class _AppLockGateState extends ConsumerState<AppLockGate>
    with WidgetsBindingObserver {
  late final AppLockService _lock = AppLockService(
    ref.read(secureStorageProvider),
  );

  _Mode _mode = _Mode.open;
  bool _unlocked = false;
  bool _signedOutSeen = false;
  bool _busy = false;
  String _entry = '';
  String _firstEntry = '';
  String? _errorKey;
  DateTime? _backgroundedAt;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    ref.listenManual<AuthState>(
      authProvider,
      (_, next) => _onAuth(next),
      fireImmediately: true,
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  bool _needsLock(AuthState auth) =>
      auth.status == AuthStatus.authenticated &&
      !(auth.profile?.mustChangePassword ?? false);

  void _onAuth(AuthState auth) {
    if (auth.status == AuthStatus.unauthenticated) {
      // The PIN stays on the device across sign-outs. It is only removed when
      // the user is locked out / forgets it, or a different account signs in.
      _unlocked = false;
      _signedOutSeen = true;
      _show(_Mode.open);
    } else if (_needsLock(auth) && !_unlocked && _mode == _Mode.open) {
      if (_signedOutSeen) {
        unawaited(_afterSignIn(auth));
      } else {
        unawaited(_prompt());
      }
    }
  }

  /// Fresh password sign-in: the user just proved who they are, so their own
  /// existing PIN is not asked again. Another account's PIN is discarded.
  Future<void> _afterSignIn(AuthState auth) async {
    _signedOutSeen = false;
    _show(_Mode.checking);
    final userId = auth.profile?.id;
    var ownPin = false;
    try {
      if (userId != null && await _lock.belongsTo(userId)) {
        await _lock.resetFailures();
        ownPin = true;
      } else {
        await _lock.clear();
      }
    } catch (_) {}
    if (!mounted || _mode != _Mode.checking) return;
    if (ownPin) {
      _unlocked = true;
      _show(_Mode.open);
    } else {
      _show(_Mode.create);
    }
  }

  Future<void> _prompt() async {
    _show(_Mode.checking);
    var hasPin = false;
    try {
      hasPin = await _lock.hasPin();
    } catch (_) {}
    if (!mounted || _mode != _Mode.checking) return;
    FocusManager.instance.primaryFocus?.unfocus();
    _show(hasPin ? _Mode.unlock : _Mode.create);
  }

  void _show(_Mode mode, {String? errorKey}) {
    void apply() {
      _mode = mode;
      _entry = '';
      _errorKey = errorKey;
    }

    if (mounted) {
      setState(apply);
    } else {
      apply();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) {
      _backgroundedAt = DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      final since = _backgroundedAt;
      _backgroundedAt = null;
      if (since != null &&
          DateTime.now().difference(since) >= AppLockGate.relockAfter &&
          _needsLock(ref.read(authProvider))) {
        _unlocked = false;
        unawaited(_prompt());
      }
    }
  }

  /// Stops the Android back button from navigating behind the lock screen.
  @override
  Future<bool> didPopRoute() async => _mode != _Mode.open;

  void _onDigit(String digit) {
    if (_busy || _entry.length >= AppLockService.pinLength) return;
    setState(() {
      _entry += digit;
      _errorKey = null;
    });
    if (_entry.length == AppLockService.pinLength) unawaited(_submit());
  }

  Future<void> _submit() async {
    _busy = true;
    final pin = _entry;
    try {
      switch (_mode) {
        case _Mode.create:
          _firstEntry = pin;
          _show(_Mode.confirm);
        case _Mode.confirm:
          if (pin != _firstEntry) {
            _show(_Mode.create, errorKey: 'appLockMismatch');
          } else {
            await _lock.setPin(pin, userId: ref.read(authProvider).profile?.id);
            _unlocked = true;
            _show(_Mode.open);
          }
          if (_mode != _Mode.confirm) _firstEntry = '';
        case _Mode.unlock:
          final result = await _lock.check(pin);
          if (result == PinCheck.ok) {
            _unlocked = true;
            _show(_Mode.open);
          } else if (result == PinCheck.wrong) {
            _show(_Mode.unlock, errorKey: 'appLockWrong');
          } else {
            await _signOut();
          }
        case _Mode.open:
        case _Mode.checking:
          break;
      }
    } finally {
      _busy = false;
    }
  }

  /// Lockout or "forgot PIN": drop the PIN (a new one is created at the next
  /// sign-in). Unsynced records stay on the device.
  Future<void> _signOut() async {
    try {
      await _lock.clear();
    } catch (_) {}
    await ref.read(authProvider.notifier).logout();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        widget.child,
        if (_mode != _Mode.open) Positioned.fill(child: _lockScreen(context)),
      ],
    );
  }

  Widget _lockScreen(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final theme = Theme.of(context);
    if (_mode == _Mode.checking) {
      return const Scaffold(body: SizedBox.shrink());
    }
    final titleKey = switch (_mode) {
      _Mode.create => 'appLockSetTitle',
      _Mode.confirm => 'appLockConfirmTitle',
      _ => 'appLockEnterTitle',
    };

    Widget key(String digit) => SizedBox(
      width: 76,
      height: 64,
      child: TextButton(
        key: Key('app_lock_key_$digit'),
        onPressed: () => _onDigit(digit),
        child: Text(digit, style: theme.textTheme.headlineMedium),
      ),
    );

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.lock_outline, size: 40),
                const SizedBox(height: 16),
                Text(
                  l10n.get(titleKey),
                  style: theme.textTheme.titleLarge,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 20),
                Text(
                  '●' * _entry.length +
                      '○' * (AppLockService.pinLength - _entry.length),
                  style: theme.textTheme.headlineSmall?.copyWith(
                    letterSpacing: 6,
                  ),
                ),
                SizedBox(
                  height: 40,
                  child: Center(
                    child: _errorKey == null
                        ? null
                        : Text(
                            l10n.get(_errorKey!),
                            style: TextStyle(color: theme.colorScheme.error),
                          ),
                  ),
                ),
                for (final row in const [
                  ['1', '2', '3'],
                  ['4', '5', '6'],
                  ['7', '8', '9'],
                ])
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [for (final d in row) key(d)],
                  ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const SizedBox(width: 76),
                    key('0'),
                    SizedBox(
                      width: 76,
                      child: IconButton(
                        tooltip: MaterialLocalizations.of(
                          context,
                        ).deleteButtonTooltip,
                        icon: const Icon(Icons.backspace_outlined),
                        onPressed: () {
                          if (_entry.isEmpty) return;
                          setState(
                            () =>
                                _entry = _entry.substring(0, _entry.length - 1),
                          );
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextButton(
                  onPressed: _signOut,
                  child: L10nText('appLockForgot'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
