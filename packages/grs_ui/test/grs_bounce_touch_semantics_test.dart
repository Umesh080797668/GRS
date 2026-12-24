import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:grs_ui/grs_ui.dart';

void main() {
  for (final reducedMotion in [false, true]) {
    testWidgets(
      'GrsBounceTouch is a labelled button with a tap action for screen readers '
      '(reduced motion: $reducedMotion)',
      (tester) async {
        final handle = tester.ensureSemantics();
        var taps = 0;

        await tester.pumpWidget(
          MaterialApp(
            home: MediaQuery(
              data: MediaQueryData(disableAnimations: reducedMotion),
              child: Scaffold(
                body: GrsBounceTouch(
                  onTap: () => taps++,
                  child: const Text('Report a problem'),
                ),
              ),
            ),
          ),
        );

        final node = tester.getSemantics(find.text('Report a problem'));
        expect(node.label, 'Report a problem');
        expect(node.flagsCollection.isButton, isTrue);
        expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isTrue);

        await tester.tap(find.text('Report a problem'));
        await tester.pumpAndSettle();
        expect(taps, 1);
        handle.dispose();
      },
    );
  }

  testWidgets('a disabled GrsBounceTouch adds no button semantics', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: GrsBounceTouch(onTap: null, child: Text('Disabled')),
        ),
      ),
    );
    final node = tester.getSemantics(find.text('Disabled'));
    expect(node.flagsCollection.isButton, isFalse);
    handle.dispose();
  });
}
