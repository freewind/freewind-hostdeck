import AppKit
import CoreGraphics
import Foundation
import Security

// MARK: - 1. csreq 签名校验模式（--verify-csreq）

struct CsreqCheckItem: Decodable {
    let key: String
    let path: String
    let csreqBase64: String
}

func runVerifyCsreq() {
    let inputData = FileHandle.standardInput.readDataToEndOfFile()
    guard let items = try? JSONDecoder().decode([CsreqCheckItem].self, from: inputData) else {
        print("[]")
        return
    }

    var grouped: [String: [(key: String, blob: Data)]] = [:]
    for item in items {
        guard FileManager.default.fileExists(atPath: item.path),
              let blob = Data(base64Encoded: item.csreqBase64),
              !blob.isEmpty else {
            continue
        }
        grouped[item.path, default: []].append((item.key, blob))
    }

    let entries = Array(grouped)
    let lock = NSLock()
    var outdatedKeys: [String] = []

    DispatchQueue.concurrentPerform(iterations: entries.count) { index in
        let (path, checks) = entries[index]
        var code: SecStaticCode?
        let url = URL(fileURLWithPath: path) as CFURL
        guard SecStaticCodeCreateWithPath(url, [], &code) == errSecSuccess,
              let staticCode = code else {
            return
        }

        var failed: [String] = []
        for entry in checks {
            var requirement: SecRequirement?
            guard SecRequirementCreateWithData(entry.blob as CFData, [], &requirement) == errSecSuccess,
                  let req = requirement else {
                continue
            }
            if SecStaticCodeCheckValidity(staticCode, [], req) != errSecSuccess {
                failed.append(entry.key)
            }
        }

        if !failed.isEmpty {
            lock.lock()
            outdatedKeys.append(contentsOf: failed)
            lock.unlock()
        }
    }

    if let outputData = try? JSONSerialization.data(withJSONObject: outdatedKeys),
       let text = String(data: outputData, encoding: .utf8) {
        print(text)
    } else {
        print("[]")
    }
}

// MARK: - 2. 悬浮可拖拽授权小面板（--drag）

final class DraggableAppCardView: NSView, NSDraggingSource {
    private let targetPath: String
    private let appName: String
    private let iconImage: NSImage
    private var mouseDownPoint: NSPoint?
    private var isHovered = false
    private var trackingArea: NSTrackingArea?

    init(path: String, appName: String) {
        self.targetPath = path
        self.appName = appName
        self.iconImage = NSWorkspace.shared.icon(forFile: path)
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = 10
        layer?.borderWidth = 1
        updateCardStyle()
        setupSubviews()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func updateCardStyle() {
        layer?.backgroundColor = (
            isHovered
                ? NSColor.controlAccentColor.withAlphaComponent(0.12)
                : NSColor.controlBackgroundColor
        ).cgColor
        layer?.borderColor = (
            isHovered
                ? NSColor.controlAccentColor.withAlphaComponent(0.6)
                : NSColor.separatorColor
        ).cgColor
    }

    private func setupSubviews() {
        let iconView = NSImageView()
        iconView.image = iconImage
        iconView.imageScaling = .scaleProportionallyUpOrDown
        iconView.translatesAutoresizingMaskIntoConstraints = false

        let nameLabel = NSTextField(labelWithString: appName)
        nameLabel.font = NSFont.systemFont(ofSize: 13, weight: .semibold)
        nameLabel.lineBreakMode = .byTruncatingTail
        nameLabel.translatesAutoresizingMaskIntoConstraints = false

        let pathLabel = NSTextField(labelWithString: targetPath)
        pathLabel.font = NSFont.monospacedSystemFont(ofSize: 10, weight: .regular)
        pathLabel.textColor = .secondaryLabelColor
        pathLabel.lineBreakMode = .byTruncatingMiddle
        pathLabel.translatesAutoresizingMaskIntoConstraints = false

        let badgeLabel = NSTextField(labelWithString: "按住拖入系统设置列表 ↗")
        badgeLabel.font = NSFont.systemFont(ofSize: 11, weight: .medium)
        badgeLabel.textColor = .controlAccentColor
        badgeLabel.translatesAutoresizingMaskIntoConstraints = false

        let textStack = NSStackView(views: [nameLabel, pathLabel, badgeLabel])
        textStack.orientation = .vertical
        textStack.alignment = .leading
        textStack.spacing = 3
        textStack.translatesAutoresizingMaskIntoConstraints = false

        addSubview(iconView)
        addSubview(textStack)

        NSLayoutConstraint.activate([
            iconView.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            iconView.centerYAnchor.constraint(equalTo: centerYAnchor),
            iconView.widthAnchor.constraint(equalToConstant: 44),
            iconView.heightAnchor.constraint(equalToConstant: 44),

            textStack.leadingAnchor.constraint(equalTo: iconView.trailingAnchor, constant: 12),
            textStack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            textStack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let trackingArea {
            removeTrackingArea(trackingArea)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .cursorUpdate],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
    }

    override func cursorUpdate(with event: NSEvent) {
        NSCursor.openHand.set()
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        updateCardStyle()
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        updateCardStyle()
    }

    override func mouseDown(with event: NSEvent) {
        mouseDownPoint = convert(event.locationInWindow, from: nil)
    }

    override func mouseDragged(with event: NSEvent) {
        let current = convert(event.locationInWindow, from: nil)
        if let start = mouseDownPoint {
            let dx = current.x - start.x
            let dy = current.y - start.y
            if hypot(dx, dy) < 3 { return }
        }
        mouseDownPoint = nil

        let fileURL = URL(fileURLWithPath: targetPath) as NSURL
        let draggingItem = NSDraggingItem(pasteboardWriter: fileURL)
        let dragIcon = iconImage.copy() as? NSImage ?? iconImage
        dragIcon.size = NSSize(width: 44, height: 44)
        draggingItem.setDraggingFrame(
            NSRect(x: max(0, current.x - 22), y: max(0, current.y - 22), width: 44, height: 44),
            contents: dragIcon
        )
        beginDraggingSession(with: [draggingItem], event: event, source: self)
    }

    func draggingSession(
        _ session: NSDraggingSession,
        sourceOperationMaskFor context: NSDraggingContext
    ) -> NSDragOperation {
        return context == .outsideApplication ? .copy : .copy
    }
}

final class DragHelperDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let targetPath: String
    private let appName: String
    private let permTitle: String
    private var panel: NSPanel?

    init(targetPath: String, appName: String, permTitle: String) {
        self.targetPath = targetPath
        self.appName = appName
        self.permTitle = permTitle
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let width: CGFloat = 320
        let height: CGFloat = 172

        let panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: width, height: height),
            styleMask: [.titled, .closable, .nonactivatingPanel, .utilityWindow],
            backing: .buffered,
            defer: false
        )
        panel.title = "拖放授权助手"
        panel.level = .floating
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.delegate = self

        let content = NSView(frame: NSRect(x: 0, y: 0, width: width, height: height))

        let titleText = permTitle.isEmpty
            ? "请将下方应用拖入系统设置列表"
            : "将下方应用拖入「\(permTitle)」列表"
        let hintLabel = NSTextField(labelWithString: titleText)
        hintLabel.font = NSFont.systemFont(ofSize: 12, weight: .medium)
        hintLabel.lineBreakMode = .byTruncatingTail
        hintLabel.translatesAutoresizingMaskIntoConstraints = false

        let card = DraggableAppCardView(path: targetPath, appName: appName)
        card.translatesAutoresizingMaskIntoConstraints = false

        let finderBtn = NSButton(title: "Finder 中显示", target: self, action: #selector(revealInFinder))
        finderBtn.bezelStyle = .rounded
        finderBtn.controlSize = .small

        let copyBtn = NSButton(title: "复制路径", target: self, action: #selector(copyPath))
        copyBtn.bezelStyle = .rounded
        copyBtn.controlSize = .small

        let closeBtn = NSButton(title: "关闭", target: self, action: #selector(closePanel))
        closeBtn.bezelStyle = .rounded
        closeBtn.controlSize = .small

        let buttonRow = NSStackView(views: [finderBtn, copyBtn, NSView(), closeBtn])
        buttonRow.orientation = .horizontal
        buttonRow.spacing = 6
        buttonRow.translatesAutoresizingMaskIntoConstraints = false

        content.addSubview(hintLabel)
        content.addSubview(card)
        content.addSubview(buttonRow)

        NSLayoutConstraint.activate([
            hintLabel.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
            hintLabel.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 14),
            hintLabel.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -14),

            card.topAnchor.constraint(equalTo: hintLabel.bottomAnchor, constant: 8),
            card.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 14),
            card.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -14),
            card.heightAnchor.constraint(equalToConstant: 78),

            buttonRow.topAnchor.constraint(equalTo: card.bottomAnchor, constant: 10),
            buttonRow.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 14),
            buttonRow.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -14),
            buttonRow.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -12),
        ])

        panel.contentView = content
        self.panel = panel

        positionBesideSystemSettings(panel)
        panel.orderFrontRegardless()

        // 系统设置窗口可能晚几百毫秒才出现在窗口列表里，补齐一次对齐
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            if let p = self?.panel { self?.positionBesideSystemSettings(p) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            if let p = self?.panel { self?.positionBesideSystemSettings(p) }
        }

        // 3 分钟后自动关闭，防止长期残留
        DispatchQueue.main.asyncAfter(deadline: .now() + 180) {
            NSApp.terminate(nil)
        }
    }

    func windowWillClose(_ notification: Notification) {
        NSApp.terminate(nil)
    }

    @objc private func revealInFinder() {
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: targetPath)])
    }

    @objc private func copyPath() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(targetPath, forType: .string)
    }

    @objc private func closePanel() {
        NSApp.terminate(nil)
    }

    private func positionBesideSystemSettings(_ panel: NSPanel) {
        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let primaryHeight = NSScreen.screens.first?.frame.height ?? visible.maxY
        let panelSize = panel.frame.size

        if let settingsFrame = findSystemSettingsFrame(primaryScreenHeight: primaryHeight) {
            let rightCandidateX = settingsFrame.maxX + 12
            let leftCandidateX = settingsFrame.minX - panelSize.width - 12
            let x: CGFloat
            if rightCandidateX + panelSize.width <= visible.maxX {
                x = rightCandidateX
            } else if leftCandidateX >= visible.minX {
                x = leftCandidateX
            } else {
                x = max(visible.minX, visible.maxX - panelSize.width - 16)
            }
            let y = min(
                visible.maxY - panelSize.height - 12,
                max(visible.minY + 12, settingsFrame.maxY - panelSize.height)
            )
            panel.setFrameOrigin(NSPoint(x: x, y: y))
            return
        }

        let defaultX = visible.maxX - panelSize.width - 24
        let defaultY = visible.midY - panelSize.height / 2
        panel.setFrameOrigin(NSPoint(x: defaultX, y: defaultY))
    }

    private func findSystemSettingsFrame(primaryScreenHeight: CGFloat) -> NSRect? {
        guard let list = CGWindowListCopyWindowInfo(
            [.optionOnScreenOnly, .excludeDesktopElements],
            kCGNullWindowID
        ) as? [[String: Any]] else {
            return nil
        }

        let ownerKeywords = ["System Settings", "System Preferences", "系统设置", "系统偏好设置"]
        for info in list {
            guard let owner = info[kCGWindowOwnerName as String] as? String,
                  ownerKeywords.contains(where: { owner.localizedCaseInsensitiveContains($0) }),
                  let layer = info[kCGWindowLayer as String] as? Int,
                  layer == 0,
                  let boundsDict = info[kCGWindowBounds as String] as? [String: Any],
                  let bounds = CGRect(dictionaryRepresentation: boundsDict as CFDictionary),
                  bounds.width > 200,
                  bounds.height > 200 else {
                continue
            }
            // CGWindowBounds 原点在主屏左上角，转换为 AppKit 左下角坐标系
            let cocoaY = primaryScreenHeight - bounds.origin.y - bounds.size.height
            return NSRect(x: bounds.origin.x, y: cocoaY, width: bounds.size.width, height: bounds.size.height)
        }
        return nil
    }
}

func runDragHelper(args: [String]) {
    var path = ""
    var name = ""
    var perm = ""
    var i = 0
    while i < args.count {
        let arg = args[i]
        if arg == "--path", i + 1 < args.count {
            path = args[i + 1]
            i += 2
        } else if arg == "--name", i + 1 < args.count {
            name = args[i + 1]
            i += 2
        } else if arg == "--perm", i + 1 < args.count {
            perm = args[i + 1]
            i += 2
        } else {
            i += 1
        }
    }
    guard !path.isEmpty, FileManager.default.fileExists(atPath: path) else {
        exit(1)
    }
    if name.isEmpty {
        name = URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent
    }

    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let delegate = DragHelperDelegate(targetPath: path, appName: name, permTitle: perm)
    app.delegate = delegate
    app.run()
}

let arguments = Array(CommandLine.arguments.dropFirst())
if arguments.contains("--verify-csreq") {
    runVerifyCsreq()
} else if arguments.contains("--drag") {
    runDragHelper(args: arguments)
} else {
    fputs("Usage: permission-helper --verify-csreq | --drag --path <path> [--name <name>] [--perm <perm>]\n", stderr)
    exit(2)
}
