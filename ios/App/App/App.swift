import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            if Device.isSupported {
                CapacitorView()
                    .ignoresSafeArea()
                    .onOpenURL { url in
                        SceneDelegateProxy.shared.handle(openURL: url)
                    }
                    .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                        SceneDelegateProxy.shared.handle(userActivity: activity)
                    }
            } else {
                UnsupportedView()
            }
        }
    }
}

/// The minimum in docs/ios.md. The App Store can't filter by it: its keys know neither the A14 nor memory.
enum Device {
    static let isSupported = supports(model: model, memory: ProcessInfo.processInfo.physicalMemory)

    /// "iPad13,18", "iPhone18,2". In the simulator, the device it stands for.
    static var model: String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: &info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    /// iPad13 and iPhone13 are the first with an A14 (iPad12 is the 9th generation with an A13, iPad8 the Pro 2020).
    static func supports(model: String, memory: UInt64) -> Bool {
        for (family, gigabytes) in [("iPad", 3), ("iPhone", 5)] as [(String, UInt64)] {
            guard model.hasPrefix(family), let major = Int(model.dropFirst(family.count).prefix { $0 != "," }) else { continue }
            // iOS reports a little less than what is built in: 4 GB on an iPad, 6 GB on an iPhone
            return major >= 13 && memory > gigabytes << 30
        }
        // a Mac running the iPad app, or something newer than this list
        return true
    }
}

struct UnsupportedView: View {
    private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    var body: some View {
        VStack(spacing: 16) {
            Text("This \(isPad ? "iPad" : "iPhone") can't run Serpentine")
                .font(.title.bold())
            Text("The 3D routes need more memory and a faster chip than it has.")
            Text(isPad
                ? "Serpentine runs on iPad (10th generation), iPad Air (4th generation), iPad mini (6th generation), iPad Pro with an M chip, and newer models."
                : "Serpentine runs on iPhone 12 Pro, iPhone 13 Pro, iPhone 14, and newer models with at least 6 GB of memory.")
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .foregroundStyle(.white)
        .padding(32)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(red: 13 / 255, green: 27 / 255, blue: 36 / 255).ignoresSafeArea())
    }
}
