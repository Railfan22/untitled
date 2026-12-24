import Foundation
import Network

struct FoundConsole: Identifiable, Hashable {
    let id: String          // the Bonjour service name
    let endpoint: NWEndpoint

    /// "Lighting Console (Olivers-MacBook-Pro.local)" → "Olivers MacBook Pro"
    var displayName: String {
        var name = id
        if let open = name.range(of: "("), let close = name.range(of: ")", options: .backwards), open.upperBound <= close.lowerBound {
            name = String(name[open.upperBound..<close.lowerBound])
        }
        // Bonjour names can't hold a dot, so ".local" arrives as "-local".
        for ending in [".local", "-local"] where name.hasSuffix(ending) { name.removeLast(ending.count) }
        name = name.replacingOccurrences(of: "-", with: " ")
        return name.isEmpty ? id : name
    }
}

/// Finds Light Spark consoles on the Wi-Fi (they advertise _lxconsole._tcp).
final class Discovery: ObservableObject {
    @Published var found: [FoundConsole] = []
    private var browser: NWBrowser?

    func start() {
        stop()
        let browser = NWBrowser(for: .bonjour(type: "_lxconsole._tcp", domain: nil), using: .tcp)
        browser.browseResultsChangedHandler = { [weak self] results, _ in
            let items = results.compactMap { result -> FoundConsole? in
                guard case let .service(name, _, _, _) = result.endpoint else { return nil }
                return FoundConsole(id: name, endpoint: result.endpoint)
            }
            .sorted { $0.id < $1.id }
            DispatchQueue.main.async { self?.found = items }
        }
        browser.start(queue: .main)
        self.browser = browser
    }

    func stop() {
        browser?.cancel()
        browser = nil
    }

    /// The console's address and port, from short test connections: IPv4 where
    /// it works, else IPv6 (an iPhone's Personal Hotspot can be IPv6 only).
    static func resolve(_ endpoint: NWEndpoint, completion: @escaping ((host: String, port: Int)?) -> Void) {
        // Everything below runs on the main queue, so it needs no lock.
        var waiting = 2
        var fallback: (host: String, port: Int)?
        var finished = false
        var connections: [NWConnection] = []
        func finish(_ result: (host: String, port: Int)?) {
            guard !finished else { return }
            finished = true
            connections.forEach { $0.cancel() }
            connections = []
            completion(result)
        }
        func answered(_ result: (host: String, port: Int)?, v4: Bool) {
            waiting -= 1
            if v4, let result { return finish(result) }
            if let result {
                fallback = result
                // IPv6 answered first: give IPv4 a moment, then go with it.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { finish(result) }
            }
            if waiting == 0 { finish(fallback) }
        }
        connections = [
            test(endpoint, version: .v4) { answered($0, v4: true) },
            test(endpoint, version: .v6) { answered($0, v4: false) },
        ]
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { finish(fallback) }
    }

    /// Connects once, and answers once (on the main queue) with where it got to.
    private static func test(_ endpoint: NWEndpoint, version: NWProtocolIP.Options.Version, completion: @escaping ((host: String, port: Int)?) -> Void) -> NWConnection {
        let params = NWParameters.tcp
        if let ip = params.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options { ip.version = version }
        let connection = NWConnection(to: endpoint, using: params)
        var finished = false
        func finish(_ result: (host: String, port: Int)?) {
            guard !finished else { return }
            finished = true
            connection.cancel()
            completion(result)
        }
        connection.stateUpdateHandler = { [weak connection] state in
            switch state {
            case .ready:
                guard case let .hostPort(host, port)? = connection?.currentPath?.remoteEndpoint else { return finish(nil) }
                var name = "\(host)"
                // A link-local IPv6 address only works with its %network.
                var keepsScope = false
                if case let .ipv6(address) = host { keepsScope = address.isLinkLocal }
                if !keepsScope, let scope = name.firstIndex(of: "%") { name = String(name[..<scope]) }
                finish(HostAddress.isOnlyThisDevice(name) ? nil : (name, Int(port.rawValue)))
            case .failed, .cancelled:
                finish(nil)
            default:
                break
            }
        }
        connection.start(queue: .main)
        return connection
    }
}
