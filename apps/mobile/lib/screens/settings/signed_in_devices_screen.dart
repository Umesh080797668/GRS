import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:grs_core/grs_core.dart';
import 'package:grs_ui/grs_ui.dart';

import '../../l10n/l10n.dart';
import '../../providers/api_client_provider.dart';

/// Lists every device where this account is signed in, with device details,
/// and lets the user sign out any of them.
class SignedInDevicesScreen extends ConsumerStatefulWidget {
  const SignedInDevicesScreen({super.key});

  @override
  ConsumerState<SignedInDevicesScreen> createState() =>
      _SignedInDevicesScreenState();
}

class _SignedInDevicesScreenState extends ConsumerState<SignedInDevicesScreen> {
  List<SignedInDevice> _devices = const [];
  bool _loading = true;
  bool _failed = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final devices = await ref.read(apiClientProvider).listSignedInDevices();
      if (!mounted) return;
      setState(() {
        _devices = devices;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _failed = true;
      });
    }
  }

  Future<bool> _confirm(String message) async {
    final l10n = GrsL10n.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.get('cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.get('signOutDevice')),
          ),
        ],
      ),
    );
    return ok == true;
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(GrsL10n.of(context).get('genericErrorTryAgain')),
          ),
        );
      }
    }
    if (!mounted) return;
    setState(() => _busy = false);
    await _load();
  }

  Future<void> _signOut(SignedInDevice d) async {
    final l10n = GrsL10n.of(context);
    if (!await _confirm(l10n.get('signOutDeviceConfirm'))) return;
    await _run(() => ref.read(apiClientProvider).signOutDevice(d.id));
  }

  Future<void> _signOutOthers() async {
    final l10n = GrsL10n.of(context);
    if (!await _confirm(l10n.get('signOutOtherDevicesConfirm'))) return;
    await _run(() => ref.read(apiClientProvider).signOutOtherDevices());
  }

  IconData _icon(String kind) => switch (kind) {
    'tablet' => Icons.tablet_android_rounded,
    'desktop' => Icons.laptop_rounded,
    'mobile' => Icons.smartphone_rounded,
    _ => Icons.devices_other_rounded,
  };

  String _when(DateTime? d) {
    if (d == null) return '—';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${d.year}-${two(d.month)}-${two(d.day)} ${two(d.hour)}:${two(d.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = GrsL10n.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final ink = isDark ? GrsColors.textPrimaryDark : GrsColors.textPrimaryLight;
    final secondary = isDark
        ? GrsColors.textSecondaryDark
        : GrsColors.textSecondaryLight;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.get('signedInDevicesTitle'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              l10n.get('signedInDevicesIntro'),
              style: GrsTypography.bodyLarge(color: secondary),
            ),
            const SizedBox(height: 12),
            if (_devices.length > 1)
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: _busy ? null : _signOutOthers,
                  icon: const Icon(Icons.logout_rounded, size: 18),
                  label: Text(l10n.get('signOutOtherDevices')),
                ),
              ),
            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_failed)
              Column(
                children: [
                  const SizedBox(height: 32),
                  Text(
                    l10n.get('devicesLoadError'),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: _load,
                    child: Text(l10n.get('retry')),
                  ),
                ],
              )
            else if (_devices.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 32),
                child: Center(child: Text(l10n.get('noDevicesFound'))),
              )
            else
              for (final d in _devices) ...[
                _DeviceCard(
                  device: d,
                  icon: _icon(d.deviceKind),
                  isDark: isDark,
                  ink: ink,
                  secondary: secondary,
                  l10n: l10n,
                  signedIn: _when(d.signedInAt),
                  lastActive: _when(d.lastActiveAt),
                  onSignOut: _busy ? null : () => _signOut(d),
                ),
                const SizedBox(height: 10),
              ],
          ],
        ),
      ),
    );
  }
}

class _DeviceCard extends StatelessWidget {
  const _DeviceCard({
    required this.device,
    required this.icon,
    required this.isDark,
    required this.ink,
    required this.secondary,
    required this.l10n,
    required this.signedIn,
    required this.lastActive,
    required this.onSignOut,
  });

  final SignedInDevice device;
  final IconData icon;
  final bool isDark;
  final Color ink;
  final Color secondary;
  final GrsL10n l10n;
  final String signedIn;
  final String lastActive;
  final VoidCallback? onSignOut;

  @override
  Widget build(BuildContext context) {
    final subtitle = [
      device.os,
      device.browser,
      if (device.appVersion != null)
        '${l10n.get('deviceAppVersion')} ${device.appVersion}',
    ].whereType<String>().join(' · ');
    final small = GrsTypography.bodyLarge(
      color: secondary,
    ).copyWith(fontSize: 12.5);

    return GrsCard(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 26, color: secondary),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        device.deviceName,
                        overflow: TextOverflow.ellipsis,
                        style: GrsTypography.bodyLarge(
                          color: ink,
                        ).copyWith(fontWeight: FontWeight.w600, fontSize: 15),
                      ),
                    ),
                    if (device.current) ...[
                      const SizedBox(width: 8),
                      Text(
                        l10n.get('thisDevice'),
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF047857),
                        ),
                      ),
                    ],
                  ],
                ),
                if (subtitle.isNotEmpty) Text(subtitle, style: small),
                if (device.ipMasked != null)
                  Text(
                    '${l10n.get('deviceIpAddress')}: ${device.ipMasked}',
                    style: small,
                  ),
                Text('${l10n.get('deviceSignedIn')}: $signedIn', style: small),
                Text(
                  '${l10n.get('deviceLastActive')}: $lastActive',
                  style: small,
                ),
              ],
            ),
          ),
          if (!device.current)
            TextButton(
              onPressed: onSignOut,
              child: Text(l10n.get('signOutDevice')),
            ),
        ],
      ),
    );
  }
}
