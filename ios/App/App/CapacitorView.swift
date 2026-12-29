import SwiftUI
import WebKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        BridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Tells the page which device it runs on, for Settings, Report a problem (src/ui/ReportProblem.tsx): the web view
/// itself doesn't know.
final class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        let system = UIDevice.current
        let about = "\(Device.model), \(system.systemName) \(system.systemVersion)"
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: "window.serpentineDevice = \"\(about)\"", injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }
}
