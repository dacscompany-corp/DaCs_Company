// THROWAWAY spike: proves the iPhone share menu works on a free Apple ID.
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:receive_sharing_intent/receive_sharing_intent.dart';

void main() => runApp(const MaterialApp(home: SpikePage()));

class SpikePage extends StatefulWidget {
  const SpikePage({super.key});
  @override
  State<SpikePage> createState() => _SpikePageState();
}

class _SpikePageState extends State<SpikePage> {
  List<SharedMediaFile> files = [];
  String status = 'Waiting for a share';
  StreamSubscription? sub;

  @override
  void initState() {
    super.initState();
    sub = ReceiveSharingIntent.instance.getMediaStream().listen(
      (m) => setState(() { files = m; status = 'Got ${m.length} files (while open)'; }),
      onError: (e) => setState(() => status = 'Error: $e'),
    );
    ReceiveSharingIntent.instance.getInitialMedia().then((m) {
      if (m.isNotEmpty) setState(() { files = m; status = 'Got ${m.length} files'; });
      ReceiveSharingIntent.instance.reset();
    });
  }

  @override
  void dispose() { sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text("DAC's Receipts — spike")),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Text(status, style: const TextStyle(fontSize: 24)),
          for (final f in files) Text('${f.mimeType ?? '?'}  ${f.path.split('/').last}'),
        ]),
      );
}
