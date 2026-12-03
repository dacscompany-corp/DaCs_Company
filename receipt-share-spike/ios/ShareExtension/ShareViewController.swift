// DAC's Admin — Receipt: iPhone share extension.
//
// Copies the shared photos / PDFs into the App Group container, writes the list
// in the format receive_sharing_intent reads ("ShareKey" in the group's
// UserDefaults), then opens the host app with ShareMedia-<host bundle id>:share.
// It has no dependencies, so it does not need the plugin linked into the
// extension. Uploads nothing.

import UIKit
import UniformTypeIdentifiers

private struct SharedItem: Codable {
    var path: String
    var mimeType: String?
    var thumbnail: String?
    var duration: Double?
    var message: String?
    var type: String   // "image" | "file"
}

class ShareViewController: UIViewController {
    private var hostBundleId: String {
        let id = Bundle.main.bundleIdentifier ?? ""
        guard let dot = id.lastIndex(of: ".") else { return id }
        return String(id[..<dot])
    }
    private var groupId: String {
        (Bundle.main.object(forInfoDictionaryKey: "AppGroupId") as? String) ?? "group.\(hostBundleId)"
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        collect { [weak self] items in self?.finish(items) }
    }

    private func collect(_ done: @escaping ([SharedItem]) -> Void) {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
            .flatMap { $0.attachments ?? [] }
        guard let container = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: groupId) else {
            NSLog("[DacsShare] no App Group container for \(groupId)")
            done([]); return
        }
        var items = [SharedItem?](repeating: nil, count: providers.count)
        let group = DispatchGroup()
        for (i, p) in providers.enumerated() {
            let typeId: String
            let kind: String
            if p.hasItemConformingToTypeIdentifier(UTType.pdf.identifier) {
                typeId = UTType.pdf.identifier; kind = "file"
            } else if p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                typeId = UTType.image.identifier; kind = "image"
            } else { continue }
            group.enter()
            p.loadFileRepresentation(forTypeIdentifier: typeId) { url, _ in
                defer { group.leave() }
                guard let url = url else { return }
                let name = "\(UUID().uuidString.prefix(8))-\(url.lastPathComponent)"
                let dst = container.appendingPathComponent(name)
                try? FileManager.default.removeItem(at: dst)
                do { try FileManager.default.copyItem(at: url, to: dst) } catch { return }
                let mime = UTType(filenameExtension: dst.pathExtension)?.preferredMIMEType
                items[i] = SharedItem(path: dst.absoluteString.removingPercentEncoding ?? dst.absoluteString,
                                      mimeType: mime, type: kind)
            }
        }
        group.notify(queue: .main) { done(items.compactMap { $0 }) }
    }

    private func finish(_ items: [SharedItem]) {
        let defaults = UserDefaults(suiteName: groupId)
        defaults?.set(try? JSONEncoder().encode(items), forKey: "ShareKey")
        defaults?.removeObject(forKey: "ShareMessageKey")
        defaults?.synchronize()
        openHost()
        extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
    }

    private func openHost() {
        guard let url = URL(string: "ShareMedia-\(hostBundleId):share") else { return }
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                app.open(url, options: [:], completionHandler: nil)
                return
            }
            responder = r.next
        }
        // Older iOS: the responder chain exposes openURL: on a private object.
        let sel = sel_registerName("openURL:")
        responder = self
        while let r = responder {
            if r.responds(to: sel) { _ = r.perform(sel, with: url); return }
            responder = r.next
        }
    }
}
