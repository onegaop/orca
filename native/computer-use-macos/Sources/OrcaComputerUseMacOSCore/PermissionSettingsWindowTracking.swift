import Foundation

public enum PermissionSettingsWindowMatcher {
    public static let settingsBundleIdentifiers: Set<String> = [
        "com.apple.systempreferences",
        "com.apple.SystemSettings"
    ]

    public static let protectedOverlayBundleIdentifiers: Set<String> = [
        "com.apple.SecurityAgent",
        "com.apple.LocalAuthentication.UIAgent",
        "com.apple.CoreAuthenticationUI",
        "com.apple.AuthorizationHostHelper",
        "com.apple.appkit.xpc.openAndSavePanelService"
    ]

    public static func isSystemSettingsBundleIdentifier(_ bundleIdentifier: String?) -> Bool {
        guard let bundleIdentifier else { return false }
        return settingsBundleIdentifiers.contains(bundleIdentifier)
    }

    public static func isProtectedOverlayBundleIdentifier(_ bundleIdentifier: String?) -> Bool {
        guard let bundleIdentifier else { return false }
        return protectedOverlayBundleIdentifiers.contains(bundleIdentifier)
    }
}

public enum PermissionAssistantLifecycleAction: Equatable, Sendable {
    case showAndFollow
    case preserveCurrentVisibility
    case hide
    case terminate
}

public struct PermissionAssistantLifecycleTracker: Sendable {
    public struct Observation: Equatable, Sendable {
        public let settingsWindowPresent: Bool
        public let settingsWindowVisible: Bool
        public let settingsAppRunning: Bool
        public let protectedOverlayActive: Bool

        public init(
            settingsWindowPresent: Bool,
            settingsWindowVisible: Bool,
            settingsAppRunning: Bool,
            protectedOverlayActive: Bool
        ) {
            self.settingsWindowPresent = settingsWindowPresent
            self.settingsWindowVisible = settingsWindowVisible
            self.settingsAppRunning = settingsAppRunning
            self.protectedOverlayActive = protectedOverlayActive
        }
    }

    public private(set) var hasSeenSettingsWindow = false
    private var consecutiveMissingCount = 0
    private let missingThreshold: Int

    public init(missingThreshold: Int = 3) {
        self.missingThreshold = max(1, missingThreshold)
    }

    public mutating func step(_ observation: Observation) -> PermissionAssistantLifecycleAction {
        if observation.settingsWindowPresent {
            hasSeenSettingsWindow = true
            consecutiveMissingCount = 0
            if observation.settingsWindowVisible {
                return .showAndFollow
            }
            return observation.protectedOverlayActive ? .preserveCurrentVisibility : .hide
        }

        if !hasSeenSettingsWindow {
            return .preserveCurrentVisibility
        }
        if observation.protectedOverlayActive {
            consecutiveMissingCount = 0
            return .preserveCurrentVisibility
        }
        if !observation.settingsAppRunning {
            return .terminate
        }

        consecutiveMissingCount += 1
        if consecutiveMissingCount >= missingThreshold {
            return .terminate
        }
        return .preserveCurrentVisibility
    }
}
