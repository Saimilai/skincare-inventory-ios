import XCTest

final class SkincareInventoryUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-ui-testing"]
        app.launch()
        waitForHarness(retryColdLaunch: true)
    }

    private func waitForHarness(retryColdLaunch: Bool = false) {
        var ready = app.buttons["Test confirm"].waitForExistence(timeout: 45)
        if !ready && retryColdLaunch {
            // Preserve the failed first launch without requesting a screenshot
            // from a WebKit process that may still be starting on a cold runner.
            let firstLaunch = XCTAttachment(string: app.debugDescription)
            firstLaunch.name = "Cold website launch before one bounded retry"
            firstLaunch.lifetime = .keepAlways
            add(firstLaunch)
            app.terminate()
            app.launch()
            ready = app.buttons["Test confirm"].waitForExistence(timeout: 45)
        }
        if !ready {
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.name = "Website load failure"
            screenshot.lifetime = .keepAlways
            add(screenshot)
            print(app.debugDescription)
        }
        XCTAssertTrue(ready, "The genuine website and document-end test harness must load.")
    }

    private func status(_ text: String, timeout: TimeInterval = 10) {
        let label = app.staticTexts[text]
        if !label.waitForExistence(timeout: timeout) {
            captureDiagnostics("Missing status: \(text)")
        }
        XCTAssertTrue(label.exists, text)
    }

    private func tap(_ title: String) {
        let button = app.buttons[title]
        XCTAssertTrue(button.waitForExistence(timeout: 5), title)
        for _ in 0..<4 {
            if button.isHittable { break }
            app.webViews.firstMatch.swipeUp()
        }
        XCTAssertTrue(button.isHittable, title)
        button.tap()
    }

    private func captureScreenshot(_ title: String) {
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = title
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    private func captureDiagnostics(_ title: String) {
        captureScreenshot(title)
        print(app.debugDescription)
    }

    private func cancelShareSheet(timeout: TimeInterval = 30, screenshot: String? = nil) {
        // The system share sheet's close control is exposed through the app's
        // remote accessibility hierarchy. A web button can remain hittable
        // underneath the sheet, so it cannot prove that the sheet was closed.
        let closeButton = app.buttons["header.closeButton"]
        let visible = closeButton.waitForExistence(timeout: timeout)
        if !visible { captureDiagnostics("Native share sheet missing; inspect export trace") }
        XCTAssertTrue(visible, "The native share sheet must be visible.")
        XCTAssertTrue(closeButton.isHittable, "The share sheet close control must be available.")
        if let screenshot = screenshot { captureScreenshot(screenshot) }
        closeButton.tap()
        let dismissed = NSPredicate { _, _ in
            !closeButton.exists && !self.app.otherElements["ShareSheet.RemoteContainerView"].exists
        }
        let result = XCTWaiter.wait(
            for: [XCTNSPredicateExpectation(predicate: dismissed, object: nil)], timeout: 10
        )
        if result != .completed { captureDiagnostics("Share sheet did not dismiss") }
        XCTAssertEqual(result, .completed, "The native share sheet must disappear before the next app action.")
    }

    private func assertEntryFitsVisibleWebView(keyboardVisible: Bool) {
        let webView = app.webViews.firstMatch
        let heading = webView.staticTexts["新增物品"]
        let next = app.buttons["下一步 · 核对价格"]
        XCTAssertTrue(heading.waitForExistence(timeout: 5))
        XCTAssertTrue(next.waitForExistence(timeout: 5))
        // isHittable alone accepted a footer covered by the keyboard. Check
        // actual screen rectangles as WebKit settles after focus/keyboard changes.
        let fits = NSPredicate { [self] _, _ in
            let bounds = webView.frame
            guard bounds.height > 0, heading.frame.height > 0, next.frame.height > 0,
                  bounds.minY > self.app.frame.minY,
                  heading.frame.minY >= bounds.minY - 1,
                  next.frame.maxY <= bounds.maxY + 1 else { return false }
            return !keyboardVisible || (self.app.keyboards.firstMatch.exists &&
                next.frame.maxY <= self.app.keyboards.firstMatch.frame.minY + 1)
        }
        let result = XCTWaiter.wait(
            for: [XCTNSPredicateExpectation(predicate: fits, object: nil)], timeout: 10
        )
        if result != .completed { captureDiagnostics("Entry exceeded visible native viewport") }
        XCTAssertEqual(result, .completed, "The complete form heading and footer must fit the safe area above the keyboard.")
    }

    func testPersistentStorageSurvivesRelaunchAndBackground() {
        tap("Test import fixture")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10))
        app.alerts.buttons["确认"].tap()
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
        // Opening/checking/closing the native update screen must leave the
        // current document and its persistent inventory intact.
        tap("Test open updates")
        XCTAssertTrue(app.staticTexts["当前已是最新版本"].waitForExistence(timeout: 10))
        let closeUpdates = app.buttons["inventory.update.close"]
        XCTAssertTrue(closeUpdates.isHittable)
        let updateScreenshot = XCTAttachment(screenshot: app.screenshot())
        updateScreenshot.name = "Native update screen without inventory reload"
        updateScreenshot.lifetime = .keepAlways
        add(updateScreenshot)
        closeUpdates.tap()
        // The harness status was already set before opening the update sheet;
        // retaining it also verifies that closing did not reload the webpage.
        status("inventory:模拟器测试面霜")
        tap("Test reload page")
        waitForHarness()
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
        app.terminate()
        app.launch()
        waitForHarness()
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
        XCUIDevice.shared.press(.home)
        app.activate()
        status("inventory:模拟器测试面霜")
    }

    func testConfirmAndPromptCompletionAndCancellation() {
        tap("Test confirm")
        app.alerts.buttons["取消"].tap()
        status("confirm:false")
        tap("Test confirm")
        app.alerts.buttons["确认"].tap()
        status("confirm:true")
        tap("Test prompt")
        app.alerts.buttons["取消"].tap()
        status("prompt:null")
        tap("Test prompt")
        let field=app.alerts.textFields.firstMatch
        XCTAssertEqual(field.value as? String, "fixture")
        // Put the caret after the default value before replacing it. A normal
        // tap can leave UIAlertController's default text selected or move it.
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 7))
        field.typeText("fixture-edited")
        XCTAssertEqual(field.value as? String, "fixture-edited")
        app.alerts.buttons["确认"].tap()
        status("prompt:fixture-edited")
    }

    func testJSONSharingCancelReturnsAbortAndDoesNotReopen() {
        tap("Test share JSON")
        cancelShareSheet()
        status("share:AbortError")
        XCTAssertTrue(app.buttons["Test share JSON"].isHittable)
        tap("Test share JSON")
        cancelShareSheet()
        status("share:AbortError")
    }

    func testJSONAndExcelBlobDownloadsReachSystemShare() {
        tap("Test import fixture")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10))
        app.alerts.buttons["确认"].tap()
        tap("Test download JSON")
        cancelShareSheet(timeout: 45, screenshot: "JSON backup in the native share sheet")
        tap("Test import empty inventory")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10))
        app.alerts.buttons["确认"].tap()
        tap("Test inspect inventory")
        status("inventory:")
        tap("Test restore last JSON export")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10))
        app.alerts.buttons["确认"].tap()
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
        tap("Test download XLSX")
        status("xlsx:verified-name-stock-cost", timeout: 45)
        cancelShareSheet(screenshot: "Verified XLSX in the native share sheet")
    }

    func testRealImportValidationAndCancellation() {
        tap("Test import fixture")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout:10))
        app.alerts.buttons["取消"].tap()
        tap("Test import fixture")
        app.alerts.buttons["确认"].tap()
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
        tap("Test invalid import")
        status("invalid-import:stock=1")
        tap("Test inspect inventory")
        status("inventory:模拟器测试面霜")
    }

    func testUpdatesAppearOnlyAtBottomOfMyPage() {
        tap("Test hide harness")
        let webView = app.webViews.firstMatch
        let updates = webView.buttons["App 更新"]
        XCTAssertTrue(webView.staticTexts["库存清单"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["inventory.updates"].exists, "The global native update bar must be removed.")
        XCTAssertFalse(updates.exists, "The inventory page must not show an update entry.")
        captureScreenshot("Inventory page without a global update bar")

        tap("记录")
        XCTAssertFalse(updates.exists, "The records page must not show an update entry.")
        captureScreenshot("Records page without an update entry")

        tap("我的")
        XCTAssertTrue(updates.waitForExistence(timeout: 5))
        for _ in 0..<8 {
            webView.swipeUp()
            if updates.isHittable { break }
        }
        XCTAssertTrue(updates.isHittable, "The update entry must be reachable at the bottom of My page.")
        let websiteVersion = webView.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH %@", "库存手记 ·")
        ).firstMatch
        XCTAssertTrue(websiteVersion.exists)
        XCTAssertGreaterThanOrEqual(updates.frame.minY, websiteVersion.frame.maxY - 1,
                                    "The update entry must follow the website's final version line.")
        XCTAssertGreaterThanOrEqual(updates.frame.minY, webView.frame.minY)
        XCTAssertLessThanOrEqual(updates.frame.maxY, app.buttons["我的"].frame.minY,
                                 "The tab bar must not cover the update entry.")
        captureScreenshot("My page with App updates at the bottom")
        let entryPosition = updates.frame

        updates.tap()
        XCTAssertTrue(app.staticTexts["当前已是最新版本"].waitForExistence(timeout: 10))
        tap("inventory.update.close")
        let returned = NSPredicate { _, _ in
            updates.exists && updates.isHittable && abs(updates.frame.minY - entryPosition.minY) <= 2
        }
        XCTAssertEqual(XCTWaiter.wait(
            for: [XCTNSPredicateExpectation(predicate: returned, object: nil)], timeout: 10
        ), .completed, "Closing updates must retain the current My page and scroll position.")
        tap("库存")
        XCTAssertFalse(updates.exists)
    }

    func testWebsiteLayoutWithoutTestOverlay() {
        tap("Test hide harness")
        XCTAssertTrue(app.webViews.firstMatch.exists)
        XCTAssertTrue(app.staticTexts["库存清单"].waitForExistence(timeout:10))
        tap("新增物品")
        tap("下一步 · 核对商品")
        let name = app.webViews.textFields["产品名称 *"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        assertEntryFitsVisibleWebView(keyboardVisible: false)
        let fullViewport = app.webViews.firstMatch.frame
        name.tap()
        assertEntryFitsVisibleWebView(keyboardVisible: true)
        name.typeText("Simulator entry cream")
        let inputComplete = NSPredicate { _, _ in
            name.value as? String == "Simulator entry cream"
        }
        let inputResult = XCTWaiter.wait(
            for: [XCTNSPredicateExpectation(predicate: inputComplete, object: nil)], timeout: 10
        )
        if inputResult != .completed { captureDiagnostics("Entry text did not reach the expected value") }
        XCTAssertEqual(inputResult, .completed, "WebKit must expose the complete entered product name.")
        XCTAssertTrue(app.keyboards.firstMatch.exists)
        XCTAssertTrue(app.buttons["下一步 · 核对价格"].isHittable, "The entry footer must stay above the keyboard.")
        assertEntryFitsVisibleWebView(keyboardVisible: true)
        let keyboard = XCTAttachment(screenshot: app.screenshot())
        keyboard.name = "Inventory entry with keyboard"
        keyboard.lifetime = .keepAlways
        add(keyboard)
        // Keep the keyboard layout check above, then leave editing before
        // navigating so XCTest uses the footer's settled screen position.
        let done = app.buttons.matching(NSPredicate(format: "label == 'Done' OR label == '完成'")).firstMatch
        if done.exists {
            done.tap()
        } else {
            app.webViews.staticTexts["基本信息"].tap()
        }
        assertEntryFitsVisibleWebView(keyboardVisible: false)
        let restored = NSPredicate { [self] _, _ in
            abs(self.app.webViews.firstMatch.frame.maxY - fullViewport.maxY) <= 1
        }
        XCTAssertEqual(XCTWaiter.wait(
            for: [XCTNSPredicateExpectation(predicate: restored, object: nil)], timeout: 10
        ), .completed, "Dismissing the keyboard must restore the full safe viewport.")
        tap("下一步 · 核对价格")
        let save = app.buttons["确认并加入库存"]
        if !save.waitForExistence(timeout: 10) {
            captureDiagnostics("Inventory price step did not open")
        }
        tap("确认并加入库存")
        XCTAssertTrue(app.staticTexts["Simulator entry cream"].waitForExistence(timeout:10))
        let screenshot = XCTAttachment(screenshot:app.screenshot())
        screenshot.name = "Inventory real website"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        XCTAssertFalse(app.staticTexts["inventory.error"].exists)
    }
}
