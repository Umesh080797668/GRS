import 'package:flutter/material.dart';

/// Permanent strip across the top of every screen while signed in to practice
/// data, so it is never mistaken for real field work.
class TrainingBanner extends StatelessWidget {
  const TrainingBanner({
    super.key,
    required this.environment,
    required this.child,
  });

  final String environment;

  static const Color color = Color(0xFF6A1B9A);

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Material(
          color: color,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              child: SizedBox(
                width: double.infinity,
                child: Text(
                  'TRAINING ($environment) · පුහුණු · பயிற்சி',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          ),
        ),
        // The banner already covers the status bar, so screens must not pad for it again.
        Expanded(
          child: MediaQuery.removePadding(
            context: context,
            removeTop: true,
            child: child,
          ),
        ),
      ],
    );
  }
}
