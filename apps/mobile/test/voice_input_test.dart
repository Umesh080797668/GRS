import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/services/voice_engine.dart';
import 'package:mobile/widgets/voice_input.dart';

void main() {
  test('text is appended for review', () {
    expect(
      voiceValue('No 12', ' Temple Road ', VoiceKind.text),
      'No 12 Temple Road',
    );
  });

  test('numbers and phones keep only their characters', () {
    expect(voiceValue('18', '2 5.', VoiceKind.number), '25');
    expect(voiceValue('', '077 123-4567', VoiceKind.phone), '0771234567');
    expect(voiceValue('20', 'twenty', VoiceKind.number), '');
  });

  test('PCM bytes become samples', () {
    final samples = pcm16ToFloat(Uint8List.fromList([0, 0, 0, 128, 0, 64]));
    expect(samples, [0.0, -1.0, 0.5]);
  });

  testWidgets('no mic without an on-device recognizer', (tester) async {
    final controller = TextEditingController();
    addTearDown(controller.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: VoiceInputButton(controller: controller)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.mic_none_rounded), findsNothing);
  });
}
