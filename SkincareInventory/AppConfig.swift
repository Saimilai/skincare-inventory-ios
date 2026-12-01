import Foundation

enum AppConfig {
    static let websiteURL = URL(string: "https://skincare-k-test-20261115.pages.dev/")!
    static let trustedHost = "skincare-k-test-20261115.pages.dev"
    static let bridgeHandlerName = "inventoryFiles"
    static let updatesBridgeHandlerName = "inventoryUpdates"
    static let compatibilityScriptName = "WebCompatibility"
    static let maximumExportFileBytes = 20 * 1_024 * 1_024
    static let releasesURL = URL(string: "https://github.com/Saimilai/skincare-inventory-ios/releases/latest")!

    static var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.2"
    }

    static func isTrusted(_ url: URL?) -> Bool {
        guard let url = url,
              url.scheme?.lowercased() == "https",
              url.host?.lowercased() == trustedHost,
              url.user == nil,
              url.password == nil else {
            return false
        }
        return url.port == nil || url.port == 443
    }
}
