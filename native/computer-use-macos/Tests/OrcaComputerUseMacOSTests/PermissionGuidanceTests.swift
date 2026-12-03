import OrcaComputerUseMacOSCore
import XCTest

final class PermissionGuidanceTests: XCTestCase {
    func testPermissionWindowCopyEnglishAndChineseFallbacks() {
        let english = PermissionWindowCopy(localeIdentifier: "en-US")
        XCTAssertEqual(english.showInFinderButton, "Show in Finder")
        XCTAssertEqual(english.copyPathButton, "Copy Path")
        XCTAssertEqual(english.copiedPathButton, "Path Copied")
        XCTAssertTrue(english.manualFallbackHint.contains("⌘⇧G"))

        for locale in ["zh", "zh-CN", "zh_Hans", "zh-Hans-CN"] {
            let chinese = PermissionWindowCopy(localeIdentifier: locale)
            XCTAssertEqual(chinese.showInFinderButton, "在 Finder 中显示")
            XCTAssertEqual(chinese.copyPathButton, "复制路径")
            XCTAssertEqual(chinese.copiedPathButton, "已复制路径")
            XCTAssertTrue(chinese.manualFallbackHint.contains("⌘⇧G"))
        }

        XCTAssertEqual(PermissionWindowCopy(localeIdentifier: nil), english)
        XCTAssertEqual(PermissionWindowCopy(localeIdentifier: "ja-JP"), english)
    }

    func testSettingsWindowMatcherHandlesSystemPreferencesAndSystemSettings() {
        XCTAssertTrue(PermissionSettingsWindowMatcher.isSystemSettingsBundleIdentifier("com.apple.systempreferences"))
        XCTAssertTrue(PermissionSettingsWindowMatcher.isSystemSettingsBundleIdentifier("com.apple.SystemSettings"))
        XCTAssertFalse(PermissionSettingsWindowMatcher.isSystemSettingsBundleIdentifier("com.apple.finder"))
        XCTAssertFalse(PermissionSettingsWindowMatcher.isSystemSettingsBundleIdentifier(nil))
    }

    func testSettingsWindowMatcherIdentifiesAuthAndOpenPanelOverlays() {
        for bundleId in [
            "com.apple.SecurityAgent",
            "com.apple.LocalAuthentication.UIAgent",
            "com.apple.CoreAuthenticationUI",
            "com.apple.AuthorizationHostHelper",
            "com.apple.appkit.xpc.openAndSavePanelService"
        ] {
            XCTAssertTrue(PermissionSettingsWindowMatcher.isProtectedOverlayBundleIdentifier(bundleId))
        }
        XCTAssertFalse(PermissionSettingsWindowMatcher.isProtectedOverlayBundleIdentifier("com.apple.Safari"))
        XCTAssertFalse(PermissionSettingsWindowMatcher.isProtectedOverlayBundleIdentifier(nil))
    }

    func testLifecycleTrackerProtectsAssistantDuringAuthOverlays() {
        var tracker = PermissionAssistantLifecycleTracker(missingThreshold: 3)

        // Before Settings has appeared, do not terminate.
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: false,
                settingsWindowVisible: false,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .preserveCurrentVisibility
        )

        // Settings becomes visible.
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: true,
                settingsWindowVisible: true,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .showAndFollow
        )

        // Auth overlay occludes Settings or hides it from CGWindowList -> preserve visibility, never hide/terminate.
        for _ in 0..<5 {
            XCTAssertEqual(
                tracker.step(.init(
                    settingsWindowPresent: true,
                    settingsWindowVisible: false,
                    settingsAppRunning: true,
                    protectedOverlayActive: true
                )),
                .preserveCurrentVisibility
            )
            XCTAssertEqual(
                tracker.step(.init(
                    settingsWindowPresent: false,
                    settingsWindowVisible: false,
                    settingsAppRunning: true,
                    protectedOverlayActive: true
                )),
                .preserveCurrentVisibility
            )
        }

        // Another normal app covers Settings (no auth overlay) -> hide without terminating.
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: true,
                settingsWindowVisible: false,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .hide
        )
    }

    func testLifecycleTrackerTerminatesWhenSettingsWindowClosesOrAppQuits() {
        var tracker = PermissionAssistantLifecycleTracker(missingThreshold: 3)
        _ = tracker.step(.init(
            settingsWindowPresent: true,
            settingsWindowVisible: true,
            settingsAppRunning: true,
            protectedOverlayActive: false
        ))

        // Transient missing ticks stay alive until threshold.
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: false,
                settingsWindowVisible: false,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .preserveCurrentVisibility
        )
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: false,
                settingsWindowVisible: false,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .preserveCurrentVisibility
        )
        XCTAssertEqual(
            tracker.step(.init(
                settingsWindowPresent: false,
                settingsWindowVisible: false,
                settingsAppRunning: true,
                protectedOverlayActive: false
            )),
            .terminate
        )

        // Quitting System Settings terminates immediately once no auth overlay is active.
        var quitTracker = PermissionAssistantLifecycleTracker(missingThreshold: 3)
        _ = quitTracker.step(.init(
            settingsWindowPresent: true,
            settingsWindowVisible: true,
            settingsAppRunning: true,
            protectedOverlayActive: false
        ))
        XCTAssertEqual(
            quitTracker.step(.init(
                settingsWindowPresent: false,
                settingsWindowVisible: false,
                settingsAppRunning: false,
                protectedOverlayActive: false
            )),
            .terminate
        )
    }
}
