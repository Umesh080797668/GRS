// The pure rule has no Flutter imports so it can be unit-tested anywhere.

/// Days a device may stay without contacting the server before the user must sign in again.
/// Build-time setting: `--dart-define=OFFLINE_EXPIRY_DAYS=45`. `0` disables the rule.
const int offlineExpiryDays = int.fromEnvironment(
  'OFFLINE_EXPIRY_DAYS',
  defaultValue: 30,
);

/// True when more than [maxDays] have passed since [lastContact].
///
/// Never expires when the rule is disabled or when no contact has been recorded yet (the first run after an app update
/// must not lock everyone out; the caller records "now" in that case). A clock set backwards cannot cause an expiry.
bool isOfflineExpired({
  required DateTime? lastContact,
  required DateTime now,
  int maxDays = offlineExpiryDays,
}) {
  if (maxDays <= 0 || lastContact == null) return false;
  return now.difference(lastContact) > Duration(days: maxDays);
}
